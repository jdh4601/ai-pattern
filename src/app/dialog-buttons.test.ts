import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const rule = (file: string, selector: string): string => {
  const css = readFileSync(join(__dirname, file), 'utf8');
  return css.split('\n').find((line) => line.startsWith(`${selector} {`)) ?? '';
};

test('a disabled button of a dialog differs by its outline, not only by colour', () => {
  const disabled = rule('App.module.css', '.actions button:disabled');
  expect(disabled).toContain('dashed');
  expect(disabled).toContain('cursor: default');
});

test('choosing all suggested directions looks like a button', () => {
  const accept = rule('PieceStatusDialog.module.css', '.accept');
  for (const part of ['padding:', 'border:', 'border-radius:', 'background:']) expect(accept).toContain(part);
});
