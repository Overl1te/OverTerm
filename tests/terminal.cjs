const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { mkdtempSync, rmSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const handlers = new Map();
let answer = 1;
class FakeClient extends EventEmitter {
  connect(options) { this.options = options; FakeClient.last = this; }
  shell(_options, callback) { this.channel = new EventEmitter(); this.channel.stderr = new EventEmitter(); this.channel.setEncoding = this.channel.stderr.setEncoding = () => {}; this.channel.write = (s) => { this.written = s; }; this.channel.setWindow = (...v) => { this.size = v; }; this.channel.close = () => {}; callback(null, this.channel); }
  end() { this.ended = true; }
}
const original = Module._load;
Module._load = function (name, ...args) {
  if (name === 'electron') return { ipcMain: { handle: (name, fn) => handlers.set(name, fn) }, dialog: { showMessageBox: async () => ({ response: answer }) } };
  if (name === 'ssh2') return { Client: FakeClient };
  return original.call(this, name, ...args);
};
const { registerTerminal } = require('../dist/main/terminal');
Module._load = original;
const dir = mkdtempSync(path.join(tmpdir(), 'overterm-terminal-'));
const known = path.join(dir, 'known-hosts.json');
const contents = { getURL: () => 'overterm://workspace/', isDestroyed: () => false, send: (_channel, event) => events.push(event) };
contents.mainFrame = { url: 'overterm://workspace/' };
const win = { webContents: contents, isDestroyed: () => false, on: () => {} };
const events = [];
const vault = { events: new EventEmitter(), connectionForHost: () => ({ target: { address: 'example.test', port: 22, username: 'user' }, credential: { type: 'password', password: 'secret' } }) };
registerTerminal(vault, () => win, 'overterm://workspace/', known);
const invoke = (channel, ...args) => handlers.get(channel)({ sender: contents, senderFrame: contents.mainFrame }, ...args);
const verify = (client, key) => new Promise((resolve) => client.options.hostVerifier(Buffer.from(key), resolve));
(async () => {
  await invoke('terminal:connect', 'c5f86a07-955a-45cf-88b7-d81bab57c3de');
  const first = FakeClient.last;
  assert.equal(await verify(first, 'first'), true);
  assert.match(readFileSync(known, 'utf8'), /SHA256:/);
  first.emit('ready');
  await invoke('terminal:input', 'hello');
  await invoke('terminal:resize', 100, 30);
  assert.equal(first.written, 'hello'); assert.deepEqual(first.size, [30, 100, 0, 0]);
  first.channel.emit('data', 'output'); assert(events.some((e) => e.type === 'data' && e.data === 'output'));
  await invoke('terminal:connect', 'c5f86a07-955a-45cf-88b7-d81bab57c3de');
  answer = 0;
  assert.equal(await verify(FakeClient.last, 'changed'), false);
  assert.equal(await verify(FakeClient.last, 'first'), true);
  vault.events.emit('changed', { snapshot: { state: 'locked' } });
  assert.equal(FakeClient.last.ended, true);
  await assert.rejects(invoke('terminal:resize', 0, 1));
  await assert.rejects(handlers.get('terminal:input')({ sender: {}, senderFrame: contents.mainFrame }, 'x'));
  console.log('Terminal service checks passed');
})().finally(() => rmSync(dir, { recursive: true, force: true })).catch((error) => { console.error(error); process.exitCode = 1; });
