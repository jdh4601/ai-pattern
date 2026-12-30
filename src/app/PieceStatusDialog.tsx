import { useEffect, useRef, useState } from 'react';

import { PatternPreview } from '../canvas';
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
}

const SOURCES: Readonly<Record<NonNullable<PatternPiece['upSource']>, string>> = {
  neck: '위아래: 목·어깨로 확인', shape: '위아래: 밑단 모양으로 확인', user: '위아래: 직접 지정',
  convention: '위아래: 도면에 그려진 방향', guess: '위아래: 모름',
};

interface RowProps { pattern: Pattern; state: PieceState; turn: Turn | undefined; onTurn(turn: Turn): void }

function Row({ pattern, state, turn, onTurn }: RowProps) {
  const { piece, changes, reason, needsDirection, canTurn } = state;
  const status = needsDirection ? '방향 확인 필요' : changes.length > 0 ? `수정 가능: ${changes.join(', ')}` : '수정할 수 없음';
  return (
    <li className={styles.row} aria-label={piece.name}>
      <span className={styles.drawing}><PatternPreview pattern={{ ...pattern, pieces: [piece] }} /></span>
      <span className={styles.text}>
        <strong>{piece.name}</strong>
        <span>{status}</span>
        {reason && <span className={styles.detail}>{reason}</span>}
        {!reason && piece.upSource && <span className={styles.detail}>{SOURCES[piece.upSource]}</span>}
      </span>
      {canTurn && (
        <select aria-label={`${piece.name} 위아래`} value={turn ?? (needsDirection ? '' : 'keep')} onChange={(event) => onTurn(event.target.value as Turn)}>
          {needsDirection && <option value="" disabled>확인해 주세요</option>}
          <option value="keep">그림의 위쪽이 맞음</option>
          <option value="flip">그림의 위아래가 반대</option>
        </select>
      )}
    </li>
  );
}

/** Lists what can be changed on each piece, and asks which end is up where the drawing does not show it. */
export function PieceStatusDialog({ pattern, states, onCancel, onConfirm }: PieceStatusDialogProps) {
  const [turns, setTurns] = useState<Readonly<Record<string, Turn>>>({});
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  // Keeping a direction only says something new when it was not known.
  const answered = states.filter(({ piece, needsDirection }) => turns[piece.id] === 'flip' || (needsDirection && turns[piece.id] === 'keep'));
  const confirm = () => onConfirm(Object.fromEntries(answered.map(({ piece }) => [piece.id, directionOf(piece, turns[piece.id] === 'flip')])));
  const needsAnswer = states.some(({ needsDirection }) => needsDirection);
  return (
    <dialog ref={ref} className={`${dialogStyles.dialog} ${styles.dialog}`} aria-labelledby="pieces-title" onCancel={onCancel}>
      <form onSubmit={(event) => { event.preventDefault(); confirm(); }}>
        <h2 id="pieces-title">조각 상태</h2>
        <p>{needsAnswer
          ? '도면만으로 위아래를 알 수 없는 조각이 있습니다. 확인한 조각만 기장을 바꿀 수 있습니다. 위쪽은 목, 허리, 소매산 쪽입니다.'
          : '조각마다 할 수 있는 수정입니다. 위쪽은 목, 허리, 소매산 쪽입니다.'}</p>
        <ul className={styles.list}>
          {[...states].sort((a, b) => Number(b.needsDirection) - Number(a.needsDirection)).map((state) => (
            <Row key={state.piece.id} pattern={pattern} state={state} turn={turns[state.piece.id]}
              onTurn={(turn) => setTurns({ ...turns, [state.piece.id]: turn })} />
          ))}
        </ul>
        <div className={dialogStyles.actions}>
          <button type="button" onClick={onCancel}>닫기</button>
          <button type="submit" disabled={answered.length === 0}>적용</button>
        </div>
      </form>
    </dialog>
  );
}
