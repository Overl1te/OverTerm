import { randomBytes, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { constants } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import type { Catalog, QuickConnectInput, QuickConnectResult } from '../shared/hosts';
import type { VaultAction, VaultChanged, VaultFailureCode, VaultResult, VaultSnapshot } from '../shared/vault';
import { CatalogFailure, catalogSnapshot, editCatalog, prepareQuickConnect, readCatalog } from './hosts';
import { object } from './validation';
import { maxKeySize, readIdentities } from './vault-identities';
import type { Identity } from './vault-identities';
import { prepareKey } from './vault-keys';
import {
  createEnvelope, maxBackup, openPayload, parseEnvelope, sealPayload, unlockEnvelope, VaultStorage,
} from './vault-storage';
import type { StoredVault } from './vault-storage';

export interface VaultDialogs {
  openFile(kind: 'backup' | 'key'): Promise<string | undefined>;
  saveBackup(): Promise<string | undefined>;
  confirmDelete(kind: 'identity' | 'host' | 'group', name: string): Promise<boolean>;
}

export interface DeviceKeychain {
  available(): boolean;
  protect(key: Buffer): Promise<Buffer>;
  unprotect(key: Uint8Array): Promise<Buffer>;
}

const idleTimeout = 5 * 60 * 1000;

class VaultFailure extends Error {
  constructor(readonly code: VaultFailureCode) { super(code); }
}

function readContents(value: unknown): { identities: Identity[]; catalog: Catalog } {
  if (Array.isArray(value)) return { identities: readIdentities(value), catalog: { hosts: [], groups: [] } };
  if (!object(value) || value.version !== 2) throw new Error('Unsupported vault payload');
  const identities = readIdentities(value.identities);
  return { identities, catalog: readCatalog(value.catalog, identities.map(({ details }) => details)) };
}

async function readLocalFile(path: string, maxSize: number): Promise<string> {
  const file = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > maxSize) throw new Error('Invalid file');
    const bytes = Buffer.alloc(info.size + 1);
    try {
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
        if (bytesRead === 0) break;
        offset += bytesRead;
      }
      if (offset !== info.size) throw new Error('File changed while reading');
      return bytes.subarray(0, offset).toString('utf8');
    } finally {
      bytes.fill(0);
    }
  } finally {
    await file.close();
  }
}

async function writeBackup(path: string, contents: string): Promise<void> {
  const file = await open(path, 'wx', 0o600).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'EEXIST') throw new VaultFailure('exists');
    throw error;
  });
  try {
    await file.writeFile(contents, 'utf8');
    await file.sync();
    await file.close();
  } catch (error) {
    await file.close().catch(() => undefined);
    await rm(path, { force: true }).catch(() => undefined);
    throw error;
  }
}

export class VaultService {
  readonly events = new EventEmitter<{ changed: [VaultChanged] }>();
  private key?: Buffer;
  private timer?: ReturnType<typeof setTimeout>;
  private busy = false;
  private revision = 0;
  private lockGeneration = 0;

  constructor(private readonly storage: VaultStorage, private readonly device: DeviceKeychain) {}

  read(): VaultResult {
    try {
      return { status: 'ok', snapshot: this.snapshot(this.storage.read()) };
    } catch {
      return { status: 'error', code: 'storage' };
    }
  }

  prepareConnection(input: QuickConnectInput): QuickConnectResult {
    try {
      if (!input.identityId) return { status: 'ok', connection: prepareQuickConnect(input, []) };
      const stored = this.storage.read();
      if (!stored || !this.key) return { status: 'error', code: 'locked' };
      const { identities } = readContents(openPayload(stored.envelope, this.key));
      return { status: 'ok', connection: prepareQuickConnect(input, identities.map(({ details }) => details)) };
    } catch (error) {
      return { status: 'error', code: error instanceof CatalogFailure ? 'invalid' : 'storage' };
    }
  }

  connectionForHost(hostId: string): { target: import('../shared/hosts').ConnectionTarget; credential: import('./vault-identities').Credential } {
    const stored = this.storage.read();
    if (!stored || !this.key) throw new Error('Vault locked');
    const { identities, catalog } = readContents(openPayload(stored.envelope, this.key));
    const host = catalogSnapshot(catalog, identities.map(({ details }) => details)).hosts.find(({ id }) => id === hostId);
    const identity = identities.find(({ details }) => details.id === host?.connection.identityId);
    if (!host || !host.connection.username || !identity) throw new Error('Missing SSH credentials');
    this.resetTimeout();
    return { target: host.connection, credential: identity.credential };
  }

  lock(): VaultResult {
    this.lockGeneration++;
    clearTimeout(this.timer);
    if (!this.key) return this.read();
    this.key.fill(0);
    this.key = undefined;
    this.revision++;
    const result = this.read();
    const snapshot: VaultSnapshot = result.status === 'ok' ? result.snapshot : {
      revision: this.revision, state: 'locked', deviceAvailable: false, deviceEnabled: false, identities: [],
    };
    this.events.emit('changed', { actionId: randomUUID(), snapshot });
    return result;
  }

  async dispatch(action: VaultAction, dialogs: VaultDialogs): Promise<VaultResult> {
    if (action.type === 'lock') return this.lock();
    if (this.busy) return { status: 'error', code: 'busy' };

    this.busy = true;
    const generation = this.lockGeneration;
    const ensureActive = () => {
      if (generation !== this.lockGeneration) throw new VaultFailure('locked');
    };
    try {
      const current = this.storage.read();
      if (!await this.apply(action, current, dialogs, ensureActive)) return { status: 'cancelled' };
      this.revision++;
      this.resetTimeout();
      const snapshot = this.snapshot(this.storage.read());
      this.events.emit('changed', { actionId: randomUUID(), snapshot });
      return { status: 'ok', snapshot };
    } catch (error) {
      return { status: 'error', code: error instanceof VaultFailure || error instanceof CatalogFailure ? error.code : 'storage' };
    } finally {
      this.busy = false;
    }
  }

  private snapshot(stored?: StoredVault): VaultSnapshot {
    const contents = stored && this.key ? readContents(openPayload(stored.envelope, this.key)) : undefined;
    const identities = contents?.identities.map(({ details }) => ({
      id: details.id, name: details.name, username: details.username, method: details.method,
      publicKey: details.publicKey, fingerprint: details.fingerprint,
    })) ?? [];
    return {
      revision: this.revision,
      state: !stored ? 'uninitialized' : this.key ? 'unlocked' : 'locked',
      deviceAvailable: this.device.available(),
      deviceEnabled: Boolean(stored?.deviceKey),
      deviceOnly: Boolean(stored?.envelope.deviceOnly),
      identities,
      ...(contents && { catalog: catalogSnapshot(contents.catalog, identities) }),
    };
  }

  private resetTimeout(): void {
    clearTimeout(this.timer);
    if (this.key) this.timer = setTimeout(() => this.lock(), idleTimeout);
  }

  private async apply(action: Exclude<VaultAction, { type: 'lock' }>, current: StoredVault | undefined,
    dialogs: VaultDialogs, ensureActive: () => void): Promise<boolean> {
    switch (action.type) {
      case 'createDevice':
      case 'create':
      case 'restore':
      case 'unlock':
      case 'unlockDevice':
        return this.openVault(action, current, dialogs, ensureActive);
    }

    if (!current || !this.key) throw new VaultFailure('locked');
    const key = this.key;
    switch (action.type) {
      case 'exportBackup': {
        if (current.envelope.deviceOnly) throw new VaultFailure('invalid');
        const path = await dialogs.saveBackup();
        if (!path) return false;
        ensureActive();
        await writeBackup(path, JSON.stringify(current.envelope));
        break;
      }
      case 'setDevice': {
        if (current.envelope.deviceOnly && !action.enabled) throw new VaultFailure('invalid');
        if (action.enabled && !this.device.available()) throw new VaultFailure('device');
        const wrapped = action.enabled ? await this.device.protect(key).catch(() => {
          throw new VaultFailure('device');
        }) : null;
        ensureActive();
        this.storage.setDeviceKey(wrapped);
        break;
      }
      case 'saveHostCredential':
      case 'saveIdentity':
      case 'deleteIdentity':
      case 'hosts.save':
      case 'hosts.delete':
      case 'groups.save':
      case 'groups.delete': {
        const { identities, catalog } = readContents(openPayload(current.envelope, key));
        if (action.type === 'saveHostCredential') {
          if (!await this.editIdentities({ type: 'saveIdentity', identity: action.identity }, identities, dialogs)) return false;
          const identityId = identities[identities.length - 1].details.id;
          editCatalog(catalog, { type: 'hosts.save', host: { ...action.host, identityId } }, identities.map(({ details }) => details));
        } else if (action.type === 'saveIdentity' || action.type === 'deleteIdentity') {
          if (action.type === 'deleteIdentity' &&
            [...catalog.hosts, ...catalog.groups].some(({ identityId }) => identityId === action.id)) {
            throw new VaultFailure('identityInUse');
          }
          if (!await this.editIdentities(action, identities, dialogs)) return false;
        } else {
          const deletion = action.type === 'hosts.delete' || action.type === 'groups.delete' ? {
            kind: action.type === 'hosts.delete' ? 'host' as const : 'group' as const,
            name: (action.type === 'hosts.delete' ? catalog.hosts : catalog.groups)
              .find(({ id }) => id === action.id)?.name,
          } : undefined;
          editCatalog(catalog, action, identities.map(({ details }) => details));
          if (deletion?.name && !await dialogs.confirmDelete(deletion.kind, deletion.name)) return false;
        }
        ensureActive();
        this.storage.setEnvelope({ ...current.envelope, payload: sealPayload({ version: 2, identities, catalog }, key) });
        break;
      }
    }
    return true;
  }

  private async openVault(action: Extract<VaultAction, { type: 'createDevice' | 'create' | 'restore' | 'unlock' }>
    | { type: 'unlockDevice' }, current: StoredVault | undefined, dialogs: VaultDialogs,
    ensureActive: () => void): Promise<boolean> {
    if (this.key) throw new VaultFailure('invalid');
    let key: Buffer | undefined;
    let envelope;
    let deviceKey: Buffer | undefined;
    try {
      if (action.type === 'createDevice') {
        if (current) throw new VaultFailure('invalid');
        if (!this.device.available()) throw new VaultFailure('device');
        key = randomBytes(32);
        envelope = { ...await createEnvelope(randomBytes(32).toString('base64'), key), deviceOnly: true as const };
        deviceKey = await this.device.protect(key).catch(() => { throw new VaultFailure('device'); });
      } else if (action.type === 'create') {
        if (current) throw new VaultFailure('invalid');
        key = randomBytes(32);
        envelope = await createEnvelope(action.password, key);
      } else {
        if (action.type === 'restore') {
          if (current) throw new VaultFailure('invalid');
          const path = await dialogs.openFile('backup');
          if (!path) return false;
          ensureActive();
          envelope = parseEnvelope(await readLocalFile(path, maxBackup));
        } else {
          if (!current) throw new VaultFailure('invalid');
          envelope = current.envelope;
        }
        if (action.type === 'unlockDevice') {
          if (!current?.deviceKey || !this.device.available()) throw new VaultFailure('device');
          key = await this.device.unprotect(current.deviceKey).catch(() => {
            throw new VaultFailure('device');
          });
        } else {
          key = await unlockEnvelope(envelope, action.password).catch(() => {
            throw new VaultFailure('authentication');
          });
        }
      }
      ensureActive();
      readContents(openPayload(envelope, key));
      if (!current) this.storage.initialize(envelope, deviceKey);
      this.key = key;
      key = undefined;
      return true;
    } finally {
      key?.fill(0);
    }
  }

  private async editIdentities(action: Extract<VaultAction, { type: 'saveIdentity' | 'deleteIdentity' }>,
    identities: Identity[], dialogs: VaultDialogs): Promise<boolean> {
    const id = action.type === 'saveIdentity' ? action.identity.id : action.id;
    const index = identities.findIndex(({ details }) => details.id === id);
    if (id && index < 0) throw new VaultFailure('invalid');
    if (action.type === 'deleteIdentity') {
      if (!await dialogs.confirmDelete('identity', identities[index].details.name)) return false;
      identities.splice(index, 1);
      return true;
    }

    const { name, username, credential } = action.identity;
    const base = { id: id ?? randomUUID(), name: name.trim(), username: username.trim() };
    let identity: Identity;
    switch (credential.type) {
      case 'keep': {
        const previous = identities[index];
        identity = { ...previous, details: { ...previous.details, ...base } };
        break;
      }
      case 'password':
        identity = { details: { ...base, method: 'password' }, credential: { type: 'password', password: credential.password } };
        break;
      case 'generate':
        identity = await prepareKey({ ...credential, base }).catch(() => {
          throw new VaultFailure('key');
        });
        break;
      case 'import': {
        const path = await dialogs.openFile('key');
        if (!path) return false;
        try {
          identity = await prepareKey({ type: 'import', base, privateKey: await readLocalFile(path, maxKeySize),
            passphrase: credential.passphrase });
        } catch {
          throw new VaultFailure('key');
        }
        break;
      }
    }
    if (index < 0) identities.push(identity);
    else identities[index] = identity;
    return true;
  }
}
