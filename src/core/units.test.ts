import { patternEngine as engine } from './index';
import { block, dxf, poly, unwrap } from './sample';
import { openConfirmed, openTemplate, pieceEnding, templateText } from './testing-templates';

const FILE = 'clo2-pattern.dxf';
const heightOf = (points: readonly { y: number }[]) => Math.max(...points.map(({ y }) => y)) - Math.min(...points.map(({ y }) => y));

test('a metric file whose largest piece is only a few centimetres asks for its units', () => {
  expect(engine.open(templateText(FILE))).toMatchObject({
    error: { code: 'unknown-units', message: expect.stringMatching(/73mm.*cm.*729mm/) },
  });
});

test('centimetres give the same garment as the file in millimetres and are written back as centimetres', () => {
  const cm = openConfirmed(templateText(FILE), { units: 'cm' });
  const piece = pieceEnding(cm, '11');
  expect(heightOf(piece.outline)).toBeCloseTo(heightOf(pieceEnding(openTemplate('clo-pattern.dxf'), '11').outline), 0);
  const { after } = unwrap(engine.preview(cm, { kind: 'change-length', mm: -20, pieceNames: [piece.name] }));
  const saved = unwrap(engine.exportDxf(after));
  const heightIn = (units: 'mm' | 'cm') => heightOf(pieceEnding(unwrap(engine.open(saved, { units })), '11').outline);
  expect(heightIn('cm')).toBeCloseTo(heightOf(piece.outline) - 20, 2);
  expect(heightIn('mm')).toBeCloseTo((heightOf(piece.outline) - 20) / 10, 3);
});

test.each([['METRIC', 149, false], ['METRIC', 151, true], ['MM', 60, true], ['ENGLISH', 5, true]] as const)(
  'a %s file whose largest piece is %d long opens without asking: %s', (units, side, isOpened) => {
    const text = dxf(block('Part', 'M', poly(1, [[0, 0], [side, 0], [side, 3], [0, 3]])), 'M', units);
    expect(engine.open(text).ok).toBe(isOpened);
  });
