import { patternEngine as engine } from '../index';
import { openTemplate } from '../testing-templates';

/** The AI is told what a trial of 2 mm allows, so the usual 5 mm must be possible there too. */
test.each(['SS17_M_POLO_REG_ASTM.DXF', 'GMX1016S18_AAMA.DXF', 'MEN_CLASSIC_TEE.DXF', 'GMH1006F18_AAMA.DXF'])('%s: 2 mm and 5 mm are allowed on the same pieces', (file) => {
  const session = openTemplate(file);
  const bodies = session.pattern.pieces.filter(({ kind, role }) => kind === 'front' || kind === 'back' || role === 'front' || role === 'back');
  for (const kind of ['change-shoulder-slope', 'change-body-balance'] as const) {
    for (const { name } of bodies) {
      for (const sign of [1, -1]) {
        const isAllowed = (mm: number) => engine.preview(session, { kind, mm: sign * mm, pieceNames: [name] }).ok;
        expect([kind, name, sign, isAllowed(2)]).toEqual([kind, name, sign, isAllowed(5)]);
      }
    }
  }
});
