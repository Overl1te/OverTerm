// The desktop compiler inlines these literals so the sandboxed preload
// needs no runtime import other than Electron.
export const enum SettingsChannel {
  Read = 'settings:read',
  SetTheme = 'settings:set-theme',
  SetHostPanel = 'settings:set-host-panel',
  Changed = 'settings:changed',
}

export type Theme = 'system' | 'light' | 'dark';

export interface Settings {
  readonly theme: Theme;
  readonly showHostPanel: boolean;
}

export interface SettingsSnapshot {
  readonly revision: number;
  readonly values: Settings;
}

export interface SettingsChanged {
  readonly type: 'settings.changed';
  readonly actionId: string;
  readonly snapshot: SettingsSnapshot;
}

export interface DesktopBridge {
  readSettings(): Promise<SettingsSnapshot>;
  setTheme(theme: Theme): Promise<SettingsSnapshot>;
  setHostPanel(visible: boolean): Promise<SettingsSnapshot>;
  onSettingsChanged(listener: (change: SettingsChanged) => void): () => void;
}
