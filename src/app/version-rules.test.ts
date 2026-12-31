import { patternEngine as engine } from '../core';
import { cuffSize } from '../core/cuff';
import { unwrap } from '../core/sample';
import { openTemplate, pieceEnding } from '../core/testing-templates';
import type { Adjustment, PatternSession } from '../shared/pattern';
import { CALCULATION_VERSION, type VersionRecord } from '../shared/version-history';
import { emptyHistory, mergeRecords, replayVersion } from './versions';

const root = openTemplate('SS17_M_POLO_REG_ASTM.DXF'), trousers = openTemplate('GLX4802S19_AAMA.DXF');
const names = (kinds: readonly string[]) => root.pattern.pieces.filter(({ kind }) => kinds.includes(kind ?? '')).map(({ name }) => name);
const bodyWidth: Adjustment = { kind: 'change-width', part: 'body', basis: 'piece', mm: 10, pieces: names(['front', 'back']).map((pieceName) => ({ pieceName, copies: 1 })) };
const shortSleeve: Adjustment = { kind: 'change-length', mm: -30, pieceNames: names(['sleeve']) };
const longLeg: Adjustment = { kind: 'change-length', mm: 40, pieceNames: [pieceEnding(trousers, 'SLS').name] };
const slope: Adjustment = { kind: 'change-shoulder-slope', mm: 5, pieceNames: names(['front']) };
const sleevePiece = (session: PatternSession) => pieceEnding(session, 'SL1'), sleeveOf = (session: PatternSession) => sleevePiece(session).outline;

/** Applies the steps one after another as records of this version. */
async function replayed(steps: readonly Adjustment[], calculationVersion: 2 | 3, first = root) {
  const records = steps.map((adjustment, i): VersionRecord => ({ id: `v${i}`, parentId: i ? `v${i - 1}` : 'original', createdAt: '2026-12-31T05:00:00Z', title: 'x', adjustment, calculationVersion }));
  return replayVersion(mergeRecords(emptyHistory(first), records), records.at(-1)!.id, engine, () => true, async () => {});
}

test('a body width of version 2 opens with the sleeve that it had, and version 3 with the fitted cap', async () => {
  const [old, now] = [await replayed([bodyWidth], 2), await replayed([bodyWidth], 3)];
  expect(sleeveOf(old.sessions[0]!.session)).toEqual(sleeveOf(root));
  expect(sleeveOf(now.sessions[0]!.session)).not.toEqual(sleeveOf(root));
});

test.each([['a kink of more than 5°', trousers, [longLeg]], ['differences that add up', root, [slope, slope, slope]]])('%s was allowed in version 2, so its record still opens', async (_, first, steps) => {
  expect(await replayed(steps, 2, first)).not.toHaveProperty('failedId');
  expect(await replayed(steps, 3, first)).toHaveProperty('failedId');
});

test('a sleeve length of version 2 opens with the cuff that it had', () => {
  const old = unwrap(engine.replayLegacy!(root, shortSleeve, 2)), now = unwrap(engine.preview(root, shortSleeve));
  const cuff = (session: PatternSession) => cuffSize(sleevePiece(session))!.width;
  expect(cuff(old.after)).toBeCloseTo(cuff(root), 2);
  expect(cuff(now.after)).toBeGreaterThan(cuff(root) + 10);
});

test('a change after an old version follows the rules of today', async () => {
  const { session } = (await replayed([bodyWidth], 2)).sessions[0]!;
  expect(session).not.toHaveProperty('calculation');
  expect(session.baseline!.original).toBe(root);
  expect(cuffSize(sleevePiece(unwrap(engine.preview(session, shortSleeve)).after))!.width).toBeGreaterThan(cuffSize(sleevePiece(root))!.width + 10);
});

test('a new record has the version of today', () => {
  expect(CALCULATION_VERSION).toBe(3);
  expect(unwrap(engine.preview(root, bodyWidth)).after).not.toHaveProperty('calculation');
});
