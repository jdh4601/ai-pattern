import { patternEngine as engine } from '../core/index';
import { garment, jacket, JACKET_UP, unwrap } from '../core/sample';
import type { PatternEngine, PatternSession } from '../shared/pattern';
import { templateText } from '../core/testing-templates';
import { describeAbilities, describeRefusals, groupRefusals } from './abilities';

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

test('new fit abilities require successful trials, with both bodies in one shoulder-seam trial', () => {
  const session = open(garment());
  const preview = jest.fn<ReturnType<PatternEngine['preview']>, Parameters<PatternEngine['preview']>>((before, adjustment) => {
    if (adjustment.kind === 'change-shoulder-slope' && adjustment.mm > 0 && adjustment.pieceNames[0] === 'Body FR' ||
      adjustment.kind === 'shift-shoulder-seam' && adjustment.pieceNames.join(',') === 'Body FR,Body BK') {
      return engine.preview(before, { kind: 'match-collar' });
    }
    return { ok: false, error: { code: 'invalid-geometry', message: '' } };
  });
  expect(describeAbilities({ preview }, session)).toEqual({
    shoulderSlopePieces: ['Body FR'], shoulderSeamPairs: [['Body FR', 'Body BK']],
  });
  expect(preview).toHaveBeenCalledWith(session, expect.objectContaining({ kind: 'compound' }));
});

test('says why the shoulder and balance cannot be changed, in the words of the engine', () => {
  const session = open(templateText('GMX1416S18_AAMA.DXF'));
  const refusals = describeRefusals(engine, session);
  const reason = '‘GMX1416S18FR’에서 어깨선과 암홀을 구분할 수 없습니다.';
  expect(refusals.filter(({ piece }) => piece === 'GMX1416S18FR')).toEqual([
    { piece: 'GMX1416S18FR', change: '어깨 경사', reason },
    { piece: 'GMX1416S18FR', change: '어깨선 위치', reason },
    { piece: 'GMX1416S18FR', change: '앞뒤 기장 밸런스', reason },
  ]);
});

test('nothing is refused where the changes work', () => {
  expect(describeRefusals(engine, open(templateText('GMX1016S18_AAMA.DXF')))).toEqual([]);
});

test('pieces and changes with the same reason are told once', () => {
  const session = open(templateText('GMX1416S18_AAMA.DXF'));
  expect(groupRefusals(describeRefusals(engine, session))).toEqual([
    {
      changes: ['어깨 경사', '어깨선 위치', '앞뒤 기장 밸런스'], pieces: ['GMX1416S18FR', 'GMX1416S18BK'],
      reason: '해당 조각에서 어깨선과 암홀을 구분할 수 없습니다.',
    },
    {
      changes: ['소매산 높이'], pieces: ['GMX1416S18SS', 'GMX1416S18SS1'],
      reason: '해당 조각은 래글런 소매라 독립된 소매산이 없어 소매산 높이를 바꿀 수 없습니다.',
    },
  ]);
});

test('set-in sleeves that support sleeve cap height are advertised in abilities', () => {
  expect(describeAbilities(engine, open(templateText('SS17_M_POLO_REG_ASTM.DXF'))).sleeveCapPieces).toEqual(['SS17_M POLO REG SL1']);
  expect(describeAbilities(engine, open(templateText('GMX1016S18_AAMA.DXF'))).sleeveCapPieces).toEqual(['GMX1016S18SS', 'GMX1016S18SS1']);
});

test('a piece whose upper end is not confirmed says that confirming it comes first', () => {
  const refusals = describeRefusals(engine, unwrap(engine.open(jacket())));
  expect(refusals).toContainEqual({ piece: 'Body_Front', change: '어깨 경사', reason: '‘Body_Front’ 조각의 위아래를 먼저 확인해 주세요.' });
});
