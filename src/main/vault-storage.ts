import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const format = 1;
const maxPayload = 4 * 1024 * 1024;
export const maxBackup = 6 * 1024 * 1024;

export interface Envelope {
  readonly version: typeof format;
  readonly deviceOnly?: boolean;
  readonly salt: string;
  readonly wrappedKey: string;
  readonly payload: string;
}

function decode(value: unknown, min: number, max = min): Buffer {
  if (typeof value !== 'string' || value.length > Math.ceil(max / 3) * 4) {
    throw new Error('Invalid encoded field');
  }
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length < min || bytes.length > max || bytes.toString('base64') !== value) {
    throw new Error('Invalid encoded field');
  }
  return bytes;
}

export function parseEnvelope(raw: unknown): Envelope {
  if (typeof raw !== 'string' || raw.length > maxBackup) throw new Error('Invalid vault size');
  const envelope = JSON.parse(raw) as Envelope | null;
  if (!envelope || envelope.version !== format) throw new Error('Unsupported vault format');
  if (envelope.deviceOnly !== undefined && envelope.deviceOnly !== true) throw new Error('Invalid vault mode');
  decode(envelope.salt, 16);
  decode(envelope.wrappedKey, 60);
  decode(envelope.payload, 28, maxPayload + 28);
  return { version: format, ...(envelope.deviceOnly && { deviceOnly: true }), salt: envelope.salt, wrappedKey: envelope.wrappedKey, payload: envelope.payload };
}

function seal(data: Buffer, key: Buffer, purpose: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(purpose));
  return Buffer.concat([nonce, cipher.update(data), cipher.final(), cipher.getAuthTag()]).toString('base64');
}

function open(data: string, key: Buffer, purpose: string): Buffer {
  const bytes = Buffer.from(data, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(purpose));
  decipher.setAuthTag(bytes.subarray(-16));
  const pending = decipher.update(bytes.subarray(12, -16));
  try {
    return Buffer.concat([pending, decipher.final()]);
  } finally {
    pending.fill(0);
  }
}

function passwordKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function createEnvelope(password: string, key: Buffer): Promise<Envelope> {
  const salt = randomBytes(16);
  const wrappingKey = await passwordKey(password, salt);
  try {
    return {
      version: format,
      salt: salt.toString('base64'),
      wrappedKey: seal(key, wrappingKey, 'overterm:vault:key:1'),
      payload: sealPayload([], key),
    };
  } finally {
    wrappingKey.fill(0);
  }
}

export async function unlockEnvelope(envelope: Envelope, password: string): Promise<Buffer> {
  const wrappingKey = await passwordKey(password, Buffer.from(envelope.salt, 'base64'));
  try {
    return open(envelope.wrappedKey, wrappingKey, 'overterm:vault:key:1');
  } finally {
    wrappingKey.fill(0);
  }
}

export function sealPayload(value: unknown, key: Buffer): string {
  const bytes = Buffer.from(JSON.stringify(value));
  try {
    if (bytes.length > maxPayload) throw new Error('Vault size limit');
    return seal(bytes, key, 'overterm:vault:payload:1');
  } finally {
    bytes.fill(0);
  }
}

export function openPayload(envelope: Envelope, key: Buffer): unknown {
  const bytes = open(envelope.payload, key, 'overterm:vault:payload:1');
  try {
    return JSON.parse(bytes.toString('utf8'));
  } finally {
    bytes.fill(0);
  }
}

function migrate(db: DatabaseSync): void {
  const version = db.prepare('PRAGMA user_version').get()?.user_version;
  if (version === 1) return;
  if (version !== 0 || db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()) {
    throw new Error('Unsupported vault database');
  }
  db.exec(`
    BEGIN IMMEDIATE;
    CREATE TABLE vault (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      envelope TEXT NOT NULL,
      device_key BLOB
    ) STRICT;
    PRAGMA user_version = 1;
    COMMIT;
  `);
}

export interface StoredVault {
  envelope: Envelope;
  deviceKey: Uint8Array | null;
}

export class VaultStorage {
  constructor(private readonly filename: string) {}

  read(): StoredVault | undefined {
    if (!existsSync(this.filename)) return undefined;
    return this.withDatabase((db) => {
      const row = db.prepare('SELECT envelope, device_key FROM vault WHERE id = 1').get();
      if (!row) return undefined;
      if (row.device_key !== null && !(row.device_key instanceof Uint8Array)) {
        throw new Error('Invalid device key');
      }
      return { envelope: parseEnvelope(row.envelope), deviceKey: row.device_key };
    });
  }

  initialize(envelope: Envelope, deviceKey: Uint8Array | null = null): void {
    this.withDatabase((db) => {
      db.prepare('INSERT INTO vault (id, envelope, device_key) VALUES (1, ?, ?)').run(JSON.stringify(envelope), deviceKey);
    });
  }

  setEnvelope(envelope: Envelope): void {
    this.withDatabase((db) => {
      if (db.prepare('UPDATE vault SET envelope = ? WHERE id = 1').run(JSON.stringify(envelope)).changes !== 1) {
        throw new Error('Missing vault');
      }
    });
  }

  setDeviceKey(key: Uint8Array | null): void {
    this.withDatabase((db) => {
      if (db.prepare('UPDATE vault SET device_key = ? WHERE id = 1').run(key).changes !== 1) {
        throw new Error('Missing vault');
      }
    });
  }

  private withDatabase<T>(operation: (db: DatabaseSync) => T): T {
    mkdirSync(dirname(this.filename), { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(this.filename, { allowExtension: false });
    try {
      db.exec('PRAGMA trusted_schema = OFF; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON;');
      migrate(db);
      return operation(db);
    } finally {
      db.close();
    }
  }
}
