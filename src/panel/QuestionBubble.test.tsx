/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';

import type { PastBlock, SentQuestion } from '../shared/ui';
import { QuestionBubble } from './QuestionBubble';
import { photo, renderPanel } from './testFixtures';

function renderBubble(question: SentQuestion) {
  render(<QuestionBubble question={question} />);
  return screen.getByRole('article', { name: '내 질문' });
}

describe('QuestionBubble selection chips and inline text', () => {
  test('omits selection chips when selectionCount is 0, even if selectionLabels is non-empty', () => {
    const bubble = renderBubble({
      text: '선택 없이 질문합니다.',
      attachments: [],
      selectionLabels: ['앞목둘레'],
      selectionCount: 0,
    });
    expect(bubble.querySelectorAll('[data-selection-chip]')).toHaveLength(0);
    expect(bubble).not.toHaveTextContent('선택 영역');
    expect(within(bubble).getByText('선택 없이 질문합니다.')).toBeVisible();
  });

  test('renders one chip inline with text when selectionCount is 1, even without named lines', () => {
    const bubble = renderBubble({
      text: '이 부분을 봐 주세요',
      attachments: [],
      selectionLabels: [],
      selectionCount: 1,
    });
    const chips = bubble.querySelectorAll('[data-selection-chip]');
    expect(chips).toHaveLength(1);
    expect(chips[0]).toHaveTextContent('선택 영역');
    const text = bubble.querySelector('[data-question-text]');
    expect(text).toHaveTextContent('이 부분을 봐 주세요');
    // Chip and text live in the same paragraph so text begins on the same line right after the chip.
    expect(chips[0]!.parentElement).toBe(text!.parentElement);
    expect(chips[0]!.parentElement?.tagName).toBe('P');
  });

  test('renders numbered chips inline with text for 2 areas', () => {
    const bubble = renderBubble({
      text: '두 어깨선을 비교해 주세요',
      attachments: [],
      selectionLabels: ['앞어깨선', '뒤어깨선'],
      selectionCount: 2,
    });
    const chips = [...bubble.querySelectorAll('[data-selection-chip]')];
    expect(chips.map((chip) => chip.textContent)).toEqual(['선택 영역 1', '선택 영역 2']);
    const text = bubble.querySelector('[data-question-text]')!;
    expect(text.parentElement).toBe(chips[0]!.parentElement);
    expect(text.parentElement).toBe(chips[1]!.parentElement);
    expect(chips[1]!.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('renders numbered chips for many areas and long text in the same inline paragraph', () => {
    const longText = '어깨선과 암홀 연결 부위를 함께 확인해서 소매산 여유가 적당한지 길게 설명해 주세요. '.repeat(4).trim();
    const bubble = renderBubble({
      text: longText,
      attachments: [photo],
      selectionLabels: [],
      selectionCount: 5,
    });
    const chips = [...bubble.querySelectorAll('[data-selection-chip]')];
    expect(chips.map((chip) => chip.textContent)).toEqual([
      '선택 영역 1', '선택 영역 2', '선택 영역 3', '선택 영역 4', '선택 영역 5',
    ]);
    const text = bubble.querySelector('[data-question-text]')!;
    expect(text.textContent).toBe(longText);
    expect(text.parentElement).toBe(chips.at(-1)!.parentElement);
    expect(within(bubble).getByTitle('착용 사진')).toBeInTheDocument();
  });

  test('preserves user-entered line breaks in the question text', () => {
    const multiline = '첫째 줄 질문입니다.\n둘째 줄 설명입니다.\n\n넷째 줄입니다.';
    const bubble = renderBubble({
      text: multiline,
      attachments: [],
      selectionLabels: ['앞어깨선'],
      selectionCount: 2,
    });
    const text = bubble.querySelector('[data-question-text]')!;
    expect(text.textContent).toBe(multiline);
    expect([...bubble.querySelectorAll('[data-selection-chip]')].map((c) => c.textContent)).toEqual([
      '선택 영역 1', '선택 영역 2',
    ]);
  });

  test('legacy conversation without selectionCount falls back to one chip when selectionLabels is non-empty', () => {
    const bubble = renderBubble({
      text: '예전 대화 질문입니다.',
      attachments: [],
      selectionLabels: ['앞목둘레', '앞어깨선'],
    });
    const chips = [...bubble.querySelectorAll('[data-selection-chip]')];
    expect(chips.map((chip) => chip.textContent)).toEqual(['선택 영역']);
    const text = bubble.querySelector('[data-question-text]')!;
    expect(text.parentElement).toBe(chips[0]!.parentElement);
  });

  test('legacy conversation without selectionCount and without selectionLabels renders no chips', () => {
    const bubble = renderBubble({
      text: '예전 일반 질문입니다.',
      attachments: [],
      selectionLabels: [],
    });
    expect(bubble.querySelectorAll('[data-selection-chip]')).toHaveLength(0);
    expect(bubble.querySelector('[data-question-text]')).toHaveTextContent('예전 일반 질문입니다.');
  });

  test('past conversation renders numbered chips and legacy fallback in earlier questions', () => {
    const past: readonly PastBlock[] = [
      { kind: 'question', question: { text: '영역 둘 선택 질문', attachments: [], selectionLabels: [], selectionCount: 2 } },
      { kind: 'question', question: { text: '예전 기록 질문', attachments: [], selectionLabels: ['앞목둘레'] } },
    ];
    renderPanel({
      past,
      view: { step: 'analyzing', question: { text: '현재 질문', attachments: [], selectionLabels: [], selectionCount: 1 } },
    });
    const earlier = screen.getByRole('region', { name: '이전 대화' });
    const bubbles = within(earlier).getAllByRole('article', { name: '내 질문' });
    expect(bubbles).toHaveLength(2);
    expect([...bubbles[0]!.querySelectorAll('[data-selection-chip]')].map((c) => c.textContent)).toEqual([
      '선택 영역 1', '선택 영역 2',
    ]);
    expect([...bubbles[1]!.querySelectorAll('[data-selection-chip]')].map((c) => c.textContent)).toEqual([
      '선택 영역',
    ]);
  });
});
