/** M1 round 4: the amount a refusal offers for a shoulder difference applies, and 1 mm more is refused. */
import { patternEngine as engine } from '../core';
import type { Adjustment, PatternSession } from '../shared/pattern';
import { opened, sampled } from './m1f-r5-helpers';

const KINDS = ['change-shoulder-slope', 'shift-shoulder-seam', 'change-body-balance'] as const;

export function describeShoulder(file: string): void {
  test(`${file} 어깨선 차이 거절 문구의 가능한 양(이미 바꾼 도면 포함)`, () => {
    const problems: string[] = [];
    let offered = 0, zero = 0, afterChange = 0;
    const examples = new Set<string>();
    for (const size of sampled(file)) {
      const { session } = opened(file, size);
      const bodies = session.pattern.pieces.filter(p => p.kind === 'front' || p.kind === 'back').map(p => p.name);
      for (const [chosen, kind] of [bodies, [bodies[0]!], [bodies[1]!]].flatMap(c => KINDS.map(k => [c, k] as const))) {
        const run = (from: PatternSession, mm: number) => engine.preview(from, { kind, mm, pieceNames: chosen } as Adjustment);
        const check = (from: PatternSession, mm: number, tag: string) => {
          const result = run(from, mm);
          if (result.ok || !result.error.message.includes('어깨')) return;
          const said = /([+-])(\d+)mm까지 바꿀 수 있습니다/.exec(result.error.message);
          const none = result.error.message.includes('1mm도 바꿀 수 없습니다');
          if (!said && !none) { examples.add(result.error.message); return; }
          const sign = Math.sign(mm), amount = said ? Number(said[2]) * (said[1] === '-' ? -1 : 1) : 0;
          if (said) { offered += 1; if (from !== session) afterChange += 1; } else zero += 1;
          if (amount && (Math.sign(amount) !== sign || Math.abs(amount) >= Math.abs(mm))) problems.push(`${tag} 안내 ${amount}`);
          if (amount && !run(from, amount).ok) problems.push(`${tag} 안내한 ${amount}mm도 거절`);
          if (run(from, amount + sign).ok) problems.push(`${tag} 안내 ${amount}mm보다 1mm 더 됨`);
        };
        for (const mm of [3, 5, 7, 10, -3, -5, -7, -10]) check(session, mm, `${size} ${chosen.length}판 ${kind} ${mm}`);
        for (const first of [2, -2]) {
          const result = run(session, first);
          if (result.ok) for (const mm of [5, 10, -5, -10]) check(result.value.after, mm, `${size} ${kind} ${first}뒤 ${mm}`);
        }
      }
    }
    process.stderr.write(`SHOULDER ${file.slice(0, 7)} 가능한 양 ${offered}(바꾼 도면 ${afterChange}) 1mm도 불가 ${zero} 양 없는 문구 ${[...examples].join(' | ').slice(0, 200)}\n`);
    expect(problems.slice(0, 8)).toEqual([]);
  }, 300_000);
}
