import { formatCollarRatio } from '../shared/collar';
import { formatCm, formatNeckCollarDifference } from '../shared/measure';
import type { Measurements, PatternPiece, PatternSession, Point } from '../shared/pattern';
import { cuffSize } from './cuff';
import { gapNotes } from './fit/seam-notes';
import { capFrameOf } from './fit/sleeve-cap';
import { distance, dot, last, length } from './geometry';
import { checkSeams, provenSeams } from './seams/check';
import { checkLengthSides } from './seams/length';
import { readSeams } from './seams/shape';
import { originOf } from './seams/since';
import { followed } from './seams/walk';
import { hasUnderarm } from './width-shape';

/**
 * What a change has to tell with a measurement. The sentence is written after the last step, from the first and the last
 * drawing, because the measurements between two steps of a compound are of no use to anyone.
 */
export type Measured =
  | { kind: 'cap-left' | 'cap-fitted' | 'cap-widened' | 'sleeve-cap' | 'sleeve-width' | 'width-unfitted' | 'body-width' | 'cap-gap' | 'line-gap' | 'side-kink' | 'cuff-slid' | 'cuff-kept'; pieceNames: readonly string[] }
  | { kind: 'cap-asked'; mm: number; pieceNames: readonly string[] }
  | { kind: 'neck' }
  | { kind: 'collar-ratio'; ratio: number };

/** Millimetres by which a collar may miss the ratio and still be said to have it. */
const SAME_LENGTH = 0.5;
export const CUT_LINE_NOTE = '재단선 기준으로 계산한 가봉용 안입니다. 시접을 확인하기 전에는 본재단에 쓰지 마세요.';

export function mismatchWarning(before: Measurements, after: Measurements): string | null {
  const beforeGap = Math.abs(before.neckTotal - before.collarLength);
  const afterGap = Math.abs(after.neckTotal - after.collarLength);
  if (afterGap <= beforeGap + 0.1 + 1e-9) return null;
  const beforeText = `${formatNeckCollarDifference(before)}cm`;
  const afterText = `${formatNeckCollarDifference(after)}cm`;
  if (beforeText === afterText) return null;
  const hasExcess = after.collarLength > after.neckTotal;
  const hadExcess = before.collarLength > before.neckTotal;
  const direction = `${hasExcess === hadExcess ? '더 ' : ''}${hasExcess ? '남게' : '모자라게'} 됩니다`;
  return `수정 후 카라가 목둘레보다 ${direction} (목둘레-카라 차이: ${beforeText} → ${afterText}).`;
}

function ratioNote(ratio: number, { neckTotal, collarLength }: Measurements): string {
  if (Math.abs(neckTotal * ratio - collarLength) <= SAME_LENGTH) return `카라 길이를 ${formatCollarRatio(ratio)}로 맞췄습니다. 재단선 기준이므로 시접과 노치를 확인해 주세요.`;
  return `카라 길이를 ${formatCollarRatio(ratio)}로 정했지만 다른 수정 때문에 마지막 비율은 ${(100 * collarLength / neckTotal).toFixed(1)}%입니다. 카라 길이를 마지막 순서로 다시 맞춰 주세요.`;
}

function neckNotes(first: PatternSession, final: PatternSession, measured: readonly Measured[]): string[] {
  if (!first.measurements.ok || !final.measurements.ok) return [];
  const before = first.measurements.value, after = final.measurements.value;
  const ratios = measured.flatMap((item) => (item.kind === 'collar-ratio' ? [item.ratio] : []));
  if (ratios.length) return ratios.map((ratio) => ratioNote(ratio, after));
  return measured.some(({ kind }) => kind === 'neck') ? [mismatchWarning(before, after) ?? []].flat() : [];
}

/** The armhole of every piece whose cap was left alone. `isPartly`: another step did change the cap, so a "before" would mislead. */
function capNote(first: PatternSession, final: PatternSession, names: readonly string[], isPartly: boolean): string {
  const changes = first.pattern.pieces.filter(({ name }) => names.includes(name)).flatMap((piece) => {
    const line = readSeams(piece)?.armholes[0];
    if (!line) return [];
    const part = { pieceId: piece.id, pieceName: piece.name, edgeIds: line.edgeIds, points: line.points, copies: 1 };
    const next = followed(first.pattern, final.pattern, { id: '', kind: 'armhole-cap', a: [part], b: [] })?.a[0];
    return next ? [{ name: piece.name, before: formatCm(length(line.points)), after: formatCm(length(next.points)) }] : [];
  });
  if (isPartly) return `소매산은 일부 수정에서만 함께 고쳤습니다. 마지막 암홀 길이(${changes.map(({ name, after }) => `‘${name}’ ${after}cm`).join(', ')})에 소매산과 노치를 맞춰 주세요.`;
  if (!changes.length) return '소매산은 함께 고치지 못했습니다. 바뀐 암홀 길이에 소매산과 노치를 손으로 맞춰 주세요.';
  const changed = changes.filter(({ before, after }) => before !== after);
  if (!changed.length) return '소매산은 함께 고치지 못했습니다. 암홀 길이는 거의 그대로이지만 모양이 바뀌었습니다. 소매산과 노치를 맞춰 확인해 주세요.';
  return `소매산은 함께 고치지 못했습니다. 바뀐 암홀 길이(${changed.map(({ name, before, after }) => `‘${name}’ ${before}cm → ${after}cm`).join(', ')})에 소매산과 노치를 손으로 맞춰 주세요.`;
}

const CAP_FITTED = '바뀐 암홀 길이만큼 소매산 높이를 고치고, 몸판 노치에 맞춰 소매산 노치를 옮겼습니다. 가봉에서 소매 방향을 확인하고, 소매 안감이 있으면 같이 맞춰 주세요.';

/** The width of the sleeve between the underarms. */
function widthNote(first: PatternSession, final: PatternSession, names: readonly string[]): string {
  const widths = first.pattern.pieces.filter(({ name }) => names.includes(name)).flatMap((piece) => {
    const cap = readSeams(piece)?.cap?.points, next = final.pattern.pieces.find(({ id }) => id === piece.id);
    const ends = cap && [cap[0]!, last(cap)].map((p) => next?.outline[piece.outline.indexOf(p)]);
    return cap && ends?.[0] && ends[1] ? [`‘${piece.name}’ ${formatCm(distance(cap[0]!, last(cap)))}cm → ${formatCm(distance(ends[0], ends[1]))}cm`] : [];
  });
  return `소매산 높이와 소매부리는 그대로 두고 소매통${widths.length ? `(${widths.join(', ')})` : ''}을 바꿔 소매산을 새 암홀 길이에 맞췄습니다. 팔둘레의 여유와 소매 안감을 확인해 주세요.`;
}

const signedCm = (mm: number) => (Math.abs(mm) < 0.05 ? '0.0cm' : `${mm > 0 ? '+' : '-'}${formatCm(Math.abs(mm))}cm`);

const plainMm = (mm: number) => `${Number(Math.abs(mm).toFixed(1))}mm`;

/** A cap that was first fitted to a new armhole ends at another height than the asked amount suggests. */
function askedCapNotes(first: PatternSession, final: PatternSession, measured: readonly Measured[]): string[] {
  const heightOf = (piece: PatternPiece | undefined) => { const cap = piece && readSeams(piece)?.cap?.points; return cap && capFrameOf(piece, cap)?.height; };
  return measured.flatMap((item) => (item.kind !== 'cap-asked' ? [] : first.pattern.pieces.filter(({ name }) => item.pieceNames.includes(name)).flatMap((piece) => {
    const before = heightOf(piece), after = heightOf(final.pattern.pieces.find(({ id }) => id === piece.id));
    if (!before || !after || Math.abs(after - before - item.mm) <= SAME_LENGTH) return [];
    const change = Math.abs(after - before) <= SAME_LENGTH ? '원본과 거의 같습니다' : `원본보다 ${plainMm(after - before)} ${after > before ? '높아집니다' : '낮아집니다'}`;
    return [`‘${piece.name}’ 소매산 높이는 ${change}(${formatCm(before)}cm → ${formatCm(after)}cm). 다른 수정으로 달라진 암홀에 소매산을 먼저 맞춘 뒤, 그 높이에서 ${plainMm(item.mm)} ${item.mm > 0 ? '높인' : '낮춘'} 결과입니다.`];
  })));
}

function sleeveCapNotes(first: PatternSession, final: PatternSession, names: readonly string[]): string[] {
  const armCaps = provenSeams(first).filter(({ kind }) => kind === 'armhole-cap');
  return first.pattern.pieces.filter(({ name }) => names.includes(name)).flatMap((piece) => {
    const next = final.pattern.pieces.find(({ id }) => id === piece.id);
    const oldCap = readSeams(piece)?.cap?.points, newCap = next && readSeams(next)?.cap?.points;
    const oldFrame = oldCap && capFrameOf(piece, oldCap), newFrame = next && newCap && capFrameOf(next, newCap);
    if (!next || !oldCap || !newCap || !oldFrame || !newFrame) return [];
    const span = (p: typeof piece) => {
      const levels = p.outline.map((pt) => dot(pt, oldFrame.up));
      return Math.max(...levels) - Math.min(...levels);
    };
    const pair = armCaps.find(({ b }) => b[0]!.pieceId === piece.id);
    const afterPair = pair && followed(first.pattern, final.pattern, pair);
    const armBefore = pair ? pair.a.reduce((sum, { points }) => sum + length(points), 0) : null;
    const armAfter = afterPair ? afterPair.a.reduce((sum, { points }) => sum + length(points), 0) : null;
    const capBefore = length(oldCap), capAfter = length(newCap);
    const armKept = armBefore !== null && armAfter !== null && Math.abs(armAfter - armBefore) < 0.1;
    const isEaseKept = armBefore !== null && armAfter !== null && Math.abs((capAfter - armAfter) - (capBefore - armBefore)) <= SAME_LENGTH;
    const easeText = isEaseKept
      ? `기존 이세(${signedCm(capBefore - armBefore)} → ${signedCm(capAfter - armAfter)})`
 : '소매산 둘레';
    const easeNote = armBefore !== null && armAfter !== null && !isEaseKept
      ? ` 다른 수정 때문에 이세는 ${signedCm(capBefore - armBefore)} → ${signedCm(capAfter - armAfter)}로 달라졌습니다. 암홀과 노치에 맞는지 확인해 주세요.` : '';
    const lengthText = !isEaseKept ? `소매산 길이를 ${formatCm(capBefore)}cm → ${formatCm(capAfter)}cm로 바꾸면서` : armKept
      ? `소매산 길이(${formatCm(capBefore)}cm → ${formatCm(capAfter)}cm)와 ${easeText}를 유지하도록`
      : `소매산 길이를 바뀐 암홀에 맞춰 ${formatCm(capBefore)}cm → ${formatCm(capAfter)}cm로 고치고 ${easeText}를 유지하도록`;
    const fixedText = armKept ? '몸판 암홀과 소매부리·식서는 고정하고' : '소매부리·식서는 고정하고';
    return [`‘${piece.name}’ 소매산 높이 ${formatCm(oldFrame.height)}cm → ${formatCm(newFrame.height)}cm: ${fixedText}, ${lengthText} 소매통을 ${formatCm(oldFrame.span)}cm → ${formatCm(newFrame.span)}cm로 조정했습니다. 소매 기장(정점~부리)은 ${formatCm(span(piece))}cm → ${formatCm(span(next))}cm로 바뀌며, ${isEaseKept ? '몸판 노치에 맞춰 소매산 노치를 함께 옮겼습니다.' : '소매산 노치는 몸판 노치에 맞춰 다시 확인해야 합니다.'}${easeNote} 상완 여유와 소매 안감을 확인해 주세요.`];
  });
}

/** The width was asked for, so the height of the cap gives way. The cuff stays when its corners are known. */
function sleeveWidthNotes(first: PatternSession, final: PatternSession, names: readonly string[]): string[] {
  return first.pattern.pieces.filter(({ name }) => names.includes(name)).flatMap((piece) => {
    const next = final.pattern.pieces.find(({ id }) => id === piece.id), old = readSeams(piece), now = next && readSeams(next);
    const oldFrame = old?.cap && capFrameOf(piece, old.cap.points), newFrame = next && now?.cap && capFrameOf(next, now.cap.points);
    if (!old || !now || !oldFrame || !newFrame) return [];
    const cuff = (shape: typeof old) => (shape.sides.length === 2 ? distance(shape.sides[0]!.points[0]!, shape.sides[1]!.points[0]!) : null);
    const cuffs = [cuff(old), cuff(now)], change = (before: number, after: number) => `${formatCm(before)}cm → ${formatCm(after)}cm`;
    const cuffText = cuffs[0] && cuffs[1] && Math.abs(cuffs[1] - cuffs[0]) < 0.05 ? ` 소매부리 폭(${formatCm(cuffs[0])}cm)은 그대로 두었습니다.` : '';
    return [`‘${piece.name}’ 소매통 ${change(oldFrame.span, newFrame.span)}: 소매산이 암홀 길이와 기존 이세에 맞도록 소매산 높이를 ${change(oldFrame.height, newFrame.height)}로 바꾸고 소매산 노치를 함께 옮겼습니다.${cuffText} 소매 기장(정점~부리)도 소매산 높이만큼 달라집니다. 팔둘레의 여유와 소매 안감을 확인해 주세요.`];
  });
}

/** The armhole of a changed body gives the height of the cap. The sleeve keeps its width. */
function bodyWidthNotes(first: PatternSession, final: PatternSession, names: readonly string[]): string[] {
  return first.pattern.pieces.filter(({ name }) => names.includes(name)).flatMap((piece) => {
    const next = final.pattern.pieces.find(({ id }) => id === piece.id), cap = readSeams(piece)?.cap?.points, moved = next && readSeams(next)?.cap?.points;
    const old = cap && capFrameOf(piece, cap), now = next && moved && capFrameOf(next, moved);
    return old && now ? [`‘${piece.name}’: 품을 바꿔 암홀 길이가 달라졌으므로 소매산 높이를 ${formatCm(old.height)}cm → ${formatCm(now.height)}cm로 바꿔 새 암홀 길이와 기존 이세에 맞추고 소매산 노치를 함께 옮겼습니다. 소매통과 소매부리는 그대로이고 소매 기장(정점~부리)은 소매산 높이만큼 달라집니다. 소매 안감을 확인해 주세요.`] : [];
  });
}

/** Too little to refuse, but the pattern maker has to know it to a tenth of a millimetre. */
function capGapNotes(first: PatternSession, final: PatternSession, names: readonly string[]): string[] {
  return names.flatMap((name) => {
    const gaps = checkSeams(first, final).seams.filter(({ pair }) => pair.kind === 'armhole-cap' && pair.b[0]!.pieceName === name)
      .flatMap((seam) => [seam, ...seam.sections]).map(({ newGap }) => Math.abs(newGap));
    return gaps.length ? [`암홀과 소매산의 길이 차이가 ‘${name}’에서 최대 ${Math.max(...gaps).toFixed(1)}mm 달라집니다. 소매산을 맞추지 못했으니 재단하기 전에 손으로 맞춰 주세요.`] : [];
  });
}

/** Lengths of a band and its cuff line that differ less than this share are sewn together without stretching. */
const SAME_BAND = 0.03;
/** Shares of the cuff that a whole band has (rounds/M1-maker-3.md). A shorter one may be drawn only up to the fold. */
const WHOLE_BAND = [0.6, 1.1] as const;

/** Millimetres that the bands need. A knitted band is shorter than the cuff, and keeps its share of it. */
function bandNote({ pattern }: PatternSession, cuff: number, change: number): string {
  const verb = change > 0 ? '늘리' : '줄이', kept = '그 조각은 바꾸지 않았습니다.';
  const bands = pattern.pieces.filter(({ attached }) => attached === 'cuff').map((piece) => ({ name: piece.name, share: longSide(piece) / cuff }));
  if (!bands.length) return `커프스나 밴드가 있으면 지금 부리와의 길이 비율을 지켜 ${verb === '늘리' ? '늘려' : '줄여'} 주세요. ${kept}`;
  const amounts = bands.map(({ name, share }) => {
    if (Math.abs(share - 1) <= SAME_BAND) return `‘${name}’ 조각은 부리와 길이가 거의 같으므로 같은 양만큼 ${verb}면 됩니다`;
    const percent = `‘${name}’ 조각은 지금 부리의 약 ${Math.round(100 * share)}%`;
    if (share < WHOLE_BAND[0] || share > WHOLE_BAND[1]) return `${percent}라서 고칠 양을 적지 않았습니다. 밴드가 골선으로 반만 그려졌는지, 이 소매에 다는 조각이 맞는지 확인해 주세요`;
    return `${percent}이므로 약 ${Math.round(Math.abs(change) * share)}mm ${verb}면 이 비율이 유지됩니다`;
  });
  return `이 소매에 다는 커프스나 밴드라면 ${amounts.join(', ')}. ${kept}`;
}

function longSide({ outline }: PatternPiece): number {
  const size = (of: (p: Point) => number) => Math.max(...outline.map(of)) - Math.min(...outline.map(of));
  return Math.max(size(({ x }) => x), size(({ y }) => y));
}

/** Later changes also tell the difference from the opened drawing, which the sum of the amounts does not give. */
function sinceOpened(first: PatternSession, id: string, line: number): string {
  const piece = first.baseline?.original.pattern.pieces.find((one) => one.id === id), opened = piece && cuffSize(piece);
  if (!opened || Math.abs(line - opened.line) < 0.05) return '';
  return ` 처음 연 도면의 부리선보다 ${Math.abs(line - opened.line).toFixed(1)}mm ${line > opened.line ? '넓습' : '좁습'}니다.`;
}

/** How much the cuff line has changed, and what its bands need. */
function slidCuffNotes(first: PatternSession, final: PatternSession, names: readonly string[]): string[] {
  return first.pattern.pieces.filter(({ name }) => names.includes(name)).flatMap((piece) => {
    const next = final.pattern.pieces.find(({ id }) => id === piece.id), old = cuffSize(piece), now = next && cuffSize(next, piece);
    if (!old || !now) return [];
    const change = now.line - old.line, isWider = change > 0, amount = `${Math.abs(change).toFixed(1)}mm`;
    return [`‘${piece.name}’ 기장은 옆선을 따라 소매부리를 평행하게 옮겨 바꿨습니다. 부리 폭을 지키면 옆선이나 부리 끝이 3° 넘게 꺾이거나 바꿀 자리가 없기 때문입니다. 소매부리 폭 ${formatCm(old.width)}cm → ${formatCm(now.width)}cm: 부리선이 ${amount} ${isWider ? '넓어' : '좁아'}집니다.${sinceOpened(first, piece.id, now.line)} ${bandNote(first, old.line, change)}${isWider ? '' : ' 팔둘레의 여유도 확인해 주세요.'}`];
  });
}

function keptCuffNotes(first: PatternSession, final: PatternSession, names: readonly string[]): string[] {
  return first.pattern.pieces.filter(({ name }) => names.includes(name)).flatMap((piece) => {
    const next = final.pattern.pieces.find(({ id }) => id === piece.id), old = cuffSize(piece), now = next && cuffSize(next, piece);
    return old && now && Math.abs(old.width - now.width) < 0.05 ? [`‘${piece.name}’ 기장은 소매부리 폭(${formatCm(old.width)}cm)을 그대로 두고 옆선 안에서 바꿨습니다.${sinceOpened(first, piece.id, now.line)}`] : [];
  });
}

const quoted = (names: readonly string[]) => names.map((name) => `‘${name}’`).join(', ');

function unfittedNotes({ pattern: { pieces } }: PatternSession, names: readonly string[]): string[] {
  const withoutCuff = names.filter((name) => pieces.some((piece) => piece.name === name && !hasUnderarm(piece)));
  return [
    ...(names.length ? [`${quoted(names)}와 맞물리는 암홀을 확인할 수 없어 소매산을 맞추지 않았습니다. 재단하기 전에 암홀과 소매산 길이, 노치를 맞춰 주세요.`] : []),
    ...(withoutCuff.length ? [`${quoted(withoutCuff)}의 소매부리를 찾을 수 없어 부리 폭도 같은 비율로 바뀝니다. 커프스나 밴드가 있으면 부리에 맞춰 함께 고쳐 주세요.`] : []),
  ];
}

/** Two equal sleeves are the left and the right one. Changing one of them alone is seldom meant. */
function otherSleeveNotes({ pattern: { pieces } }: PatternSession, names: readonly string[], what: string): string[] {
  const sizeOf = (piece: typeof pieces[number]) => {
    const cap = readSeams(piece)?.cap?.points, frame = cap && capFrameOf(piece, cap);
    return frame ? [frame.height, frame.span, length(cap), length(piece.outline)] : null;
  };
  const changed = pieces.filter(({ name }) => names.includes(name)).flatMap((piece) => { const size = sizeOf(piece); return size ? [size] : []; });
  return !changed.length ? [] : pieces.filter(({ name }) => !names.includes(name)).flatMap((piece) => {
    const size = sizeOf(piece);
    const isEqual = size && changed.some((other) => other.every((value, i) => Math.abs(value - size[i]!) <= SAME_LENGTH));
    return isEqual ? [`크기가 같은 소매 ‘${piece.name}’의 ${what} 그대로입니다. 좌우 소매라면 두 조각을 함께 지정해 주세요.`] : [];
  });
}

const namesOf = (measured: readonly Measured[], kind: Measured['kind']) =>
  [...new Set(measured.flatMap((item) => (item.kind === kind && 'pieceNames' in item ? item.pieceNames : [])))];

function leftNote(first: PatternSession, final: PatternSession, measured: readonly Measured[]): string[] {
  const left = namesOf(measured, 'cap-left');
  const isPartly = measured.some(({ kind }) => kind === 'cap-fitted' || kind === 'cap-widened' || kind === 'sleeve-cap' || kind === 'sleeve-width');
  return left.length ? [capNote(first, final, left, isPartly)] : [];
}

/** The kinks inside the side seams of the pieces whose length was changed. */
function sideNotes(first: PatternSession, final: PatternSession, measured: readonly Measured[], isSharpOnly = false): string[] {
  const names = namesOf(measured, 'side-kink');
  return first.pattern.pieces.filter(({ name }) => names.includes(name)).flatMap((piece) => {
    const next = final.pattern.pieces.find(({ id }) => id === piece.id), original = originOf(first).pieces.find(({ id }) => id === piece.id);
    const check = next && checkLengthSides(piece, next, original);
    return check?.warning && (check.isSharp || !isSharpOnly) ? [check.warning] : [];
  });
}

/** The pieces of which `sideNotes` tells the kinks. */
export const sideNoted = (measured: readonly Measured[]): readonly string[] => namesOf(measured, 'side-kink');

/** Those of the sentences below that must be settled before cutting. */
export const measuredCutNotes = (first: PatternSession, final: PatternSession, measured: readonly Measured[]): string[] =>
  [...askedCapNotes(first, final, measured), ...leftNote(first, final, measured), ...capGapNotes(first, final, namesOf(measured, 'cap-gap')), ...slidCuffNotes(first, final, namesOf(measured, 'cuff-slid')), ...unfittedNotes(first, namesOf(measured, 'width-unfitted')), ...neckNotes(first, final, measured.filter(({ kind }) => kind === 'neck')), ...sideNotes(first, final, measured, true)];

/** Every sentence with a measurement, each once. */
export function measuredNotes(first: PatternSession, final: PatternSession, measured: readonly Measured[]): string[] {
  const named = (kind: Measured['kind']) => namesOf(measured, kind);
  const left = leftNote(first, final, measured), fitted = named('cap-fitted'), gaps = named('line-gap');
  const sleeveCap = named('sleeve-cap'), sleeveWidth = named('sleeve-width');
  const widened = named('cap-widened').filter((name) => !sleeveCap.includes(name) && !sleeveWidth.includes(name));
  const pieces = first.pattern.pieces;
  return [
    ...askedCapNotes(first, final, measured),
    ...(left.length ? left : fitted.length ? [CAP_FITTED] : []),
    ...(widened.length ? [widthNote(first, final, widened)] : []),
    ...sleeveCapNotes(first, final, sleeveCap),
    ...sleeveWidthNotes(first, final, sleeveWidth),
    ...bodyWidthNotes(first, final, named('body-width').filter((name) => !sleeveCap.includes(name) && !sleeveWidth.includes(name))),
    ...capGapNotes(first, final, named('cap-gap')),
    ...unfittedNotes(first, named('width-unfitted')),
    ...slidCuffNotes(first, final, named('cuff-slid')),
    ...keptCuffNotes(first, final, named('cuff-kept')),
    ...otherSleeveNotes(first, sleeveCap, '소매산 높이는'),
    ...otherSleeveNotes(first, sleeveWidth, '소매통과 소매산 높이는'),
    ...gapNotes(pieces.filter(({ name }) => gaps.includes(name)), final.pattern),
    ...neckNotes(first, final, measured),
    ...sideNotes(first, final, measured),
  ];
}
