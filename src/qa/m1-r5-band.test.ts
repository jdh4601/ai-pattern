/** M1 round 5: a band far shorter or longer than the cuff gets a question instead of millimetres. */
import { patternEngine as engine } from '../core';
import { openConfirmed, templateText } from '../core/testing-templates';
import { splitBlock } from './m0-dxf';
import { opened } from './m1f-r5-helpers';

const FILE = 'GMX1016S18_AAMA.DXF';

/** The same drawing with the cuff band drawn `factor` times as long (its long side runs along the larger extent). */
function stretchedBand(factor: number): string {
  const { session } = opened(FILE, '50');
  const band = session.pattern.pieces.find(p => p.attached === 'cuff')!;
  const span = (of: 'x' | 'y') => Math.max(...band.outline.map(p => p[of])) - Math.min(...band.outline.map(p => p[of]));
  const code = span('x') > span('y') ? '10' : '20';
  const text = templateText(FILE), block = splitBlock(text, band.id).text;
  const lines = block.split('\n');
  const changed = lines.map((line, i) => (i % 2 === 1 && lines[i - 1]!.trim() === code ? String(Number(line) * factor) : line));
  return text.replace(block, () => changed.join('\n'));
}

test.each([[0.5, /약 (\d+)%라서 고칠 양을 적지 않았습니다.*골선/], [1.5, /약 (\d+)%라서 고칠 양을 적지 않았습니다/], [1, /약 (\d+)%이므로 약 (\d+)mm/]] as const)('밴드 길이 %s배의 커프스 안내', (factor, expected) => {
  const session = openConfirmed(factor === 1 ? templateText(FILE) : stretchedBand(factor), { size: '50' });
  const name = session.pattern.pieces.find(p => p.kind === 'sleeve')!.name;
  const result = engine.preview(session, { kind: 'change-length', mm: -30, pieceNames: [name] });
  if (!result.ok) throw new Error(result.error.message);
  const note = result.value.warnings.find(w => w.includes('부리를 평행하게 옮겨'))!;
  process.stderr.write(`BAND ×${factor} ${note.split('라면')[1]}\n`);
  expect(note).toMatch(expected);
});
