/** M1F round 5 and M1 round 2: compounds with a sleeve width, shoulder steps, saved histories, warnings and seam answers. */
import { replayVersion, type VersionHistory } from '../app/versions';
import { patternEngine as engine, seamEngine } from '../core';
import { unwrap } from '../core/sample';
import { openConfirmed, templateText } from '../core/testing-templates';
import type { Adjustment, PatternSession, Point } from '../shared/pattern';
import { compound, dist, GMX, indicesOf, opened, outlineOf, POLO, sampled, underarms, widthIn, widthOf } from './m1f-r5-helpers';

test('같은 소매의 소매통과 소매산 높이는 함께 정할 수 없고, 순서를 바꿔도 같다', () => {
  const { session } = opened(GMX, '50');
  const cap: Adjustment = { kind: 'change-sleeve-cap', mm: 2, pieceNames: ['GMX1016S18SS'] };
  for (const steps of [[widthOf(['GMX1016S18SS'], 3), cap], [cap, widthOf(['GMX1016S18SS'], 3)]]) {
    expect(engine.preview(session, compound(...steps))).toMatchObject({ ok: false, error: { message: expect.stringContaining('함께 정할 수 없습니다') } });
  }
});

const historyOf = (root: PatternSession, adjustments: readonly Adjustment[]): VersionHistory => ({
  root, currentId: 'original', redoChild: {},
  entries: adjustments.map((adjustment, i) => ({ record: { id: `v${i}`, parentId: i ? `v${i - 1}` : 'original', title: `수정 ${i}`, adjustment, calculationVersion: 2 } })),
} as unknown as VersionHistory);

test.each<[string, readonly Adjustment[], string]>([
  ['나눠 적용해 원본 기준을 넘는 소매산', [0, 1, 2].map((): Adjustment => ({ kind: 'change-sleeve-cap', mm: 3, pieceNames: ['SS17_M POLO REG SL1'] })), 'v1'],
  ['전에는 적용되던 소매통과 소매산 묶음', [{ kind: 'change-length', mm: -10, pieceNames: ['SS17_M POLO REG FR', 'SS17_M POLO REG BK'] },
    compound(widthOf(['SS17_M POLO REG SL1'], 3), { kind: 'change-sleeve-cap', mm: 2, pieceNames: ['SS17_M POLO REG SL1'] })], 'v1'],
])('저장한 이력 다시 계산(%s): 앞 단계는 열고 넘는 단계에서 멈춘다', async (_, adjustments, failed) => {
  const root = openConfirmed(templateText(POLO), { size: '42' });
  const result = await replayVersion(historyOf(root, adjustments), `v${adjustments.length - 1}`, engine, () => true, async () => undefined);
  expect(result.failedId).toBe(failed);
  expect(result.sessions.map(s => s.id)).toEqual(['v0']);
});

test('옆선 안쪽 꺾임: 좌표에서 3°를 넘게 새로 생기면 재단 전 안내가 있고, 안내의 각도는 좌표와 같다', () => {
  const problems: string[] = [];
  let sharp = 0, mild = 0;
  // GLX4802 keeps a kink of more than 3° even when a cuff may move along its side seam.
  for (const file of [POLO, GMX, 'GMX1416S18_AAMA.DXF', 'GLX4802S19_AAMA.DXF']) {
    for (const size of new Set([...sampled(file), openConfirmed(templateText(file)).pattern.size])) {
      const { source, session } = opened(file, size);
      const lines = seamEngine.measureSeams(session).seams.map(s => s.pair).filter(p => ['side', 'underarm', 'inseam', 'outseam'].includes(p.kind)).flatMap(p => [...p.a, ...p.b]);
      for (const name of session.pattern.pieces.map(p => p.name)) {
        for (const mm of [10, -10, 30, -30]) {
          const result = engine.preview(session, { kind: 'change-length', mm, pieceNames: [name] });
          if (!result.ok) continue;
          const out = unwrap(engine.exportDxf(result.value.after));
          const turnAt = (p: readonly Point[], i: number) => Math.atan2((p[i]!.x - p[i - 1]!.x) * (p[i + 1]!.y - p[i]!.y) - (p[i]!.y - p[i - 1]!.y) * (p[i + 1]!.x - p[i]!.x),
            (p[i]!.x - p[i - 1]!.x) * (p[i + 1]!.x - p[i]!.x) + (p[i]!.y - p[i - 1]!.y) * (p[i + 1]!.y - p[i]!.y)) * 180 / Math.PI;
          const biggest = Math.max(0, ...lines.filter(l => l.pieceName === name).flatMap((part) => {
            const at = indicesOf(source, part), pick = (text: string) => { const all = outlineOf(text, part.pieceId); return at.map(i => all[i]!).filter((q, i, list) => !i || dist(q, list[i - 1]!) > 0.01); };
            const [was, now] = [pick(source), pick(out)];
            return was.length === now.length ? was.slice(1, -1).map((_, i) => Math.abs(turnAt(now, i + 1) - turnAt(was, i + 1))) : [];
          }));
          const told = result.value.warnings.filter(w => w.includes('꺾임') && w.includes('안에'));
          const tag = `${file.slice(0, 7)} ${size} ${name} ${mm}: 좌표 ${biggest.toFixed(2)}°`;
          if (biggest > 3.05) { sharp += 1; if (!told.length) problems.push(`${tag} 안내 없음`); }
          if (biggest > 2.05 && biggest <= 3) mild += 1;
          const said = told.flatMap(w => [.../([\d.]+)°/g[Symbol.matchAll](w)].map(m => Number(m[1])));
          if (said.length && Math.abs(Math.max(...said) - biggest) > 0.15) problems.push(`${tag} 안내 ${said.join(',')}`);
        }
      }
    }
  }
  process.stderr.write(`BEND 3° 초과 ${sharp} 2~3° ${mild}\n`);
  expect(sharp).toBeGreaterThan(0);
  expect(problems.slice(0, 8)).toEqual([]);
}, 120_000);

test.each([POLO, GMX])('%s 잘못 고른 짝은 알리고, 지우면 자동으로 찾은 짝이 다시 나온다', (file) => {
  const session = openConfirmed(templateText(file), { size: '50' });
  const found = seamEngine.measureSeams(session).seams.map(s => s.pair);
  const side = found.find(p => p.kind === 'side')!, shoulder = found.find(p => p.kind === 'shoulder')!;
  expect(seamEngine.cautionsFor(session, 'side', side.a, side.b)).toEqual([]);
  const cautions = seamEngine.cautionsFor(session, 'side', side.a, shoulder.b);
  expect(cautions.some(text => text.includes('이미'))).toBe(true);
  expect(cautions.length).toBeGreaterThan(1);
  const answer = seamEngine.confirmSeam(session, 'side', side.a, shoulder.b);
  if (!answer.ok) return;
  const wrong = unwrap(engine.open(session.source, { ...session.options, seamPairs: answer.value }));
  const confirmed = seamEngine.measureSeams(wrong).seams.map(s => s.pair).find(p => p.isConfirmed)!;
  const restored = unwrap(engine.open(session.source, { ...session.options, seamPairs: seamEngine.removeSeam(wrong, confirmed) }));
  expect(seamEngine.measureSeams(restored).seams.map(s => s.pair.id).sort()).toEqual(found.map(p => p.id).sort());
});

test.each<[string, boolean]>([
  ['A232F4ORU001.dxf', true], ['GMH1006F18_AAMA.DXF', true], ['clo-pattern.dxf', true], ['clo2-pattern.dxf', true],
  [POLO, false], [GMX, false], ['GMX1416S18_AAMA.DXF', false], ['MEN_CLASSIC_TEE.DXF', false],
])('%s 목둘레를 검사하지 않았다는 안내는 카라를 알 수 없는 도면에만 있다: %s', (file, expected) => {
  const session = openConfirmed(templateText(file), file.startsWith('clo2') ? { units: 'cm' } : {});
  const { seams, questions } = seamEngine.measureSeams(session);
  expect(questions.some(q => q.reason.includes('목둘레는 검사하지 않았습니다'))).toBe(expected);
  if (expected) expect(seams.some(s => s.pair.kind === 'neck-collar')).toBe(false);
});

// Regression for the raglan girth defect in M1F-qa-5.md.
test('GMX1416 래글런 둘레 기준 소매통 +10mm는 소매마다 겨드랑이 폭을 5mm 넓힌다', () => {
  const { source, session } = opened('GMX1416S18_AAMA.DXF', '42');
  const names = ['GMX1416S18SS', 'GMX1416S18SS1'];
  const result = unwrap(engine.preview(session, { kind: 'change-width', part: 'sleeve', basis: 'girth', mm: 10,
    pieces: names.map(pieceName => ({ pieceName, copies: 1 })) }));
  const out = unwrap(engine.exportDxf(result.after));
  for (const name of names) {
    const under = underarms(source, session, name)!;
    expect(widthIn(out, under) - widthIn(source, under)).toBeCloseTo(5, 1);
  }
});
