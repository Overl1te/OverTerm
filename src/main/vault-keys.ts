import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { IdentityDetails, KeyAlgorithm } from '../shared/vault';
import type { Identity } from './vault-identities';

export type KeyWork = {
  base: Pick<IdentityDetails, 'id' | 'name' | 'username'>;
  passphrase: string;
} & ({ type: 'generate'; algorithm: KeyAlgorithm } | { type: 'import'; privateKey: string });

export function prepareKey(work: KeyWork): Promise<Identity> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(join(__dirname, 'vault-key-worker.js'), { workerData: work });
    const timer = setTimeout(() => {
      reject(new Error('Key operation timed out'));
      void worker.terminate();
    }, 15_000);
    worker.once('message', (value: Identity | null) => {
      clearTimeout(timer);
      if (value) resolve(value);
      else reject(new Error('Key operation rejected'));
      void worker.terminate();
    });
    worker.once('error', reject);
    worker.once('exit', () => {
      clearTimeout(timer);
      reject(new Error('Key operation ended'));
    });
  });
}
