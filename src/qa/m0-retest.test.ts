import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFileNotes, withDirections } from '../../electron/file-notes';
import { fingerprintOf, type DxfFiles } from '../../electron/dxf-files';
import { patternEngine as engine } from '../core';
import { block, dxf, jacket, line, poly, unwrap, type Pair } from '../core/sample';
import { grainReversed, rotated, templateText } from '../core/testing-templates';
import type { OpenOptions, PatternSession, PieceDirections } from '../shared/pattern';
import { ok } from '../shared/result';
import { coordinates, mixedJacket, splitBlock } from './m0-dxf';

const allows = (session: PatternSession, name: string) => [1, -1, 10, -10].some(mm =>
  engine.preview(session, { kind: 'change-length', pieceNames: [name], mm }).ok);

const FILES = [
  'A232F4ORU001.dxf', 'GLX4802S19_AAMA.DXF', 'GMH1006F18_AAMA.DXF', 'GMX1016S18_AAMA.DXF', 'GMX1416S18_AAMA.DXF',
  'MEN_CLASSIC_TEE.DXF', 'ORILEGWB_AAMA.DXF', 'SS17_M_POLO_REG_ASTM.DXF', 'clo-pattern.dxf', 'clo2-pattern.dxf',
];

// The other pieces stay as drawn, so the file as a whole still looks upright. Only one piece lies.
test.each(FILES)('%s — 조각 하나만 거꾸로 놓여도 확인 없이 반대쪽을 자르지 않는다', file => {
  const source = templateText(file);
  let options: OpenOptions = file.startsWith('clo2') ? { units: 'cm' } : {};
  let opened = engine.open(source, options);
  if (!opened.ok) {
    options = { ...options, size: opened.error.sizes![0]! };
    opened = engine.open(source, options);
  }
  const wrong: string[] = [];
  for (const piece of unwrap(opened).pattern.pieces) {
    // Only pieces whose true direction the drawing itself proves are used as the reference.
    if (piece.upSource !== 'neck' && piece.upSource !== 'shape') continue;
    const original = splitBlock(source, piece.id).text;
    const turned = source.replace(original, grainReversed(rotated(original, 2)));
    const session = unwrap(engine.open(turned, options));
    const seen = session.pattern.pieces.find(p => p.id === piece.id);
    if (!seen || !allows(session, seen.name)) continue;
    if (seen.up!.x * piece.up!.x + seen.up!.y * piece.up!.y > 0) wrong.push(`${seen.name}:${seen.upSource}`);
  }
  expect(wrong).toEqual([]);
});

const skirtHem = (w: number): Pair[] => [[400, 45], [320, 15], [200, 0], [80, 15], [0, 45]].map(([x, y]) => [x! * w / 400, y!]);
const SHAPES: Record<string, readonly Pair[]> = {
  '허리 85%': [[30, 600], [370, 600], ...skirtHem(400)],
  '허리 90%': [[20, 600], [380, 600], ...skirtHem(400)],
  '직사각 허리 100%': [[0, 600], [400, 600], ...skirtHem(400)],
  '머메이드': [[30, 600], [370, 600], [330, 220], [400, 45], [320, 15], [200, 0], [80, 15], [0, 45], [70, 220]],
};
const SKIRTS = Object.keys(SHAPES).flatMap(shape => ['Skirt_Front', 'Front', '11', 'Pocket'].map(name => [shape, name] as const));

test.each(SKIRTS)('%s, 이름 %s — 네 방향과 식서 양방향에서 허리를 자르지 않는다', (shape, name) => {
  const source = dxf(block(name, 'M', [...poly(1, SHAPES[shape]!), ...line(7, [200, 500], [200, 300])]));
  // Where the waist lies in the file after each quarter turn.
  const waist = [[0, 1], [-1, 0], [0, -1], [1, 0]] as const;
  for (const turn of [0, 1, 2, 3]) {
    for (const text of [rotated(source, turn), grainReversed(rotated(source, turn))]) {
      const session = unwrap(engine.open(text));
      if (!allows(session, name)) continue;
      const [x, y] = waist[turn]!;
      const { up } = session.pattern.pieces[0]!;
      expect(up!.x * x + up!.y * y).toBeGreaterThan(0.99);
    }
  }
});

test('확인하지 않은 앞판은 기장·품·암홀 어느 것도 바뀌지 않고, 다른 조각만 확인해도 마찬가지다', () => {
  const answers: PieceDirections[] = [{}, { Pocket_M: 'up' }, { Body_Panel_M: 'up' }];
  for (const pieceUp of answers) {
    const session = unwrap(engine.open(mixedJacket(), { pieceUp }));
    for (const adjustment of [
      { kind: 'change-length', pieceNames: ['Body_Front'], mm: -30 },
      { kind: 'change-body-width', pieceNames: ['Body_Front', 'Body_Back', 'Body_Panel'], mm: 10 },
      { kind: 'deepen-armhole', pieceNames: ['Body_Front', 'Body_Back'], mm: 5 },
    ] as const) {
      expect(engine.preview(session, adjustment as never).ok).toBe(false);
    }
  }
});

const open200 = poly(1, [[0, 0], [200, 0], [200, 300], [0, 300]], false);
test.each(['Sleeve', 'Flap', 'Cuff', '12'])('외곽선이 끊어진 %s 조각은 이름과 이유가 남는다', name => {
  const broken = block(name, 'M', [...open200, ...line(7, [50, 30], [50, 160])]).join('\r\n');
  const session = unwrap(engine.open(jacket().replace('BLOCKS\r\n', 'BLOCKS\r\n' + broken + '\r\n')));
  expect(session.pattern.unreadable).toEqual([{ name, message: expect.stringContaining('외곽선') }]);
  expect(engine.preview(session, { kind: 'change-length', pieceNames: [name], mm: -10 }))
    .toMatchObject({ ok: false, error: { message: expect.stringMatching(new RegExp(name + '.*외곽선')) } });
});

test('확인한 방향은 저장한 파일을 거듭 다시 열어도 남고, 목점은 세 번 줄여도 고정된다', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'qa-notes-'));
  try {
    let current = mixedJacket();
    const files: DxfFiles = {
      openDxf: async () => ok({ name: 'a.dxf', text: current, documentId: 'd' }) as never,
      listTemplates: async () => ok([]) as never,
      saveDxf: async (_id: string, _name: string, text: string) => { current = text; return ok(true) as never; },
      originalFingerprint: () => fingerprintOf(opened),
    } as unknown as DxfFiles;
    let opened = current;
    const api = withDirections(files, createFileNotes(folder));
    await api.saveDirections('d', { Body_Front_M: 'down', Body_Panel_M: 'up' });
    for (const hem of [-30, -60, -90]) {
      opened = current;
      const file = unwrap(await api.openDxf() as never) as { text: string; pieceUp?: PieceDirections };
      const session = unwrap(engine.open(file.text, { pieceUp: file.pieceUp }));
      const edit = unwrap(engine.preview(session, { kind: 'change-length', mm: -30, pieceNames: ['Body_Front', 'Body_Back', 'Body_Panel'] }));
      await api.saveDxf('d', 'a.dxf', unwrap(engine.exportDxf(edit.after)));
      const points = coordinates(splitBlock(current, 'Body_Front_M').text, 1);
      expect([points[0]!.y, points[10]!.y]).toEqual([-740, hem]);
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

// A mermaid skirt is usually widest at the hips, so neither end reaches furthest out.
test.each([[340, 'Front'], [380, 'Front'], [260, '11'], [300, '11']] as const)('허리 %dmm, 엉덩이가 가장 넓은 머메이드 %s — 허리를 자르지 않는다', (waist, name) => {
  const shape: Pair[] = [[200 - waist / 2, 700], [200 + waist / 2, 700], [400, 500], [360, 220], [390, 45], [314, 15], [200, 0],
    [86, 15], [10, 45], [40, 220], [0, 500]];
  const session = unwrap(engine.open(dxf(block(name, 'M', [...poly(1, shape), ...line(7, [200, 500], [200, 300])]))));
  const edit = engine.preview(session, { kind: 'change-length', pieceNames: [name], mm: -30 });
  if (!edit.ok) return;
  const points = coordinates(splitBlock(unwrap(engine.exportDxf(edit.value.after)), name + '_M').text, 1);
  expect(points[0]!.y).toBe(700);
});
