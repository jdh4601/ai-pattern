import type { Adjustment, PatternPiece, PatternSession, SolutionPreview } from '../../shared/pattern';
import { patternEngine as engine } from '../index';
import { distance, last, length } from '../geometry';
import { unwrap } from '../sample';
import { readSeams } from '../seams/shape';
import { openTemplate, pieceEnding } from '../testing-templates';
import { capFrameOf } from './sleeve-cap';

const POLO = 'SS17_M_POLO_REG_ASTM.DXF', GMX = 'GMX1016S18_AAMA.DXF';
const DRAFT = '재단선 기준으로 계산한 가봉용 안입니다. 시접을 확인하기 전에는 본재단에 쓰지 마세요.';
const width = (pieceName: string, mm: number, basis: 'piece' | 'girth' = 'piece') =>
  ({ kind: 'change-width', part: 'sleeve', basis, mm, pieces: [{ pieceName, copies: 1 }] }) as const;
const sleeveOf = ({ pattern }: PatternSession, name: string): PatternPiece => pattern.pieces.find((piece) => piece.name === name)!;
const capOf = (session: PatternSession, name: string) => readSeams(sleeveOf(session, name))!.cap!.points;
const spanOf = (session: PatternSession, name: string) => { const cap = capOf(session, name); return distance(cap[0]!, last(cap)); };
const heightOf = (session: PatternSession, name: string) => capFrameOf(sleeveOf(session, name), capOf(session, name))!.height;
const armholeSeam = ({ seams }: SolutionPreview, name: string) => seams!.find(({ pair }) => pair.kind === 'armhole-cap' && pair.b[0]!.pieceName === name)!;
const nameIn = (file: string, session: PatternSession) => (file === POLO ? pieceEnding(session, 'SL1').name : 'GMX1016S18SS');

test.each([[POLO, 3], [POLO, -3], [POLO, 6], [POLO, -6], [GMX, 3], [GMX, -3]])('%s: the cap follows a sleeve that becomes %d mm wider', (file, mm) => {
  const before = openTemplate(file), name = nameIn(file, before);
  const result = unwrap(engine.preview(before, width(name, mm)));
  expect(spanOf(result.after, name) - spanOf(before, name)).toBeCloseTo(mm, 1);
  expect(Math.sign(heightOf(result.after, name) - heightOf(before, name))).toBe(-Math.sign(mm));
  const seam = armholeSeam(result, name);
  expect(Math.abs(seam.newGap)).toBeLessThan(0.1);
  expect(length(capOf(result.after, name))).toBeCloseTo(length(capOf(before, name)), 1);
  for (const { newGap } of seam.sections) expect(Math.abs(newGap)).toBeLessThan(1);
  expect(engine.exportDxf(result.after).ok).toBe(true);
});

test('the notes say that it is a draft and give the width and the height of the cap before and after', () => {
  const before = openTemplate(POLO), name = nameIn(POLO, before);
  const { warnings } = unwrap(engine.preview(before, width(name, 6)));
  expect(warnings[0]).toBe(DRAFT);
  expect(warnings.join(' ')).toMatch(/소매통 \d+\.\dcm → \d+\.\dcm.*소매산 높이를 \d+\.\dcm → \d+\.\dcm.*소매부리도 .*\d+\.\dcm → \d+\.\dcm/);
  expect(warnings.join(' ')).not.toMatch(/암홀과 소매산, 맞물리는 조각의 봉제선을 확인/);
});

test('the girth of one sleeve changes by the whole amount', () => {
  const before = openTemplate(POLO), name = nameIn(POLO, before);
  const result = engine.preview(before, { ...width(name, 5, 'girth'), pieces: before.pattern.pieces.filter(({ kind }) => kind === 'sleeve').map((piece) => ({ pieceName: piece.name, copies: 1 })) });
  if (!result.ok) throw new Error(result.error.message);
  expect(result.value.width!.girth!.after - result.value.width!.girth!.before).toBeCloseTo(5, 1);
  expect(Math.abs(armholeSeam(result.value, name).newGap)).toBeLessThan(0.1);
});

test('a width that the cap or the underarm cannot follow is refused with the reason', () => {
  const before = openTemplate(POLO), name = nameIn(POLO, before);
  expect(engine.preview(before, width(name, 60))).toMatchObject({ ok: false, error: { message: expect.stringMatching(/소매산 높이를 한도|이음각이/) } });
});

test('a raglan has no cap to fit, so a new difference of more than 2 mm is refused', () => {
  const before = openTemplate('GMX1416S18_AAMA.DXF');
  expect(unwrap(engine.preview(before, width('GMX1416S18SS', 3))).warnings.join(' ')).not.toMatch(/확인할 수 없어/);
  expect(engine.preview(before, width('GMX1416S18SS', 10))).toMatchObject({ ok: false, error: { message: expect.stringMatching(/길이 차이가 새로 2\.9mm 생겨/) } });
});

const compound = (...steps: Extract<Adjustment, { kind: 'compound' }>['steps']): Adjustment => ({ kind: 'compound', steps });

test('the width asked for holds after an armhole in the same solution, whatever the order', () => {
  const before = openTemplate(POLO), name = nameIn(POLO, before);
  const armhole = { kind: 'change-armhole', basis: 'depth', mm: 3 } as const;
  for (const steps of [compound(armhole, width(name, 3)), compound(width(name, 3), armhole)]) {
    const result = unwrap(engine.preview(before, steps));
    expect(spanOf(result.after, name) - spanOf(before, name)).toBeCloseTo(3, 1);
    expect(Math.abs(armholeSeam(result, name).newGap)).toBeLessThan(0.1);
    expect(result.warnings.join(' ')).not.toMatch(/소매산 높이와 소매부리는 그대로 두고/);
  }
});

test('a width follows a shoulder slope that moved the copy of the sleeve outline a little', () => {
  const before = openTemplate(POLO), pieceNames = ['FR', 'BK'].map((ending) => pieceEnding(before, ending).name), name = nameIn(POLO, before);
  const result = unwrap(engine.preview(before, compound({ kind: 'change-shoulder-slope', mm: 5, pieceNames }, width(name, 3))));
  expect(armholeSeam(result, name).status).toBe('ok');
});

test('the width and the cap height of one sleeve cannot both be set', () => {
  const before = openTemplate(POLO), name = nameIn(POLO, before);
  expect(engine.preview(before, compound(width(name, 2), { kind: 'change-sleeve-cap', mm: -3, pieceNames: [name] })))
    .toMatchObject({ ok: false, error: { message: expect.stringMatching(/소매통과 소매산 높이.*둘 중 하나만/) } });
});
