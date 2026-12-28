/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { renderPanel } from './testFixtures';

// jsdom has no PointerEvent, so fireEvent would drop button and clientX.
beforeAll(() => {
  window.PointerEvent ??= class extends MouseEvent {} as typeof PointerEvent;
});

const separator = () =>screen.getByRole('separator', { name: '대화 패널 폭 조절' });

test('the compose view lists the selected and related measurements in centimetres', () => {
  renderPanel({
    view: {
      step: 'compose',
      selected: [{ label: '앞목너비 (반쪽)', mm: 81.2 }],
      related: [{ label: '카라 달림선', mm: 430 }],
    },
  });
  expect(screen.getByRole('region', { name: '선택한 부분' })).toHaveTextContent('앞목너비 (반쪽)8.1');
  expect(screen.getByRole('region', { name: '함께 확인할 곳' })).toHaveTextContent('카라 달림선43.0');
});

test('headings without rows are not shown', () => {
  renderPanel();
  expect(screen.queryByText('선택한 부분')).not.toBeInTheDocument();
  expect(screen.queryByText('함께 확인할 곳')).not.toBeInTheDocument();
});

test('the header starts a new conversation and collapses the panel', async () => {
  const { props } = renderPanel({ title: '카라 처짐' });
  expect(screen.getByRole('heading', { name: '카라 처짐' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '새 대화' }));
  await userEvent.click(screen.getByRole('button', { name: '창 접기' }));
  expect(props.onNewConversation).toHaveBeenCalledTimes(1);
  expect(props.onCollapse).toHaveBeenCalledTimes(1);
});

test('a saved conversation can be opened from the history list', async () => {
  const history = [{ id: 'c1', title: '어깨 당김', updatedAt: '2026-12-27T03:00:00.000Z' }];
  const { props } = renderPanel({ history });
  await userEvent.click(screen.getByRole('button', { name: '대화 기록' }));
  await userEvent.click(screen.getByRole('button', { name: /어깨 당김/ }));
  expect(props.onOpenConversation).toHaveBeenCalledWith('c1');
  expect(screen.queryByRole('button', { name: /어깨 당김/ })).not.toBeInTheDocument();
});

test('an empty history says so and Escape closes it', async () => {
  renderPanel();
  const trigger = screen.getByRole('button', { name: '대화 기록' });
  await userEvent.click(trigger);
  expect(screen.getByText('저장된 대화가 없습니다')).toBeInTheDocument();
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByText('저장된 대화가 없습니다')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

test('arrow keys on the separator change the width', () => {
  const { props } = renderPanel();
  fireEvent.keyDown(separator(), { key: 'ArrowLeft' });
  expect(props.onWidthChange).toHaveBeenLastCalledWith(456);
  fireEvent.keyDown(separator(), { key: 'ArrowRight' });
  expect(props.onWidthChange).toHaveBeenLastCalledWith(424);
});

test('dragging the separator to the left widens the panel until the pointer is released', () => {
  const { props } = renderPanel();
  fireEvent.pointerDown(separator(), { button: 0, clientX: 1000 });
  fireEvent.pointerMove(window, { clientX: 900 });
  expect(props.onWidthChange).toHaveBeenLastCalledWith(540);
  fireEvent.pointerUp(window);
  fireEvent.pointerMove(window, { clientX: 800 });
  expect(props.onWidthChange).toHaveBeenCalledTimes(1);
});

test('the width stays between 360 and 720', () => {
  const { props } = renderPanel();
  fireEvent.pointerDown(separator(), { button: 0, clientX: 1000 });
  fireEvent.pointerMove(window, { clientX: 100 });
  expect(props.onWidthChange).toHaveBeenLastCalledWith(720);
  fireEvent.pointerMove(window, { clientX: 1900 });
  expect(props.onWidthChange).toHaveBeenLastCalledWith(360);
});
