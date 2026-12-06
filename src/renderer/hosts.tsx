import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FormEvent } from 'react';
import type { DesktopBridge } from '../shared/desktop';
import type { CatalogAction, ConnectionDefaults, ConnectionTarget, Group, GroupInput, HostInput } from '../shared/hosts';
import type { VaultAction, VaultSnapshot } from '../shared/vault';

import { VaultView } from './vault';

type Editor = { kind: 'host'; entry?: HostInput } | { kind: 'group'; entry?: GroupInput };
type GroupOption = { id: string; path: string; ancestors: string[] };

const sortText = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });

function groupOptions(groups: Group[]): GroupOption[] {
  const byId = new Map(groups.map((group) => [group.id, group]));
  return groups.map((group) => {
    const names = [group.name];
    const ancestors = [group.id];
    let parent = group.parentId ? byId.get(group.parentId) : undefined;
    while (parent) {
      names.push(parent.name);
      ancestors.push(parent.id);
      parent = parent.parentId ? byId.get(parent.parentId) : undefined;
    }
    return { id: group.id, path: names.reverse().join(' / '), ancestors };
  }).sort((a, b) => sortText.compare(a.path, b.path));
}

function field(data: FormData, name: string): string {
  return String(data.get(name) ?? '').trim();
}

function connectionFields(data: FormData): ConnectionDefaults {
  const port = field(data, 'port');
  const identity = field(data, 'identity');
  return {
    port: port ? Number(port) : undefined,
    username: field(data, 'username') || undefined,
    identityId: identity === 'none' ? null : identity || undefined,
  };
}

function endpoint({ address, port, username }: ConnectionTarget): string {
  const host = address.includes(':') ? `[${address}]` : address;
  return `${username ? `${username}@` : ''}${host}:${port}`;
}

function ConnectionFields({ value, requiredUser }: {
  value?: ConnectionDefaults;
  requiredUser: boolean;
}) {
  return (
    <>
      <label>Порт
        <input name="port" type="number" min={1} max={65535} defaultValue={value?.port}
          placeholder="22" />
      </label>
      <label>Пользователь SSH
        <input name="username" maxLength={128} defaultValue={value?.username}
          placeholder="root" required={requiredUser} />
      </label>
      <input type="hidden" name="identity" value={value?.identityId === null ? 'none' : value?.identityId ?? ''} />
    </>
  );
}

function CatalogEditor({ editor, groups, busy, save, close, savedMethod, bridge, knownIds }: {
  editor: Editor;
  groups: GroupOption[];
  busy: boolean;
  save: (action: VaultAction) => Promise<boolean>;
  close: () => void;
  savedMethod?: 'password' | 'key';
  bridge: DesktopBridge;
  knownIds: string[];
}) {
  const host = editor.kind === 'host' ? editor.entry : undefined;
  const group = editor.kind === 'group' ? editor.entry : undefined;
  const [credential, setCredential] = useState<'keep' | 'password' | 'import' | 'generate'>('keep');
  const [showPassword, setShowPassword] = useState(false);
  const hostId = host?.id;
  const entryId = useRef(editor.entry?.id);
  const identityId = useRef(host?.identityId);
  const timer = useRef<number>();
  const credentialRef = useRef(credential);
  credentialRef.current = credential;
  const [saveState, setSaveState] = useState('');
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const passwordInput = useRef<HTMLInputElement>(null);
  const originalPassword = useRef('');
  const [passwordLoading, setPasswordLoading] = useState(Boolean(hostId && savedMethod === 'password'));
  const [passwordError, setPasswordError] = useState(false);
  useEffect(() => {
    if (!hostId || savedMethod !== 'password') return;
    let active = true;
    setPasswordLoading(true);
    void bridge.readHostPassword(hostId).then((value) => {
      if (active && passwordInput.current) {
        originalPassword.current = value;
        passwordInput.current.value = value;
      }
    }).catch(() => { if (active) setPasswordError(true); }).finally(() => { if (active) setPasswordLoading(false); });
    return () => { active = false; originalPassword.current = ''; if (passwordInput.current) passwordInput.current.value = ''; };
  }, [bridge, hostId, savedMethod]);
  const editingGroupId = group?.id;
  const groupList = editingGroupId ? groups.filter(({ ancestors }) => !ancestors.includes(editingGroupId)) : groups;

  async function persist(form: HTMLFormElement, finish: boolean): Promise<void> {
    window.clearTimeout(timer.current);
    if (!form.checkValidity()) { if (finish) form.reportValidity(); else setSaveState('Заполните обязательные поля.'); return; }
    const data = new FormData(form);
    const values = { ...connectionFields(data), id: entryId.current, name: field(data, 'name') };
    if (editor.kind === 'host') values.identityId = identityId.current;
    const groupId = field(data, 'group') || undefined;
    const action: CatalogAction = editor.kind === 'host' ? {
      type: 'hosts.save', host: { ...values, groupId, address: field(data, 'address'),
        description: field(data, 'description'), tags: field(data, 'tags').split(',').map((tag) => tag.trim()).filter(Boolean),
        favorite: data.has('favorite') },
    } : { type: 'groups.save', group: { ...values, parentId: groupId } };
    const secret = String(data.get('secret') ?? '');
    const selectedMethod = credentialRef.current;
    const method = selectedMethod === 'keep' && secret && secret !== originalPassword.current ? 'password' : selectedMethod;
    if (!finish && (method === 'import' || method === 'generate')) return;
    const operation: VaultAction = action.type === 'hosts.save' && method !== 'keep' ? {
      type: 'saveHostCredential', host: action.host, identity: { name: action.host.name, username: field(data, 'username'),
        credential: method === 'password' ? { type: 'password', password: secret }
          : method === 'import' ? { type: 'import', passphrase: secret }
          : { type: 'generate', algorithm: 'ed25519', passphrase: secret } },
    } : action;
    const before = new Set(knownIds);
    setSaveState('Сохранение…');
    if (!await save(operation)) { setSaveState('Не удалось сохранить.'); return; }
    const latest = await bridge.readVault();
    if (latest.status !== 'ok' || !latest.snapshot.catalog) { setSaveState('Не удалось проверить сохранение.'); return; }
    const entries = editor.kind === 'host' ? latest.snapshot.catalog.hosts : latest.snapshot.catalog.groups;
    const entry = entryId.current ? entries.find(({ id }) => id === entryId.current) : entries.find(({ id }) => !before.has(id));
    if (!entry) { setSaveState('Не удалось определить сохранённую запись.'); return; }
    entryId.current = entry.id;
    if (editor.kind === 'host') identityId.current = (entry as HostInput).identityId;
    if (method === 'password') { originalPassword.current = secret; setCredential('keep'); }
    setSaveState('Сохранено');
    if (finish) close();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (submitter?.value === 'close' && (credentialRef.current === 'import' || credentialRef.current === 'generate')) {
      setSaveState('Завершите или отмените выбор SSH-ключа.');
      return;
    }
    void persist(event.currentTarget, true);
  }

  function schedule(form: HTMLFormElement) {
    window.clearTimeout(timer.current);
    setSaveState('Есть несохранённые изменения');
    timer.current = window.setTimeout(() => { void persist(form, false); }, 1000);
  }

  return (
    <form id="catalog-editor-form" className="catalog-form" onSubmit={submit} onChange={(event) => schedule(event.currentTarget)} autoComplete="off">
      <fieldset disabled={busy || passwordLoading || passwordError}>

        <label>Название<input name="name" required maxLength={128} defaultValue={editor.entry?.name} autoFocus /></label>
        {editor.kind === 'host' &&
          <label>Адрес<input name="address" required maxLength={254} defaultValue={host?.address}
            placeholder="IP-адрес или имя сервера" /></label>}
        <label>{editor.kind === 'host' ? 'Группа' : 'Родительская группа'}
          <select name="group" defaultValue={host?.groupId ?? group?.parentId ?? ''}>
            <option value="">{editor.kind === 'host' ? 'Без группы' : 'Верхний уровень'}</option>
            {groupList.map(({ id, path }) => <option key={id} value={id}>{path}</option>)}
          </select>
        </label>
        {editor.kind === 'group' ? <ConnectionFields value={editor.entry} requiredUser={false} /> : <>
          <label>Порт<input name="port" type="number" min={1} max={65535} defaultValue={host?.port} placeholder="22" /></label>
          <input type="hidden" name="identity" value={host?.identityId === null ? 'none' : host?.identityId ?? ''} />
          <div className="credentials-block">
            <strong>Данные для входа</strong>
            <label>Пользователь SSH<input name="username" maxLength={128} defaultValue={host?.username}
              placeholder="root" required={credential !== 'keep'} /></label>
            {(credential === 'keep' || credential === 'password') && <label>Пароль SSH
              <span className="password-field"><input ref={passwordInput} name="secret" type={showPassword ? 'text' : 'password'} maxLength={4096}
                placeholder={savedMethod === 'key' ? 'Новый пароль вместо ключа' : 'Пароль'} autoComplete="new-password"
                onChange={(event) => setCredential(event.target.value && event.target.value !== originalPassword.current ? 'password' : 'keep')} />
                <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}>
                  <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>
                </button></span></label>}
            {(credential === 'import' || credential === 'generate') && <>
              <p className="catalog-muted">{credential === 'import' ? 'Импорт SSH-ключа' : 'Новый ключ Ed25519'}</p>
              <label>Парольная фраза ключа<input name="secret" type="password" maxLength={1024} autoComplete="new-password" /></label>
              <button type="button" onClick={() => setCredential('keep')}>Отменить выбор ключа</button>
            </>}
            {(credential === 'keep' || credential === 'password') && <details className="key-options">
              <summary>＋ SSH-ключ</summary>
              <div><button type="button" onClick={() => setCredential('import')}>Импортировать ключ</button>
                <button type="button" onClick={() => setCredential('generate')}>Создать ключ Ed25519</button></div>
            </details>}
            {savedMethod && credential === 'keep' && <p className="catalog-muted">{savedMethod === 'password' ? 'Пароль сохранён. Нажмите на значок глаза, чтобы его показать.' : 'SSH-ключ сохранён. Оставьте поле пустым, чтобы не менять его.'}</p>}
          </div>
        </>}
        {editor.kind === 'host' && (
          <>
            <label>Теги через запятую<input name="tags" maxLength={840} defaultValue={host?.tags.join(', ')} /></label>
            <label>Описание<textarea name="description" rows={3} maxLength={2048} defaultValue={host?.description} /></label>
            <label className="catalog-check"><input type="checkbox" name="favorite" defaultChecked={host?.favorite} />
              Избранное
            </label>
          </>
        )}
        <div className="catalog-actions">
          <button type="submit">{credential === 'import' || credential === 'generate' ? 'Сохранить ключ' : 'Готово'}</button>
          <span role="status" className="catalog-muted">{saveState}</span>
        </div>
      </fieldset>
      {passwordError && <p role="alert">Не удалось загрузить пароль. Закройте форму и откройте её снова.</p>}
    </form>
  );
}

export function WorkspaceView({ bridge, openTerminal }: {
  bridge: DesktopBridge;
  openTerminal: (host: { id: string; name: string }) => void;
}) {
  const [snapshot, setSnapshot] = useState<VaultSnapshot>();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState('');
  const [sort, setSort] = useState('favorite');
  const [editor, setEditor] = useState<Editor>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [readFailed, setReadFailed] = useState(false);
  const [selectedHost, setSelectedHost] = useState<string>();
  const [contextMenu, setContextMenu] = useState<{ id: string; x: number; y: number }>();
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!contextMenu) return;
    menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setContextMenu(undefined);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setContextMenu(undefined); document.getElementById(`host-${contextMenu.id}`)?.focus(); }
    };
    const scroll = () => setContextMenu(undefined);
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    document.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', scroll);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
      document.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', scroll);
    };
  }, [contextMenu]);

  useEffect(() => {
    let active = true;
    const accept = (next: VaultSnapshot) => {
      setSnapshot((current) => !current || next.revision >= current.revision ? next : current);
      setReadFailed(false);
    };
    const unsubscribe = bridge.onVaultChanged(({ snapshot }) => {
      if (!active) return;
      accept(snapshot);
      if (snapshot.state !== 'unlocked') {
        setEditor(undefined);
        setSelectedHost(undefined);
        setContextMenu(undefined);
        setScope('');
        setQuery('');
        setError(undefined);
      }
    });
    void bridge.readVault().then((result) => {
      if (!active) return;
      if (result.status === 'ok') {
        accept(result.snapshot);
        const state = result.snapshot;
        if ((state.state === 'uninitialized' && state.deviceAvailable) || (state.state === 'locked' && state.deviceEnabled && state.deviceAvailable)) {
          void bridge.dispatchVault({ type: state.state === 'uninitialized' ? 'createDevice' : 'unlockDevice' }).then((opened) => {
            if (active && opened.status === 'ok') accept(opened.snapshot);
            else if (active) setReadFailed(true);
          }).catch(() => { if (active) setReadFailed(true); });
        }
      } else setReadFailed(true);
    }).catch(() => { if (active) setReadFailed(true); });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [bridge]);

  async function save(action: VaultAction): Promise<boolean> {
    setBusy(true);
    setError(undefined);
    try {
      const result = await bridge.dispatchVault(action);
      if (result.status === 'ok') return true;
      if (result.status === 'cancelled') return false;
      const messages = {
        invalid: 'Проверьте адрес и настройки. Укажите до 20 тегов длиной до 40 символов каждый.',
        groupCycle: 'Эта родительская группа создаёт циклическую вложенность.',
        groupNotEmpty: 'Сначала переместите хосты и вложенные группы.',
        locked: 'Хранилище заблокировано.',
        busy: 'Дождитесь завершения текущей операции.',
      };
      setError(result.code in messages ? messages[result.code as keyof typeof messages] : 'Не удалось сохранить каталог.');
    } catch {
      setError('Не удалось сохранить каталог.');
    } finally {
      setBusy(false);
    }
    return false;
  }

  const catalog = snapshot?.catalog;
  const actionsDisabled = busy || Boolean(editor);
  const identities = new Map(snapshot?.identities.map((identity) => [identity.id, identity.name]));
  const groups = groupOptions(catalog?.groups ?? []);
  const paths = new Map(groups.map(({ id, path }) => [id, path]));
  const selected = catalog?.groups.find(({ id }) => id === scope);
  const selectedIds = new Set(groups.filter(({ ancestors }) => ancestors.includes(scope)).map(({ id }) => id));
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hosts = catalog?.hosts.filter((host) => {
    if (selected && (!host.groupId || !selectedIds.has(host.groupId))) return false;
    const searchable = [host.name, host.address, host.description, ...host.tags].join(' ').toLowerCase();
    return words.every((word) => searchable.includes(word));
  }).sort((a, b) => {
    if (sort === 'favorite' && a.favorite !== b.favorite) return Number(b.favorite) - Number(a.favorite);
    if (sort === 'address') {
      const byAddress = sortText.compare(a.address, b.address);
      if (byAddress) return byAddress;
    }
    return sortText.compare(a.name, b.name);
  }) ?? [];

  function edit(next: Editor) {
    setError(undefined);
    setEditor(next);
    setSelectedHost(next.kind === 'host' ? next.entry?.id : undefined);
    setContextMenu(undefined);
  }

  function selectGroup(id: string) {
    setScope(id);
    setError(undefined);
  }

  return (
    <div className={`body workspace${editor ? ' with-editor' : ''}`}>
      <main className="content catalog">
        <section className="catalog-section" aria-labelledby="catalog-title">
          {!catalog && (
            readFailed ? <p role="alert">Не удалось прочитать каталог из хранилища.</p> :
              snapshot?.state === 'locked' ? <VaultView bridge={bridge} /> : snapshot && !snapshot.deviceAvailable ? <p role="alert">Системная защита данных недоступна. Включите системное хранилище ключей и перезапустите приложение.</p> : <p role="status">Загрузка каталога…</p>
          )}
          {catalog && (
            <>
              <div className="catalog-actions catalog-toolbar">
                <button type="button" disabled={actionsDisabled} onClick={() => edit({ kind: 'host',
                  entry: selected ? { name: '', address: '', groupId: selected.id, tags: [], description: '',
                    favorite: false } : undefined })}>＋ Добавить хост</button>
                <button type="button" disabled={actionsDisabled} onClick={() => edit({ kind: 'group',
                  entry: selected ? { name: '', parentId: selected.id } : undefined })}>Добавить группу</button>
                <input className="catalog-search" type="search" aria-label="Поиск хостов" value={query} maxLength={256}
                  placeholder="Название, адрес, тег или описание" onChange={(event) => setQuery(event.target.value)} />
                <details className="filter-menu" onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
                }} onKeyDown={(event) => {
                  if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); }
                }}>
                  <summary aria-label="Фильтры и сортировка" title="Фильтры и сортировка"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6h16M7 12h10M10 18h4" /></svg></summary>
                  <div className="filter-menu-popup">
                    <label>Группа
                      <select value={selected?.id ?? ''} onChange={(event) => selectGroup(event.target.value)}>
                        <option value="">Все хосты</option>
                        {groups.map(({ id, path }) => <option key={id} value={id}>{path}</option>)}
                      </select>
                    </label>
                    <label>Сортировка
                      <select value={sort} onChange={(event) => setSort(event.target.value)}>
                        <option value="favorite">Избранное сверху</option>
                        <option value="name">По названию</option>
                        <option value="address">По адресу</option>
                      </select>
                    </label>
                  </div>
                </details>
              </div>
              {selected && (
                <div className="catalog-actions">
                  <strong>{paths.get(selected.id)}</strong>
                  <button type="button" disabled={actionsDisabled}
                    onClick={() => edit({ kind: 'group', entry: selected })}>Изменить группу</button>
                  <button type="button" disabled={actionsDisabled}
                    onClick={() => void save({ type: 'groups.delete', id: selected.id }).then((saved) => {
                      if (saved) setScope('');
                    })}>Удалить группу</button>
                </div>
              )}
              <h2 id="catalog-title">Хосты</h2>
              {error && !editor && <p className="notice error" role="alert">{error}</p>}
              {hosts.length === 0 && <p className="catalog-muted">
                {words.length ? 'Хосты не найдены.' : selected ? 'В этой группе пока нет хостов.' : 'В каталоге пока нет хостов.'}
              </p>}
              <ul className="catalog-list">
                {hosts.map((host) => (
                  <li key={host.id} data-selected={selectedHost === host.id}>
                    <div id={`host-${host.id}`} className="host-card-select" role="button" tabIndex={0}
                      aria-label={`Хост ${host.name}. Enter — подключиться`} aria-pressed={selectedHost === host.id}
                      onClick={() => { if (!busy) { setSelectedHost(host.id); setContextMenu(undefined); } }}
                      onDoubleClick={() => { if (!busy) { setEditor(undefined); openTerminal({ id: host.id, name: host.name }); } }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !busy) {
                          event.preventDefault(); setEditor(undefined); openTerminal({ id: host.id, name: host.name });
                        } else if (event.key === ' ' && !busy) {
                          event.preventDefault(); setSelectedHost(host.id);
                        } else if ((event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) && !busy) {
                          event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect();
                          setSelectedHost(host.id); setContextMenu({ id: host.id, x: rect.left + 12, y: rect.bottom });
                        }
                      }}
                      onContextMenu={(event) => {
                        event.preventDefault(); if (busy) return;
                        setSelectedHost(host.id); setContextMenu({ id: host.id, x: event.clientX, y: event.clientY });
                      }}>
                      <div className="host-icon" aria-hidden="true">▤</div>
                      <div className="catalog-host-details">
                        <strong>{host.name}</strong>
                        <code>{endpoint(host.connection)}</code>
                        {host.connection.identityId && <span>{identities.get(host.connection.identityId)}</span>}
                        {host.groupId && <span>{paths.get(host.groupId)}</span>}
                        {host.tags.length > 0 && <span>{host.tags.join(', ')}</span>}
                        {host.description && <p>{host.description}</p>}
                      </div>
                    </div>
                    <button type="button" className="host-edit" disabled={busy} aria-label={`Изменить хост ${host.name}`}
                      title="Изменить" onClick={() => edit({ kind: 'host', entry: host })}>
                      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25Zm17.71-10.04a1 1 0 0 0 0-1.42l-2.5-2.5a1 1 0 0 0-1.42 0l-1.83 1.83 3.75 3.75 2-1.66Z" /></svg>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </main>
      {contextMenu && (() => {
        const host = catalog?.hosts.find((item) => item.id === contextMenu.id);
        if (!host) return null;
        return createPortal(<div ref={menuRef} className="host-context-menu catalog" role="group" aria-label={`Действия: ${host.name}`}
          style={{ left: Math.max(8, Math.min(contextMenu.x, window.innerWidth - 208)), top: Math.max(8, Math.min(contextMenu.y, window.innerHeight - 190)) }}>
          <button type="button" onClick={() => { setContextMenu(undefined); openTerminal({ id: host.id, name: host.name }); }}>Подключиться</button>
          <button type="button" onClick={() => edit({ kind: 'host', entry: host })}>Изменить</button>
          <button type="button" onClick={() => { setContextMenu(undefined); void save({ type: 'hosts.save', host: { ...host, favorite: !host.favorite } }); }}>{host.favorite ? 'Из избранного' : 'В избранное'}</button>
          <button type="button" onClick={() => edit({ kind: 'host', entry: { ...host, id: undefined, name: `Копия ${host.name}`.slice(0, 128) } })}>Дублировать</button>
          <button type="button" onClick={() => { setContextMenu(undefined); void save({ type: 'hosts.delete', id: host.id }).then((deleted) => { if (deleted) { setSelectedHost(undefined); if (editor?.kind === 'host' && editor.entry?.id === host.id) setEditor(undefined); } }); }}>Удалить</button>
        </div>, document.body);
      })()}
      <aside className="editor-panel catalog" aria-hidden={!editor} aria-label={editor?.kind === 'group' ? 'Редактор группы' : 'Редактор хоста'}>
        {editor && snapshot && (() => {
          const shownEditor = editor;
          return <div className="editor-panel-content" {...(!editor ? { inert: "" } : {})}>
        <div className="editor-heading"><strong>{shownEditor.kind === 'host' ? (shownEditor.entry?.id ? 'Редактировать хост' : 'Новый хост') : (shownEditor.entry?.id ? 'Редактировать группу' : 'Новая группа')}</strong>
          <button type="submit" form="catalog-editor-form" value="close" aria-label="Сохранить и закрыть редактор" disabled={busy}
            onClick={(event) => {
              const form = document.getElementById('catalog-editor-form') as HTMLFormElement | null;
              if (!shownEditor.entry?.id && form && !field(new FormData(form), 'name') && !field(new FormData(form), 'address')) {
                event.preventDefault(); setEditor(undefined); setSelectedHost(undefined); setError(undefined);
              }
            }}>×</button></div>
        <CatalogEditor bridge={bridge} key={`${shownEditor.kind}-${shownEditor.entry?.id ?? 'new'}`} editor={shownEditor} groups={groups} busy={busy} save={save}
          knownIds={(shownEditor.kind === 'host' ? catalog?.hosts : catalog?.groups)?.map(({ id }) => id) ?? []}
          savedMethod={shownEditor.kind === 'host' ? snapshot.identities.find(({ id }) => id === catalog?.hosts.find((item) => item.id === shownEditor.entry?.id)?.connection.identityId)?.method : undefined}
          close={() => { setEditor(undefined); setSelectedHost(undefined); setError(undefined); }} />
        {error && <p className="notice error" role="alert">{error}</p>}
        </div>; })()}
      </aside>
    </div>
  );
}
