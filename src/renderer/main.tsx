import { useEffect, useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { SettingsSnapshot, Theme, TerminalColor, CursorStyle } from '../shared/desktop';
import { WorkspaceView } from './hosts';
import { TerminalView } from './terminal';
import './style.css';

type View = 'workspace' | 'settings';
type Notice = { type: 'status' | 'alert'; message: string };

const views: Record<View, string> = { workspace: 'Хосты', settings: 'Настройки' };
const themes: { value: Theme; label: string }[] = [
  { value: 'system', label: 'Как в системе' },
  { value: 'light', label: 'Светлая' },
  { value: 'dark', label: 'Тёмная' },
];

function App() {
  const [view, setView] = useState<View>('workspace');
  const [terminalHost, setTerminalHost] = useState<{ id: string; name: string }>();
  const [showTerminal, setShowTerminal] = useState(false);
  const [tabName, setTabName] = useState('');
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

  useEffect(() => {
    if (!bridge) return;
    return bridge.onVaultChanged(({ snapshot }) => {
      if (snapshot.state !== 'unlocked') { setTerminalHost(undefined); setShowTerminal(false); }
    });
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
    setShowTerminal(false);
  }

  return (
    <div className={`shell${view === 'workspace' && showTerminal ? ' terminal-active' : ''}`}>
      <header className="header">
        <div className="brand"><span aria-hidden="true">☰</span><button className="brand-tab" type="button" aria-current={view === 'workspace' && !showTerminal ? 'page' : undefined} onClick={() => navigate('workspace')}>Хосты</button><div className={`connection-tab${terminalHost ? ' open' : ''}${showTerminal && view === 'workspace' ? ' active' : ''}`} aria-hidden={!terminalHost}><button className="connection-close" type="button" disabled={!terminalHost} aria-label={`Закрыть ${tabName}`} onClick={() => { setTerminalHost(undefined); setShowTerminal(false); }}><svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg></button><button className="connection-select" type="button" disabled={!terminalHost} aria-current={showTerminal && view === 'workspace' ? 'page' : undefined} onClick={() => { setView('workspace'); setShowTerminal(true); }}>{tabName}</button></div></div>
        <nav aria-label="Разделы приложения" className="tabs">
          {(Object.keys(views) as View[]).map((tab) => (
            <button
              key={tab}
              type="button"
              aria-current={tab === view ? 'page' : undefined}
              onClick={() => navigate(tab)}
            >
              <span className="nav-icon" aria-hidden="true">{tab === 'workspace' ? '▦' : '⚙'}</span>{views[tab]}
            </button>
          ))}
        </nav>
      </header>

      {bridge && <div className="workspace-holder" hidden={view !== 'workspace' || showTerminal}><WorkspaceView bridge={bridge} openTerminal={(host) => { setTabName(host.name); setTerminalHost(host); setView('workspace'); setShowTerminal(true); }} /></div>}
      {bridge && terminalHost && <TerminalView key={terminalHost.id} bridge={bridge} host={terminalHost} active={view === 'workspace' && showTerminal} color={settings?.terminalColor ?? 'green'} cursorStyle={settings?.cursorStyle ?? 'block'} />}
      {(view === 'settings' || !bridge) && (
        <div className="body">
          <main className="content">
            <h1>{views[view]}</h1>
            {view === 'settings' && (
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
                <div className="field">
                  <label htmlFor="terminal-color">Цвет текста терминала</label>
                  <select id="terminal-color" value={settings?.terminalColor ?? 'green'} onChange={(event) => { if (bridge) void save(() => bridge.setTerminalColor(event.target.value as TerminalColor)); }}>
                    <option value="green">Зелёный</option><option value="white">Светлый</option><option value="blue">Голубой</option><option value="amber">Янтарный</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="cursor-style">Курсор терминала</label>
                  <select id="cursor-style" value={settings?.cursorStyle ?? 'block'} onChange={(event) => { if (bridge) void save(() => bridge.setCursorStyle(event.target.value as CursorStyle)); }}>
                    <option value="block">Блок</option><option value="bar">Вертикальная черта</option><option value="underline">Подчёркивание</option>
                  </select>
                </div>
              </fieldset>
            )}

            {notice?.type === 'alert' && <p className="notice error" role="alert">{notice.message}</p>}
            <div className="notice" role="status">
              {notice?.type === 'status' ? notice.message : saving ? 'Сохранение…' : ''}
            </div>
          </main>
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
