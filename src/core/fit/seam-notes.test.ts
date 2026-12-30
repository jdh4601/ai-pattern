import type { Adjustment, PatternSession } from '../../shared/pattern';
import { parseDxf, movePoints, serializeDxf } from '../dxf/document';
import { blockFor, distance, factorFor, notchLayers, scale } from '../geometry';
import { patternEngine as engine } from '../index';
import { unwrap } from '../sample';
import { provenSeams } from '../seams/check';
import { walk } from '../seams/walk';
import { openTemplate, pieceEnding } from '../testing-templates';
import { alongLine, pointAt } from './field';

const POLO = 'SS17_M_POLO_REG_ASTM.DXF', GMX = 'GMX1016S18_AAMA.DXF';
const shift = (session: PatternSession, mm: number): Adjustment =>
  ({ kind: 'shift-shoulder-seam', mm, pieceNames: ['FR', 'BK'].map((end) => pieceEnding(session, end).name) });
const capLine = (session: PatternSession) => walk(session.pattern, provenSeams(session).find(({ kind }) => kind === 'armhole-cap')!).pair.b[0]!.points;

/** The same shirt with the upper cap notch drawn at the shoulder seam. */
function withShoulderNotch(): PatternSession {
  const session = openTemplate(POLO), sleeve = pieceEnding(session, 'SL1'), line = capLine(session);
  const doc = unwrap(parseDxf(session.source)), factor = factorFor(session.pattern.units);
  const old = pointAt(line, 260.35), seam = pointAt(line, 240.4), layers: readonly number[] = notchLayers;
  return unwrap(engine.open(serializeDxf(movePoints(doc, blockFor(doc, session.pattern, sleeve.id)!, (p, path) =>
    (layers.includes(path.layer) && distance(scale(path.points[0]!, factor), old) < 0.6 ? scale(seam, 1 / factor) : p), 4)), session.options));
}

test.each([[5, 235.4, '앞으로'], [-5, 245.4, '뒤로']])('a cap notch at the shoulder seam follows it (%d mm)', (mm, at, direction) => {
  const before = withShoulderNotch(), result = unwrap(engine.preview(before, shift(before, mm)));
  const notches = pieceEnding(result.after, 'SL1').notches.map((p) => alongLine(capLine(before), p, 2) ?? 0);
  expect(notches.some((place) => Math.abs(place - at) < 0.2)).toBe(true);
  expect(result.warnings.join(' ')).toContain(`소매산의 어깨 노치도 5mm ${direction} 옮겼습니다`);
});

test.each([POLO, GMX])('%s: a cap notch that meets a notch of the back stays, and the note says so', (file) => {
  const before = openTemplate(file), result = unwrap(engine.preview(before, shift(before, 10)));
  const text = result.warnings.join(' ');
  const [old, now] = [before, result.after].map((session) => pieceEnding(session, file === POLO ? 'SL1' : 'SS').notches);
  expect(now).toHaveLength(old!.length);
  old!.forEach((p, i) => expect(distance(p, now![i]!)).toBeLessThan(0.01));
  expect(text).toContain('어깨선 위치를 바꾼 것 때문에 소매산 노치를 더 옮기지는 않았습니다');
  expect(text).toMatch(/카라의 노치는 옮기지 않았습니다.*10mm 앞으로/);
});

test.each([[POLO, 10, '2.0cm에서 3.0cm'], [GMX, -10, '2.0cm에서 1.0cm']])('%s: the new distance of the line between the notches is given (%d mm)', (file, mm, change) => {
  const before = openTemplate(file);
  expect(unwrap(engine.preview(before, shift(before, mm))).warnings.join(' ')).toMatch(new RegExp(`BK’.*어깨선과의 간격이 ${change}`));
});

test.each([5, 10, -10])('the old corner at the neck is not reported as a new kink (%d mm)', (mm) => {
  const before = openTemplate(POLO), result = unwrap(engine.preview(before, shift(before, mm)));
  const shoulder = result.seams!.find(({ pair }) => pair.kind === 'shoulder')!;
  expect(shoulder.status).toBe('ok');
  expect(shoulder.joints.map(({ status }) => status)).toEqual(['ok', 'ok']);
  expect(result.warnings.join(' ')).toMatch(/옆목점.*192\.4°.*새로 생긴 꺾임이 아닙니다/);
  expect(result.warnings.join(' ')).not.toMatch(/완만|꺾임이 새로 생깁니다/);
});
