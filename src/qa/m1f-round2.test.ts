import { describeQuestion } from '../ai/prompt';
import { pieceStates } from '../app/piece-states';
import { toPatternContext } from '../app/selection';
import { patternEngine as engine } from '../core';
import { unwrap } from '../core/sample';
import { templateText } from '../core/testing-templates';
import type { Point } from '../shared/pattern';
import { coordinates, splitBlock } from './m0-dxf';

const polyLength = (points: readonly Point[]) =>
  points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0);

const openSize = (file: string, size?: string) => unwrap(engine.open(templateText(file), size ? { size } : {}));

test('F1~F3이 안 되는 원형은 조각 상태와 AI 프롬프트에 거절 이유를 담는다', () => {
  const cases = [
    ['GMX1416S18_AAMA.DXF', '50', 'GMX1416S18FR', '어깨선과 암홀을 구분할 수 없습니다'],
    ['A232F4ORU001.dxf', 'A36', 'L-AMX1408F22-FR_selffabric_1', '어깨선과 암홀을 구분할 수 없습니다'],
    ['MEN_CLASSIC_TEE.DXF', '50', 'REGULAR TEEBK', '내부선의 용도를 알 수 없어'],
    ['GMH1006F18_AAMA.DXF', '50', 'GMH1006FBK', '암홀에 이어진 내부선이 바뀌는 구간에 걸쳐'],
    ['GMH2446F17_INCLALLOWANCE_AAMA.DXF', '50', 'GMH2446F17FA', '완성선이 따로 있거나 외곽선이 겹쳐'],
  ] as const;

  for (const [file, size, pieceName, fragment] of cases) {
    const session = openSize(file, size);
    const state = pieceStates(engine, session).find(({ piece }) => piece.name === pieceName);
    expect(state?.refused.some(({ reason }) => reason.includes(fragment))).toBe(true);
    const prompt = describeQuestion(toPatternContext(engine, session, { text: '어깨 수정해 주세요', selectionLabels: [], attachments: [] }, []));
    expect(prompt).toContain('할 수 없는 수정과 이유');
    expect(prompt).toContain(fragment);
  }
});

test.each([5, -5, 10, -10])('GMX1016 F2 %dmm: 바뀌지 않은 소매 블록(SS, SS1)은 원본과 바이트까지 같다', (mm) => {
  const source = templateText('GMX1016S18_AAMA.DXF');
  const session = unwrap(engine.open(source, { size: '50' }));
  const saved = unwrap(engine.exportDxf(unwrap(engine.preview(session, {
    kind: 'shift-shoulder-seam', mm, pieceNames: ['GMX1016S18FR', 'GMX1016S18BK'],
  })).after));
  for (const sleeve of ['GMX1016S18SS', 'GMX1016S18SS1']) {
    expect(splitBlock(saved, `${sleeve}_50`).text === splitBlock(source, `${sleeve}_50`).text).toBe(true);
  }
});

test('MEN_CLASSIC_TEE 앞판 어깨 경사는 새 차이가 2mm를 넘으면 거절하고, 허용된 경계는 DXF 재측정에서도 2.005mm 이내다', () => {
  const source = templateText('MEN_CLASSIC_TEE.DXF');
  const session = unwrap(engine.open(source, { size: '50' }));
  for (const mm of [9.75, 10]) {
    const refused = engine.preview(session, { kind: 'change-shoulder-slope', mm, pieceNames: ['REGULAR TEEFR'] });
    expect(refused).toMatchObject({ ok: false, error: { message: expect.stringMatching(/2\.0[15]mm.*기준인 2mm/) } });
  }
  const ok95 = unwrap(engine.preview(session, { kind: 'change-shoulder-slope', mm: 9.5, pieceNames: ['REGULAR TEEFR'] }));
  const saved = unwrap(engine.exportDxf(ok95.after));
  const shoulder = ok95.seams!.find((seam) => seam.pair.kind === 'shoulder')!;
  const factor = 25.4;
  const beforeFr = coordinates(splitBlock(source, 'REGULAR TEEFR_50').text, 1).map((p) => ({ x: p.x * factor, y: p.y * factor }));
  const afterFr = coordinates(splitBlock(saved, 'REGULAR TEEFR_50').text, 1).map((p) => ({ x: p.x * factor, y: p.y * factor }));
  const nearest = (pts: readonly Point[], target: Point) =>
    pts.reduce((best, p, i) => (Math.hypot(p.x - target.x, p.y - target.y) < best.d ? { i, d: Math.hypot(p.x - target.x, p.y - target.y) } : best), { i: 0, d: Infinity }).i;
  const ref = shoulder.pair.a[0]!.points;
  const start = nearest(beforeFr, ref[0]!), end = nearest(beforeFr, ref[ref.length - 1]!);
  const walk = (pts: readonly Point[], step: 1 | -1) => {
    const out: Point[] = [pts[start]!];
    for (let i = start; i !== end;) { i = (i + step + pts.length) % pts.length; out.push(pts[i]!); }
    return polyLength(out);
  };
  const step: 1 | -1 = walk(beforeFr, 1) <= walk(beforeFr, -1) ? 1 : -1;
  const delta = Math.abs(walk(afterFr, step) - walk(beforeFr, step));
  expect(delta).toBeCloseTo(1.9623, 3);
  expect(delta).toBeLessThanOrEqual(2.005);
});

test('묶음 수정도 최종 어깨선 차이가 2mm를 넘으면 거절한다', () => {
  const session = openSize('SS17_M_POLO_REG_ASTM.DXF', '50');
  const refused = engine.preview(session, {
    kind: 'compound',
    steps: [
      { kind: 'change-shoulder-slope', mm: -5, pieceNames: ['SS17_M POLO REG FR'] },
      { kind: 'change-shoulder-slope', mm: 5, pieceNames: ['SS17_M POLO REG BK'] },
    ],
  });
  expect(refused).toMatchObject({ ok: false, error: { message: expect.stringMatching(/묶은 수정을 모두 적용하면.*기준인 2mm/) } });
});

test('묶음 안내문은 원본과 마지막 도면만 비교하고, 가봉용 문구와 모서리·카라 비율을 올바르게 알린다', () => {
  const tee = openSize('MEN_CLASSIC_TEE.DXF', '50');
  const cancelOut = unwrap(engine.preview(tee, {
    kind: 'compound',
    steps: [
      { kind: 'change-body-balance', mm: 5, pieceNames: ['REGULAR TEEFR'] },
      { kind: 'change-shoulder-slope', mm: -5, pieceNames: ['REGULAR TEEFR'] },
    ],
  }));
  const capWarnings = cancelOut.warnings.filter((w) => w.includes('소매산'));
  expect(capWarnings).toHaveLength(1);
  expect(capWarnings[0]).toContain('암홀 길이는 거의 그대로');

  const bothUp = unwrap(engine.preview(tee, {
    kind: 'compound',
    steps: [
      { kind: 'change-body-balance', mm: 5, pieceNames: ['REGULAR TEEFR'] },
      { kind: 'change-shoulder-slope', mm: 5, pieceNames: ['REGULAR TEEFR'] },
    ],
  }));
  expect(bothUp.warnings.filter((w) => w.includes('소매산'))).toEqual([
    expect.stringContaining('24.6cm → 25.5cm'),
  ]);

  const polo = openSize('SS17_M_POLO_REG_ASTM.DXF', '50');
  const fr = 'SS17_M POLO REG FR', bk = 'SS17_M POLO REG BK';
  const triple = unwrap(engine.preview(polo, {
    kind: 'compound',
    steps: [
      { kind: 'change-body-balance', mm: 5, pieceNames: [fr] },
      { kind: 'change-shoulder-slope', mm: -3, pieceNames: [fr, bk] },
      { kind: 'shift-shoulder-seam', mm: 3, pieceNames: [fr, bk] },
    ],
  }));
  expect(triple.warnings[0]).toContain('재단선 기준으로 계산한 가봉용 안');
  expect(triple.seams!.every((seam) => seam.status === 'ok')).toBe(true);
  expect(triple.warnings.some((w) => w.includes('새로 생긴 꺾임이 아닙니다'))).toBe(true);
  expect(triple.warnings.some((w) => w.includes('몸판 노치에 맞춰 소매산 노치를 옮겼습니다'))).toBe(true);

  const keptRatio = unwrap(engine.preview(polo, {
    kind: 'compound',
    steps: [{ kind: 'match-collar', ratio: 0.9 }, { kind: 'change-length', mm: 10, pieceNames: [fr, bk] }],
  }));
  expect(keptRatio.seams!.find((s) => s.pair.kind === 'neck-collar')?.status).toBe('ok');

  const driftedRatio = unwrap(engine.preview(polo, {
    kind: 'compound',
    steps: [{ kind: 'match-collar', ratio: 0.9 }, { kind: 'narrow-neck', mm: 5 }],
  }));
  expect(driftedRatio.warnings.some((w) => w.includes('카라 길이를 마지막 순서로 다시 맞춰 주세요'))).toBe(true);
});
