import { formatCm } from '../../shared/measure';
import type { Pattern, PatternSession, SeamCheck, SeamPair } from '../../shared/pattern';
import { distance, last } from '../geometry';
import { provenSeams, SEAM } from '../seams/check';
import { isStraighter } from '../seams/kink';
import { statusOf, worst } from '../seams/limits';
import type { SeamShape } from '../seams/shape';
import { walk } from '../seams/walk';
import { ATTACHED, gapTo } from './field';
import { AT_NOTCH, NEAR_SHOULDER } from './seam-shift';

/** A cap notch follows the seam only when it meets the shoulder seam, not when it meets a notch beside it. */
function sleeveNote(before: PatternSession, caps: readonly SeamPair[], isWhole: boolean, move: string): string {
  const matches = caps.flatMap((cap) => walk(before.pattern, cap).matches);
  if (!isWhole || !matches.length) return `소매의 노치는 옮기지 않았습니다. 어깨선에 맞춘 노치라면 ${move} 옮겨 주세요.`;
  if (matches.some(({ a }) => a.notch === null)) return `소매산의 어깨 노치도 ${move} 옮겼습니다.`;
  return '소매산의 노치는 몸판 암홀의 노치와 맞으므로 옮기지 않았습니다. 소매산에 어깨선 자리를 따로 표시했다면 새 어깨선에 맞춰 주세요.';
}

/** Lines between two notches stay, so their distance from the seam changes. */
function gapNotes(shapes: readonly SeamShape[], after: Pattern): string[] {
  return shapes.flatMap(({ piece, shoulders }) => {
    const next = after.pieces.find(({ id }) => id === piece.id);
    if (!next) return [];
    const gaps = piece.internalLines.flatMap((line) => shoulders.flatMap(({ points }) => {
      const ends = [line[0]!, last(line)];
      const isMarked = line.length > 1 && line.every((p) => gapTo(points, p) <= NEAR_SHOULDER) &&
        ends.every((p) => gapTo(piece.outline, p) <= ATTACHED) &&
        ends.some((p) => piece.notches.some((notch) => distance(p, notch) <= AT_NOTCH));
      if (!isMarked) return [];
      const moved = points.map((p) => next.outline[piece.outline.indexOf(p)]!); // the shoulder is part of the outline
      const middle = { x: (ends[0]!.x + ends[1]!.x) / 2, y: (ends[0]!.y + ends[1]!.y) / 2 };
      return [`${formatCm(gapTo(points, middle))}cm에서 ${formatCm(gapTo(moved, middle))}cm`];
    }));
    return [...new Set(gaps)].map((gap) =>
      `‘${piece.name}’의 노치에서 시작하는 내부선은 그대로 두어 어깨선과의 간격이 ${gap}로 바뀝니다. 어깨선을 따라야 하는 선이면 함께 옮겨 주세요.`);
  });
}

export function shiftNotes(before: PatternSession, after: PatternSession, shapes: readonly SeamShape[], mm: number, isWhole: boolean): string[] {
  const move = `${Math.abs(mm)}mm ${mm > 0 ? '앞으로' : '뒤로'}`;
  const caps = provenSeams(before).filter(({ kind }) => kind === 'armhole-cap');
  return [sleeveNote(before, caps, isWhole, move), `카라의 노치는 옮기지 않았습니다. 어깨선에 맞춘 노치라면 ${move} 옮겨 주세요.`,
    '어깨선과 나란한 내부선이 외곽선에서 끝나면 함께 옮겼습니다. 용도를 확인해 주세요.', ...gapNotes(shapes, after.pattern)];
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
    const lengths = [seam, ...seam.sections].map(({ newGap }) => statusOf(newGap, SEAM));
    return { ...seam, joints, status: worst([...lengths, ...joints.map(({ status }) => status), ...(seam.note ? ['warning' as const] : [])]) };
  });
  return { seams: settled, notes: [...notes] };
}
