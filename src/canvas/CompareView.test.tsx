/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { CompareView } from './CompareView';
import { createNeckRaisePreview, createSampleSession } from './test-fixture';
import type { SolutionCard } from '../shared/ui';

const preview = createNeckRaisePreview(createSampleSession());
const cards = (count: number): SolutionCard[] => Array.from({ length: count }, (_, index) => ({
  title: `앞목 ${index + 1}mm 올리기`, guide: '', description: [], appliedSummary: '', reason: null,
  preview: { ...preview, adjustment: { kind: 'raise-front-neck', mm: index + 1 } },
}));

test.each([10, 20])('shows all %i options and selects the original index by keyboard', count => {
  const onSelect = jest.fn(), onClose = jest.fn();
  render(<CompareView cards={cards(count)} index={0} onSelect={onSelect} onClose={onClose} />);
  const dialog = screen.getByRole('dialog', { name: '해결안 비교' });
  const options = within(dialog).getAllByRole('button', { name: /^해결안 \d+/ });
  expect(options).toHaveLength(count);
  expect(options[0]).toHaveFocus();
  fireEvent.keyDown(options[0]!, { key: 'ArrowRight' });
  expect(options[1]).toHaveFocus();
  fireEvent.keyDown(options[1]!, { key: 'Enter' });
  expect(onSelect).toHaveBeenCalledWith(1);
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(options[1]!, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('shows warnings and geometry without measurements and can close or select by click', () => {
  const list = cards(2);
  list[0] = { ...list[0]!, preview: { ...list[0]!.preview, measurementsBefore: null, measurementsAfter: null } };
  const onSelect = jest.fn(), onClose = jest.fn();
  render(<CompareView cards={list} index={1} onSelect={onSelect} onClose={onClose} />);
  const first = screen.getByRole('button', { name: /^해결안 1 / });
  expect(first).toHaveTextContent('계산된 변경 치수 없음');
  expect(first).toHaveTextContent('경고 1개');
  expect(first.querySelector('[data-part="preview-after-edge"]')).not.toBeNull();
  expect(screen.getByRole('button', { name: /^해결안 2 / })).toHaveFocus();
  fireEvent.click(first);
  expect(onSelect).toHaveBeenCalledWith(0);
  fireEvent.click(screen.getByRole('button', { name: '비교 닫기' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('shows three changes and the count of additional changes', () => {
  const list = cards(2);
  const measurements = preview.measurementsAfter!;
  list[0] = { ...list[0]!, preview: { ...preview, measurementsAfter: { ...measurements, frontShoulder: 152, backShoulder: 155 } } };
  render(<CompareView cards={list} index={0} onSelect={jest.fn()} onClose={jest.fn()} />);
  expect(screen.getByRole('button', { name: /^해결안 1 / })).toHaveTextContent('외 2개');
});

test('mounts drawing paths only when a card is near the viewport', () => {
  const observers: IntersectionObserverCallback[] = [];
  const original = globalThis.IntersectionObserver;
  class Observer {
    constructor(callback: IntersectionObserverCallback) { observers.push(callback); }
    observe() {}
    disconnect() {}
  }
  globalThis.IntersectionObserver = Observer as unknown as typeof IntersectionObserver;
  try {
    const { container } = render(<CompareView cards={cards(20)} index={0} onSelect={jest.fn()} onClose={jest.fn()} />);
    expect(observers).toHaveLength(20);
    expect(container.querySelectorAll('svg')).toHaveLength(0);
    act(() => observers[0]!([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    expect(container.querySelectorAll('svg[data-piece-id]')).toHaveLength(2);
    act(() => observers[0]!([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver));
    expect(container.querySelectorAll('svg')).toHaveLength(0);
  } finally {
    globalThis.IntersectionObserver = original;
  }
});

test('shows where an enlarged part lies on the whole piece', () => {
  const { container } = render(<CompareView cards={cards(2)} index={0} onSelect={jest.fn()} onClose={jest.fn()} />);
  expect(container.querySelector('[data-locator-piece="front"] rect[data-part="locator-window"]')).not.toBeNull();
  // The collar window already shows the whole piece.
  expect(container.querySelector('[data-locator-piece="collar"]')).toBeNull();
});
