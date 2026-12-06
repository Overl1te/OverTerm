import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import type { DesktopBridge, TerminalColor, CursorStyle } from '../shared/desktop';

const colors: Record<TerminalColor, string> = { green: '#32d998', white: '#dce3f1', blue: '#83b8f2', amber: '#e6cb82' };

export function TerminalView({ bridge, host, active, color, cursorStyle }: { bridge: DesktopBridge; host: { id: string; name: string }; active: boolean; color: TerminalColor; cursorStyle: CursorStyle }) {
  const container = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal>();
  const [state, setState] = useState('Подключение…');
  const [connectionState, setConnectionState] = useState<'connecting' | 'connected' | 'closed' | 'error'>('connecting');
  useEffect(() => {
    const term = new Terminal({
      cursorBlink: true,
      cursorStyle: 'block',
      scrollback: 5000,
      fontFamily: 'Cascadia Code, Consolas, Menlo, monospace',
      fontSize: 14,
      lineHeight: 1.25,
      theme: {
        background: '#121629', foreground: '#32d998', cursor: '#32d998', cursorAccent: '#121629',
        selectionBackground: '#366d61aa', black: '#1b2033', red: '#f07883', green: '#32d998',
        yellow: '#e6cb82', blue: '#83b8f2', magenta: '#c99be9', cyan: '#79d7d4', white: '#dce3f1',
        brightBlack: '#7d879f', brightRed: '#ff9aa2', brightGreen: '#70e8b3', brightYellow: '#f1dca0',
        brightBlue: '#accff8', brightMagenta: '#dcb9f3', brightCyan: '#a2e8e5', brightWhite: '#ffffff',
      },
    });
    const fit = new FitAddon(); term.loadAddon(fit); term.open(container.current!); terminal.current = term;
    let connected = false;
    let sentSize = '';
    const resize = () => {
      const surface = container.current;
      if (!surface || surface.clientWidth === 0 || surface.clientHeight === 0) return;
      try {
        fit.fit();
        const size = `${term.cols}x${term.rows}`;
        if (connected && size !== sentSize) {
          sentSize = size;
          void bridge.resizeTerminal(term.cols, term.rows);
        }
      } catch { /* layout is not ready */ }
    };
    const observer = new ResizeObserver(resize); observer.observe(container.current!);
    const input = term.onData((data) => { void bridge.terminalInput(data); });
    const unsubscribe = bridge.onTerminalEvent((event) => {
      if (event.type === 'data') term.write(event.data);
      else {
        setConnectionState(event.state);
        setState(event.message ?? ({ connecting: 'Подключение…', connected: 'Подключено', closed: 'Соединение закрыто', error: 'Ошибка подключения' }[event.state]));
        if (event.state === 'connected') {
          connected = true;
          sentSize = '';
          resize();
          if (container.current?.clientWidth && container.current.clientHeight) term.focus();
        } else if (event.state !== 'connecting') {
          connected = false;
        }
      }
    });
    void bridge.connectTerminal(host.id).catch(() => { setState('Не удалось начать подключение.'); setConnectionState('error'); });
    return () => { unsubscribe(); observer.disconnect(); input.dispose(); terminal.current = undefined; term.dispose(); void bridge.closeTerminal(); };
  }, [bridge, host.id]);
  useEffect(() => {
    const term = terminal.current;
    if (!term) return;
    term.options.theme = { ...term.options.theme, foreground: colors[color], cursor: colors[color] };
    term.options.cursorStyle = cursorStyle;
  }, [color, cursorStyle, host.id]);
  useEffect(() => { if (active) terminal.current?.focus(); }, [active]);
  return <div className="terminal-view" hidden={!active}>
    {(connectionState === 'closed' || connectionState === 'error') && <div className="terminal-disconnected" role="status"><span>{state}</span><button type="button" onClick={() => { terminal.current?.clear(); setConnectionState('connecting'); setState('Подключение…'); void bridge.connectTerminal(host.id).catch(() => { setState('Не удалось начать подключение.'); setConnectionState('error'); }); }}>Подключить снова</button></div>}
    <div className="terminal-screen"><div className="terminal-surface" ref={container} /></div>
  </div>;
}
