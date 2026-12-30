import { patternEngine as engine } from '../core/index';
import { garment, jacket, JACKET_UP, unwrap } from '../core/sample';
import type { PatternEngine, PatternSession } from '../shared/pattern';
import { describeAbilities } from './abilities';

const open = (source: string): PatternSession => unwrap(engine.open(source));

test('the present armhole and body widths are listed when the drawing can be changed there', () => {
  const session = open(garment());
  const { armhole, bodyWidthPieces, sleeveWidthPieces } = describeAbilities(engine, session);
  expect(armhole?.map(({ label }) => label)).toEqual(
    ['암홀 전체 둘레', 'Body FR 암홀 깊이', 'Body FR 암홀 길이', 'Body BK 암홀 깊이', 'Body BK 암홀 길이']);
  expect(armhole![0]!.mm).toBeCloseTo(unwrap(session.measurements).armholeTotal, 3);
  expect(bodyWidthPieces).toEqual([{ label: 'Body FR', mm: 60 }, { label: 'Body BK', mm: 60 }]);
  expect(sleeveWidthPieces).toBeUndefined();
});

test('an armhole that is not recognised is left out, but the widths are still listed', () => {
  const abilities = describeAbilities(engine, unwrap(engine.open(jacket(), JACKET_UP)));
  expect(abilities.armhole).toBeUndefined();
  expect(abilities.bodyWidthPieces?.map(({ label }) => label)).toEqual(['Body_Front', 'Body_Back', 'Body_Panel']);
});

test('nothing is promised when the engine refuses every trial', () => {
  const refusing: Pick<PatternEngine, 'preview'> = { preview: () => ({ ok: false, error: { code: 'invalid-geometry', message: '' } }) };
  expect(describeAbilities(refusing, open(garment()))).toEqual({});
});
