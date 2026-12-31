import type { SeamCheck, SeamKind, SeamQuestion, SeamStatus } from '../shared/pattern';
import styles from './SeamTable.module.css';

export const SEAM_KINDS: Readonly<Record<SeamKind, string>> = {
  side: '옆선', shoulder: '어깨선', 'armhole-cap': '암홀·소매산', 'neck-collar': '목둘레·카라',
  underarm: '소매 밑선', inseam: '안솔기', outseam: '바깥솔기',
};

/** A mark and words, so the status does not depend on colour. */
const STATUS: Readonly<Record<SeamStatus, string>> = { ok: '✓ 맞음', warning: '! 확인 필요', unresolved: '✕ 맞지 않음' };
const ORDER: readonly SeamStatus[] = ['ok', 'warning', 'unresolved'];

const mm = (value: number): string => value.toFixed(1);
const lengths = ({ a, b }: { a: number; b: number }): string => `${mm(a)} / ${mm(b)}`;

function SeamRow({ seam }: { seam: SeamCheck }) {
  const { pair, before, after, joints, bend, note } = seam;
  const names = [...new Set([...pair.a, ...pair.b].map(({ pieceName }) => pieceName))].join(' · ');
  const status = bend && ORDER.indexOf(bend.status) > ORDER.indexOf(seam.status) ? bend.status : seam.status;
  const notes = [
    ...joints.filter((joint) => joint.status !== 'ok').map(({ at, change }) => `${at} 각도 ${mm(Math.abs(change))}° 변화`),
    ...(bend && bend.status !== 'ok' ? [`봉제선 안쪽 새 꺾임 ${mm(Math.abs(bend.change))}°`] : []),
    ...(note ? [note] : []),
  ];
  return (
    <tr>
      <th scope="row">
        {SEAM_KINDS[pair.kind]}
        <span className={styles.detail}>{names}</span>
        {notes.map((text) => <span key={text} className={styles.detail}>{text}</span>)}
      </th>
      <td>{lengths(before)}</td>
      <td>{lengths(after)}</td>
      <td>{mm(after.difference)}</td>
      <td className={status === 'ok' ? undefined : styles.check}>{STATUS[status]}</td>
    </tr>
  );
}

/** The seams that a change touches, before and after, and the seams that the drawing does not prove. */
export function SeamTable({ seams, questions }: { seams: readonly SeamCheck[]; questions: readonly SeamQuestion[] }) {
  if (seams.length === 0 && questions.length === 0) return null;
  return (
    <section className={styles.seams}>
      <h4 className={styles.title}>봉제선 (mm)</h4>
      {seams.length > 0 && (
        <table className={styles.table}>
          <thead>
            <tr><th scope="col">짝</th><th scope="col">수정 전</th><th scope="col">수정 후</th><th scope="col">차이</th><th scope="col">상태</th></tr>
          </thead>
          <tbody>{seams.map((seam) => <SeamRow key={seam.pair.id} seam={seam} />)}</tbody>
        </table>
      )}
      {questions.length > 0 && (
        <ul className={styles.questions} aria-label="확인하지 못한 봉제선">
          {questions.map(({ kind, reason }, i) => <li key={`${i}-${reason}`}>{SEAM_KINDS[kind]}: {reason}</li>)}
        </ul>
      )}
    </section>
  );
}
