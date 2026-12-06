import { createHash } from 'node:crypto';
import { parentPort, workerData } from 'node:worker_threads';
import { utils } from 'ssh2';
import type { IdentityDetails, KeyAlgorithm } from '../shared/vault';
import { maxKeySize } from './vault-identities';
import type { Identity } from './vault-identities';
import type { KeyWork } from './vault-keys';

function keyIdentity(base: Pick<IdentityDetails, 'id' | 'name' | 'username'>,
  privateKey: string, passphrase: string): Identity {
  if (privateKey.length > maxKeySize || !/^-----BEGIN (?:OPENSSH|RSA|EC) PRIVATE KEY-----/.test(privateKey.trimStart())) {
    throw new Error('Invalid private key format');
  }
  const key = utils.parseKey(privateKey, passphrase || undefined);
  if (key instanceof Error || Array.isArray(key) || !key.isPrivateKey()) throw new Error('Invalid private key');
  const publicKey = key.getPublicSSH();
  const fingerprint = createHash('sha256').update(publicKey).digest('base64').replace(/=+$/, '');
  return {
    details: { ...base, method: 'key', publicKey: `${key.type} ${publicKey.toString('base64')}`, fingerprint: `SHA256:${fingerprint}` },
    credential: { type: 'key', privateKey, passphrase },
  };
}

async function generateIdentity(base: Pick<IdentityDetails, 'id' | 'name' | 'username'>,
  algorithm: KeyAlgorithm, passphrase: string): Promise<Identity> {
  const options = {
    format: 'new' as const,
    bits: algorithm === 'rsa' ? 3072 : 256,
    ...(passphrase && { passphrase, cipher: 'aes256-ctr', rounds: 16 }),
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    const privateKey = await new Promise<string>((resolve, reject) => {
      utils.generateKeyPair(algorithm, options, (error, keys) => {
        if (error) reject(error);
        else resolve(keys.private);
      });
    });
    try {
      return keyIdentity(base, privateKey, passphrase);
    } catch (error) {
      // ssh2 1.17 may omit a leading zero byte when serializing an Ed25519 key.
      if (algorithm !== 'ed25519' || attempt === 2) throw error;
    }
  }
  throw new Error('Key generation failed');
}

const work = workerData as KeyWork;
const result = work.type === 'generate'
  ? generateIdentity(work.base, work.algorithm, work.passphrase)
  : Promise.resolve().then(() => keyIdentity(work.base, work.privateKey, work.passphrase));
void result.then((identity) => parentPort?.postMessage(identity), () => parentPort?.postMessage(null));
