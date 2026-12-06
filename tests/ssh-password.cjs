const assert = require('node:assert/strict');
const { generateKeyPairSync } = require('node:crypto');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { Server } = require('ssh2');
const { VaultStorage } = require('../dist/main/vault-storage');
const { VaultService } = require('../dist/main/vault');
const handlers = new Map();
const original = Module._load;
Module._load = function (name, ...args) {
  if (name === 'electron') return { ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) }, dialog: { showMessageBox: async () => ({ response: 1 }) } };
  return original.call(this, name, ...args);
};
const { registerTerminal } = require('../dist/main/terminal');
Module._load = original;
const dir = mkdtempSync(path.join(tmpdir(), 'overterm-ssh-test-'));
const device = { available: () => true, protect: async (key) => Buffer.from(key), unprotect: async (key) => Buffer.from(key) };
const dialogs = { openFile: async () => undefined, saveBackup: async () => undefined, confirmDelete: async () => true };
const privateKey = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'pkcs1', format: 'pem' } }).privateKey;
const server = new Server({ hostKeys: [privateKey] });
let receivedPassword;
server.on('connection', (client) => {
  client.on('authentication', (ctx) => {
    if (ctx.method === 'password') {
      receivedPassword = ctx.password;
      if (ctx.username === 'test-user' && ctx.password === 'saved-test-password') return ctx.accept();
    }
    ctx.reject(['password']);
  });
  client.on('ready', () => client.on('session', (accept) => {
    const session = accept();
    session.on('pty', (acceptPty) => acceptPty());
    session.on('shell', (acceptShell) => { acceptShell().write('ready\r\n'); });
  }));
});
const events = [];
let onEvent;
const contents = { getURL: () => 'overterm://workspace/', isDestroyed: () => false, send: (_channel, event) => { events.push(event); onEvent?.(event); } };
contents.mainFrame = { url: 'overterm://workspace/' };
const win = { webContents: contents, isDestroyed: () => false, on: () => {} };
const invoke = (channel, ...args) => handlers.get(channel)({ sender: contents, senderFrame: contents.mainFrame }, ...args);
(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  let vault = new VaultService(new VaultStorage(path.join(dir, 'vault.sqlite')), device);
  assert.equal((await vault.dispatch({ type: 'createDevice' }, dialogs)).status, 'ok');
  const saved = await vault.dispatch({ type: 'saveHostCredential', host: { name: 'Test', address: '127.0.0.1', port, username: 'test-user', tags: [], description: '', favorite: false }, identity: { name: 'Test', username: 'test-user', credential: { type: 'password', password: 'saved-test-password' } } }, dialogs);
  assert.equal(saved.status, 'ok');
  const hostId = saved.snapshot.catalog.hosts[0].id;
  vault.lock();
  vault = new VaultService(new VaultStorage(path.join(dir, 'vault.sqlite')), device);
  assert.equal((await vault.dispatch({ type: 'unlockDevice' }, dialogs)).status, 'ok');
  registerTerminal(vault, () => win, 'overterm://workspace/', path.join(dir, 'known-hosts.json'));
  const finished = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('SSH test timed out')), 10000);
    onEvent = (event) => {
      if (event.type === 'state' && event.state === 'error') { clearTimeout(timeout); reject(new Error(event.message)); }
      if (event.type === 'data' && event.data.includes('ready')) { clearTimeout(timeout); resolve(); }
    };
  });
  await invoke('terminal:connect', hostId);
  await finished;
  assert.equal(receivedPassword, 'saved-test-password');
  assert(events.some((event) => event.type === 'state' && event.state === 'connected'));
  await invoke('terminal:close');
  const updated = await vault.dispatch({ type: 'saveHostCredential', host: saved.snapshot.catalog.hosts[0], identity: { name: 'Test', username: 'test-user', credential: { type: 'password', password: 'wrong-password' } } }, dialogs);
  assert.equal(updated.status, 'ok');
  const rejected = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('SSH rejection test timed out')), 10000);
    onEvent = (event) => {
      if (event.type === 'state' && event.state === 'error') { clearTimeout(timeout); resolve(event.message); }
    };
  });
  await invoke('terminal:connect', hostId);
  assert.match(await rejected, /Сервер отклонил вход/);
  assert.equal(receivedPassword, 'wrong-password');
  await invoke('terminal:close');
  vault.lock();
  console.log('Saved password SSH integration passed');
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });
