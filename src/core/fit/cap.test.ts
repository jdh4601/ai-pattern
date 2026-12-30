import { parseDxf } from '../dxf/document';
import { patternEngine as engine } from '../index';
import { unwrap } from '../sample';
import { openTemplate, pieceEnding } from '../testing-templates';

test.each([['SS17_M_POLO_REG_ASTM.DXF', ['SL1']], ['GMX1016S18_AAMA.DXF', ['SS', 'SS1']]])('%s: a sleeve that keeps its shape is not written again', (file, sleeves) => {
  const before = openTemplate(file);
  for (const mm of [-10, -5, 5, 10]) {
    const { after } = unwrap(engine.preview(before, { kind: 'shift-shoulder-seam', mm, pieceNames: ['FR', 'BK'].map((end) => pieceEnding(before, end).name) }));
    const [old, next] = [before, after].map(({ source }) => unwrap(parseDxf(source)).blocks);
    for (const ending of sleeves) {
      const { id } = pieceEnding(before, ending);
      expect(next!.find((block) => block.id === id)).toEqual(old!.find((block) => block.id === id));
    }
  }
});
