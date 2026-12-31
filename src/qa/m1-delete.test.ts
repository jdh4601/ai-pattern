import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createFileNotes } from '../../electron/file-notes';
import { fingerprintOf } from '../../electron/dxf-files';
import { seamEngine } from '../core';
import { unwrap } from '../core/sample';
import { openConfirmed, templateText } from '../core/testing-templates';

test('TEE에서 확인한 짝을 지우고 새로운 파일 노트 객체로 다시 읽으면 다시 묻는다', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'm1-delete-'));
  try {
    const source = templateText('MEN_CLASSIC_TEE.DXF');
    const hash = fingerprintOf(source);
    const original = openConfirmed(source);
    const question = seamEngine.measureSeams(original).questions.find(q => q.kind === 'armhole-cap')!;
    const pair = question.options![0]!;
    const notes = createFileNotes(directory);
    await notes.saveSeams(hash, unwrap(seamEngine.confirmSeam(original, pair.kind, pair.a, pair.b)));
    const reopened = openConfirmed(source, { seamPairs: await createFileNotes(directory).seams(hash) });
    const confirmed = seamEngine.measureSeams(reopened).seams.find(s => s.pair.isConfirmed)!;
    expect(confirmed.pair.kind).toBe('armhole-cap');
    await notes.saveSeams(hash, seamEngine.removeSeam(reopened, confirmed.pair));
    const deleted = await createFileNotes(directory).seams(hash);
    expect(deleted).toEqual([]);
    const final = seamEngine.measureSeams(openConfirmed(source, { seamPairs: deleted }));
    expect(final.seams.some(s => s.pair.isConfirmed)).toBe(false);
    expect(final.questions.some(q => q.kind === 'armhole-cap')).toBe(true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
