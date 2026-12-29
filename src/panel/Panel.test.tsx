/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { PastBlock, ReadCard } from '../shared/ui';
import { renderPanel } from './testFixtures';

// jsdom has no PointerEvent, so fireEvent would drop button and clientX.
beforeAll(() => {
  window.PointerEvent ??= class extends MouseEvent {} as typeof PointerEvent;
});

const setWindowWidth = (width: number) => Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
// The default window of the app, wide enough for the widest panel.
beforeEach(() => setWindowWidth(1416));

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

test('Escape that closes the history is marked as handled, so the drawing keeps its selection', async () => {
  renderPanel();
  const trigger = screen.getByRole('button', { name: '대화 기록' });
  await userEvent.click(trigger);
  expect(fireEvent.keyDown(trigger, { key: 'Escape' })).toBe(false);
  expect(screen.queryByRole('group', { name: '대화 기록' })).not.toBeInTheDocument();
  expect(fireEvent.keyDown(trigger, { key: 'Escape' })).toBe(true);
});

test('several lines with the same name are all listed', () => {
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  const line = { label: '선택한 선 길이' };
  renderPanel({ view: { step: 'compose', selected: [{ ...line, mm: 100 }, { ...line, mm: 200 }], related: [] } });
  expect(screen.getAllByRole('definition').map((value) => value.textContent)).toEqual(['10.0', '20.0']);
  expect(error).not.toHaveBeenCalled();
  error.mockRestore();
});

test('a narrow window limits the panel so that the toolbar keeps its room', () => {
  setWindowWidth(1100);
  const { props } = renderPanel();
  fireEvent.pointerDown(separator(), { button: 0, clientX: 1000 });
  fireEvent.pointerMove(window, { clientX: 100 });
  expect(props.onWidthChange).toHaveBeenLastCalledWith(404);
  expect(separator()).toHaveAttribute('aria-valuemax', '404');
});

test('the limit follows the window when it is resized', () => {
  renderPanel();
  expect(separator()).toHaveAttribute('aria-valuemax', '720');
  setWindowWidth(1100);
  fireEvent(window, new Event('resize'));
  expect(separator()).toHaveAttribute('aria-valuemax', '404');
});

test('a drag ends when the app window loses focus', () => {
  const { props } = renderPanel();
  fireEvent.pointerDown(separator(), { button: 0, clientX: 1000 });
  fireEvent.blur(window);
  fireEvent.pointerMove(window, { clientX: 900 });
  expect(props.onWidthChange).not.toHaveBeenCalled();
});

test('a drag keeps the pointer, so a release outside the window is still received', () => {
  renderPanel();
  const capture = jest.fn();
  separator().setPointerCapture = capture;
  fireEvent.pointerDown(separator(), { button: 0, clientX: 1000, pointerId: 7 });
  expect(capture).toHaveBeenCalledTimes(1);
});

test('shrinking the window below the current panel width clamps and reports the new width', () => {
  const { props } = renderPanel();
  fireEvent.pointerDown(separator(), { button: 0, clientX: 1000 });
  fireEvent.pointerMove(window, { clientX: 800 });
  fireEvent.pointerUp(window);
  expect(props.onWidthChange).toHaveBeenLastCalledWith(640);

  setWindowWidth(1100);
  fireEvent(window, new Event('resize'));
  expect(props.onWidthChange).toHaveBeenLastCalledWith(404);
  expect(separator()).toHaveAttribute('aria-valuenow', '404');
  expect(separator()).toHaveAttribute('aria-valuemax', '404');
});

test('shrinking the window does not report a width change when the panel still fits', () => {
  const { props } = renderPanel();
  fireEvent.pointerDown(separator(), { button: 0, clientX: 1000 });
  fireEvent.pointerMove(window, { clientX: 1060 });
  fireEvent.pointerUp(window);
  expect(props.onWidthChange).toHaveBeenLastCalledWith(380);
  const callsBeforeResize = (props.onWidthChange as jest.Mock).mock.calls.length;

  setWindowWidth(1100);
  fireEvent(window, new Event('resize'));
  expect(props.onWidthChange).toHaveBeenCalledTimes(callsBeforeResize);
});

test('ResizeHandle ignores right-clicks, stops on pointercancel and clamps to MIN_WIDTH in very narrow windows', () => {
  setWindowWidth(500);
  const { props } = renderPanel();
  expect(separator()).toHaveAttribute('aria-valuemax', '360');

  fireEvent.pointerDown(separator(), { button: 2, clientX: 1000 });
  fireEvent.pointerMove(window, { clientX: 800 });
  expect(props.onWidthChange).not.toHaveBeenCalled();

  setWindowWidth(1416);
  fireEvent(window, new Event('resize'));
  fireEvent.pointerDown(separator(), { button: 0, clientX: 1000 });
  fireEvent.pointerCancel(window);
  fireEvent.pointerMove(window, { clientX: 900 });
  expect(props.onWidthChange).not.toHaveBeenCalled();
});

test('the history popover closes automatically when a request starts and stays closed afterward', async () => {
  const question = { text: '카라가 처져요', attachments: [], selectionLabels: [] };
  const history = [
    { id: 'c1', title: '어깨 당김', updatedAt: '2026-12-27T03:00:00.000Z' },
    { id: 'c2', title: '목둘레 조정', updatedAt: '2026-12-26T03:00:00.000Z' },
  ];
  const { update } = renderPanel({ history });
  const historyButton = screen.getByRole('button', { name: '대화 기록' });
  await userEvent.click(historyButton);
  expect(screen.getByRole('group', { name: '대화 기록' })).toBeInTheDocument();

  update({ view: { step: 'analyzing', question } });
  expect(screen.queryByRole('group', { name: '대화 기록' })).not.toBeInTheDocument();
  expect(historyButton).toBeDisabled();
  expect(historyButton).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByRole('button', { name: '새 대화' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '창 접기' })).toBeEnabled();

  update({ view: { step: 'compose', selected: [], related: [] } });
  expect(screen.queryByRole('group', { name: '대화 기록' })).not.toBeInTheDocument();
});

test('history closes on an outside click and displays multiple saved conversations with dates', async () => {
  const history = [
    { id: 'c1', title: '어깨 당김', updatedAt: '2026-12-27T03:00:00.000Z' },
    { id: 'c2', title: '목둘레 조정', updatedAt: '2026-12-26T03:00:00.000Z' },
  ];
  renderPanel({ history });
  await userEvent.click(screen.getByRole('button', { name: '대화 기록' }));
  expect(screen.getByRole('button', { name: /어깨 당김.*12월 27일/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /목둘레 조정.*12월 26일/ })).toBeInTheDocument();
  await userEvent.click(document.body);
  expect(screen.queryByRole('group', { name: '대화 기록' })).not.toBeInTheDocument();
});

describe('the earlier conversation', () => {
  const emptyCard: ReadCard = {
    title: '첫 수정안',
    guide: '안내',
    description: ['설명'],
    appliedSummary: '',
    reason: null,
    preview: { measurementsBefore: null, measurementsAfter: null, pieceLengths: [], warnings: [] },
  };
  const symptoms = [
    { id: 'a', title: '기장 줄이기', summary: '요약', checkPoint: '확인', canModify: true },
    { id: 'b', title: '주머니 점검', summary: '요약', checkPoint: '확인', canModify: false },
  ];
  const past: readonly PastBlock[] = [
    { kind: 'question', question: { text: '처음 질문', attachments: [], selectionLabels: [] } },
    { kind: 'diagnosis', analysis: { conversationTitle: '', heading: '처음 진단', intro: '처음 요약', symptoms, evidence: [] } },
    { kind: 'solutions', summary: '제안 요약', cards: [emptyCard] },
  ];

  test('stays readable above the current answer but offers nothing to press', () => {
    renderPanel({ past, view: { step: 'analyzing', question: { text: '새 질문', attachments: [], selectionLabels: [] } } });
    const earlier = screen.getByRole('region', { name: '이전 대화' });
    for (const text of ['처음 질문', '처음 진단', '기장 줄이기', '주머니 점검', '첫 수정안']) {
      expect(within(earlier).getByText(text)).toBeVisible();
    }
    expect(within(earlier).queryAllByRole('button')).toEqual([]);
    expect(earlier.compareDocumentPosition(screen.getByText('새 질문'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  test('is left out when there is none', () => {
    renderPanel();
    expect(screen.queryByRole('region', { name: '이전 대화' })).not.toBeInTheDocument();
  });

  test('a new answer is scrolled to, and moving between solutions keeps the position', () => {
    const tops = jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function top(this: Element) {
      return { top: this.hasAttribute('data-current') ? 500 : 0 } as DOMRect;
    });
    const question = { text: '질문', attachments: [], selectionLabels: [] };
    const { update } = renderPanel({ past: past.slice(0, 1), view: { step: 'analyzing', question } });
    const scroller = screen.getByTestId('conversation');
    expect(scroller.scrollTop).toBe(486);
    scroller.scrollTop = 10;
    update({ past: past.slice(0, 1), view: { step: 'analyzing', question: { ...question } } });
    expect(scroller.scrollTop).toBe(10);
    update({ past, view: { step: 'analyzing', question } });
    expect(scroller.scrollTop).toBe(496);
    tops.mockRestore();
  });
});

describe('composer position in a new conversation', () => {
  const panel = () => screen.getByRole('complementary', { name: '도우미' });
  const question = { text: '카라가 처져요', attachments: [], selectionLabels: [] };
  const pastQuestion = [{ kind: 'question' as const, question }];

  test('centers the composer before the first question and moves it to the bottom otherwise', () => {
    const { update } = renderPanel();
    expect(panel()).toHaveAttribute('data-composer-position', 'center');

    update({ past: pastQuestion, view: { step: 'compose', selected: [], related: [] } });
    expect(panel()).toHaveAttribute('data-composer-position', 'bottom');

    update({ past: [], view: { step: 'analyzing', question } });
    expect(panel()).toHaveAttribute('data-composer-position', 'bottom');

    update({
      past: [],
      view: { step: 'solutions', question, summary: '요약', cards: [], index: 0, evidence: [] },
    });
    expect(panel()).toHaveAttribute('data-composer-position', 'bottom');

    update({ past: [], view: { step: 'compose', selected: [], related: [] } });
    expect(panel()).toHaveAttribute('data-composer-position', 'center');
  });

  test('keeps the same textarea element and focus when switching between center and bottom', () => {
    const { update } = renderPanel({ draft: { text: '입력 중', attachments: [], selectionCount: 0 } });
    const textarea = screen.getByRole('textbox', { name: '질문' });
    textarea.focus();
    expect(textarea).toHaveFocus();

    update({ view: { step: 'analyzing', question }, draft: { text: '입력 중', attachments: [], selectionCount: 0 } });
    expect(panel()).toHaveAttribute('data-composer-position', 'bottom');
    expect(screen.getByRole('textbox', { name: '질문' })).toBe(textarea);
    expect(textarea).toHaveFocus();
    expect(textarea).toHaveValue('입력 중');

    update({ past: [], view: { step: 'compose', selected: [], related: [] }, draft: { text: '입력 중', attachments: [], selectionCount: 0 } });
    expect(panel()).toHaveAttribute('data-composer-position', 'center');
    expect(screen.getByRole('textbox', { name: '질문' })).toBe(textarea);
    expect(textarea).toHaveFocus();
  });

  test('keeps MeasureList in the scrollable region above the centered composer', () => {
    renderPanel({
      view: {
        step: 'compose',
        selected: [{ label: '앞목너비 (반쪽)', mm: 81.2 }],
        related: [{ label: '카라 달림선', mm: 430 }],
      },
    });
    expect(panel()).toHaveAttribute('data-composer-position', 'center');
    const scroller = screen.getByTestId('conversation');
    const selectedRegion = screen.getByRole('region', { name: '선택한 부분' });
    const textarea = screen.getByRole('textbox', { name: '질문' });
    expect(scroller).toContainElement(selectedRegion);
    expect(scroller.compareDocumentPosition(textarea) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('attach menu, error notice, and file drop still work while centered', async () => {
    const { props } = renderPanel({
      draft: { text: '카라가 처져요', attachments: [], selectionCount: 0 },
      error: { code: 'connection-failed', message: '연결을 확인하세요.' },
    });
    expect(panel()).toHaveAttribute('data-composer-position', 'center');

    const alert = screen.getByRole('alert');
    const textarea = screen.getByRole('textbox', { name: '질문' });
    expect(alert.compareDocumentPosition(textarea) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: '다시 보내기' }));
    expect(props.onSend).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole('button', { name: '첨부' }));
    await userEvent.click(screen.getByRole('menuitem', { name: /파일 업로드/ }));
    expect(props.onAttach).toHaveBeenCalledWith('files');

    const file = new File(['x'], '도식화.png');
    fireEvent.drop(panel(), { dataTransfer: { types: ['Files'], files: [file] } });
    expect(props.onDropFiles).toHaveBeenCalledWith([file]);
  });
});
