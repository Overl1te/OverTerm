import type { TerminalEvent } from './terminal';
import type { VaultAction, VaultChanged, VaultResult } from './vault';
import type { QuickConnectInput, QuickConnectResult } from './hosts';

// The desktop compiler inlines these literals so the sandboxed preload
// needs no runtime import other than Electron.
export const enum SettingsChannel {
  Read = 'settings:read',
  SetTheme = 'settings:set-theme',
  SetHostPanel = 'settings:set-host-panel',
  SetTerminalColor = 'settings:set-terminal-color',
  SetCursorStyle = 'settings:set-cursor-style',
  Changed = 'settings:changed',
}

export type TerminalColor = 'green' | 'white' | 'blue' | 'amber';
export type CursorStyle = 'block' | 'bar' | 'underline';

export type Theme = 'system' | 'light' | 'dark';

export interface Settings {
  readonly theme: Theme;
  readonly showHostPanel: boolean;
  readonly terminalColor: TerminalColor;
  readonly cursorStyle: CursorStyle;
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
  connectTerminal(hostId: string): Promise<void>;
  terminalInput(data: string): Promise<void>;
  resizeTerminal(cols: number, rows: number): Promise<void>;
  closeTerminal(): Promise<void>;
  onTerminalEvent(listener: (event: TerminalEvent) => void): () => void;
  readSettings(): Promise<SettingsSnapshot>;
  setTheme(theme: Theme): Promise<SettingsSnapshot>;
  setHostPanel(visible: boolean): Promise<SettingsSnapshot>;
  setTerminalColor(color: TerminalColor): Promise<SettingsSnapshot>;
  setCursorStyle(style: CursorStyle): Promise<SettingsSnapshot>;
  onSettingsChanged(listener: (change: SettingsChanged) => void): () => void;
  readVault(): Promise<VaultResult>;
  readHostPassword(hostId: string): Promise<string>;
  dispatchVault(action: VaultAction): Promise<VaultResult>;
  prepareQuickConnect(input: QuickConnectInput): Promise<QuickConnectResult>;
  onVaultChanged(listener: (change: VaultChanged) => void): () => void;
}
