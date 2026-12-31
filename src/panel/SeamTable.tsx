import type { SeamCheck, SeamKind, SeamQuestion, SeamStatus } from '../shared/pattern';
import styles from './SeamTable.module.css';

export const SEAM_KINDS: Readonly<Record<SeamKind, string>> = {
  side: '옆선', shoulder: '어깨선', 'armhole-cap': '암홀·소매산', 'neck-collar': '목둘레·카라',
  underarm: '소매 밑선', inseam: '안솔기', outseam: '바깥솔기',
};

/** A mark and words, so the status does not depend on colour. */
const STATUS: Readonly<Record<SeamStatus, string>> = { ok: '✓ 맞음', warning: '! 확인 필요', unresolved: '× 맞지 않음' };
const ORDER: readonly SeamStatus[] = ['ok', 'warning', 'unresolved'];

const mm = (value: number): string => value.toFixed(1);
const lengths = ({ a, b }: { a: number; b: number }): string => `${mm(a)} / ${mm(b)}`;

/** A new corner inside a seam asks for a look, and never means that the seam does not match. */
const statusOf = ({ status, bend }: SeamCheck): SeamStatus => (status === 'ok' && bend && bend.status !== 'ok' ? 'warning' : status);

/** A collar is judged against its first ratio to the neck, so its lengths may differ while it is right. */
const labelOf = ({ pair, after }: SeamCheck, status: SeamStatus): string =>
  (status === 'ok' && pair.kind === 'neck-collar' && mm(after.difference) !== '0.0' ? '✓ 원본 비율 유지' : STATUS[status]);

const namesOf = ({ pair }: SeamCheck): readonly string[] => [...new Set([...pair.a, ...pair.b].map(({ pieceName }) => pieceName))];

/** The style name at the front of every piece, cut at a space or a mark. */
function sharedStart(names: readonly string[]): string {
  const [first = '', ...rest] = [...new Set(names)];
  if (rest.length === 0) return '';
  let end = 0;
  while (end < first.length && rest.every((name) => name[end] === first[end])) end += 1;
  const cut = first.slice(0, end).search(/[ _-][^ _-]*$/) + 1;
  return rest.every((name) => name.length > cut) ? first.slice(0, cut) : '';
}

/** The middle of the first side, where the seam is drawn. */
function middleOf({ pair }: SeamCheck): { x: number; y: number } {
  const points = pair.a.flatMap((part) => part.points);
  const mean = (axis: 'x' | 'y') => points.reduce((sum, point) => sum + point[axis], 0) / (points.length || 1);
  return { x: mean('x'), y: mean('y') };
}

/** Seams that would read the same, such as the two side seams, are named by their place or else numbered. */
function namesInTable(seams: readonly SeamCheck[]): ReadonlyMap<string, string> {
  const groups = new Map<string, SeamCheck[]>();
  for (const seam of seams) {
    const key = `${seam.pair.kind} ${namesOf(seam).join()}`;
    groups.set(key, [...(groups.get(key) ?? []), seam]);
  }
  return new Map([...groups.values()].flatMap((group) => {
    const name = SEAM_KINDS[group[0]!.pair.kind];
    if (group.length === 1) return [[group[0]!.pair.id, name] as const];
    const middles = group.map(middleOf);
    const spread = (axis: 'x' | 'y') => Math.max(...middles.map((m) => m[axis])) - Math.min(...middles.map((m) => m[axis]));
    const isAcross = spread('x') >= spread('y');
    const places = isAcross ? ['도면 왼쪽', '도면 오른쪽'] : ['도면 위', '도면 아래'];
    const ordered = [...group].sort((a, b) => (isAcross ? middleOf(a).x - middleOf(b).x : middleOf(b).y - middleOf(a).y));
    return ordered.map((seam, i) => [seam.pair.id, `${name} (${group.length === 2 ? places[i] : i + 1})`] as const);
  }));
}

const largest = (sections: SeamCheck['sections']): number =>
  sections.reduce((found, { after }) => (Math.abs(after.difference) > Math.abs(found) ? after.difference : found), 0);

/** Which side has notches that the other side does not answer. */
function lonelyNotches({ pair, unmatchedNotches }: SeamCheck, start: string): readonly string[] {
  if (!unmatchedNotches) return [];
  const sides = (['a', 'b'] as const).filter((side) => unmatchedNotches[side] > 0)
    .map((side) => `${pair[side].map(({ pieceName }) => pieceName.slice(start.length)).join(' + ')} ${unmatchedNotches[side]}개`);
  return sides.length > 0 ? [`짝 없는 노치: ${sides.join(', ')}`] : [];
}

function SeamItem({ seam, start, name }: { seam: SeamCheck; start: string; name: string }) {
  const { before, after, joints, bend, note } = seam;
  const status = statusOf(seam);
  const notes = [
    ...lonelyNotches(seam, start),
    ...(seam.sections.length > 1 ? [`노치 구간 ${seam.sections.length}개 중 최대 차이 ${mm(largest(seam.sections))} mm`] : []),
    ...joints.filter((joint) => joint.status !== 'ok').map(({ at, change }) => `${at} 각도 ${mm(Math.abs(change))}° 변화`),
    ...(bend && bend.status !== 'ok' ? [`${bend.isFromOriginal ? '원본보다 ' : ''}봉제선 안쪽 ${bend.isFromOriginal ? '' : '새 '}꺾임 ${mm(Math.abs(bend.change))}°`] : []),
    ...(seam.isCloser || bend?.isCloser ? ['전에 생긴 차이를 줄이는 수정입니다.'] : []),
    ...(note ? [note] : []),
  ];
  return (
    <li className={styles.item} aria-label={name}>
      <div className={styles.head}>
        <strong>{name}</strong>
        <span className={status === 'ok' ? styles.status : `${styles.status} ${styles.check}`}>{labelOf(seam, status)}</span>
      </div>
      <div>{seam.isFromOriginal ? '원본' : '수정 전'} {lengths(before)} → 수정 후 {lengths(after)} mm · 차이 {mm(after.difference)} mm</div>
      <div className={styles.detail}>{namesOf(seam).map((name) => name.slice(start.length)).join(' · ')}</div>
      {notes.map((text) => <div key={text} className={styles.detail}>{text}</div>)}
    </li>
  );
}

/** The seams that a change touches, the ones to look at first, and the seams that the drawing does not prove. */
export function SeamTable({ seams, questions }: { seams: readonly SeamCheck[]; questions: readonly SeamQuestion[] }) {
  if (seams.length === 0 && questions.length === 0) return null;
  const start = sharedStart(seams.flatMap(namesOf));
  const names = namesInTable(seams);
  const sorted = [...seams].sort((a, b) => ORDER.indexOf(statusOf(b)) - ORDER.indexOf(statusOf(a)));
  const wrong = sorted.filter((seam) => statusOf(seam) !== 'ok');
  const matching = sorted.filter((seam) => statusOf(seam) === 'ok');
  const list = (shown: readonly SeamCheck[]) =>
    <ul className={styles.list}>{shown.map((seam) => <SeamItem key={seam.pair.id} seam={seam} start={start} name={names.get(seam.pair.id) ?? ''} />)}</ul>;
  return (
    <section className={styles.seams}>
      <h4 className={styles.title}>봉제선</h4>
      {wrong.length > 0 && list(wrong)}
      {matching.length > 0 && (
        <details>
          <summary>맞는 봉제선 {matching.length}개</summary>
          {list(matching)}
        </details>
      )}
      {questions.length > 0 && (
        <ul className={styles.questions} aria-label="확인하지 못한 봉제선">
          {questions.map(({ kind, reason }, i) => <li key={`${i}-${reason}`}>{SEAM_KINDS[kind]}: {reason}</li>)}
        </ul>
      )}
    </section>
  );
}
