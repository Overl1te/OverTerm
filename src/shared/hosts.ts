export interface ConnectionDefaults {
  port?: number;
  username?: string;
  // Undefined inherits from the parent. Null explicitly clears the inherited identity.
  identityId?: string | null;
}

export interface GroupInput extends ConnectionDefaults {
  id?: string;
  name: string;
  parentId?: string;
}

export interface HostInput extends ConnectionDefaults {
  id?: string;
  name: string;
  address: string;
  groupId?: string;
  tags: string[];
  description: string;
  favorite: boolean;
}

export type Group = GroupInput & { id: string };
export type Host = HostInput & { id: string };

export interface Catalog {
  hosts: Host[];
  groups: Group[];
}

export interface ConnectionTarget {
  address: string;
  port: number;
  username?: string;
  identityId?: string;
}

export interface CatalogSnapshot {
  hosts: (Host & { connection: ConnectionTarget })[];
  groups: Group[];
}

export interface QuickConnectInput {
  address: string;
  port?: number;
  username?: string;
  identityId?: string;
}

export type CatalogAction =
  | { type: 'hosts.save'; host: HostInput }
  | { type: 'hosts.delete'; id: string }
  | { type: 'groups.save'; group: GroupInput }
  | { type: 'groups.delete'; id: string };

export type QuickConnectResult =
  | { status: 'ok'; connection: ConnectionTarget }
  | { status: 'error'; code: 'invalid' | 'locked' | 'storage' };
