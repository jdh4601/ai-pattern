import { seamEngine } from '../index';
import { openTemplate } from '../testing-templates';

const uncheckedOf = (file: string) => seamEngine.measureSeams(openTemplate(file)).unchecked;

test('the hood, cuff and waistband that are not compared are told, but not a hood facing', () => {
  expect(uncheckedOf('GMH2446F17_INCLALLOWANCE_AAMA.DXF')).toEqual([
    { part: 'hood', pieceNames: ['GMH2446F17HO', 'GMH2446F17HO2', 'GMH2446F17HO3'], message: expect.stringMatching(/후드.*목둘레.*검사하지 않았습니다/) },
    { part: 'cuff', pieceNames: ['GMH2446F17CA'], message: expect.stringMatching(/커프스.*소매부리.*검사하지 않았습니다/) },
    { part: 'waistband', pieceNames: ['GMH2446F17WA'], message: expect.stringMatching(/허리단.*검사하지 않았습니다/) },
  ]);
});

test('a sleeve with a cuff is no cuff, and a drawing without such pieces tells nothing', () => {
  expect(uncheckedOf('GMX1016S18_AAMA.DXF')).toEqual([expect.objectContaining({ part: 'cuff', pieceNames: ['GMX1016S18CU'] })]);
  expect(uncheckedOf('SS17_M_POLO_REG_ASTM.DXF')).toEqual([]);
});
