import type { CatalogAction, CatalogSnapshot, HostInput } from './hosts';

export const enum VaultChannel {
  Read = 'vault:read',
  Dispatch = 'vault:dispatch',
  Changed = 'vault:changed',
  QuickConnect = 'vault:quick-connect',
  HostPassword = 'vault:host-password',
}

export type KeyAlgorithm = 'ed25519' | 'ecdsa' | 'rsa';

export interface IdentityDetails {
  readonly id: string;
  readonly name: string;
  readonly username: string;
  readonly method: 'password' | 'key';
  readonly publicKey?: string;
  readonly fingerprint?: string;
}

export interface VaultSnapshot {
  readonly revision: number;
  readonly state: 'uninitialized' | 'locked' | 'unlocked';
  readonly deviceAvailable: boolean;
  readonly deviceEnabled: boolean;
  readonly deviceOnly?: boolean;
  readonly identities: readonly IdentityDetails[];
  readonly catalog?: CatalogSnapshot;
}

export type IdentityInput = {
  id?: string;
  name: string;
  username: string;
  credential:
    | { type: 'keep' }
    | { type: 'password'; password: string }
    | { type: 'generate'; algorithm: KeyAlgorithm; passphrase: string }
    | { type: 'import'; passphrase: string };
};

export type VaultAction =
  | { type: 'saveHostCredential'; host: HostInput; identity: IdentityInput }
  | { type: 'createDevice' }
  | { type: 'create'; password: string }
  | { type: 'unlock'; password: string }
  | { type: 'restore'; password: string }
  | { type: 'lock' }
  | { type: 'unlockDevice' }
  | { type: 'exportBackup' }
  | { type: 'setDevice'; enabled: boolean }
  | { type: 'saveIdentity'; identity: IdentityInput }
  | { type: 'deleteIdentity'; id: string }
  | CatalogAction;

export interface VaultChanged {
  readonly actionId: string;
  readonly snapshot: VaultSnapshot;
}

export type VaultFailureCode =
  | 'busy' | 'invalid' | 'locked' | 'authentication' | 'device' | 'key' | 'storage' | 'exists'
  | 'identityInUse' | 'groupNotEmpty' | 'groupCycle';

export type VaultResult =
  | { status: 'ok'; snapshot: VaultSnapshot }
  | { status: 'cancelled' }
  | { status: 'error'; code: VaultFailureCode };
