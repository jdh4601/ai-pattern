/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { VersionRecord } from '../shared/version-history';
import { relativeTime, VersionHistoryPanel } from './VersionHistoryPanel';

const base = 1787536800000;
const record = (id: string, parentId: string, title: string, createdAt = new Date(base - 3 * 60_000).toISOString()): VersionRecord => ({
  id, parentId, title, createdAt, adjustment: { kind: 'change-length', mm: -30, pieceNames: ['Body_Front', 'Body_Back'] },
});
const versions = [{ record: record('v1', 'original', '첫 수정') }, { record: record('v2', 'v1', '둘째 수정') },
  { record: record('v3', 'v1', '다른 수정', new Date(base - 5_000).toISOString()) }];
const defaults = { open: true, hasDocument: true, currentId: 'v1', entries: versions, disabledReason: null, onToggle: jest.fn(), onSelect: jest.fn() };

beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(base); });
afterEach(() => { jest.useRealTimers(); jest.clearAllMocks(); });

test('newest first with a current marker, amounts, relative time and the branch parent', () => {
  render(<VersionHistoryPanel {...defaults} />);
  expect(screen.getByRole('region', { name: '수정 이력' })).toBeInTheDocument();
  const rows = screen.getAllByRole('button').filter(button => button.hasAttribute('data-version-id'));
  expect(rows.map(row => row.getAttribute('data-version-id'))).toEqual(['v3', 'v2', 'v1', 'original']);
  expect(rows[2]).toHaveAttribute('aria-current', 'true');
  expect(rows[2]).toHaveTextContent('현재');
  expect(rows[0]).toHaveTextContent('몸판 기장 -3.0cm');
  expect(rows[0]).toHaveTextContent('방금');
  expect(rows[1]).toHaveTextContent('3분 전');
  expect(rows[0]).toHaveTextContent('‘첫 수정’에서 이어서 수정');
  expect(rows[1]).not.toHaveTextContent('에서 이어서 수정');
  expect(rows[1]).toHaveAttribute('title', expect.stringContaining('2026'));
  act(() => { jest.advanceTimersByTime(60_000); });
  expect(rows[0]).toHaveTextContent('1분 전');
});

test('one keyboard activation selects a version, pending and unavailable rows cannot be selected', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  const { rerender } = render(<VersionHistoryPanel {...defaults} />);
  const row = screen.getByRole('button', { name: /둘째 수정/ });
  row.focus();
  await user.keyboard('{Enter}');
  expect(defaults.onSelect).toHaveBeenCalledWith('v2');
  rerender(<VersionHistoryPanel {...defaults} disabledReason="AI 답변을 기다리는 동안 이동할 수 없습니다." />);
  expect(screen.getByRole('button', { name: /둘째 수정/ })).toBeDisabled();
  expect(screen.getByText('AI 답변을 기다리는 동안 이동할 수 없습니다.')).toBeInTheDocument();
  rerender(<VersionHistoryPanel {...defaults} entries={[...versions.slice(0, 1), { ...versions[1]!, unavailable: true }]} />);
  expect(screen.getByRole('button', { name: /둘째 수정/ })).toBeDisabled();
  expect(screen.getByText('이 버전은 다시 만들 수 없습니다')).toBeInTheDocument();
});

test('original-only and collapsed states show their controls and restore focus when toggled', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  const { rerender } = render(<VersionHistoryPanel {...defaults} entries={[]} currentId="original" />);
  expect(screen.getByRole('button', { name: /원본/ })).toHaveAttribute('aria-current', 'true');
  expect(screen.getByText('수정안을 적용하면 여기에 쌓입니다')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '수정 이력 접기' }));
  expect(defaults.onToggle).toHaveBeenCalledTimes(1);
  rerender(<VersionHistoryPanel {...defaults} open={false} />);
  const button = screen.getByRole('button', { name: '수정 이력' });
  expect(button).toHaveFocus();
  expect(button).toHaveAttribute('aria-expanded', 'false');
  await user.keyboard('{Enter}');
  expect(defaults.onToggle).toHaveBeenCalledTimes(2);
  rerender(<VersionHistoryPanel {...defaults} />);
  expect(screen.getByRole('button', { name: '수정 이력 접기' })).toHaveFocus();
});


test('relative dates step from minutes to hours and switch to a calendar date after a day', () => {
  expect(relativeTime(new Date(base - 120 * 60_000).toISOString(), base)).toBe('2시간 전');
  expect(relativeTime(new Date(base - 24 * 60 * 60_000).toISOString(), base)).toMatch(/년.*월.*일/);
});
