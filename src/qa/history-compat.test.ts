import { createHash } from 'node:crypto';
import { patternEngine as engine } from '../core';
import { openConfirmed, templateText } from '../core/testing-templates';
import { emptyHistory, mergeRecords, replayVersion } from '../app/versions';
import { unwrap } from '../core/sample';
import type { VersionRecord } from '../shared/version-history';

/** These exported DXF hashes were measured in the 4c966c5 archive before PR #31. */
test.each([
  ['GMX1016S18_AAMA.DXF', 'GMX1016S18SS', 3, 'c19638a56c316d8b4402bc4b2b509874dde404bff21a9a58bbe690f5761db84a'],
  ['GMX1416S18_AAMA.DXF', 'GMX1416S18SS', 10, '88034586ef138e4a47e315202ab51a9561c1bf8e2ceebd71cb710c0efdfa58fc'],
] as const)('%s 옛 소매통 이력 %s %d는 당시 저장한 DXF와 같다', async (file, pieceName, mm, expected) => {
  const root = openConfirmed(templateText(file));
  const record: VersionRecord = { id: '3bb5535e-4f68-49bc-8bfb-fe834194030d', parentId: 'original', createdAt: '2026-12-31T00:00:00.000Z', title: '소매통',
    adjustment: { kind: 'change-width', part: 'sleeve', basis: 'piece', mm, pieces: [{ pieceName, copies: 1 }] } };
  const replay = await replayVersion(mergeRecords(emptyHistory(root), [record]), record.id, engine);
  expect(replay.failedId).toBeUndefined();
  expect(replay.sessions).toHaveLength(1);
  const dxf = unwrap(engine.exportDxf(replay.sessions[0]!.session));
  expect(createHash('sha256').update(dxf).digest('hex')).toBe(expected);
});
