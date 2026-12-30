import { patternEngine as engine } from './index';
import { kindOf } from './piece-kind';
import { block, dxf, poly, unwrap } from './sample';
import { openTemplate, pieceEnding } from './testing-templates';

test.each([
  ['REGULAR TEEFR', 'FRONT', 'front'],
  ['REGULAR TEEBK', 'REGULAR TEEBK1', 'back'],
  ['REGULAR TEESL BK', 'REGULAR TEESL FR', 'sleeve'],
  ['REGULAR TEESL FR', 'REGULAR TEESL BK', 'sleeve'],
  ['REGULAR TEECO', 'COLLAR RIB', 'collar'],
  ['REGULAR TEESS1', 'SLEEVE WITH CUFF', 'sleeve'],
  ['REGULAR TEECU', 'SLEEVE CUFF', 'auxiliary'],
  ['REGULAR TEEYL', 'PLACKET LOWER', 'auxiliary'],
  ['REGULAR TEEIY', 'PLACKET U_INTERLIN', 'auxiliary'],
  ['REGULAR TEESLS', 'TIGHT LEG SHORT', 'lower'],
  ['REGULAR TEEXX', undefined, null],
] as const)('%s with the category %s is %s', (name, category, kind) => {
  expect(kindOf({ name, category }, 'REGULAR TEE')).toBe(kind);
});

test('a name and a category that disagree give no kind', () => {
  expect(kindOf({ name: 'Demo FR', category: 'BACK' }, 'Demo')).toBeNull();
});

test('the halves of a sleeve are not taken for the front and back of the body', () => {
  const session = openTemplate('MEN_CLASSIC_TEE.DXF');
  expect(['TEEFR', 'TEEBK', 'SL FR', 'SL BK'].map((end) => pieceEnding(session, end).role)).toEqual(['front', 'back', null, null]);
});

test('a piece whose name and category disagree is left for the user to identify', () => {
  const square = poly(1, [[0, 0], [100, 0], [100, 300], [0, 300]]);
  const text = dxf([...block('Demo FR', 'M', [0, 'TEXT', 1, 'Category: BACK', ...square])]);
  expect(unwrap(engine.open(text)).pattern.pieces[0]!.role).toBeNull();
});

test.each([
  ['GMX1016S18_AAMA.DXF', ['YL', 'IX', 'IY']],
  ['GMX1416S18_AAMA.DXF', ['YL', 'IX', 'IY']],
  ['SS17_M_POLO_REG_ASTM.DXF', ['YL', 'IX', 'IY']],
  ['GLX4802S19_AAMA.DXF', ['SLS', 'SLO', 'SLL']],
] as const)('%s: plackets and trouser legs are neither a body nor a sleeve', (file, endings) => {
  const session = openTemplate(file);
  for (const ending of endings) {
    for (const part of ['body', 'sleeve'] as const) {
      expect(engine.preview(session, { kind: 'change-width', part, basis: 'piece', mm: 2, pieces: [{ pieceName: pieceEnding(session, ending).name, copies: 1 }] }))
        .toMatchObject({ error: { code: 'invalid-adjustment' } });
    }
  }
});

test.each([['Pants Front', 'lower'], ['TROUSER BK', 'lower'], ['바지 뒤판', 'lower'], ['Pants Pocket', 'auxiliary']])(
  'the name %s alone is enough for %s', (name, kind) => { expect(kindOf({ name })).toBe(kind); });
