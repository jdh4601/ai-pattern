import { keepSentences, withoutStructuralPrefixes } from './reason';

const without37 = (sentence: string): boolean => !sentence.includes('37');

describe('keepSentences keeps the Markdown of an answer intact', () => {
  it('keeps the indentation of nested lists and the marks of headings', () => {
    const text = '## 순서\n- 둘레\n  - 앞판입니다. 37mm입니다.\n    1. 뒤판';
    expect(keepSentences(text, without37)).toBe('## 순서\n- 둘레\n  - 앞판입니다.\n    1. 뒤판');
  });

  it('hides only the cell with an unknown number, so that the table keeps its shape', () => {
    const text = '| 부위 | 길이 |\n|---|---|\n| 앞판 | 37mm |\n| 뒤판 | 20mm |';
    expect(keepSentences(text, without37)).toBe('| 부위 | 길이 |\n|---|---|\n| 앞판 | 수치 미확인 |\n| 뒤판 | 20mm |');
  });

  describe('the order of the rows of a table', () => {
    const noDigits = (cell: string): boolean => !/\d/.test(cell);
    const table = (head: string, ...cells: string[]) => [`| ${head} | 할 일 |`, '|---|---|', ...cells.map((cell) => `| ${cell} | 확인 |`)].join('\n');

    it.each(['순서', '번호', '**우선순위**'])('stays under the header %s', (head) => {
      const text = table(head, '1', '**2**', '3');
      expect(keepSentences(text, noDigits)).toBe(text);
    });

    it('is hidden when the number is not the place of its row', () => {
      expect(keepSentences(table('순서', '1', '7', '3mm'), noDigits)).toBe(table('순서', '1', '수치 미확인', '수치 미확인'));
    });

    it('is hidden under another header and in another column', () => {
      expect(keepSentences(table('길이', '1'), noDigits)).toBe(table('길이', '수치 미확인'));
      const second = '| 순서 | 조정 |\n|---|---|\n| 1 | 1 |';
      expect(keepSentences(second, noDigits)).toBe('| 순서 | 조정 |\n|---|---|\n| 1 | 수치 미확인 |');
    });

    it('is no evidence for a measurement in a later answer', () => {
      expect(withoutStructuralPrefixes(table('순서', '1', '2'))).not.toMatch(/\d/);
      expect(withoutStructuralPrefixes(table('길이', '12'))).toMatch(/12/);
    });
  });

  it('does not leave half of a bold mark behind', () => {
    expect(keepSentences('**중요합니다. 37mm입니다.** 확인합니다.', without37)).toBe('중요합니다. 확인합니다.');
  });
});
