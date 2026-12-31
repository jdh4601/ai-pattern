import { useState } from 'react';

import { SEAM_KINDS } from '../panel/SeamTable';
import type { EdgeRef, MeasuredSeam, Pattern, SeamKind, SeamPair, SeamPart, SeamQuestion, UncheckedSeam } from '../shared/pattern';
import type { OriginalGap } from './original-gaps';
import { describeSide, pickedParts } from './seam-parts';
import styles from './SeamPairDialog.module.css';

interface SeamPairDialogProps {
  pattern: Pattern;
  questions: readonly SeamQuestion[];
  /** The pairs that the user has confirmed, which can be taken back. */
  confirmed: readonly MeasuredSeam[];
  onRemove(pair: SeamPair): void;
  /** Differences that the opened drawing already has. */
  originals?: readonly OriginalGap[];
  /** Seams that are not compared at all, such as a hood or a cuff. */
  unchecked?: readonly UncheckedSeam[];
  /** The lines selected on the drawing now. */
  selection: readonly EdgeRef[];
  isBusy: boolean;
  /** What to tell before the pair is made, such as a line that another pair would lose. */
  cautions(kind: SeamKind, a: readonly SeamPart[], b: readonly SeamPart[]): readonly string[];
  /** Returns why the lines cannot be a seam, or null. */
  onConfirm(kind: SeamKind, a: readonly SeamPart[], b: readonly SeamPart[]): string | null;
  onClose(): void;
}

type Sides = readonly [readonly SeamPart[], readonly SeamPart[]];
const NOTHING: Sides = [[], []];
const SIDES = ['첫째', '둘째'] as const;

type QuestionFormProps = Omit<SeamPairDialogProps, 'confirmed' | 'onRemove' | 'originals' | 'unchecked'>;

function QuestionForm({ pattern, questions, selection, isBusy, cautions, onConfirm, onClose }: QuestionFormProps) {
  const [asked, setAsked] = useState(0);
  const [option, setOption] = useState<number | null>(null);
  const [picked, setPicked] = useState<Sides>(NOTHING);
  const [problem, setProblem] = useState<string | null>(null);
  /** The warnings shown for the lines now chosen. Choosing other lines takes them away. */
  const [warnings, setWarnings] = useState<readonly string[]>([]);
  const question = questions[asked] ?? questions[0];
  if (!question) return null;

  const clear = () => { setProblem(null); setWarnings([]); };
  const reset = () => { setOption(null); setPicked(NOTHING); clear(); };
  const choice = option === null ? undefined : question.options?.[option];
  const [a, b] = choice ? [choice.a, choice.b] : picked;
  const lines = pickedParts(pattern, selection, question.candidates);

  const put = (side: 0 | 1) => {
    setOption(null);
    clear();
    setPicked(side === 0 ? [lines, picked[1]] : [picked[0], lines]);
  };
  const confirm = () => {
    const kind = choice?.kind ?? question.kind;
    const found = warnings.length > 0 ? [] : cautions(kind, a, b);
    if (found.length > 0) { setWarnings(found); return; }
    const failure = onConfirm(kind, a, b);
    if (failure === null) { reset(); setAsked(0); } else setProblem(failure);
  };

  return (
    <>
      {questions.length > 1 && (
        <select aria-label="확인할 봉제선" value={questions.indexOf(question)}
          onChange={(event) => { setAsked(Number(event.target.value)); reset(); }}>
          {questions.map(({ kind }, i) => <option key={i} value={i}>{i + 1}. {SEAM_KINDS[kind]}{questions[i]!.isOptional ? ' (선택)' : ''}</option>)}
        </select>
      )}
      <p>{question.reason}</p>
      {question.options?.map((pair, i) => (
        <label key={pair.id} className={styles.option}>
          <input type="radio" name="seam-option" checked={option === i} onChange={() => { setOption(i); clear(); }} />
          {describeSide(pair.a)} ↔ {describeSide(pair.b)}
        </label>
      ))}
      <p className={styles.help}>직접 고르려면 도면에서 선을 누른 뒤 담기를 누르세요.</p>
      {SIDES.map((side, i) => (
        <div key={side} className={styles.side}>
          <button type="button" disabled={lines.length === 0} onClick={() => put(i as 0 | 1)}>고른 선을 {side} 쪽에 담기</button>
          <span>{picked[i]!.length > 0 ? describeSide(picked[i]!) : '담은 선 없음'}</span>
        </div>
      ))}
      {problem && <p role="alert">{problem}</p>}
      {warnings.length > 0 && <div role="alert">{warnings.map((text) => <p key={text}>! {text}</p>)}</div>}
      <div className={styles.actions}>
        <button type="button" onClick={onClose}>닫기</button>
        <button type="button" disabled={isBusy || a.length === 0 || b.length === 0} onClick={confirm}>{warnings.length > 0 ? '그래도 확인' : '이 짝으로 확인'}</button>
      </div>
    </>
  );
}

function ConfirmedList({ confirmed, isBusy, onRemove }: Pick<SeamPairDialogProps, 'confirmed' | 'isBusy' | 'onRemove'>) {
  if (confirmed.length === 0) return null;
  return (
    <>
      <h3 id="confirmed-title">확인한 짝</h3>
      <ul aria-labelledby="confirmed-title" className={styles.confirmed}>
        {confirmed.map(({ pair }) => (
          <li key={pair.id}>
            <span>{SEAM_KINDS[pair.kind]}: {describeSide(pair.a)} ↔ {describeSide(pair.b)}</span>
            <button type="button" disabled={isBusy} aria-label={`${SEAM_KINDS[pair.kind]} 짝 지우기`} onClick={() => onRemove(pair)}>지우기</button>
          </li>
        ))}
      </ul>
    </>
  );
}

function OriginalGaps({ originals = [] }: Pick<SeamPairDialogProps, 'originals'>) {
  if (originals.length === 0) return null;
  return (
    <>
      <h3 id="original-title">원본에 있던 차이</h3>
      <p className={styles.help}>확인할 점: 의도한 이세나 여유인지 확인해 주세요. 수정할 때는 새로 생긴 차이만 판정합니다.</p>
      <ul aria-labelledby="original-title" className={styles.confirmed}>
        {originals.map(({ id, text }) => <li key={id}>{text}</li>)}
      </ul>
    </>
  );
}

function UncheckedList({ unchecked = [] }: Pick<SeamPairDialogProps, 'unchecked'>) {
  if (unchecked.length === 0) return null;
  return (
    <>
      <h3 id="unchecked-title">검사하지 않은 봉제선</h3>
      <ul aria-labelledby="unchecked-title" className={styles.confirmed}>
        {unchecked.map(({ part, message }) => <li key={`${part}-${message}`}>{message}</li>)}
      </ul>
    </>
  );
}

/** Stays beside the drawing instead of covering it, so that lines can be picked there. */
export function SeamPairDialog({ confirmed, onRemove, originals, unchecked, ...form }: SeamPairDialogProps) {
  return (
    <div role="dialog" aria-labelledby="seam-title" className={styles.box}>
      <h2 id="seam-title">봉제선 짝 확인</h2>
      {form.questions.length > 0 ? <QuestionForm {...form} /> : (
        <div className={styles.actions}><button type="button" onClick={form.onClose}>닫기</button></div>
      )}
      <ConfirmedList confirmed={confirmed} isBusy={form.isBusy} onRemove={onRemove} />
      <OriginalGaps originals={originals} />
      <UncheckedList unchecked={unchecked} />
    </div>
  );
}
