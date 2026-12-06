import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Settings, SettingsChanged, SettingsSnapshot, Theme, TerminalColor, CursorStyle } from '../shared/desktop';

const defaultSettings: Settings = { theme: 'system', showHostPanel: true, terminalColor: 'green', cursorStyle: 'block' };

export type SettingsAction =
  | { type: 'settings.setTheme'; theme: Theme }
  | { type: 'settings.setHostPanel'; visible: boolean }
  | { type: 'settings.setTerminalColor'; color: TerminalColor }
  | { type: 'settings.setCursorStyle'; style: CursorStyle };

export function isTheme(value: unknown): value is Theme {
  return value === 'system' || value === 'light' || value === 'dark';
}

export function isTerminalColor(value: unknown): value is TerminalColor {
  return value === 'green' || value === 'white' || value === 'blue' || value === 'amber';
}
export function isCursorStyle(value: unknown): value is CursorStyle {
  return value === 'block' || value === 'bar' || value === 'underline';
}
function normalizeSettings(value: unknown): Settings {
  if (typeof value !== 'object' || value === null || !('theme' in value) || !isTheme(value.theme)
    || !('showHostPanel' in value) || typeof value.showHostPanel !== 'boolean'
    || ('terminalColor' in value && !isTerminalColor(value.terminalColor))
    || ('cursorStyle' in value && !isCursorStyle(value.cursorStyle))
    || Object.keys(value).some((key) => !['theme', 'showHostPanel', 'terminalColor', 'cursorStyle'].includes(key))) throw new Error('Invalid settings format');
  return { theme: value.theme, showHostPanel: value.showHostPanel,
    terminalColor: 'terminalColor' in value && isTerminalColor(value.terminalColor) ? value.terminalColor : 'green',
    cursorStyle: 'cursorStyle' in value && isCursorStyle(value.cursorStyle) ? value.cursorStyle : 'block' };
}

async function loadSettings(filePath: string): Promise<SettingsSnapshot> {
  let raw: string;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return { revision: 0, values: defaultSettings };
    }
    throw error;
  }

  const values: unknown = JSON.parse(raw);
  return { revision: 0, values: normalizeSettings(values) };
}

async function saveSettings(filePath: string, values: Settings): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  const pendingPath = `${filePath}.${randomUUID()}.pending`;
  try {
    await writeFile(pendingPath, `${JSON.stringify(values, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o600,
    });
    await rename(pendingPath, filePath);
  } catch (error) {
    await rm(pendingPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

export class SettingsService {
  readonly events = new EventEmitter<{ changed: [SettingsChanged] }>();
  private queue: Promise<void> = Promise.resolve();
  private snapshot?: SettingsSnapshot;

  constructor(private readonly filePath: string) {}

  read(): Promise<SettingsSnapshot> {
    return this.schedule(() => this.getSnapshot());
  }

  dispatch(action: SettingsAction): Promise<SettingsSnapshot> {
    const actionId = randomUUID();

    return this.schedule(async () => {
      const current = await this.getSnapshot();
      const values: Settings = action.type === 'settings.setTheme' ? { ...current.values, theme: action.theme }
        : action.type === 'settings.setHostPanel' ? { ...current.values, showHostPanel: action.visible }
        : action.type === 'settings.setTerminalColor' ? { ...current.values, terminalColor: action.color }
        : { ...current.values, cursorStyle: action.style };

      if (values.theme === current.values.theme && values.showHostPanel === current.values.showHostPanel && values.terminalColor === current.values.terminalColor && values.cursorStyle === current.values.cursorStyle) {
        return current;
      }

      await saveSettings(this.filePath, values);
      const snapshot: SettingsSnapshot = { revision: current.revision + 1, values };
      this.snapshot = snapshot;
      this.events.emit('changed', { type: 'settings.changed', actionId, snapshot });
      return snapshot;
    });
  }

  private async getSnapshot(): Promise<SettingsSnapshot> {
    this.snapshot ??= await loadSettings(this.filePath);
    return this.snapshot;
  }

  private schedule<Result>(operation: () => Promise<Result>): Promise<Result> {
    const result = this.queue.then(operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }
}
