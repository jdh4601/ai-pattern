import { patternEngine as engine } from './index';
import { block, dxf, line, poly, unwrap, type Pair } from './sample';
import { openConfirmed } from './testing-templates';

/** A back whose armhole runs into the panel seam without a break, next to a neck of a similar shape. */
const back: Pair[] = [
  [-130, 700], [-122, 660], [-118, 620], [-117, 590], [-120, 560], // armhole
  [-112, 520], [-100, 440], [-92, 340], [-93, 180], [-98, 0], // panel seam
  [90, 0], [98, 380], [100, 735], // hem and centre back
  [75, 733], [40, 734], [20, 742], [5, 760], // neck
  [-60, 728], [-130, 700],
];
const front: Pair[] = [
  [130, 700], [110, 640], [100, 580], [104, 530], [120, 500], [140, 490],
  [138, 300], [140, 0], [-130, 0], [-130, 690], [-30, 712], [-20, 760], [60, 734], [130, 700],
];
const panel: Pair[] = [[0, 0], [75, 0], [75, 562], [50, 530], [25, 503], [0, 490]];
const source = dxf([
  ...block('Body_Front', 'M', [...poly(1, front), ...line(7, [0, 200], [0, 280])]),
  ...block('Body_Back', 'M', [...poly(1, back), ...line(7, [0, 200], [0, 280])]),
  ...block('Body_Back_Panel', 'M', [...poly(1, panel), ...line(7, [40, 200], [40, 280])]),
]);
const session = openConfirmed(source);
const outlineOf = (name: string, { pattern } = session) => pattern.pieces.find((piece) => piece.name === name)!.outline;
const NECK_AND_CENTRE = ([x, y]: Pair): boolean => x >= 5 || (x > -130 && y > 700);

test.each([-10, 10])('the back neck and the centre back stay where they are when the armhole changes by %d mm', (mm) => {
  const { after, armhole } = unwrap(engine.preview(session, { kind: 'change-armhole', basis: 'depth', mm }));
  const next = outlineOf('Body_Back', after);
  outlineOf('Body_Back').forEach((point, i) => { if (NECK_AND_CENTRE([point.x, point.y])) expect(next[i]).toEqual(point); });
  expect(armhole!.pieces.find(({ name }) => name === 'Body_Back')!.depth!.before).toBeCloseTo(140, 3);
  const underarm = outlineOf('Body_Back').findIndex(({ x, y }) => x === -120 && y === 560);
  expect(next[underarm]).toEqual({ x: -120, y: 560 - mm });
});

test('the back is widened at the panel seam and not at its centre', () => {
  const { after } = unwrap(engine.preview(session, {
    kind: 'change-width', part: 'body', basis: 'piece', mm: 10, pieces: [{ pieceName: 'Body_Back', copies: 1 }],
  }));
  const next = outlineOf('Body_Back', after);
  outlineOf('Body_Back').forEach((point, i) => { if (NECK_AND_CENTRE([point.x, point.y]) && point.y > 0) expect(next[i]).toEqual(point); });
  expect(next.some(({ x, y }) => x === -102 && y === 340)).toBe(true);
});

test('an armhole is not guessed when only a neck is left', () => {
  const straight = back.map(([x, y]): Pair => (y >= 560 && y < 700 && x < -100 ? [-130, y] : [x, y]));
  const blocks = [...block('Body_Front', 'M', [...poly(1, front), ...line(7, [0, 200], [0, 280])]),
    ...block('Body_Back', 'M', [...poly(1, straight), ...line(7, [0, 200], [0, 280])])];
  expect(engine.preview(unwrap(engine.open(dxf(blocks))), { kind: 'change-armhole', basis: 'depth', mm: 5 }).ok).toBe(false);
});
