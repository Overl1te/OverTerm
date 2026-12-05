import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import { SettingsChannel } from '../shared/desktop';
import type { DesktopBridge, SettingsChanged } from '../shared/desktop';

const bridge: DesktopBridge = {
  readSettings: () => ipcRenderer.invoke(SettingsChannel.Read),
  setTheme: (theme) => ipcRenderer.invoke(SettingsChannel.SetTheme, theme),
  setHostPanel: (visible) => ipcRenderer.invoke(SettingsChannel.SetHostPanel, visible),
  onSettingsChanged(listener) {
    if (typeof listener !== 'function') throw new TypeError('Expected a settings listener');

    const forward = (_event: IpcRendererEvent, change: SettingsChanged) => listener(change);
    ipcRenderer.on(SettingsChannel.Changed, forward);
    return () => {
      ipcRenderer.removeListener(SettingsChannel.Changed, forward);
    };
  },
};

contextBridge.exposeInMainWorld('overterm', Object.freeze(bridge));
