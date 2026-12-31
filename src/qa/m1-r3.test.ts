/** Which pieces are sewn on but not compared (M1 round 3). */
import { seamEngine } from '../core';
import { openConfirmed, templateText } from '../core/testing-templates';

test('검사하지 않는 봉제선 목록: 후드, 커프스, 허리단이 있는 원형만 알린다', () => {
  const found: Record<string, unknown> = {};
  for (const file of ['SS17_M_POLO_REG_ASTM.DXF', 'GMX1016S18_AAMA.DXF', 'GMX1416S18_AAMA.DXF', 'GMH1006F18_AAMA.DXF', 'GMH2446F17_INCLALLOWANCE_AAMA.DXF',
    'A232F4ORU001.dxf', 'GLX4802S19_AAMA.DXF', 'MEN_CLASSIC_TEE.DXF', 'ORILEGWB_AAMA.DXF']) {
    const session = openConfirmed(templateText(file));
    const { unchecked = [] } = seamEngine.measureSeams(session);
    found[file] = unchecked.map(u => [u.part, u.pieceNames]);
    for (const item of unchecked) for (const name of item.pieceNames) expect(item.message).toContain(name);
  }
  process.stderr.write(`UNCHECKED ${JSON.stringify(found)}\n`);
});
