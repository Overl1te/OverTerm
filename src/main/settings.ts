import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Settings, SettingsChanged, SettingsSnapshot, Theme } from '../shared/desktop';

const defaultSettings: Settings = { theme: 'system', showHostPanel: true };

export type SettingsAction =
  | { type: 'settings.setTheme'; theme: Theme }
  | { type: 'settings.setHostPanel'; visible: boolean };

export function isTheme(value: unknown): value is Theme {
  return value === 'system' || value === 'light' || value === 'dark';
}

function isSettings(value: unknown): value is Settings {
  return typeof value === 'object' && value !== null && Object.keys(value).length === 2
    && 'theme' in value && isTheme(value.theme)
    && 'showHostPanel' in value && typeof value.showHostPanel === 'boolean';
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
  if (!isSettings(values)) throw new Error('Invalid settings format');
  return { revision: 0, values };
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
      const values: Settings = action.type === 'settings.setTheme'
        ? { ...current.values, theme: action.theme }
        : { ...current.values, showHostPanel: action.visible };

      if (values.theme === current.values.theme && values.showHostPanel === current.values.showHostPanel) {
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
