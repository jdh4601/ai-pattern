import { patternEngine as engine } from '../index';
import { rulesOf } from '../rules';
import { openTemplate, pieceEnding } from '../testing-templates';

// Every template whose sleeve cannot be cut along its side seams refuses the other steps, so here no sleeve is.
jest.mock('../rules', () => ({ rulesOf: (): ReturnType<typeof rulesOf> => ({ countsFromOriginal: true, fitsCapToBody: true, refusesSharpSides: true, slidesCuff: false }) }));

test('a compound says which amount of its length works', () => {
  const before = openTemplate('SS17_M_POLO_REG_ASTM.DXF'), names = (endings: readonly string[]) => endings.map((ending) => pieceEnding(before, ending).name);
  const compound = (mm: number) => engine.preview(before, { kind: 'compound', steps: [
    { kind: 'change-shoulder-slope', mm: 2, pieceNames: names(['FR', 'BK']) }, { kind: 'change-length', mm, pieceNames: names(['SL1']) },
  ] });
  const result = compound(-30), amount = Number(/기장은 이 도면에서 -(\d+)mm까지/.exec(result.ok ? '' : result.error.message)![1]);
  expect(compound(-amount).ok).toBe(true);
  expect(compound(-amount - 1).ok).toBe(false);
});
