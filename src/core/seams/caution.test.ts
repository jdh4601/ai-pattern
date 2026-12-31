import type { PatternSession, SeamKind } from '../../shared/pattern';
import { seamEngine } from '../index';
import { unwrap } from '../sample';
import { openTemplate } from '../testing-templates';

const { measureSeams, confirmSeam, cautionsFor, removeSeam } = seamEngine;
const pairOf = (session: PatternSession, kind: SeamKind) => measureSeams(session).seams.find(({ pair }) => pair.kind === kind)!.pair;

test('lines that another seam already uses are named before they are taken from it', () => {
  const tee = openTemplate('MEN_CLASSIC_TEE.DXF'), side = pairOf(tee, 'side');
  const cap = measureSeams(tee).questions.find(({ kind }) => kind === 'armhole-cap')!.options![0]!;
  const cautions = cautionsFor(tee, 'armhole-cap', [...side.a, ...side.b], cap.b);
  expect(cautions).toContainEqual(expect.stringMatching(/이미 옆선\(‘REGULAR TEE.*’와 ‘REGULAR TEE.*’\) 짝에 있습니다/));
  expect(cautions).toContainEqual(expect.stringMatching(/길이가 \d+\.\dmm\(\d+\.\d%\) 다릅니다/));
});

test('a proposal, a seam that is confirmed as it was found, and a collar need no caution', () => {
  const tee = openTemplate('MEN_CLASSIC_TEE.DXF'), polo = openTemplate('SS17_M_POLO_REG_ASTM.DXF');
  const cap = measureSeams(tee).questions.find(({ kind }) => kind === 'armhole-cap')!.options![0]!;
  expect(cautionsFor(tee, cap.kind, cap.a, cap.b)).toEqual([]);
  for (const { pair } of measureSeams(polo).seams) expect(cautionsFor(polo, pair.kind, pair.a, pair.b)).toEqual([]);
});

test('a confirmed seam can be taken back, and the drawing is read as before', () => {
  const text = openTemplate('MEN_CLASSIC_TEE.DXF'), side = pairOf(text, 'side');
  const cap = measureSeams(text).questions.find(({ kind }) => kind === 'armhole-cap')!.options![0]!;
  const first = unwrap(confirmSeam(text, cap.kind, cap.a, cap.b));
  const once = { ...text, options: { ...text.options, seamPairs: first } };
  const both = { ...text, options: { ...text.options, seamPairs: unwrap(confirmSeam(once, side.kind, side.a, side.b)) } };
  const confirmed = measureSeams(both).seams.filter(({ pair }) => pair.isConfirmed);
  expect(confirmed).toHaveLength(2);
  const left = removeSeam(both, confirmed.find(({ pair }) => pair.kind === 'side')!.pair);
  expect(left).toEqual(first);
  const again = { ...text, options: { ...text.options, seamPairs: removeSeam(once, measureSeams(once).seams.find(({ pair }) => pair.isConfirmed)!.pair) } };
  expect(measureSeams(again)).toEqual(measureSeams(text));
});

test('taking back a wrong seam brings the seams back that it had replaced', () => {
  const polo = openTemplate('SS17_M_POLO_REG_ASTM.DXF'), side = pairOf(polo, 'side'), cap = pairOf(polo, 'armhole-cap');
  const wrong = { ...polo, options: { ...polo.options, seamPairs: unwrap(confirmSeam(polo, 'armhole-cap', [...side.a, ...side.b], cap.b)) } };
  expect(measureSeams(wrong).seams.length).toBeLessThan(measureSeams(polo).seams.length);
  const back = { ...polo, options: { ...polo.options, seamPairs: removeSeam(wrong, measureSeams(wrong).seams.find(({ pair }) => pair.isConfirmed)!.pair) } };
  expect(measureSeams(back)).toEqual(measureSeams(polo));
});
