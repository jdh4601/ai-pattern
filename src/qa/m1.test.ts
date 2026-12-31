/** M1 round 1: confirmed seams across sizes and exports, damaged notes, and trousers with two fronts. */
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { DxfFiles } from '../../electron/dxf-files';
import { fingerprintOf } from '../../electron/dxf-files';
import { createFileNotes, withDirections } from '../../electron/file-notes';
import { patternEngine as engine, seamEngine } from '../core';
import { block, dxf, line, poly, unwrap, type Pair } from '../core/sample';
import { openConfirmed, templateText } from '../core/testing-templates';
import type { Adjustment, ConfirmedSeam, PatternSession, SeamPair, SeamPart, Point } from '../shared/pattern';

const { measureSeams, confirmSeam } = seamEngine;
const TEMPLATES = ['SS17_M_POLO_REG_ASTM.DXF', 'GMX1016S18_AAMA.DXF', 'GMX1416S18_AAMA.DXF', 'GMH1006F18_AAMA.DXF',
  'GMH2446F17_INCLALLOWANCE_AAMA.DXF', 'A232F4ORU001.dxf', 'GLX4802S19_AAMA.DXF', 'MEN_CLASSIC_TEE.DXF', 'ORILEGWB_AAMA.DXF', 'clo-pattern.dxf', 'clo2-pattern.dxf'];

/** The clo2 file does not name its unit, so the user is asked first. */
const unitsOf = (file: string) => (file === 'clo2-pattern.dxf' ? { units: 'cm' as const } : {});
const length = (points: readonly Point[]) => points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0);
const side = (parts: readonly SeamPart[]) => parts.reduce((sum, p) => sum + p.copies * length(p.points), 0);
const pieceName = (parts: readonly SeamPart[]) => parts.map(p => p.pieceName).join('+');
const describeSeam = ({ kind, a, b }: SeamPair) => `${kind} ${pieceName(a)}~${pieceName(b)}`;
const confirmedOf = (session: PatternSession) => measureSeams(session).seams.filter(s => s.pair.isConfirmed).map(s => s.pair);

/** Every seam the app proves or offers, confirmed one at a time as the window does it. */
function answersOf(session: PatternSession): readonly { answer: readonly ConfirmedSeam[]; chosen: SeamPair }[] {
  const { seams, questions } = measureSeams(session);
  const chosen = [...seams.map(s => s.pair), ...questions.flatMap(q => (q.options ?? []).slice(0, 2))];
  return chosen.flatMap((pair) => {
    const result = confirmSeam(session, pair.kind, pair.a, pair.b);
    return result.ok ? [{ answer: result.value, chosen: pair }] : [];
  });
}

/** Whether a line starts and ends where edges of the drawing do. A line carried over to wrong points stops inside an edge. */
function endsAtCorners(session: PatternSession, part: SeamPart): boolean {
  const piece = session.pattern.pieces.find(p => p.id === part.pieceId)!;
  const corners = piece.edges.flatMap(e => [e.points[0]!, e.points.at(-1)!]);
  return [part.points[0]!, part.points.at(-1)!].every(end => corners.some(c => Math.hypot(c.x - end.x, c.y - end.y) < 0.5));
}

describe.each(TEMPLATES)('M1 %s', (file) => {
  test('한 사이즈에서 확인한 짝은 다른 사이즈에서 같은 선으로 이어지거나 쓰이지 않는다', () => {
    const source = templateText(file), sample = openConfirmed(source, unitsOf(file)), problems: string[] = [];
    let carried = 0, dropped = 0;
    const others = sample.pattern.sizes.filter(size => size !== sample.pattern.size);
    const answers = answersOf(sample);
    for (const size of others) {
      const plain = openConfirmed(source, { ...unitsOf(file), size });
      const proven = measureSeams(plain).seams.map(s => s.pair);
      for (const { answer, chosen } of answers) {
        const session = openConfirmed(source, { ...unitsOf(file), size, seamPairs: answer });
        const found = confirmedOf(session);
        if (!found.length) { dropped += 1; continue; }
        carried += 1;
        for (const pair of found) {
          const where = `${size} ${describeSeam(chosen)}`;
          if ([...pair.a, ...pair.b].some(p => !endsAtCorners(session, p))) problems.push(`${where} 선이 변 중간에서 끝남`);
          // Where the app proves the same seam of this size by itself, the carried lines must be as long.
          const auto = proven.filter(p => p.kind === pair.kind && pieceName(p.a) === pieceName(pair.a) && pieceName(p.b) === pieceName(pair.b));
          const isProvenInSample = measureSeams(sample).seams.some(s => s.pair.id === chosen.id);
          if (isProvenInSample && auto.length && !auto.some(p => Math.abs(side(p.a) - side(pair.a)) < 1 && Math.abs(side(p.b) - side(pair.b)) < 1)) {
            problems.push(`${where} 그 사이즈에서 자동으로 찾은 선과 길이가 다름 ${side(pair.a).toFixed(1)}/${side(pair.b).toFixed(1)}`);
          }
        }
      }
    }
    process.stderr.write(`SIZES ${file} 답 ${answers.length} 이어짐 ${carried} 안 씀 ${dropped}\n`);
    expect(problems.slice(0, 8)).toEqual([]);
  });

  test('수정해 내보낸 파일에서 다시 읽은 확인한 짝은 수정 화면의 길이와 같다', () => {
    const source = templateText(file), sample = openConfirmed(source, unitsOf(file)), problems: string[] = [];
    // All proven and offered seams together, as after the user has answered everything.
    let session = sample;
    for (const { chosen } of answersOf(sample)) {
      const result = confirmSeam(session, chosen.kind, chosen.a, chosen.b);
      if (result.ok) session = unwrap(engine.open(source, { ...session.options, seamPairs: result.value }));
    }
    const total = confirmedOf(session).length;
    const names = session.pattern.pieces.map(p => p.name);
    const adjustments: Adjustment[] = [3, -3].flatMap((mm): Adjustment[] => [
      { kind: 'change-armhole', basis: 'depth', mm },
      { kind: 'change-length', mm: mm * 5, pieceNames: names },
      { kind: 'change-shoulder-slope', mm, pieceNames: names },
      { kind: 'shift-shoulder-seam', mm, pieceNames: names },
      { kind: 'change-body-balance', mm, pieceNames: names },
      ...session.pattern.pieces.flatMap((p): Adjustment[] => [
        { kind: 'change-sleeve-cap', mm, pieceNames: [p.name] },
        { kind: 'change-length', mm: mm * 5, pieceNames: [p.name] },
        { kind: 'change-shoulder-slope', mm, pieceNames: [p.name] },
        { kind: 'change-body-balance', mm, pieceNames: [p.name] },
      ]),
    ]);
    let applied = 0, lost = 0;
    for (const adjustment of adjustments) {
      const result = engine.preview(session, adjustment);
      if (!result.ok) continue;
      applied += 1;
      const tag = `${adjustment.kind} ${'mm' in adjustment ? adjustment.mm : ''}`;
      const reopened = unwrap(engine.open(unwrap(engine.exportDxf(result.value.after)), session.options));
      const again = measureSeams(reopened).seams.filter(s => s.pair.isConfirmed);
      lost += total - again.length;
      const shown = result.value.seams ?? [];
      for (const { pair } of again) {
        if ([...pair.a, ...pair.b].some(p => !endsAtCorners(reopened, p))) problems.push(`${tag} ${describeSeam(pair)} 선이 변 중간에서 끝남`);
        const before = shown.find(c => c.pair.id === pair.id);
        if (!before) { problems.push(`${tag} ${describeSeam(pair)} 수정 화면에 없던 짝`); continue; }
        if (Math.abs(before.after.a - side(pair.a)) > 0.1 || Math.abs(before.after.b - side(pair.b)) > 0.1) {
          problems.push(`${tag} ${describeSeam(pair)} 화면 ${before.after.a.toFixed(1)}/${before.after.b.toFixed(1)} 다시 읽기 ${side(pair.a).toFixed(1)}/${side(pair.b).toFixed(1)}`);
        }
      }
    }
    process.stderr.write(`EXPORT ${file} 짝 ${total} 적용 ${applied} 다시 물음 ${lost}\n`);
    expect(problems.slice(0, 8)).toEqual([]);
  });
});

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
