import { useEffect, useRef, useState } from 'react';

import { PatternPreview } from '../canvas';
import { isCollar, isUnconfirmed } from '../core/piece-kind';
import type { Pattern, PatternPiece, UpDirection } from '../shared/pattern';
import { directionOf, type PieceState } from './piece-states';

import dialogStyles from './App.module.css';
import styles from './PieceStatusDialog.module.css';

type Turn = 'keep' | 'flip';
interface PieceStatusDialogProps {
  pattern: Pattern;
  states: readonly PieceState[];
  onCancel(): void;
  onConfirm(pieceUp: Readonly<Record<string, UpDirection>>): void;
  /** The answer is being saved, so it cannot be given again. */
  isSaving?: boolean;
}

const SOURCES: Readonly<Record<NonNullable<PatternPiece['upSource']>, string>> = {
  neck: '위아래: 목·어깨로 확인', shape: '위아래: 암홀, 소매산, 밑위 모양으로 확인', user: '위아래: 직접 지정',
  convention: '위아래: 다른 조각을 보고 추정', guess: '위아래: 모름',
};

const HINTS: Readonly<Record<NonNullable<PatternPiece['upHint']>, string>> = {
  shape: '위아래: 조각의 종류를 몰라 모양만 보고 표시한 방향', grainline: '위아래: 식서선만 보고 표시한 방향',
};
const sourceOf = ({ upSource, upHint }: PatternPiece): string | null => (upHint ? HINTS[upHint] : upSource ? SOURCES[upSource] : null);

interface RowProps { pattern: Pattern; state: PieceState; turn: Turn | undefined; onTurn(turn: Turn): void }

function Row({ pattern, state, turn, onTurn }: RowProps) {
  const { piece, changes, reason, refused, needsDirection, isSuggested, canTurn } = state;
  const source = sourceOf(piece);
  const status = needsDirection ? '방향 확인 필요' : changes.length > 0 ? `수정 가능: ${changes.join(', ')}` : '수정할 수 없음';
  return (
    <li className={styles.row} aria-label={piece.name}>
      <span className={styles.picture}>
        {!isCollar(piece) && <span aria-hidden="true">▲ 위{isUnconfirmed(piece) && '?'}</span>}
        <span className={styles.drawing}><PatternPreview pattern={{ ...pattern, pieces: [piece] }} /></span>
      </span>
      <span className={styles.text}>
        <strong>{piece.name}</strong>
        <span>{status}</span>
        {reason && <span className={styles.detail}>{reason}</span>}
        {refused.map(({ changes: names, reason: message }) => (
          <span key={message} className={styles.detail}>할 수 없는 수정: {names.join(', ')}. {message}</span>
        ))}
        {(!reason || isSuggested) && source && <span className={styles.detail}>{source}</span>}
      </span>
      {canTurn && (
        <select aria-label={`${piece.name} 위아래`} value={turn ?? (needsDirection ? '' : 'keep')} onChange={(event) => onTurn(event.target.value as Turn)}>
          {needsDirection && <option value="" disabled>{isSuggested && !piece.upHint ? '추정: 위쪽이 맞음 (미확정)' : '확인해 주세요'}</option>}
          <option value="keep">그림의 위쪽이 맞음</option>
          <option value="flip">그림의 위아래가 반대</option>
        </select>
      )}
    </li>
  );
}

/** Lists what can be changed on each piece, and asks which end is up where the drawing does not show it. */
export function PieceStatusDialog({ pattern, states, onCancel, onConfirm, isSaving = false }: PieceStatusDialogProps) {
  const [turns, setTurns] = useState<Readonly<Record<string, Turn>>>({});
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  // Keeping a direction only says something new when it was not known.
  const answered = states.filter(({ piece, needsDirection }) => turns[piece.id] === 'flip' || (needsDirection && turns[piece.id] === 'keep'));
  const suggested = states.filter(({ isSuggested }) => isSuggested);
  /** Answers that were already given are kept. */
  const acceptSuggestions = () => setTurns({ ...Object.fromEntries(suggested.map(({ piece }) => [piece.id, 'keep' as const])), ...turns });
  const confirm = () => onConfirm(Object.fromEntries(answered.map(({ piece }) => [piece.id, directionOf(piece, turns[piece.id] === 'flip')])));
  const needsAnswer = states.some(({ needsDirection }) => needsDirection);
  const unreadable = pattern.unreadable ?? [];
  return (
    <dialog ref={ref} className={`${dialogStyles.dialog} ${styles.dialog}`} aria-labelledby="pieces-title" onCancel={onCancel}>
      <form onSubmit={(event) => { event.preventDefault(); confirm(); }}>
        <h2 id="pieces-title">조각 상태</h2>
        <p>{needsAnswer
          ? '조각의 종류를 알 수 없거나 목, 어깨, 암홀처럼 위쪽을 보여 주는 부위가 뚜렷하지 않으면 밑단 대신 허리를 자를 수 있어 방향을 먼저 묻습니다. ‘방향 확인 필요’ 조각의 그림에서 위쪽이 목, 허리, 소매산 쪽인지 확인해 주세요. 반대이면 ‘그림의 위아래가 반대’를 고르세요. 확인한 조각만 수정할 수 있습니다.'
          : '조각마다 할 수 있는 수정입니다. 위쪽은 목, 허리, 소매산 쪽입니다.'}</p>
        {suggested.length > 0 && (
          <button type="button" className={styles.accept} onClick={acceptSuggestions}>
            {suggested.some(({ piece }) => piece.upHint)
              ? `그림의 방향이 모두 맞으면 ${suggested.length}개를 한 번에 선택`
              : `추정한 ${suggested.length}개 모두 ‘그림의 위쪽이 맞음’으로 선택`}
          </button>
        )}
        <ul className={styles.list}>
          {[...states].sort((a, b) => Number(b.needsDirection) - Number(a.needsDirection)).map((state) => (
            <Row key={state.piece.id} pattern={pattern} state={state} turn={turns[state.piece.id]}
              onTurn={(turn) => setTurns({ ...turns, [state.piece.id]: turn })} />
          ))}
          {unreadable.map(({ name, message }) => (
            <li key={`unreadable/${name}`} className={styles.row} aria-label={name}>
              <span className={styles.picture} />
              <span className={styles.text}>
                <strong>{name}</strong>
                <span>수정할 수 없음</span>
                <span className={styles.detail}>{message}</span>
              </span>
            </li>
          ))}
        </ul>
        {needsAnswer && answered.length > 0 && <p>적용을 누르면 {answered.length}개 조각의 방향을 확정합니다.</p>}
        <div className={dialogStyles.actions}>
          <button type="button" onClick={onCancel}>닫기</button>
          <button type="submit" disabled={isSaving || answered.length === 0}>적용</button>
        </div>
      </form>
    </dialog>
  );
}
