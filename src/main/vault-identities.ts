import type { IdentityDetails, IdentityInput, KeyAlgorithm, VaultAction } from '../shared/vault';
import { id, label, object, text } from './validation';
import { isCatalogAction } from './hosts';

export const maxKeySize = 64 * 1024;

export type Credential =
  | { type: 'password'; password: string }
  | { type: 'key'; privateKey: string; passphrase: string };

export interface Identity {
  details: IdentityDetails;
  credential: Credential;
}

function isAlgorithm(value: unknown): value is KeyAlgorithm {
  return value === 'ed25519' || value === 'ecdsa' || value === 'rsa';
}

function validIdentityInput(value: unknown): value is IdentityInput {
  if (!object(value) || !label(value.name) || !label(value.username)
    || (value.id !== undefined && !id(value.id)) || !object(value.credential)) return false;

  const credential = value.credential;
  switch (credential.type) {
    case 'keep': return id(value.id);
    case 'password': return text(credential.password, 4096);
    case 'import': return text(credential.passphrase, 1024, 0);
    case 'generate': return isAlgorithm(credential.algorithm) && text(credential.passphrase, 1024, 0);
    default: return false;
  }
}

export function isVaultAction(value: unknown): value is VaultAction {
  if (!object(value)) return false;
  switch (value.type) {
    case 'create': return text(value.password, 1024, 12) && [...value.password].length >= 12;
    case 'unlock':
    case 'restore': return text(value.password, 1024);
    case 'lock':
    case 'createDevice':
    case 'unlockDevice':
    case 'exportBackup': return true;
    case 'setDevice': return typeof value.enabled === 'boolean';
    case 'saveHostCredential': return isCatalogAction({ type: 'hosts.save', host: value.host }) && validIdentityInput(value.identity) && value.identity.id === undefined && value.identity.credential.type !== 'keep';
    case 'saveIdentity': return validIdentityInput(value.identity);
    case 'deleteIdentity': return id(value.id);
    default: return isCatalogAction(value);
  }
}

export function readIdentities(value: unknown): Identity[] {
  if (!Array.isArray(value)) throw new Error('Invalid vault contents');
  const ids = new Set<string>();
  for (const row of value) {
    if (!object(row) || !object(row.details) || !object(row.credential)) throw new Error('Invalid identity');
    const { details, credential } = row;
    if (!id(details.id) || ids.has(details.id) || !label(details.name) || !label(details.username)
      || details.method !== credential.type) throw new Error('Invalid identity metadata');
    ids.add(details.id);
    if (details.method === 'password' && text(credential.password, 4096)) continue;
    if (details.method === 'key' && text(credential.privateKey, maxKeySize) && text(credential.passphrase, 1024, 0)
      && text(details.fingerprint, 64) && text(details.publicKey, maxKeySize)) continue;
    throw new Error('Invalid identity credential');
  }
  return value as Identity[];
}
