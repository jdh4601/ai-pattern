import { formatCm } from '../../shared/measure';
import type { Pattern, PatternPiece, PatternSession, Point, SeamCheck, SeamPair } from '../../shared/pattern';
import { distance, last } from '../geometry';
import { provenSeams, SEAM } from '../seams/check';
import { isStraighter } from '../seams/kink';
import { worst } from '../seams/limits';
import { readSeams } from '../seams/shape';
import { judgeGap } from '../seams/since';
import { walk } from '../seams/walk';
import { ATTACHED, gapTo } from './field';
import { AT_NOTCH, NEAR_SHOULDER } from './seam-shift';

/** A cap notch follows the seam only when it meets the shoulder seam, not when it meets a notch beside it. */
function sleeveNote(before: PatternSession, caps: readonly SeamPair[], isWhole: boolean, move: string): string {
  const matches = caps.flatMap((cap) => walk(before.pattern, cap).matches);
  if (!isWhole || !matches.length) return `소매의 노치는 옮기지 않았습니다. 어깨선에 맞춘 노치라면 ${move} 옮겨 주세요.`;
  if (matches.some(({ a }) => a.notch === null)) return `소매산의 어깨 노치도 ${move} 옮겼습니다.`;
  return '소매산 노치는 몸판 암홀의 노치와 맞으므로, 어깨선 위치를 바꾼 것 때문에 소매산 노치를 더 옮기지는 않았습니다. 소매산에 어깨선 자리를 따로 표시했다면 새 어깨선에 맞춰 주세요.';
}

/** Lines between two notches stay, so their distance from the seam changes. */
export function gapNotes(pieces: readonly PatternPiece[], after: Pattern): string[] {
  return pieces.flatMap((piece) => {
    const shoulders = readSeams(piece)?.shoulders ?? [];
    const next = after.pieces.find(({ id }) => id === piece.id);
    if (!next) return [];
    const gaps = piece.internalLines.flatMap((line, i) => shoulders.flatMap(({ points }) => {
      const ends = [line[0]!, last(line)];
      const isMarked = line.length > 1 && line.every((p) => gapTo(points, p) <= NEAR_SHOULDER) &&
        ends.every((p) => gapTo(piece.outline, p) <= ATTACHED) &&
        ends.some((p) => piece.notches.some((notch) => distance(p, notch) <= AT_NOTCH));
      if (!isMarked) return [];
      const moved = points.map((p) => next.outline[piece.outline.indexOf(p)]!); // the shoulder is part of the outline
      const middle = (path: readonly Point[]) => ({ x: (path[0]!.x + last(path).x) / 2, y: (path[0]!.y + last(path).y) / 2 });
      // Another change may have moved the line along with the piece.
      return [`${formatCm(gapTo(points, middle(line)))}cm에서 ${formatCm(gapTo(moved, middle(next.internalLines[i] ?? line)))}cm`];
    }));
    return [...new Set(gaps)].map((gap) =>
      `‘${piece.name}’의 노치에서 시작하는 내부선은 그대로 두어 어깨선과의 간격이 ${gap}로 바뀝니다. 어깨선을 따라야 하는 선이면 함께 옮겨 주세요.`);
  });
}

export function shiftNotes(before: PatternSession, mm: number, isWhole: boolean): string[] {
  const move = `${Math.abs(mm)}mm ${mm > 0 ? '앞으로' : '뒤로'}`;
  const caps = provenSeams(before).filter(({ kind }) => kind === 'armhole-cap');
  return [sleeveNote(before, caps, isWhole, move), `카라의 노치는 옮기지 않았습니다. 어깨선에 맞춘 노치라면 ${move} 옮겨 주세요.`,
    '어깨선과 나란한 내부선이 외곽선에서 끝나면 함께 옮겼습니다. 용도를 확인해 주세요.'];
}

/** The strip is sewn to the other body unchanged, so a corner that was at the seam is now beside it. It is no new kink. */
export function settleCorners(seams: readonly SeamCheck[]): { seams: readonly SeamCheck[]; notes: readonly string[] } {
  const notes = new Set<string>();
  const settled = seams.map((seam): SeamCheck => {
    if (seam.pair.kind !== 'shoulder') return seam;
    const joints = seam.joints.map((joint) => {
      if (joint.status === 'ok' || !isStraighter(joint)) return joint;
      notes.add(`${joint.at}에 원래 있던 이음각(${joint.before.toFixed(1)}°)의 모서리가 새 어깨선 옆에 그대로 남습니다. 새로 생긴 꺾임이 아닙니다.`);
      return { ...joint, status: 'ok' as const };
    });
    const lengths = [seam, ...seam.sections].map((gap) => judgeGap(gap, SEAM));
    return { ...seam, joints, status: worst([...lengths, ...joints.map(({ status }) => status), ...(seam.note ? ['warning' as const] : [])]) };
  });
  return { seams: settled, notes: [...notes] };
}
