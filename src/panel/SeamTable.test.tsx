/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';

import type { SeamCheck, SeamKind } from '../shared/pattern';
import { SeamTable } from './SeamTable';

const length = (a: number, b: number) => ({ a, b, difference: b - a, ratio: b / a });
const part = (pieceName: string) => ({ pieceId: pieceName, pieceName, edgeIds: ['e'], points: [], copies: 1 });
const check = (copy: Partial<SeamCheck> = {}, kind: SeamKind = 'side'): SeamCheck => ({
  pair: { id: kind, kind, a: [part('SS17_M POLO REG FR')], b: [part('SS17_M POLO REG BK')] },
  before: length(498.6, 498.7), after: length(500, 503.5), newGap: 3.4, joints: [], sections: [], status: 'warning', ...copy,
});
const items = () => screen.getAllByRole('listitem');

test('each seam is one block with its status, the lengths in mm and short piece names', () => {
  render(<SeamTable seams={[check()]} questions={[]} />);
  const [item] = items();
  expect(within(item!).getByText('! 확인 필요')).toBeInTheDocument();
  expect(item).toHaveTextContent('옆선');
  expect(item).toHaveTextContent('수정 전 498.6 / 498.7 → 수정 후 500.0 / 503.5 mm · 차이 3.5 mm');
  expect(item).toHaveTextContent('FR · BK');
  expect(item).not.toHaveTextContent('SS17_M');
});

test('seams that do not match come first, and matching ones are folded with their number', () => {
  render(<SeamTable questions={[]} seams={[check({ status: 'ok' }, 'shoulder'), check(), check({ status: 'unresolved' }, 'armhole-cap')]} />);
  const names = items().map((item) => item.getAttribute('aria-label'));
  expect(names).toEqual(['암홀·소매산', '옆선', '어깨선']);
  const folded = screen.getByText('맞는 봉제선 1개').closest('details');
  expect(folded).not.toHaveAttribute('open');
  expect(within(folded!).getByRole('listitem', { name: '어깨선' })).toBeInTheDocument();
});

test('a collar that keeps its own ratio says so, although the lengths differ', () => {
  render(<SeamTable seams={[check({ status: 'ok', after: length(461.5, 439.8) }, 'neck-collar')]} questions={[]} />);
  expect(screen.getByText('✓ 원본 비율 유지')).toBeInTheDocument();
});

test('a corner inside a seam counts for the status, and notes and questions are told', () => {
  render(<SeamTable seams={[check({ status: 'ok', bend: { change: 4.2, status: 'unresolved' }, note: '노치를 비교하지 못했습니다.' })]}
    questions={[{ kind: 'shoulder', reason: '어깨선 짝을 알 수 없습니다.', candidates: [] }]} />);
  const item = screen.getByRole('listitem', { name: '옆선' });
  expect(item).toHaveTextContent('! 확인 필요');
  expect(item).toHaveTextContent('꺾임 4.2°');
  expect(item).toHaveTextContent('노치를 비교하지 못했습니다.');
  expect(screen.getByRole('list', { name: '확인하지 못한 봉제선' })).toHaveTextContent('어깨선 짝을 알 수 없습니다.');
});

test('shows nothing without seams and questions', () => {
  const { container } = render(<SeamTable seams={[]} questions={[]} />);
  expect(container).toBeEmptyDOMElement();
});

test('the largest difference between notches is told, because the whole lengths can agree', () => {
  const sections = [{ before: length(100, 100), after: length(100, 100.2), newGap: 0 }, { before: length(50, 50), after: length(52.4, 50), newGap: 0 }];
  render(<SeamTable seams={[check({ sections })]} questions={[]} />);
  expect(items()[0]).toHaveTextContent('노치 구간 2개 중 최대 차이 -2.4 mm');
});

test('two seams with the same name and pieces are told apart by their place on the drawing', () => {
  const at = (id: string, x: number): SeamCheck => {
    const line = [{ x, y: 0 }, { x, y: 100 }];
    const pair = check().pair;
    return check({ pair: { ...pair, id, a: [{ ...pair.a[0]!, points: line }] } });
  };
  render(<SeamTable seams={[at('r', 300), at('l', 20)]} questions={[]} />);
  expect(screen.getByRole('listitem', { name: '옆선 (도면 왼쪽)' })).toBeInTheDocument();
  expect(screen.getByRole('listitem', { name: '옆선 (도면 오른쪽)' })).toBeInTheDocument();
});

test('notches without a partner are told with the pieces that have them', () => {
  render(<SeamTable seams={[check({ unmatchedNotches: { a: 1, b: 0 } })]} questions={[]} />);
  expect(items()[0]).toHaveTextContent('짝 없는 노치: FR 1개');
  expect(items()[0]).not.toHaveTextContent('BK 0개');
});

test('a value compared with the opened drawing says so, and so does a change that narrows an earlier difference', () => {
  render(<SeamTable seams={[check({ isFromOriginal: true, isCloser: true, bend: { change: 3.5, status: 'warning', isFromOriginal: true } })]} questions={[]} />);
  expect(items()[0]).toHaveTextContent('원본 498.6 / 498.7 → 수정 후');
  expect(items()[0]).toHaveTextContent('전에 생긴 차이를 줄이는 수정입니다.');
  expect(items()[0]).toHaveTextContent('원본보다 봉제선 안쪽 꺾임 3.5°');
});
