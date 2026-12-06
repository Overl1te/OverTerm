import { dialog, ipcMain, powerMonitor, safeStorage } from 'electron';
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import type { QuickConnectResult } from '../shared/hosts';
import { VaultChannel } from '../shared/vault';
import type { VaultResult } from '../shared/vault';
import { isQuickConnectInput } from './hosts';
import { id } from './validation';
import { isVaultAction } from './vault-identities';
import { VaultService } from './vault';
import type { DeviceKeychain, VaultDialogs } from './vault';
import { VaultStorage } from './vault-storage';

export async function getDeviceKeychain(): Promise<DeviceKeychain> {
  const linux = process.platform === 'linux';
  let supported = false;
  try {
    // The async Linux provider does not expose whether it selected its fallback.
    // Use the backend-aware API on Electron 45 for Linux and fail closed.
    supported = linux
      ? safeStorage.isEncryptionAvailable() && /^(gnome_libsecret|kwallet[56]?)$/.test(safeStorage.getSelectedStorageBackend())
      : await safeStorage.isAsyncEncryptionAvailable();
  } catch {
    // Master-password access is independent of the OS provider.
  }

  return {
    available: () => supported,
    async protect(key) {
      if (!supported) throw new Error('Unavailable device storage');
      const encoded = key.toString('base64');
      return linux ? safeStorage.encryptString(encoded) : safeStorage.encryptStringAsync(encoded);
    },
    async unprotect(wrapped) {
      if (!supported) throw new Error('Unavailable device storage');
      const bytes = Buffer.from(wrapped);
      const decoded = linux ? safeStorage.decryptString(bytes) : (await safeStorage.decryptStringAsync(bytes)).result;
      if (!/^[A-Za-z0-9+/]{43}=$/.test(decoded)) throw new Error('Invalid device key');
      return Buffer.from(decoded, 'base64');
    },
  };
}

function vaultDialogs(window: BrowserWindow): VaultDialogs {
  const backupFilter = [{ name: 'OverTerm Vault', extensions: ['overterm-vault'] }];
  return {
    async openFile(kind) {
      const backup = kind === 'backup';
      const result = await dialog.showOpenDialog(window, {
        title: backup ? 'Открыть копию хранилища' : 'Выбрать закрытый SSH-ключ',
        properties: ['openFile', 'dontAddToRecent'],
        filters: backup ? backupFilter : undefined,
      });
      return result.canceled ? undefined : result.filePaths[0];
    },
    async saveBackup() {
      const result = await dialog.showSaveDialog(window, {
        title: 'Сохранить зашифрованную копию',
        defaultPath: 'backup.overterm-vault',
        filters: backupFilter,
        properties: ['dontAddToRecent'],
      });
      return result.canceled ? undefined : result.filePath;
    },
    async confirmDelete(kind, name) {
      const result = await dialog.showMessageBox(window, {
        type: 'warning',
        message: { identity: 'Удалить учётную запись?', host: 'Удалить хост?', group: 'Удалить группу?' }[kind],
        detail: name,
        buttons: ['Отмена', 'Удалить'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      return result.response === 1;
    },
  };
}

export async function registerVaultHandlers(filename: string, getWindow: () => BrowserWindow | undefined,
  rendererUrl: string): Promise<VaultService> {
  const vault = new VaultService(new VaultStorage(filename), await getDeviceKeychain());

  function trustedWindow(event: IpcMainInvokeEvent): BrowserWindow | undefined {
    const window = getWindow();
    if (window && event.sender === window.webContents && event.senderFrame === event.sender.mainFrame
      && event.senderFrame?.url === rendererUrl) return window;
  }

  ipcMain.handle(VaultChannel.Read, (event, ...args): VaultResult => {
    return trustedWindow(event) && args.length === 0 ? vault.read() : { status: 'error', code: 'invalid' };
  });
  ipcMain.handle(VaultChannel.Dispatch, (event, ...args): VaultResult | Promise<VaultResult> => {
    const window = trustedWindow(event);
    const [action] = args as unknown[];
    if (!window || args.length !== 1 || !isVaultAction(action)) {
      return { status: 'error', code: 'invalid' };
    }
    return vault.dispatch(action, vaultDialogs(window));
  });
  ipcMain.handle(VaultChannel.HostPassword, (event, ...args: unknown[]): string => {
    if (!trustedWindow(event) || args.length !== 1 || !id(args[0])) throw new Error('Invalid request');
    try {
      const { credential } = vault.connectionForHost(args[0]);
      if (credential.type !== 'password') throw new Error('No password');
      return credential.password;
    } catch {
      throw new Error('Password unavailable');
    }
  });
  ipcMain.handle(VaultChannel.QuickConnect, (event, ...args: unknown[]): QuickConnectResult => {
    const [input] = args;
    return trustedWindow(event) && args.length === 1 && isQuickConnectInput(input)
      ? vault.prepareConnection(input) : { status: 'error', code: 'invalid' };
  });

  vault.events.on('changed', (change) => {
    const contents = getWindow()?.webContents;
    if (contents && !contents.isDestroyed() && contents.getURL() === rendererUrl) contents.send(VaultChannel.Changed, change);
  });
  powerMonitor.on('suspend', () => vault.lock());
  powerMonitor.on('lock-screen', () => vault.lock());
  return vault;
}
