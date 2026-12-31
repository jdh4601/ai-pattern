import { useEffect, useId, useRef, useState, type FormEvent } from 'react';

import type { ApiKeyDialogProps } from '../shared/ui';
import { Dialog } from './Dialog';
import styles from './Dialog.module.css';

/** The stored key never comes back to the screen; the typed one is dropped once saved. */
function useKeyDraft(isSaving: boolean, error: string | null) {
  const [key, setKey] = useState('');
  const wasSaving = useRef(isSaving);
  useEffect(() => {
    if (wasSaving.current && !isSaving && !error) setKey('');
    wasSaving.current = isSaving;
  }, [isSaving, error]);
  return [key, setKey] as const;
}

export function ApiKeyDialog({ hasKey, isSaving, error, onSave, onClear, onClose }: ApiKeyDialogProps) {
  const titleId = useId();
  const [key, setKey] = useKeyDraft(isSaving, error);
  const canSave = !isSaving && key.trim() !== '';

  function submit(event: FormEvent) {
    event.preventDefault();
    if (canSave) onSave(key.trim());
  }

  return (
    <Dialog labelledBy={titleId} onClose={() => { if (!isSaving) onClose(); }}>
      <form onSubmit={submit}>
        <h2 id={titleId} className={styles.title}>API 키 설정</h2>
        <p className={styles.text}>
          {hasKey
            ? '저장된 키가 있습니다. 새 키를 입력하면 바뀝니다.'
            : 'API 키가 없으면 이 Mac에 로그인된 Antigravity CLI(Gemini Helium)를 사용합니다. 한도가 초과되거나 사용할 수 없으면 Codex CLI(GPT Sol 6.2)로 자동 전환됩니다. Claude API 키를 쓰려면 입력해 주세요.'}
          {' '}키는 macOS 보안 저장소로 암호화해 이 Mac에 보관합니다.
        </p>
        <label className={styles.field}>
          API 키
          <input type="password" value={key} data-autofocus readOnly={isSaving} autoComplete="off" spellCheck={false}
            onChange={(event) => setKey(event.target.value)} />
        </label>
        {error && <p className={styles.alert} role="alert">{error}</p>}
        <div className={styles.actions}>
          {hasKey && <button type="button" className={styles.secondary} disabled={isSaving} onClick={onClear}>키 삭제</button>}
          <button type="button" className={styles.secondary} disabled={isSaving} onClick={onClose}>닫기</button>
          <button type="submit" className={styles.primary} disabled={!canSave}>{isSaving ? '저장 중' : '저장'}</button>
        </div>
      </form>
    </Dialog>
  );
}
