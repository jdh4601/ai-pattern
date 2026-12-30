import { useEffect, useRef, useState } from 'react';

import type { LengthUnit, OpenOptions } from '../shared/pattern';
import type { Dialog } from './dialog';

import styles from './App.module.css';

const UNITS: readonly (readonly [LengthUnit, string])[] = [['mm', '밀리미터 (mm)'], ['cm', '센티미터 (cm)'], ['inch', '인치 (inch)']];

interface OpenOptionsDialogProps {
  dialog: Extract<Dialog, { name: 'open-options' }>;
  onCancel(): void;
  onConfirm(options: OpenOptions): void;
}

export function OpenOptionsDialog({ dialog, onCancel, onConfirm }: OpenOptionsDialogProps) {
  const { needsUnits, sizes, message } = dialog;
  const [choice, setChoice] = useState(needsUnits ? '' : sizes[0] ?? '');
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const choices = needsUnits ? UNITS : sizes.map((size) => [size, size] as const);
  const unit = UNITS.find(([value]) => value === choice)?.[0];
  const confirm = () => onConfirm(needsUnits && unit ? { units: unit } : { size: choice });
  return (
    <dialog ref={ref} className={styles.dialog} aria-labelledby="open-options-title" onCancel={onCancel}>
      <form onSubmit={(event) => { event.preventDefault(); confirm(); }}>
        <h2 id="open-options-title">{needsUnits ? '길이 단위 선택' : '사이즈 선택'}</h2>
        <p>{message}</p>
        <select aria-label={needsUnits ? '길이 단위' : '사이즈'} value={choice} onChange={(event) => setChoice(event.target.value)}>
          {/* A wrong unit would scale every change, so none is suggested. */}
          {needsUnits && <option value="" disabled>단위를 고르세요</option>}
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
