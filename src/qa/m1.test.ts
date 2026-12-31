/** M1 round 1: confirmed seams across sizes and exports, damaged notes, and trousers with two fronts. */
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { DxfFiles } from '../../electron/dxf-files';
import { fingerprintOf } from '../../electron/dxf-files';
import { createFileNotes, withDirections } from '../../electron/file-notes';
import { patternEngine as engine } from '../core';
import { block, dxf, line, poly, unwrap, type Pair } from '../core/sample';
import { openConfirmed, templateText } from '../core/testing-templates';
import type { ConfirmedSeam } from '../shared/pattern';
import { confirmedOf, describeSeam, measureSeams } from './m1-templates';
import { seamEngine } from '../core';

const { confirmSeam } = seamEngine;

const LEG: readonly Pair[] = [[0, 0], [200, 0], [250, 700], [215, 722], [203, 770], [200, 960], [20, 980]];
const legs = (names: readonly string[]) => {
  const source = dxf(names.flatMap(name => block(name, 'M', [...poly(1, LEG), ...line(7, [120, 100], [120, 500])])));
  return unwrap(engine.open(source, { pieceUp: Object.fromEntries(names.map(name => [`${name}_M`, 'up' as const])) }));
};

test.each([
  [['Pants Front', 'Pants Front 2']],
  [['Pants Front Left', 'Pants Front Right']],
  [['Pants FR', 'Pants FR2']],
  [['Pants Back Left', 'Pants Back Right']],
  [['Pants Front Left', 'Pants Front Right', 'Pants Back']],
  [['Pants Front Left', 'Pants Front Right', 'Pants Back Left', 'Pants Back Right']],
])('바지 %j 은 짝을 확정하지 않고 묻는다', (names) => {
  const { seams, questions } = measureSeams(legs(names));
  expect(seams).toEqual([]);
  expect([...new Set(questions.map(q => q.kind))].sort()).toEqual(['inseam', 'outseam']);
  expect(questions.every(q => q.candidates.length === names.length)).toBe(true);
});

test('앞판 두 장과 뒤판 두 장에서 한 짝을 확인하면 그 짝만 쓰고 나머지는 계속 묻는다', () => {
  const session = legs(['Pants Front Left', 'Pants Front Right', 'Pants Back Left', 'Pants Back Right']);
  const inseam = measureSeams(session).questions.find(q => q.kind === 'inseam')!;
  const answer = unwrap(confirmSeam(session, 'inseam', [inseam.candidates[0]!], [inseam.candidates[2]!]));
  const after = measureSeams(unwrap(engine.open(session.source, { ...session.options, seamPairs: answer })));
  expect(after.seams.map(s => s.pair.kind)).toEqual(['inseam']);
  expect(after.questions.find(q => q.kind === 'inseam')!.candidates).toHaveLength(2);
  expect(after.questions.find(q => q.kind === 'outseam')!.candidates).toHaveLength(4);
});

describe('손상된 저장 파일', () => {
  const hash = 'a'.repeat(64), other = 'b'.repeat(64);
  const seam = { kind: 'side' as const, a: [{ pieceId: 'F_M', start: 0, count: 2, of: 4, copies: 1 }], b: [{ pieceId: 'B_M', start: 0, count: 2, of: 4, copies: 1 }] };
  let directory: string;
  beforeEach(async () => { directory = await mkdtemp(path.join(tmpdir(), 'qa-notes-')); jest.spyOn(console, 'error').mockImplementation(() => undefined); });
  afterEach(async () => { await rm(directory, { recursive: true, force: true }); jest.restoreAllMocks(); });
  const file = (name = hash) => path.join(directory, `${name}.json`);
  const bad = {
    빈파일: '', 잘린JSON: '{"version":1,"seamPairs":[', 널: 'null', 배열: '[]', 버전없음: '{"seamPairs":[]}', 쓰레기: '\u0000\u0001garbage',
    음수시작: JSON.stringify({ version: 1, seamPairs: [{ ...seam, a: [{ ...seam.a[0]!, start: -1 }] }] }),
    빈선: JSON.stringify({ version: 1, seamPairs: [{ ...seam, a: [] }] }),
    큰파일: JSON.stringify({ version: 1, note: 'x'.repeat(2_100_000) }),
  };

  test.each(Object.entries(bad))('%s: 읽으면 빈 값이고, 다시 답하면 원본을 옆에 두고 저장한다', async (_, content) => {
    await writeFile(file(), content);
    const notes = createFileNotes(directory);
    expect(await notes.seams(hash)).toEqual([]);
    expect(await notes.directions(hash)).toEqual({});
    await notes.saveSeams(hash, [seam]);
    expect(await notes.seams(hash)).toEqual([seam]);
    const aside = (await readdir(directory)).filter(name => name.endsWith('.damaged'));
    expect(aside).toHaveLength(1);
    expect(await readFile(path.join(directory, aside[0]!), 'utf8')).toBe(content);
  });

  test('새 버전 앱이 쓴 파일은 덮어쓰지 않는다', async () => {
    const content = '{"version":2,"seamPairs":"새 형식"}';
    await writeFile(file(), content);
    const notes = createFileNotes(directory);
    expect(await notes.seams(hash)).toEqual([]);
    await expect(notes.saveSeams(hash, [seam])).rejects.toThrow();
    await expect(notes.addDirections(hash, { F_M: 'up' })).rejects.toThrow();
    expect(await readFile(file(), 'utf8')).toBe(content);
  });

  test('손상된 원본에서 복사하면 내보낸 파일의 저장 값을 지우지 않는다', async () => {
    const notes = createFileNotes(directory);
    await notes.saveSeams(other, [seam]);
    await writeFile(file(), '{broken');
    await notes.copy(hash, other).catch(() => undefined);
    expect(await notes.seams(other)).toEqual([seam]);
  });

  test('내보낸 파일에는 원본에서 확인한 짝이 복사된다', async () => {
    const notes = createFileNotes(directory);
    const files = { originalFingerprint: () => hash, saveDxf: async () => ({ ok: true, value: {} }) } as unknown as DxfFiles;
    const desktop = withDirections(files, notes);
    await desktop.saveSeams('doc', [seam]);
    await desktop.saveDxf('doc', 'v2.dxf', '수정한 도면');
    expect(await notes.seams(fingerprintOf('수정한 도면'))).toEqual([seam]);
  });

  test('도면에 맞지 않는 저장 값은 짝으로 쓰지 않고 파일을 연다', () => {
    const source = templateText('SS17_M_POLO_REG_ASTM.DXF');
    const plain = openConfirmed(source);
    const id = plain.pattern.pieces[0]!.id;
    const wrong: ConfirmedSeam[] = [[{ ...seam.a[0]!, pieceId: '없는 조각' }], [{ ...seam.a[0]!, pieceId: id, of: 99_999 }], [{ ...seam.a[0]!, pieceId: id, start: 100_000 }]]
      .map(lines => ({ kind: 'side', a: lines, b: lines }));
    const session = openConfirmed(source, { seamPairs: wrong });
    expect(confirmedOf(session)).toEqual([]);
    expect(measureSeams(session).seams.map(s => describeSeam(s.pair))).toEqual(measureSeams(plain).seams.map(s => describeSeam(s.pair)));
  });
});
