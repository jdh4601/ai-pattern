import type { PatternPiece, PatternSession } from '../shared/pattern';
import { parseDxf } from './dxf/document';
import { patternEngine as engine } from './index';
import { block, jacket, JACKET_UP, line, poly, unwrap, type Pair } from './sample';
import { openTemplate, pieceEnding } from './testing-templates';

const FILE = 'GMH1006F18_AAMA.DXF';
const shorten = (session: PatternSession, ...pieces: PatternPiece[]) =>
  engine.preview(session, { kind: 'change-length', mm: -20, pieceNames: pieces.map(({ name }) => name) });

test.each(['FBK', 'FSL'])('%s can be shortened and saved although another piece of the file has a broken outline', (ending) => {
  const before = openTemplate(FILE);
  const piece = pieceEnding(before, ending);
  const { after } = unwrap(shorten(before, piece));
  const saved = unwrap(engine.exportDxf(after));
  const [old, next] = [unwrap(parseDxf(before.source)), unwrap(parseDxf(saved))];
  const changed = old.blocks.filter((b, i) => JSON.stringify(b) !== JSON.stringify(next.blocks[i])).map(({ id, size }) => [id, size]);
  expect(changed).toEqual([[piece.id, before.pattern.size]]);
});

test.each(['FFR', 'FLS'])('%s itself is refused and the reason names it', (ending) => {
  const session = openTemplate(FILE);
  const piece = pieceEnding(session, ending);
  expect(shorten(session, pieceEnding(session, 'FBK'), piece)).toMatchObject({
    error: { message: expect.stringContaining(piece.name) },
  });
});

test('a broken outline that was not already in the opened file is not saved', () => {
  const { after } = unwrap(shorten(openTemplate(FILE), pieceEnding(openTemplate(FILE), 'FBK')));
  const damaged = { ...after, brokenPieces: [] };
  expect(engine.exportDxf(damaged)).toMatchObject({ error: { message: expect.stringContaining('FFR') } });
});

test('the width of a sound piece changes although another piece is broken', () => {
  const spike: Pair[] = [[0, 0], [0, 50], [40, 50], [40, 70], [40, 50], [80, 50], [80, 0]];
  const added = block('Spike', 'M', [...poly(1, spike), ...line(7, [40, 5], [40, 45])]).join('\r\n');
  const source = jacket().replace('BLOCKS\r\n', `BLOCKS\r\n${added}\r\n`);
  const session = unwrap(engine.open(source, { ...JACKET_UP, pieceRoles: { Spike_M: 'collar' } }));
  const { after } = unwrap(engine.preview(session, {
    kind: 'change-width', part: 'body', basis: 'piece', mm: 4, pieces: [{ pieceName: 'Body_Panel', copies: 1 }],
  }));
  expect(engine.exportDxf(after).ok).toBe(true);
});

const withBlock = (...geometry: Parameters<typeof block>) =>
  unwrap(engine.open(jacket().replace('BLOCKS\r\n', `BLOCKS\r\n${block(...geometry).join('\r\n')}\r\n`)));

test('a piece with an open outline is listed with the reason, and a change that names it is refused with that reason', () => {
  const session = withBlock('Sleeve', 'M', poly(1, [[0, 0], [200, 0], [200, 300], [0, 300]], false));
  expect(session.pattern.unreadable).toEqual([{ name: 'Sleeve', message: expect.stringContaining('외곽선') }]);
  const changes = [
    { kind: 'change-length', mm: -10, pieceNames: ['Sleeve'] },
    { kind: 'change-width', part: 'sleeve', basis: 'piece', mm: 10, pieces: [{ pieceName: 'Sleeve', copies: 2 }] },
  ] as const;
  for (const change of changes) expect(engine.preview(session, change)).toMatchObject({ error: { message: expect.stringMatching(/Sleeve.*외곽선/) } });
});

test('two pieces with the same name are listed, and a block without any outline is no piece', () => {
  const twice = withBlock('Body_Panel', 'M', poly(1, [[0, 0], [200, 0], [200, 300], [0, 300]]));
  expect(twice.pattern.unreadable).toEqual([{ name: 'Body_Panel', message: expect.stringContaining('같은 이름') }]);
  expect(withBlock('Note', 'M', line(7, [0, 0], [0, 10])).pattern.unreadable).toBeUndefined();
});
