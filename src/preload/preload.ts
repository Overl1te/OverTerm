import { TerminalChannel } from '../shared/terminal';
import type { TerminalEvent } from '../shared/terminal';
import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import { SettingsChannel } from '../shared/desktop';
import type { DesktopBridge, SettingsChanged } from '../shared/desktop';
import { VaultChannel } from '../shared/vault';
import type { VaultChanged } from '../shared/vault';

const bridge: DesktopBridge = {
  connectTerminal: (id) => ipcRenderer.invoke(TerminalChannel.Connect, id),
  terminalInput: (data) => ipcRenderer.invoke(TerminalChannel.Input, data),
  resizeTerminal: (cols, rows) => ipcRenderer.invoke(TerminalChannel.Resize, cols, rows),
  closeTerminal: () => ipcRenderer.invoke(TerminalChannel.Close),
  onTerminalEvent(listener) {
    if (typeof listener !== 'function') throw new TypeError('Expected listener');
    const forward = (_event: IpcRendererEvent, event: TerminalEvent) => listener(event);
    ipcRenderer.on(TerminalChannel.Event, forward);
    return () => ipcRenderer.removeListener(TerminalChannel.Event, forward);
  },
  readSettings: () => ipcRenderer.invoke(SettingsChannel.Read),
  setTheme: (theme) => ipcRenderer.invoke(SettingsChannel.SetTheme, theme),
  setTerminalColor: (color) => ipcRenderer.invoke(SettingsChannel.SetTerminalColor, color),
  setCursorStyle: (style) => ipcRenderer.invoke(SettingsChannel.SetCursorStyle, style),
  setHostPanel: (visible) => ipcRenderer.invoke(SettingsChannel.SetHostPanel, visible),
  onSettingsChanged(listener) {
    if (typeof listener !== 'function') throw new TypeError('Expected a settings listener');

    const forward = (_event: IpcRendererEvent, change: SettingsChanged) => listener(change);
    ipcRenderer.on(SettingsChannel.Changed, forward);
    return () => {
      ipcRenderer.removeListener(SettingsChannel.Changed, forward);
    };
  },
  readVault: () => ipcRenderer.invoke(VaultChannel.Read),
  readHostPassword: (hostId) => ipcRenderer.invoke(VaultChannel.HostPassword, hostId),
  dispatchVault: (action) => ipcRenderer.invoke(VaultChannel.Dispatch, action),
  prepareQuickConnect: (input) => ipcRenderer.invoke(VaultChannel.QuickConnect, input),
  onVaultChanged(listener) {
    if (typeof listener !== 'function') throw new TypeError('Expected a vault listener');
    const forward = (_event: IpcRendererEvent, change: VaultChanged) => listener(change);
    ipcRenderer.on(VaultChannel.Changed, forward);
    return () => { ipcRenderer.removeListener(VaultChannel.Changed, forward); };
  },
};

contextBridge.exposeInMainWorld('overterm', Object.freeze(bridge));
