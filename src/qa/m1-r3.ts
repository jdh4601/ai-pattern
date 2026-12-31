/** M1 round 3 (calculation version 3): the new rules, measured from the saved DXF against the opened drawing. */
import { patternEngine as engine, seamEngine } from '../core';
import { unwrap } from '../core/sample';
import type { Adjustment, PatternSession, Point, SeamPart } from '../shared/pattern';
import { capGaps, dist, indicesOf, opened, outlineOf, sampled, sizesOf, underarms, widthIn } from './m1f-r5-helpers';
import { partsOf } from './m1f-f5-sleeve';

const piecesOf = (session: PatternSession, kind: 'sleeve' | 'body') => session.pattern.pieces
  .filter(p => (kind === 'sleeve' ? p.kind === 'sleeve' : p.kind === 'front' || p.kind === 'back')).map(p => p.name);
const turnAt = (p: readonly Point[], i: number) => {
  const [a, b, c] = [p[i - 1]!, p[i]!, p[i + 1]!];
  return Math.atan2((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x), (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) * 180 / Math.PI;
};

/** Largest new turn inside the side and underarm lines of the opened drawing. Null lines, whose points collapsed, are counted. */
function bendSince(source: string, out: string, session: PatternSession, names?: readonly string[]) {
  const lines = seamEngine.measureSeams(session).seams.map(s => s.pair).filter(p => p.kind === 'side' || p.kind === 'underarm')
    .flatMap(p => [...p.a, ...p.b]).filter(part => !names || names.includes(part.pieceName));
  return Math.max(0, ...lines.flatMap((part) => {
    const at = indicesOf(source, part);
    const pick = (text: string) => { const all = outlineOf(text, part.pieceId); return at.map(i => all[i]!).filter((q, i, list) => !i || dist(q, list[i - 1]!) > 0.5); };
    const [was, now] = [pick(source), pick(out)];
    return was.length === now.length ? was.slice(1, -1).map((_, i) => Math.abs(turnAt(now, i + 1) - turnAt(was, i + 1))) : [];
  }));
}

/** New difference between the two sides of each proven side, shoulder and armhole seam. */
function gapsSince(source: string, out: string, session: PatternSession) {
  return seamEngine.measureSeams(session).seams.map(s => s.pair).filter(p => ['side', 'shoulder', 'underarm'].includes(p.kind)).map((pair) => {
    const change = (parts: readonly SeamPart[]) => parts.reduce((sum, part) => {
      const at = indicesOf(source, part), length = (text: string) => { const all = outlineOf(text, part.pieceId); return at.slice(1).reduce((t, i, k) => t + dist(all[i]!, all[at[k]!]!), 0); };
      return sum + length(out) - length(source);
    }, 0);
    return { kind: pair.kind, gap: Math.abs(change(pair.b) - change(pair.a)) };
  });
}

export const testChain = (file: string) => test(`${file} 같은 수정을 나눠 적용해도 원본 기준 길이 2mm, 꺾임 5°를 넘지 않는다`, () => {
  const problems: string[] = [];
  let applied = 0, worstBend = 0, worstGap = 0;
  for (const size of sampled(file)) {
    const { source, session } = opened(file, size);
    const bodies = piecesOf(session, 'body'), sleeves = piecesOf(session, 'sleeve');
    const steps: Adjustment[] = [10, -10, 5, -5].flatMap((mm): Adjustment[] => [
      { kind: 'change-length', mm, pieceNames: bodies },
      ...sleeves.map((name): Adjustment => ({ kind: 'change-length', mm, pieceNames: [name] })),
      { kind: 'change-shoulder-slope', mm: mm / 2, pieceNames: bodies },
      { kind: 'shift-shoulder-seam', mm, pieceNames: bodies },
      { kind: 'change-sleeve-cap', mm: mm / 2, pieceNames: [sleeves[0]!] },
      { kind: 'change-width', part: 'body', basis: 'piece', mm, pieces: bodies.map(pieceName => ({ pieceName, copies: 1 })) },
    ]);
    for (const step of steps) {
      let current = session;
      for (let count = 1; count <= 4; count += 1) {
        const result = engine.preview(current, step);
        if (!result.ok) break;
        current = result.value.after;
        applied += 1;
        const out = unwrap(engine.exportDxf(current)), tag = `${size} ${step.kind} ${'mm' in step ? step.mm : ''}×${count}`;
        const bend = bendSince(source, out, session);
        worstBend = Math.max(worstBend, bend);
        if (bend > 5.05) problems.push(`${tag} 꺾임 ${bend.toFixed(2)}°`);
        for (const { kind, gap } of gapsSince(source, out, session)) {
          worstGap = Math.max(worstGap, gap);
          if (gap > 2.05 && !result.value.warnings.some(w => w.includes('길이 차이'))) problems.push(`${tag} ${kind} 길이 ${gap.toFixed(2)} 안내 없음`);
        }
      }
    }
  }
  process.stderr.write(`CHAIN ${file} 적용 ${applied} 최대 꺾임 ${worstBend.toFixed(2)} 최대 길이차 ${worstGap.toFixed(2)}\n`);
  expect(problems.slice(0, 8)).toEqual([]);
}, 300_000);

export const testBody = (file: string) => test(`${file} 몸판 품을 바꾸면 소매산이 암홀을 따라간다(모든 사이즈)`, () => {
  const problems: string[] = [];
  let applied = 0, refused = 0, told = 0, worst = 0, worstHeight = 0;
  for (const size of sizesOf(file)) {
    const { source, session } = opened(file, size);
    const bodies = piecesOf(session, 'body'), sleeves = piecesOf(session, 'sleeve');
    for (const chosen of [bodies, [bodies[0]!], [bodies[1]!]]) {
      for (const mm of [3, 5, 10, 20, -3, -5, -10, -20]) {
        const result = engine.preview(session, { kind: 'change-width', part: 'body', basis: 'piece', mm, pieces: chosen.map(pieceName => ({ pieceName, copies: 1 })) });
        if (!result.ok) { refused += 1; continue; }
        applied += 1;
        const out = unwrap(engine.exportDxf(result.value.after)), tag = `${size} ${chosen.length}판 ${mm}`;
        for (const { sleeve, gap } of capGaps(source, out, session, sleeves)) {
          worst = Math.max(worst, Math.abs(gap));
          if (Math.abs(gap) > 2.005) problems.push(`${tag} ${sleeve} 소매산-암홀 ${gap.toFixed(2)}`);
          else if (Math.abs(gap) > 1.005) { told += 1; if (!result.value.warnings.some(w => /mm|cm/.test(w) && w.includes('소매산'))) problems.push(`${tag} 안내 없음 ${gap.toFixed(2)}`); }
        }
        for (const name of sleeves) {
          const under = underarms(source, session, name)!;
          if (Math.abs(widthIn(out, under) - widthIn(source, under)) > 0.1) problems.push(`${tag} ${name} 소매통이 바뀜`);
          const piece = session.pattern.pieces.find(p => p.name === name)!, was = outlineOf(source, piece.id), now = outlineOf(out, piece.id);
          const { cap } = partsOf(piece, was);
          const height = (all: readonly Point[]) => Math.max(...cap.map(i => all[i]!.x * piece.up!.x + all[i]!.y * piece.up!.y)) - (all[cap[0]!]!.x * piece.up!.x + all[cap[0]!]!.y * piece.up!.y);
          const change = Math.abs(height(now) - height(was));
          worstHeight = Math.max(worstHeight, change);
          if (change > Math.min(10, height(was) * 0.1) + 0.05) problems.push(`${tag} ${name} 소매산 높이 ${change.toFixed(2)}`);
        }
      }
    }
  }
  process.stderr.write(`BODY ${file} 적용 ${applied} 거절 ${refused} 1mm초과 ${told} 최대 차이 ${worst.toFixed(3)} 높이 최대 변화 ${worstHeight.toFixed(2)}\n`);
  expect(problems.slice(0, 8)).toEqual([]);
}, 300_000);

export const testSleeve = (file: string) => test(`${file} 소매 기장: 적용되면 원본보다 5° 이하로 꺾이고, 거절문의 가능한 양은 정확하다`, () => {
  const problems: string[] = [];
  let offers = 0, worst = 0;
  for (const size of sampled(file)) {
    const { source, session } = opened(file, size);
    for (const name of piecesOf(session, 'sleeve')) {
      for (const mm of [-30, -20, -10, -5, 5, 10, 20, 30]) {
        const run = (amount: number) => engine.preview(session, { kind: 'change-length', mm: amount, pieceNames: [name] });
        const result = run(mm);
        if (result.ok) {
          const bend = bendSince(source, unwrap(engine.exportDxf(result.value.after)), session, [name]);
          worst = Math.max(worst, bend);
          if (bend > 5.05) problems.push(`${size} ${name} ${mm} 꺾임 ${bend.toFixed(2)}`);
          continue;
        }
        const offered = /([+-])(\d+)mm까지 바꿀 수 있습니다/.exec(result.error.message);
        if (!offered) continue;
        offers += 1;
        const amount = Number(offered[2]) * (offered[1] === '-' ? -1 : 1);
        if (Math.sign(amount) !== Math.sign(mm)) problems.push(`${size} ${name} ${mm} 방향 ${amount}`);
        if (!run(amount).ok) problems.push(`${size} ${name} ${mm}: 안내한 ${amount}도 거절`);
        if (run(amount + Math.sign(amount)).ok) problems.push(`${size} ${name} ${mm}: 안내한 ${amount}보다 1mm 더 됨`);
      }
    }
  }
  process.stderr.write(`SLEEVE ${file} 가능한 양 안내 ${offers} 적용 최대 꺾임 ${worst.toFixed(2)}\n`);
  expect(problems.slice(0, 8)).toEqual([]);
}, 300_000);
