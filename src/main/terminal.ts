import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Client, type ClientChannel } from 'ssh2';
import { dialog, ipcMain, type BrowserWindow } from 'electron';
import { TerminalChannel, type TerminalEvent } from '../shared/terminal';
import type { VaultService } from './vault';
import { id } from './validation';

export function registerTerminal(vault: VaultService, window: () => BrowserWindow | undefined, url: string, knownPath: string): void {
  let client: Client | undefined;
  let stream: ClientChannel | undefined;
  let generation = 0;
  const emit = (event: TerminalEvent) => {
    const contents = window()?.webContents;
    if (contents && !contents.isDestroyed() && contents.getURL() === url) contents.send(TerminalChannel.Event, event);
  };
  const close = () => { generation++; stream?.close(); stream = undefined; client?.end(); client = undefined; };
  vault.events.on('changed', ({ snapshot }) => {
    if (snapshot.state !== 'unlocked') { close(); emit({ type: 'state', state: 'closed', message: 'Хранилище заблокировано.' }); }
  });
  function register(channel: TerminalChannel, handler: (...args: unknown[]) => void | Promise<void>) {
    ipcMain.handle(channel, async (event, ...args: unknown[]) => {
      if (event.sender !== window()?.webContents || event.senderFrame !== event.sender.mainFrame || event.senderFrame?.url !== url) throw new Error('IPC rejected');
      await handler(...args);
    });
  }
  register(TerminalChannel.Connect, (hostId) => {
    if (!id(hostId)) throw new Error('Invalid host');
    close();
    const current = generation;
    let connection: ReturnType<VaultService['connectionForHost']>;
    try { connection = vault.connectionForHost(hostId); } catch {
      emit({ type: 'state', state: 'error', message: 'Разблокируйте хранилище и проверьте пользователя и данные входа.' }); return;
    }
    const { target, credential } = connection;
    const endpoint = `${target.address}:${target.port}`;
    const ssh = new Client(); client = ssh;
    let failed = false;
    emit({ type: 'state', state: 'connecting' });
    ssh.on('ready', () => {
      if (current !== generation) return;
      ssh.shell({ term: 'xterm-256color', cols: 80, rows: 24 }, (error, channel) => {
        if (current !== generation) { channel?.close(); return; }
        if (error) { failed = true; emit({ type: 'state', state: 'error', message: 'Не удалось открыть терминал.' }); ssh.end(); return; }
        stream = channel;
        channel.setEncoding('utf8');
        channel.on('data', (data: string) => emit({ type: 'data', data }));
        channel.stderr.setEncoding('utf8');
        channel.stderr.on('data', (data: string) => emit({ type: 'data', data }));
        channel.on('close', () => { if (current === generation) { stream = undefined; ssh.end(); } });
        emit({ type: 'state', state: 'connected' });
      });
    });
    ssh.on('error', (error: Error & { level?: string }) => {
      failed = true;
      if (current === generation) emit({ type: 'state', state: 'error', message: error.level === 'client-authentication'
        ? 'Сервер отклонил вход. Проверьте имя пользователя, пароль и разрешённые сервером способы входа.'
        : 'Ошибка SSH: проверьте адрес, доступность сервера и ключ сервера.' });
    });
    ssh.on('close', () => { if (current === generation) { client = undefined; stream = undefined; if (!failed) emit({ type: 'state', state: 'closed' }); } });
    ssh.connect({ host: target.address, port: target.port, username: target.username!, readyTimeout: 20000,
      ...(credential.type === 'password' ? { password: credential.password } : { privateKey: credential.privateKey, passphrase: credential.passphrase }),
      hostVerifier: (key: Buffer, callback: (accepted: boolean) => void) => {
        const fingerprint = `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;
        let known: Record<string, string>;
        try {
          try { known = JSON.parse(readFileSync(knownPath, 'utf8')) as Record<string, string>; }
          catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') known = {}; else throw error; }
          if (!known || typeof known !== 'object' || Array.isArray(known) || Object.values(known).some((value) => typeof value !== 'string')) throw new Error('Invalid known hosts');
        } catch { callback(false); return; }
        if (known[endpoint] === fingerprint) { callback(true); return; }
        const parent = window();
        if (!parent || parent.isDestroyed()) { callback(false); return; }
        const previous = known[endpoint];
        void dialog.showMessageBox(parent, { type: 'warning', title: previous ? 'Ключ сервера изменился' : 'Неизвестный ключ сервера',
          message: previous ? 'Внимание: ключ сервера изменился.' : 'Проверьте отпечаток ключа сервера.',
          detail: `${endpoint}\n${fingerprint}${previous ? `\nРанее: ${previous}` : ''}\nСверьте отпечаток по независимому доверенному каналу.`,
          buttons: ['Отклонить', previous ? 'Принять новый ключ' : 'Доверять и подключиться'], defaultId: 0, cancelId: 0, noLink: true,
        }).then(({ response }) => {
          if (response !== 1 || current !== generation) { callback(false); return; }
          try { known[endpoint] = fingerprint; writeFileSync(knownPath, JSON.stringify(known), { mode: 0o600 }); callback(true); }
          catch { callback(false); }
        }).catch(() => callback(false));
      },
    });
  });
  register(TerminalChannel.Input, (data) => { if (typeof data !== 'string' || data.length > 65536) throw new Error('Invalid input'); stream?.write(data); });
  register(TerminalChannel.Resize, (cols, rows) => {
    if (!Number.isInteger(cols) || !Number.isInteger(rows) || (cols as number) < 1 || (cols as number) > 1000 || (rows as number) < 1 || (rows as number) > 1000) throw new Error('Invalid size');
    stream?.setWindow(rows as number, cols as number, 0, 0);
  });
  register(TerminalChannel.Close, () => close());
  window()?.on('closed', close);
}
