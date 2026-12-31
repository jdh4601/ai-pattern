import { patternEngine as engine } from '../core';
import { unwrap } from '../core/sample';
import { openTemplate } from '../core/testing-templates';
import type { Adjustment, PatternSession } from '../shared/pattern';
import { CALCULATION_VERSION, type VersionRecord } from '../shared/version-history';
import { emptyHistory, mergeRecords, replayVersion } from './versions';

const root = openTemplate('SS17_M_POLO_REG_ASTM.DXF');
const names = (kinds: readonly string[]) => root.pattern.pieces.filter(({ kind }) => kinds.includes(kind ?? '')).map(({ name }) => name);
const bodyWidth: Adjustment = { kind: 'change-width', part: 'body', basis: 'piece', mm: 10, pieces: names(['front', 'back']).map((pieceName) => ({ pieceName, copies: 1 })) };
const shortSleeve: Adjustment = { kind: 'change-length', mm: -30, pieceNames: names(['sleeve']) };
const slope: Adjustment = { kind: 'change-shoulder-slope', mm: 5, pieceNames: names(['front']) };
const sleeveOf = ({ pattern }: PatternSession) => pattern.pieces.find(({ kind }) => kind === 'sleeve')!.outline;

/** Applies the steps one after another as records of this version. */
async function replayed(steps: readonly Adjustment[], calculationVersion: 2 | 3) {
  const records = steps.map((adjustment, i): VersionRecord => ({ id: `v${i}`, parentId: i ? `v${i - 1}` : 'original', createdAt: '2026-12-31T05:00:00Z', title: 'x', adjustment, calculationVersion }));
  return replayVersion(mergeRecords(emptyHistory(root), records), records.at(-1)!.id, engine, () => true, async () => {});
}

test('a body width of version 2 opens with the sleeve that it had, and version 3 with the fitted cap', async () => {
  const [old, now] = [await replayed([bodyWidth], 2), await replayed([bodyWidth], 3)];
  expect(sleeveOf(old.sessions[0]!.session)).toEqual(sleeveOf(root));
  expect(sleeveOf(now.sessions[0]!.session)).not.toEqual(sleeveOf(root));
});

test.each([['a kink of more than 5°', [shortSleeve]], ['differences that add up', [slope, slope, slope]]])('%s was allowed in version 2, so its record still opens', async (_, steps) => {
  expect(await replayed(steps, 2)).not.toHaveProperty('failedId');
  expect(await replayed(steps, 3)).toHaveProperty('failedId');
});

test('a change after an old version follows the rules of today', async () => {
  const { session } = (await replayed([bodyWidth], 2)).sessions[0]!;
  expect(session).not.toHaveProperty('calculation');
  expect(session.baseline!.original).toBe(root);
  expect(engine.preview(session, shortSleeve).ok).toBe(false);
});

test('a new record has the version of today', () => {
  expect(CALCULATION_VERSION).toBe(3);
  expect(unwrap(engine.preview(root, bodyWidth)).after).not.toHaveProperty('calculation');
});
