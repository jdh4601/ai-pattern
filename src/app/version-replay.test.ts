import { createHash } from 'node:crypto';
import { patternEngine as engine } from '../core';
import { unwrap } from '../core/sample';
import { openTemplate } from '../core/testing-templates';
import type { VersionRecord } from '../shared/version-history';
import { emptyHistory, mergeRecords, replayVersion } from './versions';

test.each([
  ['GMX1016S18_AAMA.DXF', 'GMX1016S18SS', 3, 'c19638a56c316d8b4402bc4b2b509874dde404bff21a9a58bbe690f5761db84a'],
  ['GMX1416S18_AAMA.DXF', 'GMX1416S18SS', 10, '88034586ef138e4a47e315202ab51a9561c1bf8e2ceebd71cb710c0efdfa58fc'],
])('replays the historical DXF for %s', async (file, pieceName, mm, hash) => {
  const root = openTemplate(file);
  const record: VersionRecord = {
    id: 'old', parentId: 'original', createdAt: '2026-12-31T04:40:52.100Z', title: '소매통',
    adjustment: { kind: 'change-width', part: 'sleeve', basis: 'piece', mm, pieces: [{ pieceName, copies: 1 }] },
  };
  const result = await replayVersion(mergeRecords(emptyHistory(root), [record]), record.id, engine);
  expect(result.failedId).toBeUndefined();
  const saved = unwrap(engine.exportDxf(result.sessions[0]!.session));
  expect(createHash('sha256').update(saved).digest('hex')).toBe(hash);
  expect(result.sessions[0]!.warnings.join(' ')).toContain('재단');
});
