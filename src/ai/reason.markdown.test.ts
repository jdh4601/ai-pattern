import { keepSentences } from './reason';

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

  it('does not leave half of a bold mark behind', () => {
    expect(keepSentences('**중요합니다. 37mm입니다.** 확인합니다.', without37)).toBe('중요합니다. 확인합니다.');
  });
});
