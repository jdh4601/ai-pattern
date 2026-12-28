import { useEffect, useRef, useState } from 'react';

import type { OpenOptions } from '../shared/pattern';
import type { Dialog } from './dialog';

import styles from './App.module.css';

interface OpenOptionsDialogProps {
  dialog: Extract<Dialog, { name: 'open-options' }>;
  onCancel(): void;
  onConfirm(options: OpenOptions): void;
}

export function OpenOptionsDialog({ dialog, onCancel, onConfirm }: OpenOptionsDialogProps) {
  const { needsUnits, sizes, message } = dialog;
  const [choice, setChoice] = useState(needsUnits ? 'mm' : sizes[0] ?? '');
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const choices = needsUnits ? [['mm', '밀리미터 (mm)'], ['inch', '인치 (inch)']] as const : sizes.map((size) => [size, size] as const);
  const confirm = () => onConfirm(needsUnits ? { units: choice === 'inch' ? 'inch' : 'mm' } : { size: choice });
  return (
    <dialog ref={ref} className={styles.dialog} aria-labelledby="open-options-title" onCancel={onCancel}>
      <form onSubmit={(event) => { event.preventDefault(); confirm(); }}>
        <h2 id="open-options-title">{needsUnits ? '길이 단위 선택' : '사이즈 선택'}</h2>
        <p>{message}</p>
        <select aria-label={needsUnits ? '길이 단위' : '사이즈'} value={choice} onChange={(event) => setChoice(event.target.value)}>
          {choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <div className={styles.actions}>
          <button type="button" onClick={onCancel}>취소</button>
          <button type="submit" disabled={!choice}>열기</button>
        </div>
      </form>
    </dialog>
  );
}
