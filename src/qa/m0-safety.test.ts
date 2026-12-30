import { patternEngine as engine } from '../core';
import { block, dxf, jacket, line, poly, unwrap } from '../core/sample';
import { rotated, templateText } from '../core/testing-templates';
import type { PatternSession } from '../shared/pattern';
import { coordinates, mixedJacket, splitBlock } from './m0-dxf';

const change = (session: PatternSession, mm: number, ...pieceNames: string[]) =>
  engine.preview(session, { kind: 'change-length', pieceNames, mm });

test('혼합 방향 파일의 둥근 앞판은 뒤판의 방향만으로 목 쪽을 자르지 않는다', () => {
  const session = unwrap(engine.open(mixedJacket()));
  const result = change(session, -30, 'Body_Front');
  if (!result.ok) {
    expect(result.error.message).toMatch(/방향|위아래/);
    return;
  }
  const saved = unwrap(engine.exportDxf(result.value.after));
  const points = coordinates(splitBlock(saved, 'Body_Front_M').text, 1);
  expect([points[0]!.y, points[10]!.y]).toEqual([-740, -30]);
});

test('사용자가 바로잡은 앞판을 저장하고 다시 30mm 줄여도 목점이 고정된다', () => {
  // Body_Panel has straight ends only, so its direction has to be confirmed as well.
  const original = unwrap(engine.open(mixedJacket(), { pieceUp: { Body_Front_M: 'down', Body_Panel_M: 'up' } }));
  const names = ['Body_Front', 'Body_Back', 'Body_Panel'];
  const first = unwrap(engine.exportDxf(unwrap(change(original, -30, ...names)).after));
  const second = change(unwrap(engine.open(first)), -30, ...names);
  if (!second.ok) {
    expect(second.error.message).toMatch(/방향|위아래/);
    return;
  }
  const saved = unwrap(engine.exportDxf(second.value.after));
  const points = coordinates(splitBlock(saved, 'Body_Front_M').text, 1);
  expect([points[0]!.y, points[10]!.y]).toEqual([-740, -60]);
});

// Vary the straight waist around 85% of the full width. Grain was drawn from waist to hem.
test.each([339, 340, 360])('허리 %dmm, 최대폭 400mm, 둥근 밑단의 Skirt_Front에서 허리는 고정된다', width => {
  const inset = (400 - width) / 2;
  const source = dxf(block('Skirt_Front', 'M', [
    ...poly(1, [[inset, 600], [400 - inset, 600], [400, 45], [320, 15], [200, 0], [80, 15], [0, 45]]),
    ...line(7, [200, 500], [200, 100]),
  ]));
  const shorten = change(unwrap(engine.open(rotated(source, 3))), -30, 'Skirt_Front');
  if (!shorten.ok) {
    expect(shorten.error.message).toMatch(/위아래|방향/);
    return;
  }
  const saved = unwrap(engine.exportDxf(shorten.value.after));
  const outline = coordinates(splitBlock(saved, 'Skirt_Front_M').text, 1);
  expect([outline[0]!.x, outline[4]!.x]).toEqual([600, 30]);
});

test('공개 원형의 대칭 부속은 형상으로 방향을 확인할 수 없으면 먼저 묻는다', () => {
  const allowed: string[] = [];
  for (const file of ['A232F4ORU001.dxf', 'clo-pattern.dxf', 'clo2-pattern.dxf']) {
    const session = unwrap(engine.open(templateText(file), file.startsWith('clo2') ? { units: 'cm' } : {}));
    for (const { name } of session.pattern.pieces.filter(p => /^(Pattern2D_|AMX1CO-COF22)/.test(p.name))) {
      if (change(session, 1, name).ok) allowed.push(file + '/' + name);
    }
  }
  expect(allowed).toEqual([]);
});

test.each(['GMH1006FFR', 'GMH1006FLS'])('%s을 정상 뒤판과 함께 바꾸려 해도 이름과 외곽선 문제를 설명한다', name => {
  const source = templateText('GMH1006F18_AAMA.DXF');
  const session = unwrap(engine.open(source));
  const result = change(session, -10, 'GMH1006FBK', name);
  expect(result).toMatchObject({ ok: false, error: { message: expect.stringMatching(new RegExp(name + '.*외곽선')) } });
  expect(session.source === source).toBe(true);
});

test('외곽선이 열린 소매는 누락시키지 않고 열기 또는 수정 단계에서 원인을 설명한다', () => {
  const sleeve = block('Sleeve', 'M', [
    ...poly(1, [[0, 0], [200, 0], [200, 300], [0, 300]], false), ...line(7, [50, 30], [50, 160]),
  ]).join('\r\n');
  const opened = engine.open(jacket().replace('BLOCKS\r\n', 'BLOCKS\r\n' + sleeve + '\r\n'));
  const result = opened.ok ? change(opened.value, -10, 'Sleeve') : opened;
  expect(result).toMatchObject({ ok: false, error: { message: expect.stringMatching(/Sleeve.*외곽선/) } });
});

test('clo2 단위 확인, cm 저장, 재열기 때 2cm 단축은 20mm이다', () => {
  const source = templateText('clo2-pattern.dxf');
  expect(engine.open(source)).toMatchObject({ error: { code: 'unknown-units' } });
  const cm = unwrap(engine.open(source, { units: 'cm', pieceUp: { '11_M': 'up' } }));
  const edit = unwrap(change(cm, -20, '11'));
  const saved = unwrap(engine.exportDxf(edit.after));
  const ys = coordinates(splitBlock(saved, '11_M').text, 1).map(p => p.y);
  expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(68.321686, 5);
  expect(engine.open(saved)).toMatchObject({ error: { code: 'unknown-units' } });
  const outline = unwrap(engine.open(saved, { units: 'cm' })).pattern.pieces.find(p => p.name === '11')!.outline;
  expect(Math.max(...outline.map(p => p.y)) - Math.min(...outline.map(p => p.y))).toBeCloseTo(683.21686, 3);
});

test.each([0, NaN, Infinity, -500])('잘못된 변경량 %s은 적용하지 않는다', mm => {
  const session = unwrap(engine.open(rotated(jacket(), 3)));
  expect(change(session, mm, 'Body_Back')).toMatchObject({ ok: false, error: { message: expect.stringMatching(/[가-힣]/) } });
});
