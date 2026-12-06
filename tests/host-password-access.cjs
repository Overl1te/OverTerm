const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const handlers = new Map();
const electron = {
  ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
  powerMonitor: new EventEmitter(), dialog: {},
  safeStorage: { isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (value) => Buffer.from(value), decryptStringAsync: async (value) => ({ result: value.toString() }) },
};
const original = Module._load;
Module._load = function (name, ...args) { return name === 'electron' ? electron : original.call(this, name, ...args); };
const { registerVaultHandlers } = require('../dist/main/vault-ipc');
Module._load = original;
const dir = mkdtempSync(path.join(tmpdir(), 'overterm-password-view-'));
const contents = { getURL: () => 'overterm://workspace/', isDestroyed: () => false, send: () => {} };
contents.mainFrame = { url: 'overterm://workspace/' };
const window = { webContents: contents };
const event = { sender: contents, senderFrame: contents.mainFrame };
const dialogs = { openFile: async () => undefined, saveBackup: async () => undefined, confirmDelete: async () => true };
(async () => {
  const vault = await registerVaultHandlers(path.join(dir, 'vault.sqlite'), () => window, 'overterm://workspace/');
  assert.equal((await vault.dispatch({ type: 'createDevice' }, dialogs)).status, 'ok');
  const result = await vault.dispatch({ type: 'saveHostCredential', host: { name: 'Host', address: 'example.test', username: 'user', tags: [], description: '', favorite: false }, identity: { name: 'Host', username: 'user', credential: { type: 'password', password: 'test-password' } } }, dialogs);
  assert.equal(result.status, 'ok');
  const hostId = result.snapshot.catalog.hosts[0].id;
  const read = handlers.get('vault:host-password');
  assert.equal(read(event, hostId), 'test-password');
  assert.throws(() => read({ sender: {}, senderFrame: contents.mainFrame }, hostId));
  assert.throws(() => read(event, 'invalid'));
  vault.lock();
  assert.throws(() => read(event, hostId));
  console.log('Host password access checks passed');
})().finally(() => rmSync(dir, { recursive: true, force: true })).catch((error) => { console.error(error); process.exitCode = 1; });
