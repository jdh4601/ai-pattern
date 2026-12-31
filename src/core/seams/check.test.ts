import type { Adjustment, PatternSession, SeamCheck, SeamKind, SolutionPreview } from '../../shared/pattern';
import { patternEngine as engine } from '../index';
import { garment, unwrap } from '../sample';
import { openConfirmed, openTemplate, pieceEnding, templateText } from '../testing-templates';
import { checkSeams, measureSeams } from './check';
import { judgeCollar } from './collar';

const POLO = 'SS17_M_POLO_REG_ASTM.DXF';
const shorten = (session: PatternSession, mm: number, ...endings: string[]): Adjustment =>
  ({ kind: 'change-length', mm, pieceNames: endings.map((ending) => pieceEnding(session, ending).name) });
const change = (session: PatternSession, adjustment: Adjustment): SolutionPreview => unwrap(engine.preview(session, adjustment));
const seam = ({ seams }: SolutionPreview, kind: SeamKind): SeamCheck => seams!.find(({ pair }) => pair.kind === kind)!;

test('the drawing gives the length, difference and ratio of every seam', () => {
  const { seams, questions } = measureSeams(openTemplate(POLO));
  expect(questions).toEqual([]);
  const of = (kind: SeamKind) => seams.find(({ pair }) => pair.kind === kind)!;
  expect(of('neck-collar').length.a).toBeCloseTo(461.53, 1);
  expect(of('neck-collar').length.ratio).toBeCloseTo(0.953, 3);
  expect(of('armhole-cap').length.difference).toBeCloseTo(0.96, 1);
  expect(of('side')).toMatchObject({ isCuttingLine: true });
});

test('a file with sewing lines is measured on them', () => {
  const { seams } = measureSeams(openTemplate('GMH2446F17_INCLALLOWANCE_AAMA.DXF'));
  expect(seams.length).toBeGreaterThan(0);
  expect(seams.every(({ isCuttingLine }) => !isCuttingLine)).toBe(true);
});

test('matching notches divide a seam, and other notches do not', () => {
  const sections = (file: string, kind: SeamKind) => measureSeams(openTemplate(file)).seams
    .find(({ pair }) => pair.kind === kind)!.sections.map(({ a, b }) => [Math.round(a), Math.round(b)]);
  expect(sections(POLO, 'side')).toEqual([[240, 240], [259, 259]]);
  expect(sections(POLO, 'armhole-cap')).toHaveLength(3);
  expect(sections('A232F4ORU001.dxf', 'side')).toEqual([]);
});

test('notches without a partner are counted on their side of the seam', () => {
  const counts = (file: string) => measureSeams(openTemplate(file)).seams.filter(({ pair }) => pair.kind === 'armhole-cap').map(({ unmatchedNotches }) => unmatchedNotches);
  expect(counts(POLO)).toEqual([{ a: 0, b: 0 }]);
  expect(counts('A232F4ORU001.dxf')).toEqual([{ a: 0, b: 1 }, { a: 0, b: 0 }, { a: 0, b: 1 }, { a: 0, b: 0 }]);
});

test('shortening only the front leaves a new difference at the side seam', () => {
  const before = openTemplate(POLO);
  const result = change(before, shorten(before, -30, 'FR'));
  const side = seam(result, 'side');
  expect(side.newGap).toBeCloseTo(30, 1);
  expect(side.status).toBe('unresolved');
  expect(result.warnings.join(' ')).toMatch(/옆선.*3\.0cm/);
  for (const kind of ['shoulder', 'armhole-cap', 'neck-collar', 'underarm'] as const) {
    expect(seam(result, kind)).toMatchObject({ status: 'ok', newGap: expect.closeTo(0, 5) });
  }
});

test('a difference that the drawing already had is not new', () => {
  const before = openTemplate(POLO);
  const result = change(before, shorten(before, -30, 'FR', 'BK'));
  expect(result.seams!.every(({ status }) => status === 'ok')).toBe(true);
  expect(seam(result, 'neck-collar').after.difference).toBeCloseTo(-21.71, 1);
  expect(result.warnings.join(' ')).not.toMatch(/새로/);
});

test('a collar is judged by its first ratio to the neck', () => {
  const before = openTemplate(POLO);
  expect(seam(change(before, { kind: 'raise-front-neck', mm: 5 }), 'neck-collar').status).toBe('ok');
  const narrowed = change(before, { kind: 'narrow-neck', mm: 10 });
  expect(seam(narrowed, 'neck-collar').status).toBe('unresolved');
  expect(narrowed.warnings.join(' ')).toMatch(/원래 카라는 목둘레의 95\.3%/);
});

test('a collar that now fits is not a new difference, but a lost shortening is mentioned', () => {
  for (const session of [openTemplate(POLO), unwrap(engine.open(garment()))]) {
    const result = change(session, { kind: 'match-collar' });
    expect(seam(result, 'neck-collar')).toMatchObject({ status: 'warning', after: { difference: expect.closeTo(0, 0) } });
    expect(result.warnings.join(' ')).not.toMatch(/길이 차이가 새로/);
    expect(result.warnings.join(' ')).toMatch(/원래 카라는 목둘레의 9\d\.\d%\(\d\.\dcm 짧음\).*일부러 짧게/);
  }
});

const collar = (a: number, b: number, nextA: number, nextB: number) => {
  const length = (x: number, y: number) => ({ a: x, b: y, difference: y - x, ratio: y / x });
  return judgeCollar({ before: length(a, b), after: length(nextA, nextB), newGap: nextB - nextA * (b / a) });
};
test.each([
  ['short by less than 5 mm', 100, 96, 'ok', undefined],
  ['short by less than 2 %', 460, 452, 'ok', undefined],
  ['short by 2 % and 5 mm', 460, 450, 'warning', '일부러 짧게'],
  ['a little too long', 460, 470, 'ok', undefined],
  ['longer by a button stand', 400, 425, 'warning', '단추 여밈'],
])('fitting a collar that was %s', (_, neck, length, status, note) => {
  const result = collar(neck, length, neck, neck);
  expect(result.status).toBe(status);
  if (note) expect(result.note).toContain(note); else expect(result.note).toBeUndefined();
});

test('a collar that fits less than before is still a problem', () => {
  expect(collar(460, 460, 470, 460)).toMatchObject({ status: 'unresolved', note: expect.stringContaining('100.0%에서 97.9%') });
  expect(collar(460, 440, 480, 440).status).toBe('unresolved');
  // Too short by 8 mm before, too long by 7 mm now.
  expect(collar(460, 452, 445, 452).status).toBe('unresolved');
});

test('a changed piece whose seam is not certain is reported as a question', () => {
  const before = openConfirmed(templateText('clo-pattern.dxf'));
  const result = change(before, { kind: 'change-length', mm: -10, pieceNames: ['11'] });
  expect(result.seams).toEqual([]);
  expect(result.seamQuestions!.map(({ kind }) => kind)).toContain('side');
});

test('questions about untouched pieces are left out', () => {
  const before = openTemplate('MEN_CLASSIC_TEE.DXF');
  const result = change(before, shorten(before, -10, 'TEEFR', 'TEEBK'));
  expect(result.seamQuestions!.map(({ kind }) => kind)).toEqual(['armhole-cap']);
});

test('a check after a change tells the notches without a partner, except for a collar', () => {
  const before = openTemplate('GMX1016S18_AAMA.DXF'), measured = measureSeams(before).seams;
  const { seams } = checkSeams(before, before);
  expect(seams.some(({ pair }) => pair.kind === 'neck-collar')).toBe(true);
  for (const { pair, unmatchedNotches } of seams) {
    expect(unmatchedNotches).toEqual(pair.kind === 'neck-collar' ? undefined : measured.find((seam) => seam.pair.id === pair.id)!.unmatchedNotches);
  }
});
