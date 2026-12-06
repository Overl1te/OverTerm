import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { domainToASCII } from 'node:url';
import type {
  Catalog, CatalogAction, CatalogSnapshot, ConnectionDefaults, ConnectionTarget, Group, GroupInput, Host, HostInput,
  QuickConnectInput,
} from '../shared/hosts';
import type { IdentityDetails } from '../shared/vault';
import { id, label, object, text } from './validation';

const maxEntries = 1000;

export class CatalogFailure extends Error {
  constructor(readonly code: 'invalid' | 'groupCycle' | 'groupNotEmpty') { super(code); }
}

function normalizeAddress(value: unknown): string | undefined {
  if (!label(value, 254)) return undefined;
  const address = value.trim();
  if (/[\s%]/.test(address)) return undefined;
  if (isIP(address)) return address.toLowerCase();
  if (address.startsWith('[') && address.endsWith(']') && isIP(address.slice(1, -1)) === 6) {
    return address.slice(1, -1).toLowerCase();
  }
  if (/[:/@?#\\]/.test(address)) return undefined;
  const hostname = domainToASCII(address);
  if (!hostname || hostname.length > 254 || isIP(hostname)) return undefined;
  const labels = hostname.replace(/\.$/, '').split('.');
  if (labels.every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))) return hostname;
}

function validDefaults(value: Record<string, unknown>): boolean {
  return (value.port === undefined || (typeof value.port === 'number' && Number.isInteger(value.port)
    && value.port >= 1 && value.port <= 65535))
    && (value.username === undefined || label(value.username))
    && (value.identityId === undefined || value.identityId === null || id(value.identityId));
}

function validHost(value: unknown): value is HostInput {
  return object(value) && (value.id === undefined || id(value.id)) && label(value.name)
    && normalizeAddress(value.address) !== undefined && (value.groupId === undefined || id(value.groupId))
    && validDefaults(value) && typeof value.favorite === 'boolean' && text(value.description, 2048, 0)
    && !/[\u0000-\u0008\u000b-\u000c\u000e-\u001f\u007f]/.test(value.description)
    && Array.isArray(value.tags) && value.tags.length <= 20
    && value.tags.every((tag) => label(tag, 40) && !tag.includes(','));
}

function validGroup(value: unknown): value is GroupInput {
  return object(value) && (value.id === undefined || id(value.id)) && label(value.name)
    && (value.parentId === undefined || id(value.parentId)) && validDefaults(value);
}

export function isCatalogAction(value: Record<string, unknown>): value is CatalogAction & Record<string, unknown> {
  switch (value.type) {
    case 'hosts.save': return validHost(value.host);
    case 'groups.save': return validGroup(value.group);
    case 'hosts.delete':
    case 'groups.delete': return id(value.id);
    default: return false;
  }
}

export function isQuickConnectInput(value: unknown): value is QuickConnectInput {
  return object(value) && normalizeAddress(value.address) !== undefined && validDefaults(value)
    && (value.identityId === undefined || id(value.identityId));
}

function defaults(value: ConnectionDefaults): ConnectionDefaults {
  return { port: value.port, username: value.username?.trim(), identityId: value.identityId };
}

function cleanHost(value: HostInput, hostId: string): Host {
  return {
    ...defaults(value), id: hostId, name: value.name.trim(), address: normalizeAddress(value.address)!,
    groupId: value.groupId, tags: [...new Set(value.tags.map((tag) => tag.trim()))],
    description: value.description.trim(), favorite: value.favorite,
  };
}

function cleanGroup(value: GroupInput, groupId: string): Group {
  return { ...defaults(value), id: groupId, name: value.name.trim(), parentId: value.parentId };
}

function checkReferences(catalog: Catalog, identities: readonly IdentityDetails[]): void {
  const groups = new Map(catalog.groups.map((group) => [group.id, group]));
  const identityIds = new Set(identities.map(({ id }) => id));
  if (groups.size !== catalog.groups.length || new Set(catalog.hosts.map(({ id }) => id)).size !== catalog.hosts.length
    || catalog.hosts.some(({ groupId }) => groupId !== undefined && !groups.has(groupId))
    || catalog.groups.some(({ parentId }) => parentId !== undefined && !groups.has(parentId))
    || [...catalog.hosts, ...catalog.groups].some(({ identityId }) => identityId && !identityIds.has(identityId))) {
    throw new CatalogFailure('invalid');
  }

  const checked = new Set<string>();
  for (const group of catalog.groups) {
    const path = new Set<string>();
    let current: Group | undefined = group;
    while (current && !checked.has(current.id)) {
      if (path.has(current.id)) throw new CatalogFailure('groupCycle');
      path.add(current.id);
      current = current.parentId ? groups.get(current.parentId) : undefined;
    }
    for (const groupId of path) checked.add(groupId);
  }
}

export function readCatalog(value: unknown, identities: readonly IdentityDetails[]): Catalog {
  if (!object(value) || !Array.isArray(value.hosts) || value.hosts.length > maxEntries
    || !Array.isArray(value.groups) || value.groups.length > maxEntries) throw new Error('Invalid catalog');
  const catalog = {
    hosts: value.hosts.map((row) => {
      if (!validHost(row) || !row.id) throw new Error('Invalid host');
      return cleanHost(row, row.id);
    }),
    groups: value.groups.map((row) => {
      if (!validGroup(row) || !row.id) throw new Error('Invalid group');
      return cleanGroup(row, row.id);
    }),
  };
  checkReferences(catalog, identities);
  return catalog;
}

function findEntry<T extends { id: string }>(entries: T[], entryId: string): T {
  const entry = entries.find(({ id }) => id === entryId);
  if (!entry) throw new CatalogFailure('invalid');
  return entry;
}

function putEntry<T extends { id: string }>(entries: T[], inputId: string | undefined, clean: (id: string) => T): void {
  if (inputId) {
    const previous = findEntry(entries, inputId);
    entries[entries.indexOf(previous)] = clean(inputId);
  } else {
    if (entries.length >= maxEntries) throw new CatalogFailure('invalid');
    entries.push(clean(randomUUID()));
  }
}

export function editCatalog(catalog: Catalog, action: CatalogAction, identities: readonly IdentityDetails[]): void {
  switch (action.type) {
    case 'hosts.save':
      putEntry(catalog.hosts, action.host.id, (id) => cleanHost(action.host, id));
      break;
    case 'groups.save':
      putEntry(catalog.groups, action.group.id, (id) => cleanGroup(action.group, id));
      break;
    case 'hosts.delete':
      catalog.hosts.splice(catalog.hosts.indexOf(findEntry(catalog.hosts, action.id)), 1);
      break;
    case 'groups.delete':
      if (catalog.hosts.some(({ groupId }) => groupId === action.id)
        || catalog.groups.some(({ parentId }) => parentId === action.id)) throw new CatalogFailure('groupNotEmpty');
      catalog.groups.splice(catalog.groups.indexOf(findEntry(catalog.groups, action.id)), 1);
      break;
  }
  checkReferences(catalog, identities);
}

function connectionTarget(address: string, settings: ConnectionDefaults,
  identities: ReadonlyMap<string, IdentityDetails>): ConnectionTarget {
  const identity = settings.identityId ? identities.get(settings.identityId) : undefined;
  return { address, port: settings.port ?? 22, username: settings.username ?? identity?.username, identityId: identity?.id };
}

export function catalogSnapshot(catalog: Catalog, details: readonly IdentityDetails[]): CatalogSnapshot {
  const groups = new Map(catalog.groups.map((group) => [group.id, group]));
  const identities = new Map(details.map((identity) => [identity.id, identity]));
  const hosts = catalog.hosts.map((host) => {
    const inherited = defaults(host);
    let group = host.groupId ? groups.get(host.groupId) : undefined;
    while (group) {
      inherited.port ??= group.port;
      inherited.username ??= group.username;
      if (inherited.identityId === undefined) inherited.identityId = group.identityId;
      group = group.parentId ? groups.get(group.parentId) : undefined;
    }
    return { ...host, connection: connectionTarget(host.address, inherited, identities) };
  });
  return { hosts, groups: catalog.groups };
}

export function prepareQuickConnect(input: QuickConnectInput, details: readonly IdentityDetails[]): ConnectionTarget {
  const identities = new Map(details.map((identity) => [identity.id, identity]));
  if (input.identityId && !identities.has(input.identityId)) throw new CatalogFailure('invalid');
  const connection = connectionTarget(normalizeAddress(input.address)!, defaults(input), identities);
  if (!connection.username) throw new CatalogFailure('invalid');
  return connection;
}
