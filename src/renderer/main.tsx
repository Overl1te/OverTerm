import { useEffect, useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { SettingsSnapshot, Theme } from '../shared/desktop';
import './style.css';

type View = 'workspace' | 'settings';
type Notice = { type: 'status' | 'alert'; message: string };

const views: Record<View, string> = { workspace: 'Рабочая область', settings: 'Настройки' };
const themes: { value: Theme; label: string }[] = [
  { value: 'system', label: 'Как в системе' },
  { value: 'light', label: 'Светлая' },
  { value: 'dark', label: 'Тёмная' },
];

function App() {
  const [view, setView] = useState<View>('workspace');
  const [snapshot, setSnapshot] = useState<SettingsSnapshot>();
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice>();
  const bridge = window.overterm;
  const settings = snapshot?.values;

  function acceptSnapshot(next: SettingsSnapshot) {
    setSnapshot((current) => !current || next.revision >= current.revision ? next : current);
  }

  useEffect(() => {
    if (!bridge) {
      setNotice({ type: 'alert', message: 'Откройте OverTerm как настольное приложение.' });
      return;
    }

    let active = true;
    const unsubscribe = bridge.onSettingsChanged((change) => {
      if (active) acceptSnapshot(change.snapshot);
    });

    void bridge.readSettings().then((initial) => {
      if (active) acceptSnapshot(initial);
    }).catch(() => {
      if (active) setNotice({ type: 'alert', message: 'Не удалось прочитать настройки.' });
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [bridge]);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = settings?.theme ?? 'system';
  }, [settings?.theme]);

  async function save(change: () => Promise<SettingsSnapshot>) {
    setSaving(true);
    setNotice(undefined);
    try {
      acceptSnapshot(await change());
      setNotice({ type: 'status', message: 'Настройки сохранены.' });
    } catch {
      setNotice({ type: 'alert', message: 'Не удалось сохранить настройки.' });
    } finally {
      setSaving(false);
    }
  }

  function navigate(next: View) {
    setNotice((current) => current?.type === 'status' ? undefined : current);
    setView(next);
  }

  const showHostPanel = view === 'workspace' && (settings?.showHostPanel ?? true);

  return (
    <div className="shell">
      <header className="header">
        <span className="brand">OverTerm</span>
        <nav aria-label="Разделы приложения" className="tabs">
          {(Object.keys(views) as View[]).map((tab) => (
            <button
              key={tab}
              type="button"
              aria-current={tab === view ? 'page' : undefined}
              onClick={() => navigate(tab)}
            >
              {views[tab]}
            </button>
          ))}
        </nav>
      </header>

      <div className={showHostPanel ? 'body with-hosts' : 'body'}>
        {showHostPanel && (
          <aside className="host-panel" aria-labelledby="hosts-title">
            <h2 id="hosts-title">Хосты</h2>
            <p>Подключения пока недоступны.</p>
          </aside>
        )}

        <main className="content">
          <h1>{views[view]}</h1>
          {view === 'workspace' ? (
            <p>Нет открытых сессий.</p>
          ) : (
            <fieldset className="settings" disabled={!settings || saving || !bridge}>
              <legend>Оформление</legend>
              <div className="field">
                <label htmlFor="theme">Тема</label>
                <select
                  id="theme"
                  value={settings?.theme ?? 'system'}
                  onChange={(event) => {
                    const selected = themes.find(({ value }) => value === event.target.value);
                    if (bridge && selected) void save(() => bridge.setTheme(selected.value));
                  }}
                >
                  {themes.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                </select>
              </div>
              <label className="field">
                Показывать панель хостов
                <input
                  type="checkbox"
                  checked={settings?.showHostPanel ?? true}
                  onChange={(event) => {
                    const visible = event.target.checked;
                    if (bridge) void save(() => bridge.setHostPanel(visible));
                  }}
                />
              </label>
            </fieldset>
          )}

          {notice?.type === 'alert' && <p className="notice error" role="alert">{notice.message}</p>}
          <div className="notice" role="status">
            {notice?.type === 'status' ? notice.message : saving ? 'Сохранение…' : ''}
          </div>
        </main>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
