/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';

import type { SeamCheck } from '../shared/pattern';
import { SeamTable } from './SeamTable';

const length = (a: number, b: number) => ({ a, b, difference: b - a, ratio: b / a });
const part = (pieceName: string) => ({ pieceId: pieceName, pieceName, edgeIds: ['e'], points: [], copies: 1 });
const check = (copy: Partial<SeamCheck> = {}): SeamCheck => ({
  pair: { id: 'side', kind: 'side', a: [part('FRONT')], b: [part('BACK')] },
  before: length(498.6, 498.7), after: length(500, 503.5), newGap: 3.4, joints: [], sections: [], status: 'warning', ...copy,
});

test('lists each seam with the lengths before and after, the difference and the status in words', () => {
  render(<SeamTable seams={[check()]} questions={[]} />);
  const row = screen.getByRole('row', { name: /옆선/ });
  expect(row).toHaveTextContent('FRONT · BACK');
  expect(row).toHaveTextContent('498.6 / 498.7');
  expect(row).toHaveTextContent('500.0 / 503.5');
  expect(row).toHaveTextContent('3.5');
  expect(row).toHaveTextContent('확인 필요');
});

test('a corner inside a seam counts for the status, and notes and questions are told', () => {
  render(<SeamTable seams={[check({ status: 'ok', bend: { change: 4.2, status: 'unresolved' }, note: '노치를 비교하지 못했습니다.' })]}
    questions={[{ kind: 'shoulder', reason: '어깨선 짝을 알 수 없습니다.', candidates: [] }]} />);
  const row = screen.getByRole('row', { name: /옆선/ });
  expect(row).toHaveTextContent('맞지 않음');
  expect(row).toHaveTextContent('꺾임 4.2°');
  expect(row).toHaveTextContent('노치를 비교하지 못했습니다.');
  expect(screen.getByRole('list', { name: '확인하지 못한 봉제선' })).toHaveTextContent('어깨선 짝을 알 수 없습니다.');
});

test('shows nothing without seams and questions', () => {
  const { container } = render(<SeamTable seams={[]} questions={[]} />);
  expect(within(container).queryByRole('heading')).not.toBeInTheDocument();
});
