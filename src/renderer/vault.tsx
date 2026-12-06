import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { DesktopBridge } from '../shared/desktop';
import type { IdentityDetails, IdentityInput, KeyAlgorithm, VaultAction, VaultFailureCode, VaultSnapshot } from '../shared/vault';

const errors: Record<VaultFailureCode, string> = {
  authentication: 'Мастер-пароль не подошёл или копия повреждена.',
  busy: 'Дождитесь завершения текущей операции.',
  device: 'Системное хранилище недоступно. Проверьте защиту учётной записи системы.',
  exists: 'Файл уже существует. Выберите новое имя для копии.',
  invalid: 'Проверьте поля и состояние хранилища.',
  key: 'Не удалось обработать ключ. Проверьте формат и парольную фразу.',
  locked: 'Хранилище заблокировано. Разблокируйте его и повторите действие.',
  storage: 'Не удалось прочитать или сохранить данные хранилища.',
  identityInUse: 'Учётная запись используется в каталоге. Уберите её из настроек хостов и групп.',
  groupNotEmpty: 'Сначала переместите хосты и вложенные группы.',
  groupCycle: 'Эта родительская группа создаёт циклическую вложенность.',
};

function IdentityForm({ identity, onSave, onClose }: {
  identity: IdentityDetails | undefined;
  onSave: (identity: IdentityInput) => Promise<boolean>;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<IdentityInput['credential']['type']>(identity ? 'keep' : 'password');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const value = (name: string) => String(fields.get(name) ?? '');
    const credential: IdentityInput['credential'] = mode === 'keep' ? { type: mode }
      : mode === 'password' ? { type: mode, password: value('secret') }
      : mode === 'import' ? { type: mode, passphrase: value('secret') }
      : { type: mode, algorithm: value('algorithm') as KeyAlgorithm, passphrase: value('secret') };
    const input = form.elements.namedItem('secret');
    if (input instanceof HTMLInputElement) input.value = '';
    void onSave({ id: identity?.id, name: value('name'), username: value('username'), credential }).then((saved) => {
      if (saved) onClose();
    });
  }

  return (
    <form className="vault-form" onSubmit={submit} autoComplete="off">
      <h2>{identity ? 'Редактирование учётной записи' : 'Новая учётная запись'}</h2>
      <label>Название<input name="name" required maxLength={128} defaultValue={identity?.name} /></label>
      <label>Имя пользователя SSH<input name="username" required maxLength={128} defaultValue={identity?.username} /></label>
      <label>
        Аутентификация
        <select value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}>
          {identity && <option value="keep">Сохранить текущие данные</option>}
          <option value="password">Пароль</option>
          <option value="generate">Создать SSH-ключ</option>
          <option value="import">Импортировать SSH-ключ</option>
        </select>
      </label>
      {mode === 'generate' && (
        <label>
          Алгоритм
          <select name="algorithm">
            <option value="ed25519">Ed25519</option>
            <option value="ecdsa">ECDSA P-256</option>
            <option value="rsa">RSA 3072</option>
          </select>
        </label>
      )}
      {mode !== 'keep' && (
        <label key={mode}>
          {mode === 'password' ? 'Пароль SSH' : 'Парольная фраза ключа (если нужна)'}
          <input name="secret" type="password" autoComplete="off" required={mode === 'password'}
            maxLength={mode === 'password' ? 4096 : 1024} />
        </label>
      )}
      <div className="vault-actions">
        <button type="submit">{mode === 'import' ? 'Выбрать файл и сохранить' : 'Сохранить'}</button>
        <button type="button" onClick={onClose}>Отмена</button>
      </div>
    </form>
  );
}

export function VaultView({ bridge }: { bridge: DesktopBridge }) {
  const [snapshot, setSnapshot] = useState<VaultSnapshot>();
  const [busy, setBusy] = useState(false);
  const [restore, setRestore] = useState(false);
  const [editor, setEditor] = useState<IdentityDetails | 'new'>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();

  function accept(snapshot: VaultSnapshot) {
    setSnapshot((current) => !current || snapshot.revision >= current.revision ? snapshot : current);
  }

  useEffect(() => {
    let active = true;
    const unsubscribe = bridge.onVaultChanged(({ snapshot }) => {
      accept(snapshot);
      if (snapshot.state !== 'unlocked') setEditor(undefined);
    });
    void bridge.readVault().then((result) => {
      if (!active) return;
      if (result.status === 'ok') accept(result.snapshot);
      if (result.status === 'error') setError(errors[result.code]);
    }).catch(() => { if (active) setError(errors.storage); });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [bridge]);

  async function run(action: VaultAction): Promise<boolean> {
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const result = await bridge.dispatchVault(action);
      if (result.status === 'cancelled') return false;
      if (result.status === 'error') {
        setError(errors[result.code]);
        return false;
      }
      accept(result.snapshot);
      if (action.type === 'exportBackup') setNotice('Зашифрованная копия сохранена.');
      return true;
    } catch {
      setError(errors.storage);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const password = String(fields.get('master') ?? '');
    const creating = snapshot?.state === 'uninitialized' && !restore;
    form.reset();
    if (creating && password !== fields.get('repeat')) {
      setError('Мастер-пароли не совпадают.');
      return;
    }
    void run({ type: creating ? 'create' : restore ? 'restore' : 'unlock', password });
  }

  const creating = snapshot?.state === 'uninitialized' && !restore;
  const unlocked = snapshot?.state === 'unlocked';

  return (
    <section className="vault">
      {snapshot?.state === 'locked' && <p role="status">Хранилище заблокировано.</p>}
      {snapshot && !unlocked && (
        <fieldset disabled={busy}>
          {creating ? <div className="vault-form"><p>Ключ хранилища защищён средствами операционной системы.</p>
            <div className="vault-actions"><button type="button" disabled={!snapshot.deviceAvailable} onClick={() => void run({ type: 'createDevice' })}>Создать хранилище</button>
            <button type="button" onClick={() => setRestore(true)}>Восстановить старую копию</button></div>
            {!snapshot.deviceAvailable && <p role="alert">Системное хранилище недоступно.</p>}</div> : snapshot.deviceOnly ? <button type="button" disabled={!snapshot.deviceAvailable} onClick={() => void run({ type: 'unlockDevice' })}>Разблокировать через систему</button> :
          <form className="vault-form" onSubmit={submitPassword} key={String(restore)} autoComplete="off">
            <label>
              Мастер-пароль{creating && ' (минимум 12 символов)'}
              <input type="password" name="master" autoComplete="off" required
                minLength={creating ? 12 : undefined} maxLength={1024} />
            </label>
            {creating && (
              <label>Повторите мастер-пароль<input type="password" name="repeat" autoComplete="off" required maxLength={1024} /></label>
            )}
            <div className="vault-actions">
              <button type="submit">{creating ? 'Создать хранилище' : restore ? 'Выбрать копию' : 'Разблокировать'}</button>
              {snapshot.state === 'uninitialized' && (
                <button type="button" onClick={() => { setRestore(!restore); setError(undefined); }}>
                  {restore ? 'Создать новое' : 'Восстановить из копии'}
                </button>
              )}
              {snapshot.deviceEnabled && snapshot.deviceAvailable && (
                <button type="button" onClick={() => void run({ type: 'unlockDevice' })}>Разблокировать через систему</button>
              )}
            </div>
          </form>}
        </fieldset>
      )}
      {unlocked && (
        <>
          <fieldset className="vault-actions" disabled={busy}>
            <button type="button" onClick={() => void run({ type: 'lock' })}>Заблокировать</button>
            {!snapshot.deviceOnly && <button type="button" onClick={() => void run({ type: 'exportBackup' })}>Сохранить резервную копию</button>}
            {!snapshot.deviceOnly && <label>
              <input type="checkbox" checked={snapshot.deviceEnabled} disabled={!snapshot.deviceAvailable && !snapshot.deviceEnabled}
                onChange={(event) => void run({ type: 'setDevice', enabled: event.target.checked })} />
              Разрешить разблокировку через систему
            </label>}
            {snapshot.deviceOnly && <span>Переносимые резервные копии пока недоступны.</span>}
          </fieldset>
          <fieldset disabled={busy}>
            <legend>Учётные записи SSH</legend>
            {editor ? (
              <IdentityForm key={editor === 'new' ? editor : editor.id} identity={editor === 'new' ? undefined : editor}
                onClose={() => setEditor(undefined)} onSave={(identity) => run({ type: 'saveIdentity', identity })} />
            ) : (
              <button type="button" onClick={() => setEditor('new')}>Добавить учётную запись</button>
            )}
            {snapshot.identities.length > 0 && (
              <ul className="identity-list">
                {snapshot.identities.map((identity) => (
                  <li key={identity.id}>
                    <strong>{identity.name}</strong>
                    <span>{identity.username} ({identity.method === 'key' ? 'SSH-ключ' : 'пароль'})</span>
                    {identity.publicKey && (
                      <details>
                        <summary>Открытый ключ</summary>
                        <code>{identity.fingerprint}</code>
                        <pre>{identity.publicKey}</pre>
                      </details>
                    )}
                    <div className="vault-actions">
                      <button type="button" onClick={() => setEditor(identity)}>Изменить</button>
                      <button type="button" onClick={() => void run({ type: 'deleteIdentity', id: identity.id }).then((deleted) => {
                        if (deleted && typeof editor === 'object' && editor.id === identity.id) setEditor(undefined);
                      })}>Удалить</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
        </>
      )}
      {error && <p className="notice error" role="alert">{error}</p>}
      <p className="notice" role="status">{busy ? 'Выполняется операция…' : notice}</p>
    </section>
  );
}
