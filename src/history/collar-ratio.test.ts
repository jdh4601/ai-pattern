import { versionRecord } from '../../electron/ipc-schemas';
import { toSavedAdjustment } from '../app/snapshot';
import type { Adjustment } from '../shared/pattern';
import { adjustmentSummary } from './VersionHistoryPanel';

const match = (ratio: number): Adjustment => ({ kind: 'match-collar', ratio });

test('the ratio is saved, checked on the way to the file and shown in the history', () => {
  const record = { id: '7d8f4c1e-5a34-4b8e-9d55-0d1c1a2b3c4d', parentId: 'original', createdAt: '2026-12-30T00:00:00.000Z', title: '카라' };
  expect(toSavedAdjustment(match(0.976))).toEqual(match(0.976));
  expect(versionRecord.parse({ ...record, adjustment: match(0.976) }).adjustment).toEqual(match(0.976));
  expect(versionRecord.safeParse({ ...record, adjustment: match(2) }).success).toBe(false);
  expect(adjustmentSummary(match(0.976))).toBe('카라 길이 목둘레의 97.6%');
  expect(adjustmentSummary({ kind: 'match-collar' })).toBe('카라 길이 목둘레의 100.0%');
});
