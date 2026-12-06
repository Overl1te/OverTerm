import { registerTerminal } from './terminal';
import { app, BrowserWindow, dialog, ipcMain, net, protocol, session } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { SettingsChannel } from '../shared/desktop';
import type { SettingsSnapshot } from '../shared/desktop';
import { isTheme, isTerminalColor, isCursorStyle, SettingsService } from './settings';
import { registerVaultHandlers } from './vault-ipc';
import type { VaultService } from './vault';

const rendererRoot = path.join(__dirname, '../renderer');
const rendererUrl = 'overterm://workspace/';
const windowPartition = 'overterm-workspace';

let mainWindow: BrowserWindow | undefined;
let vault: VaultService | undefined;

protocol.registerSchemesAsPrivileged([
  { scheme: 'overterm', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

function serveRenderer(request: Request): Response | Promise<Response> {
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.host !== 'workspace' || url.username || url.password || url.search) {
    return new Response(null, { status: 404 });
  }

  if (url.pathname === '/') {
    return net.fetch(pathToFileURL(path.join(rendererRoot, 'index.html')).href);
  }

  // Only files written into Vite's asset directory belong to the renderer.
  const asset = /^\/assets\/([\w-]+\.(?:js|css))$/.exec(url.pathname)?.[1];
  if (!asset) return new Response(null, { status: 404 });
  return net.fetch(pathToFileURL(path.join(rendererRoot, 'assets', asset)).href);
}

function registerSettingsHandlers(service: SettingsService): void {
  function register(
    channel: SettingsChannel,
    handle: (...args: unknown[]) => Promise<SettingsSnapshot>,
  ): void {
    ipcMain.handle(channel, async (event, ...args: unknown[]) => {
      const frame = event.senderFrame;
      if (
        event.sender !== mainWindow?.webContents
        || !frame
        || frame !== event.sender.mainFrame
        || frame.url !== rendererUrl
      ) {
        throw new Error('IPC request rejected');
      }

      try {
        return await handle(...args);
      } catch {
        throw new Error('Settings request failed');
      }
    });
  }

  register(SettingsChannel.Read, (...args) => {
    if (args.length !== 0) throw new Error('Unexpected arguments');
    return service.read();
  });

  register(SettingsChannel.SetTheme, (...args) => {
    const [theme] = args;
    if (args.length !== 1 || !isTheme(theme)) throw new Error('Invalid theme');
    return service.dispatch({ type: 'settings.setTheme', theme });
  });

  register(SettingsChannel.SetHostPanel, (...args) => {
    const [visible] = args;
    if (args.length !== 1 || typeof visible !== 'boolean') throw new Error('Invalid visibility');
    return service.dispatch({ type: 'settings.setHostPanel', visible });
  });

  register(SettingsChannel.SetTerminalColor, (...args) => {
    if (args.length !== 1 || !isTerminalColor(args[0])) throw new Error('Invalid terminal color');
    return service.dispatch({ type: 'settings.setTerminalColor', color: args[0] });
  });
  register(SettingsChannel.SetCursorStyle, (...args) => {
    if (args.length !== 1 || !isCursorStyle(args[0])) throw new Error('Invalid cursor style');
    return service.dispatch({ type: 'settings.setCursorStyle', style: args[0] });
  });

  service.events.on('changed', (change) => {
    const contents = mainWindow?.webContents;
    if (contents && !contents.isDestroyed() && contents.getURL() === rendererUrl) {
      contents.send(SettingsChannel.Changed, change);
    }
  });
}

function createWindow(): void {
  const window = new BrowserWindow({
    title: 'OverTerm',
    width: 1280,
    height: 800,
    minWidth: 680,
    minHeight: 460,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      partition: windowPartition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow = window;
  window.on('closed', () => { mainWindow = undefined; });
  window.on('closed', () => vault?.lock());
  window.webContents.on('render-process-gone', () => vault?.lock());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.on('will-frame-navigate', (event) => event.preventDefault());
  window.webContents.on('will-attach-webview', (event) => event.preventDefault());

  void window.loadURL(rendererUrl).catch(() => {
    if (!window.isDestroyed()) {
      dialog.showErrorBox('OverTerm', 'Не удалось открыть рабочую область. Соберите приложение командой npm run build.');
      window.close();
    }
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
  });

  void app.whenReady().then(async () => {
    const workspaceSession = session.fromPartition(windowPartition);
    workspaceSession.protocol.handle('overterm', serveRenderer);
    workspaceSession.setPermissionCheckHandler(() => false);
    workspaceSession.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
    workspaceSession.on('will-download', (event) => event.preventDefault());

    registerSettingsHandlers(new SettingsService(path.join(app.getPath('userData'), 'settings.json')));
    vault = await registerVaultHandlers(path.join(app.getPath('userData'), 'vault', 'store.sqlite'), () => mainWindow,
      rendererUrl);
    createWindow();
    registerTerminal(vault, () => mainWindow, rendererUrl, path.join(app.getPath('userData'), 'known-hosts.json'));
    app.on('activate', () => {
      if (!mainWindow) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
