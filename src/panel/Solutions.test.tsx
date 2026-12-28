/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { Adjustment, Measurements, SolutionPreview } from '../shared/pattern';
import type { PanelView, SolutionCard } from '../shared/ui';
import { renderPanel } from './testFixtures';

// Deliberately not the numbers on the design screens: everything must be computed.
const before: Measurements = {
  frontNeckHalf: 130, backNeckHalf: 110, neckTotal: 480, collarLength: 449, frontNeckDepth: 90,
  frontNeckWidth: 82, backNeckWidth: 94, frontShoulder: 151, backShoulder: 149, armholeTotal: 530,
};
const raised: Measurements = { ...before, neckTotal: 472, collarLength: 441, frontNeckDepth: 84 };
const narrowed: Measurements = {
  ...before, neckTotal: 464, frontNeckWidth: 77, backNeckWidth: 89, frontShoulder: 156, backShoulder: 154,
};
const matched: Measurements = { ...before, collarLength: 480 };

function card(adjustment: Adjustment, after: Measurements, extra: Partial<SolutionPreview> = {}, reason: string | null = null): SolutionCard {
  const preview = { adjustment, measurementsBefore: before, measurementsAfter: after, warnings: [], ...extra };
  return { preview: preview as unknown as SolutionPreview, reason };
}
const cards = {
  raise: card({ kind: 'raise-front-neck', mm: 6 }, raised),
  narrow: card({ kind: 'narrow-neck', mm: 5 }, narrowed),
  match: card({ kind: 'match-collar' }, matched),
};
const question = { text: '카라가 처져요', attachments: [], selectionLabels: [] };
const solutions = (list: readonly SolutionCard[], index = 0): PanelView => ({ step: 'solutions', question, cards: list, index });
const all = [cards.raise, cards.narrow, cards.match];

const term = (label: string) => screen.queryByText(label, { selector: 'dt' });
const row = (label: string) => term(label)?.parentElement as HTMLElement;
const value = (label: string) => within(row(label)).getByRole('definition').textContent;

test('raising the front neck shows its copy with the computed difference', () => {
  renderPanel({ view: solutions(all) });
  expect(screen.getByRole('heading', { name: '앞목 깊이 올리고 카라 줄이기' })).toBeInTheDocument();
  expect(screen.getByText('3.1cm 차이를 유지하는 안입니다')).toBeInTheDocument();
  expect(screen.getByText('줄어든 목둘레에 맞춰 카라도 줄여, 3.1cm 차이는 유지해요.')).toBeInTheDocument();
  expect(screen.getByText('1 / 3')).toBeInTheDocument();
});

test('only values that look different are written as before and after', () => {
  renderPanel({ view: solutions(all) });
  expect(value('목둘레 전체')).toBe('48.0 → 47.2');
  expect(value('앞목 깊이')).toBe('9.0 → 8.4');
  expect(value('목둘레와 카라의 차이')).toBe('3.1');
  expect(value('암홀 전체')).toBe('53.0');
  expect(term('앞목너비 (반쪽)')).not.toBeInTheDocument();
});

test('a change below the displayed precision is not shown as a change', () => {
  const nearlySame = card({ kind: 'raise-front-neck', mm: 1 }, { ...before, armholeTotal: 530.4 });
  renderPanel({ view: solutions([nearlySame]) });
  expect(value('암홀 전체')).toBe('53.0');
});

test('narrowing the neck shows the front neck width instead of the depth', () => {
  renderPanel({ view: solutions(all, 1) });
  expect(screen.getByRole('heading', { name: '목너비 줄이기, 어깨 끝점 유지' })).toBeInTheDocument();
  expect(screen.getByText('늘리는 양을 줄이는 안입니다')).toBeInTheDocument();
  expect(value('앞목너비 (반쪽)')).toBe('8.2 → 7.7');
  expect(value('목둘레와 카라의 차이')).toBe('3.1 → 1.5');
  expect(term('앞목 깊이')).not.toBeInTheDocument();
});

test('matching the collar says whether the collar gets longer or shorter', () => {
  const { update } = renderPanel({ view: solutions(all, 2) });
  expect(screen.getByRole('heading', { name: '카라를 목둘레 길이에 맞추기' })).toBeInTheDocument();
  expect(screen.getByText('카라를 늘려 목둘레와 카라 달림선의 길이를 맞춰요.')).toBeInTheDocument();
  const shorter = card({ kind: 'match-collar' }, { ...before, collarLength: 440, neckTotal: 440 });
  update({ view: solutions([shorter]) });
  expect(screen.getByText('카라를 줄여 목둘레와 카라 달림선의 길이를 맞춰요.')).toBeInTheDocument();
});

test('the cards are shown in the given order with the real count', () => {
  renderPanel({ view: solutions([cards.match, cards.raise], 1) });
  expect(screen.getByRole('heading', { name: '앞목 깊이 올리고 카라 줄이기' })).toBeInTheDocument();
  expect(screen.getByText('2 / 2')).toBeInTheDocument();
});

test('previous and next report the new index and stop at the ends', async () => {
  const { props, update } = renderPanel({ view: solutions(all, 0) });
  expect(screen.getByRole('button', { name: '이전 해결안' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: '다음 해결안' }));
  expect(props.onSolutionIndexChange).toHaveBeenLastCalledWith(1);
  update({ view: solutions(all, 2) });
  expect(screen.getByRole('button', { name: '다음 해결안' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: '이전 해결안' }));
  expect(props.onSolutionIndexChange).toHaveBeenLastCalledWith(1);
});

test('the close-up comes from the app and follows the shown card', () => {
  const renderDrawing = jest.fn(() => <div>확대 그림</div>);
  renderPanel({ view: solutions(all, 1), renderDrawing });
  expect(screen.getByText('확대 그림')).toBeInTheDocument();
  expect(renderDrawing).toHaveBeenCalledWith(cards.narrow.preview);
});

test('the reason is shown when there is one', () => {
  const explained = card({ kind: 'match-collar' }, matched, {}, '사진에서 달림선이 울어 보여요.');
  const { update } = renderPanel({ view: solutions([explained]) });
  expect(screen.getByText('사진에서 달림선이 울어 보여요.')).toBeInTheDocument();
  update({ view: solutions([cards.match]) });
  expect(screen.queryByText('사진에서 달림선이 울어 보여요.')).not.toBeInTheDocument();
});

test('warnings are left to the export window', () => {
  const noisy = card({ kind: 'match-collar' }, matched, { warnings: ['앞트임 위치를 확인해 주세요.'] });
  renderPanel({ view: solutions([noisy]) });
  expect(screen.queryByText('확인할 항목')).not.toBeInTheDocument();
  expect(screen.queryByText('앞트임 위치를 확인해 주세요.')).not.toBeInTheDocument();
});

test('a solution can be applied or left', async () => {
  const { props } = renderPanel({ view: solutions(all) });
  await userEvent.click(screen.getByRole('button', { name: '돌아가기' }));
  await userEvent.click(screen.getByRole('button', { name: '적용하기' }));
  expect(props.onBack).toHaveBeenCalledTimes(1);
  expect(props.onApply).toHaveBeenCalledTimes(1);
});

test('with no usable solution the panel says so and only offers to go back', () => {
  renderPanel({ view: solutions([]) });
  expect(screen.getByText('이 패턴에 적용할 수 있는 해결안이 없습니다.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '돌아가기' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '적용하기' })).not.toBeInTheDocument();
});

test.each([
  [cards.raise, '앞목 깊이와 카라 길이를 줄였어요.', '목둘레와 카라 길이의 3.1cm 차이는 유지했어요.', ['47.2', '44.1', '8.4']],
  [cards.narrow, '목너비를 줄여 목둘레와 카라 길이의 차이를 좁혔어요.', '카라 길이와 어깨 끝점은 그대로예요.', ['1.5', '46.4', '7.7', '8.9', '15.6', '15.4']],
  [cards.match, '몸판은 그대로 두고 카라 길이만 늘렸어요.', '이제 카라 길이가 목둘레와 같아요.', ['0.0', '48.0']],
])('the applied step shows the new values and marks the changed ones', (applied, first, second, changed) => {
  renderPanel({ view: { step: 'applied', card: applied } });
  expect(screen.getByText('패턴 적용 완료')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '적용된 치수 (cm)' })).toBeInTheDocument();
  expect(screen.getByText(first)).toBeInTheDocument();
  expect(screen.getByText(second)).toBeInTheDocument();
  expect(screen.queryByText(/→/)).not.toBeInTheDocument();
  expect(screen.getAllByTitle(/에서 바뀜$/).map((element) => element.textContent).sort()).toEqual([...changed].sort());
});

test('the applied step has no buttons besides the header and the input', () => {
  renderPanel({ view: { step: 'applied', card: cards.raise } });
  expect(screen.queryByRole('button', { name: /돌아가기|내보내기|적용/ })).not.toBeInTheDocument();
});
