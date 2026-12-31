/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, screen } from '@testing-library/react';

import { nextLength, visiblePart } from './typedText';
import { renderPanel } from './testFixtures';

const question = { text: '카라가 처져요', attachments: [], selectionLabels: [] };
const answer = () => screen.getByRole('article', { name: '작성 중인 답변' });

/** Each frame asks for the next one only after it has been drawn. */
const play = (ms: number) => {
  for (let passed = 0; passed < ms; passed += 16) act(() => { jest.advanceTimersByTime(16); });
};

describe('while an answer is written', () => {
  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); });

  test.each([
    ['analyzing', '답변을 쓰는 중'],
    ['proposing', '해결안을 만드는 중'],
  ] as const)('its text appears bit by bit while %s, and the request can still be cancelled', (step, message) => {
    const draft = '목둘레가 **카라보다** 깁니다.';
    const { update } = renderPanel({ view: { step, question } });
    expect(screen.queryByRole('article', { name: '작성 중인 답변' })).not.toBeInTheDocument();
    update({ view: { step, question, draft } });
    play(40);
    const early = answer().textContent!.length;
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(10);
    play(2000);
    expect(answer()).toHaveTextContent('목둘레가 카라보다 깁니다.');
    expect(answer()).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status')).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: '취소' })).toBeInTheDocument();
  });

  test('what is being looked at is shown until the answer begins', () => {
    const note = () => screen.queryByLabelText('살펴보는 순서');
    const thought = '먼저 앞뒤 균형을 봅니다.';
    const { update } = renderPanel({ view: { step: 'analyzing', question, thought } });
    play(2000);
    expect(note()).toHaveTextContent(thought);
    expect(screen.getByRole('status')).toHaveTextContent('생각하는 중');
    update({ view: { step: 'analyzing', question, thought, draft: '답변입니다.' } });
    expect(note()).not.toBeInTheDocument();
  });

  test('a text that starts over replaces the old one', () => {
    const { update } = renderPanel({ view: { step: 'analyzing', question, draft: '첫 번째 답변입니다.' } });
    play(2000);
    update({ view: { step: 'analyzing', question, draft: '' } });
    expect(screen.queryByRole('article', { name: '작성 중인 답변' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('생각하는 중');
    update({ view: { step: 'analyzing', question, draft: '새 답변입니다.' } });
    play(2000);
    expect(answer()).toHaveTextContent(/^새 답변입니다\.$/);
  });
});

test('the text is shown at once when motion is reduced', () => {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({ matches: query.includes('reduce') })) as typeof window.matchMedia;
  renderPanel({ view: { step: 'analyzing', question, draft: '전체 문장입니다.' } });
  expect(answer()).toHaveTextContent('전체 문장입니다.');
  window.matchMedia = original;
});

test('the finished answer keeps the place that is being read', () => {
  const tops = jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function top(this: Element) {
    return { top: this.hasAttribute('data-current') ? 500 : 0 } as DOMRect;
  });
  const { update } = renderPanel({ view: { step: 'analyzing', question, draft: '답변입니다.' } });
  const scroller = screen.getByTestId('conversation');
  scroller.scrollTop = 120;
  const analysis = { conversationTitle: '새 제목', heading: '진단', intro: '답변입니다.', symptoms: [], evidence: [] };
  update({ title: '새 제목', view: { step: 'symptoms', question, analysis, failedSymptomId: null } });
  expect(scroller.scrollTop).toBe(120);
  tops.mockRestore();
});

describe('typed text', () => {
  test('a long backlog is caught up quickly and the end is never passed', () => {
    let length = 0;
    let frames = 0;
    while (length < 2000) { length = nextLength(length, 2000); frames += 1; }
    expect(length).toBe(2000);
    expect(frames).toBeLessThan(60);
  });

  test.each([
    ['가 **나다** 라', 5, '가 **나**'],
    ['가 **나다** 라', 3, '가'],
    ['가 **나다** 라', 7, '가 **나다**'],
    ['표\n| a | b |\n| --- | --- |\n| 1 | 2 |\n끝', 5, '표\n| a | b |\n| --- | --- |\n| 1 | 2 |'],
  ])('formatting is never cut in half: %j at %i', (text, length, expected) => {
    expect(visiblePart(text, length)).toBe(expected);
  });
});
