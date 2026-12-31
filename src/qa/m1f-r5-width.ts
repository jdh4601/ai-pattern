import { patternEngine as engine } from '../core';
import { unwrap } from '../core/sample';
import { splitBlock } from './m0-dxf';
import { capGaps, cuffMovement, opened, sizesOf, underarms, widthIn } from './m1f-r5-helpers';

const AMOUNTS = [3, 5, 10, -3, -5, -10];

/** Every size and sleeve, by the piece and by the girth of all sleeves. */
/**
 * `isUnderarmByGirth` is false for a raglan, whose girth change is set at a lower level (see m1f-r5.test.ts).
 * `applies` is false for a pattern that refuses every sleeve width.
 */
export function describeWidth(file: string, sleeves: readonly string[], { applies = true, isUnderarmByGirth = true } = {}): void {
  test(`${file} 모든 사이즈의 소매통 ±: 요청한 만큼 바뀌고 소매산이 암홀과 2mm 안에서 맞으며 다른 조각은 그대로다`, () => {
    const problems: string[] = [], refusals = new Map<string, number>();
    let applied = 0, unchecked = 0, worstWidth = 0, worstGap = 0, worstCuff = 0;
    for (const size of sizesOf(file)) {
      const { source, session } = opened(file, size);
      const cases = [...sleeves.map(name => ({ basis: 'piece' as const, pieces: [{ pieceName: name, copies: 1 }], divide: 1 })),
        { basis: 'girth' as const, pieces: sleeves.map(pieceName => ({ pieceName, copies: sleeves.length === 1 ? 2 : 1 })), divide: 2 }];
      for (const { basis, pieces, divide } of cases) {
        for (const mm of AMOUNTS) {
          const tag = `${size} ${basis} ${pieces.map(p => p.pieceName).join('+')} ${mm}`;
          const result = engine.preview(session, { kind: 'change-width', part: 'sleeve', basis, mm, pieces });
          if (!result.ok) {
            const why = result.error.message.replace(/[‘’][^‘’]*[‘’]|[\d.]+/g, '_');
            refusals.set(why, (refusals.get(why) ?? 0) + 1);
            continue;
          }
          applied += 1;
          const out = unwrap(engine.exportDxf(result.value.after));
          const names = pieces.map(p => p.pieceName);
          let [was, now] = [source, out];
          for (const name of names) {
            const under = underarms(source, session, name);
            if (!under) { problems.push(`${tag} 소매 옆선을 찾지 못함`); continue; }
            const cuff = cuffMovement(source, out, session, name);
            worstCuff = Math.max(worstCuff, cuff);
            if (cuff > 0.01) problems.push(`${tag} 부리 이동 ${cuff.toFixed(3)}mm`);
            const change = widthIn(out, under) - widthIn(source, under);
            if (basis === 'piece' || isUnderarmByGirth) worstWidth = Math.max(worstWidth, Math.abs(change - mm / divide));
            if ((basis === 'piece' || isUnderarmByGirth) && Math.abs(change - mm / divide) > 0.1) problems.push(`${tag} 소매통 ${change.toFixed(2)}`);
            [was, now] = [splitBlock(was, under.pieceId).rest, splitBlock(now, under.pieceId).rest];
          }
          if (was !== now) problems.push(`${tag} 다른 블록이 바뀜`);
          const gaps = capGaps(source, out, session, names);
          // Where the app cannot prove the armhole, it has to say that the cap was not fitted.
          if (!gaps.length) {
            unchecked += 1;
            if (!result.value.warnings.some(w => w.includes('암홀을 확인할 수 없어'))) problems.push(`${tag} 암홀을 확인하지 못했다는 안내 없음`);
          }
          for (const { sleeve, gap } of gaps) {
            worstGap = Math.max(worstGap, Math.abs(gap));
            if (Math.abs(gap) > 2.005) problems.push(`${tag} ${sleeve} 소매산-암홀 ${gap.toFixed(2)}`);
          }
        }
      }
    }
    process.stderr.write(`WIDTH ${file} 적용 ${applied} 암홀 미확인 ${unchecked} 거절 ${JSON.stringify([...refusals])} 소매통 최대 오차 ${worstWidth.toFixed(3)} 소매산 최대 차이 ${worstGap.toFixed(3)} 부리 최대 이동 ${worstCuff.toFixed(3)}\n`);
    expect(applied > 0).toBe(applies);
    expect(problems.slice(0, 8)).toEqual([]);
  }, 120_000);
}
