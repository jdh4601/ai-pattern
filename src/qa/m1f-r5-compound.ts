import { patternEngine as engine } from '../core';
import { unwrap } from '../core/sample';
import type { Adjustment } from '../shared/pattern';
import { BODIES, capGaps, cuffMovement, compound, GMX, opened, POLO, sampled, SLEEVES, underarms, widthIn, widthOf } from './m1f-r5-helpers';

export const describeCompound = (file: typeof POLO | typeof GMX) => test(`${file} 암홀·어깨 경사와 소매통 묶음: 소매통은 원본보다 요청한 만큼이고 소매산이 암홀과 맞는다`, () => {
  const names = SLEEVES[file], problems: string[] = [];
  let applied = 0, refused = 0, worstWidth = 0, worstGap = 0, worstCuff = 0;
  for (const size of sampled(file)) {
    const { source, session } = opened(file, size);
    const others: Adjustment[] = [3, -3].flatMap((mm): Adjustment[] => [
      { kind: 'change-armhole', basis: 'depth', mm },
      { kind: 'change-shoulder-slope', mm, pieceNames: [...BODIES[file]] },
    ]);
    for (const other of others) {
      for (const mm of [3, -3, 5, -5]) {
        for (const steps of [[other, widthOf(names, mm)], [widthOf(names, mm), other]]) {
          const result = engine.preview(session, compound(...steps));
          if (!result.ok) { refused += 1; continue; }
          applied += 1;
          const out = unwrap(engine.exportDxf(result.value.after)), tag = `${size} ${other.kind}${'mm' in other ? other.mm : ''} 통${mm}`;
          for (const name of names) {
            const under = underarms(source, session, name)!;
            const cuff = cuffMovement(source, out, session, name);
            worstCuff = Math.max(worstCuff, cuff);
            if (cuff > 0.01) problems.push(`${tag} ${name} 부리 이동 ${cuff.toFixed(3)}mm`);
            const off = widthIn(out, under) - widthIn(source, under) - mm;
            worstWidth = Math.max(worstWidth, Math.abs(off));
            if (Math.abs(off) > 0.1) problems.push(`${tag} ${name} 소매통 오차 ${off.toFixed(2)}`);
          }
          for (const { sleeve, gap } of capGaps(source, out, session, names)) {
            worstGap = Math.max(worstGap, Math.abs(gap));
            if (Math.abs(gap) > 2.005) problems.push(`${tag} ${sleeve} 소매산-암홀 ${gap.toFixed(2)}`);
          }
        }
      }
    }
  }
  process.stderr.write(`COMPOUND ${file} 적용 ${applied} 거절 ${refused} 소매통 최대 오차 ${worstWidth.toFixed(3)} 소매산 최대 차이 ${worstGap.toFixed(3)} 부리 최대 이동 ${worstCuff.toFixed(3)}\n`);
  expect(applied).toBeGreaterThan(0);
  expect(problems.slice(0, 8)).toEqual([]);
}, 120_000);
