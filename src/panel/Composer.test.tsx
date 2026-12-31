/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, createEvent, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { isAwaitingInput } from '../shared/awaiting-input';
import { drawing, photo, renderPanel } from './testFixtures';

const input = () => screen.getByRole('textbox', { name: '질문' });
const sendButton = () => screen.getByRole('button', { name: '보내기' });
const withText = { text: '카라가 처져요', attachments: [], selectionCount: 0 };

test('typing reports the new draft text and shows the initial prompt placeholder', async () => {
  const { props } = renderPanel();
  expect(input()).toHaveAttribute('placeholder', '무엇을 수정해볼까요?');
  await userEvent.type(input(), '가');
  expect(props.onDraftTextChange).toHaveBeenCalledWith('가');
});

test('Enter sends the question', () => {
  const { props } = renderPanel({ draft: withText });
  fireEvent.keyDown(input(), { key: 'Enter' });
  expect(props.onSend).toHaveBeenCalledTimes(1);
});

test('Shift+Enter is left to the textarea as a line break', () => {
  const { props } = renderPanel({ draft: withText });
  const wasNotPrevented = fireEvent.keyDown(input(), { key: 'Enter', shiftKey: true });
  expect(wasNotPrevented).toBe(true);
  expect(props.onSend).not.toHaveBeenCalled();
});

test('Enter while Hangul is being composed does not send', () => {
  const { props } = renderPanel({ draft: withText });
  fireEvent.keyDown(input(), { key: 'Enter', isComposing: true });
  fireEvent.keyDown(input(), { key: 'Enter', keyCode: 229 });
  expect(props.onSend).not.toHaveBeenCalled();
});

test('a blank question cannot be sent', () => {
  const { props } = renderPanel({ draft: { ...withText, text: '  \n ' } });
  expect(sendButton()).toBeDisabled();
  fireEvent.keyDown(input(), { key: 'Enter' });
  expect(props.onSend).not.toHaveBeenCalled();
});

test('nothing can be sent while a request is running', () => {
  const question = { text: '질문', attachments: [], selectionLabels: [] };
  const { props } = renderPanel({ draft: withText, view: { step: 'analyzing', question } });
  expect(sendButton()).toBeDisabled();
  fireEvent.keyDown(input(), { key: 'Enter' });
  expect(props.onSend).not.toHaveBeenCalled();
});

test('the send button sends a written question', async () => {
  const { props } = renderPanel({ draft: withText });
  await userEvent.click(sendButton());
  expect(props.onSend).toHaveBeenCalledTimes(1);
});

test('the selection chip appears only with a selection and can be removed', async () => {
  const { props, update } = renderPanel();
  expect(screen.queryByText('선택 영역')).not.toBeInTheDocument();
  update({ draft: { ...withText, selectionCount: 1 } });
  expect(screen.getByText('선택 영역')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '선택 영역 삭제' }));
  expect(props.onRemoveSelection).toHaveBeenCalledWith(0);
});

test('multiple selection chips are numbered and each removes its own index', async () => {
  const { props, update } = renderPanel({ draft: { ...withText, selectionCount: 3 } });
  expect(screen.queryByText('선택 영역')).not.toBeInTheDocument();
  expect(screen.getByText('선택 영역 1')).toBeInTheDocument();
  expect(screen.getByText('선택 영역 2')).toBeInTheDocument();
  expect(screen.getByText('선택 영역 3')).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: '선택 영역 2 삭제' }));
  expect(props.onRemoveSelection).toHaveBeenLastCalledWith(1);
  await userEvent.click(screen.getByRole('button', { name: '선택 영역 1 삭제' }));
  expect(props.onRemoveSelection).toHaveBeenLastCalledWith(0);
  await userEvent.click(screen.getByRole('button', { name: '선택 영역 3 삭제' }));
  expect(props.onRemoveSelection).toHaveBeenLastCalledWith(2);

  update({ draft: { ...withText, selectionCount: 1 } });
  expect(screen.getByText('선택 영역')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '선택 영역 삭제' })).toBeInTheDocument();
});

test.each([
  ['파일 업로드', 'files'],
  ['폴더 첨부', 'folder'],
])('the attach menu item %s asks for %s and closes the menu', async (label, source) => {
  const { props } = renderPanel();
  await userEvent.click(screen.getByRole('button', { name: '첨부' }));
  await userEvent.click(screen.getByRole('menuitem', { name: new RegExp(label) }));
  expect(props.onAttach).toHaveBeenCalledWith(source);
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
});

test('the attach menu moves with the arrow keys and Escape returns focus to the button', async () => {
  renderPanel();
  const trigger = screen.getByRole('button', { name: '첨부' });
  await userEvent.click(trigger);
  expect(screen.getByRole('menuitem', { name: /파일 업로드/ })).toHaveFocus();
  await userEvent.keyboard('{ArrowDown}');
  expect(screen.getByRole('menuitem', { name: /폴더 첨부/ })).toHaveFocus();
  await userEvent.keyboard('{ArrowDown}');
  expect(screen.getByRole('menuitem', { name: /파일 업로드/ })).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

test('the attach menu closes on a click outside', async () => {
  renderPanel();
  await userEvent.click(screen.getByRole('button', { name: '첨부' }));
  await userEvent.click(document.body);
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
});

test('an attachment can be removed', async () => {
  const { props } = renderPanel({ draft: { ...withText, attachments: [photo, drawing] } });
  await userEvent.click(screen.getByRole('button', { name: 'SAMPLE.dxf 삭제' }));
  expect(props.onRemoveAttachment).toHaveBeenCalledWith('dxf');
});

test('an image attachment opens a larger preview that Escape closes', async () => {
  renderPanel({ draft: { ...withText, attachments: [photo] } });
  const chip = screen.getByRole('button', { name: '착용 사진 미리보기' });
  await userEvent.click(chip);
  const dialog = screen.getByRole('dialog', { name: '착용 사진' });
  expect(screen.getByRole('img', { name: '착용 사진' })).toHaveAttribute('src', photo.thumbnail);
  expect(dialog).toContainElement(document.activeElement as HTMLElement);
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(chip).toHaveFocus();
});

test('a file without a picture has no preview', () => {
  renderPanel({ draft: { ...withText, attachments: [drawing] } });
  expect(screen.queryByRole('button', { name: /미리보기/ })).not.toBeInTheDocument();
});

test('follow-up steps show the follow-up placeholder and block sending while proposing', () => {
  const question = { text: '질문', attachments: [], selectionLabels: [] };
  const { props, update } = renderPanel({
    draft: withText,
    view: { step: 'proposing', question },
  });
  expect(input()).toHaveAttribute('placeholder', '이어서 물어보세요');
  expect(sendButton()).toBeDisabled();
  fireEvent.keyDown(input(), { key: 'Enter' });
  expect(props.onSend).not.toHaveBeenCalled();

  update({ view: { step: 'solutions', question, summary: '요약', cards: [], index: 0, evidence: [] } });
  expect(input()).toHaveAttribute('placeholder', '이어서 물어보세요');
});

test('composer hint switches when a selection or attachment is present', () => {
  const { update } = renderPanel();
  expect(screen.getByText('도식화 이미지나 작업지시서를 드래그하여 넣어보세요')).toBeInTheDocument();
  update({ draft: { text: '', attachments: [], selectionCount: 1 } });
  expect(screen.getByText('드래그한 부분이나 파일을 더 넣을 수 있습니다')).toBeInTheDocument();
  update({ draft: { text: '', attachments: [drawing], selectionCount: 0 } });
  expect(screen.getByText('드래그한 부분이나 파일을 더 넣을 수 있습니다')).toBeInTheDocument();
});

describe('files held over the panel', () => {
  const panel = () => screen.getByRole('complementary', { name: '도우미' });
  const file = new File(['x'], '작업지시서.pdf');
  const dragged = { types: ['Files'], files: [file] };
  /** jsdom has no drag events, so it drops the element that the pointer went to. */
  const leaveTo = (relatedTarget: Element) => {
    const event = createEvent.dragLeave(panel());
    Object.defineProperty(event, 'relatedTarget', { value: relatedTarget });
    fireEvent(panel(), event);
  };

  test('are announced, and attached when they are dropped', () => {
    const { props } = renderPanel();
    expect(fireEvent.dragOver(panel(), { dataTransfer: dragged })).toBe(false); // false: the drop is accepted
    expect(screen.getByText('여기에 놓으면 첨부합니다')).toBeInTheDocument();
    fireEvent.drop(input(), { dataTransfer: dragged });
    expect(props.onDropFiles).toHaveBeenCalledWith([file]);
    expect(screen.queryByText('여기에 놓으면 첨부합니다')).not.toBeInTheDocument();
  });

  test('are forgotten when they leave the panel, but not when they move inside it', () => {
    const { props } = renderPanel();
    fireEvent.dragOver(panel(), { dataTransfer: dragged });
    leaveTo(input());
    expect(screen.getByText('여기에 놓으면 첨부합니다')).toBeInTheDocument();
    leaveTo(document.body);
    expect(screen.queryByText('여기에 놓으면 첨부합니다')).not.toBeInTheDocument();
    expect(props.onDropFiles).not.toHaveBeenCalled();
  });

  test('dragged text is left to the input', () => {
    const { props } = renderPanel();
    expect(fireEvent.dragOver(input(), { dataTransfer: { types: ['text/plain'], files: [] } })).toBe(true);
    fireEvent.drop(input(), { dataTransfer: { types: ['text/plain'], files: [] } });
    expect(props.onDropFiles).not.toHaveBeenCalled();
  });
});

test('attach menu cycles with ArrowUp, closes on Tab, and toggles off on trigger re-click', async () => {
  renderPanel();
  const trigger = screen.getByRole('button', { name: '첨부' });
  await userEvent.click(trigger);
  expect(screen.getByRole('menuitem', { name: /파일 업로드/ })).toHaveFocus();
  await userEvent.keyboard('{ArrowUp}');
  expect(screen.getByRole('menuitem', { name: /폴더 첨부/ })).toHaveFocus();
  await userEvent.keyboard('{Tab}');
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();

  await userEvent.click(trigger);
  expect(screen.getByRole('menu')).toBeInTheDocument();
  await userEvent.click(trigger);
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
});

test('image preview dialog closes automatically if its attachment is removed from props', async () => {
  const { update } = renderPanel({ draft: { ...withText, attachments: [photo] } });
  await userEvent.click(screen.getByRole('button', { name: '착용 사진 미리보기' }));
  expect(screen.getByRole('dialog', { name: '착용 사진' })).toBeInTheDocument();

  update({ draft: { ...withText, attachments: [] } });
  expect(screen.queryByRole('dialog', { name: '착용 사진' })).not.toBeInTheDocument();
});

describe('after a part of the drawing was dragged', () => {
  const empty = { text: '', attachments: [], selectionCount: 1 };

  test('the cursor moves to the input on each request, and not before the first one', () => {
    const { update } = renderPanel({ draft: empty });
    expect(input()).not.toHaveFocus();
    update({ focusRequest: 1 });
    expect(input()).toHaveFocus();
    input().blur();
    update({ focusRequest: 2 });
    expect(input()).toHaveFocus();
  });

  test('an untouched input leaves the shortcuts to the drawing until something is typed', async () => {
    const { update } = renderPanel({ draft: empty });
    update({ focusRequest: 1 });
    expect(isAwaitingInput(input())).toBe(true);
    fireEvent.blur(input());
    expect(isAwaitingInput(input())).toBe(true);
    await userEvent.keyboard('소');
    expect(isAwaitingInput(input())).toBe(false);
  });

  test('a question that was already started keeps its own shortcuts', () => {
    const draft = { ...empty, text: '소매를' };
    const { update } = renderPanel({ draft });
    update({ draft, focusRequest: 1 });
    expect(input()).toHaveFocus();
    expect(isAwaitingInput(input())).toBe(false);
  });
});

describe('selection chip inset and wrapping layout', () => {
  type RectBox = { top: number; bottom: number; left: number; right: number; width: number; height: number };
  const rect = (left: number, top: number, width: number, height: number): DOMRect =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

  let containerRect: RectBox = rect(0, 0, 300, 20);
  let lastChipRect: RectBox = rect(0, 0, 74, 20);
  let resizeCallbacks: ResizeObserverCallback[] = [];
  const originalResizeObserver = globalThis.ResizeObserver;
  let rectSpy: jest.SpyInstance;

  beforeEach(() => {
    containerRect = rect(0, 0, 300, 20);
    lastChipRect = rect(0, 0, 74, 20);
    resizeCallbacks = [];
    globalThis.ResizeObserver = class {
      constructor(cb: ResizeObserverCallback) { resizeCallbacks.push(cb); }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as typeof ResizeObserver;
    rectSpy = jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function measure(this: Element) {
      if (this.hasAttribute('data-selection-chips')) return containerRect as DOMRect;
      if (this.hasAttribute('data-selection-chip') && this.nextElementSibling === null) return lastChipRect as DOMRect;
      return rect(0, 0, 0, 0);
    });
  });

  afterEach(() => {
    rectSpy.mockRestore();
    globalThis.ResizeObserver = originalResizeObserver;
  });

  test('indents the first line right after the last chip and clears inset when selections are removed', () => {
    const { update } = renderPanel({ draft: { ...withText, selectionCount: 1 } });
    expect(input().style.paddingTop).toBe('0px');
    expect(input().style.textIndent).toBe('80px');

    update({ draft: { ...withText, selectionCount: 0 } });
    expect(input().style.paddingTop).toBe('');
    expect(input().style.textIndent).toBe('');
  });

  test('offsets padding-top to the last chip row when chips wrap onto multiple lines', () => {
    containerRect = rect(10, 10, 300, 44);
    lastChipRect = rect(10, 34, 84, 20);
    renderPanel({ draft: { ...withText, selectionCount: 4 } });
    expect(input().style.paddingTop).toBe('24px');
    expect(input().style.textIndent).toBe('90px');
  });

  test('starts text on the next line when little room remains after the last chip', () => {
    containerRect = rect(0, 0, 280, 20);
    lastChipRect = rect(160, 0, 84, 20); // right = 244, remaining after 6px gap = 30px < 64px
    renderPanel({ draft: { ...withText, selectionCount: 3 } });
    expect(input().style.paddingTop).toBe('24px');
    expect(input().style.textIndent).toBe('0px');
  });

  test('recalculates inset when the panel width changes', () => {
    renderPanel({ draft: { ...withText, selectionCount: 2 } });
    expect(input().style.paddingTop).toBe('0px');
    expect(input().style.textIndent).toBe('80px');

    containerRect = rect(0, 0, 120, 20);
    lastChipRect = rect(0, 0, 84, 20); // remaining = 30px -> next line
    act(() => {
      for (const cb of resizeCallbacks) cb([], {} as ResizeObserver);
    });
    expect(input().style.paddingTop).toBe('24px');
    expect(input().style.textIndent).toBe('0px');
  });

  test('computes the same inset relative to the chips container even when scrolled', () => {
    containerRect = rect(0, -60, 300, 44);
    lastChipRect = rect(0, -36, 84, 20);
    renderPanel({ draft: { ...withText, selectionCount: 4 } });
    expect(input().style.paddingTop).toBe('24px');
    expect(input().style.textIndent).toBe('90px');
  });
});

describe('removing selected areas with Backspace', () => {
  const withAreas = (text: string, selectionCount: number) => {
    const { props } = renderPanel({ draft: { text, attachments: [], selectionCount } });
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '질문' });
    input.focus();
    return { props, input };
  };

  test('removes the last area when nothing is before the cursor', () => {
    const { props, input } = withAreas('', 2);
    expect(fireEvent.keyDown(input, { key: 'Backspace' })).toBe(false);
    expect(props.onRemoveSelection).toHaveBeenCalledTimes(1);
    expect(props.onRemoveSelection).toHaveBeenCalledWith(1);
  });

  test('removes an area in front of the text when the cursor is at its start', () => {
    const { props, input } = withAreas('카라', 1);
    input.setSelectionRange(0, 0);
    fireEvent.keyDown(input, { key: 'Backspace' });
    expect(props.onRemoveSelection).toHaveBeenCalledWith(0);
  });

  test.each([
    ['text stands before the cursor', '카라', 2, {}],
    ['a syllable is being composed', '', 2, { keyCode: 229 }],
    ['the key is held down', '', 2, { repeat: true }],
    ['no area is selected', '', 0, {}],
  ])('keeps the areas when %s', (_case, text, count, init) => {
    const { props, input } = withAreas(text, count);
    input.setSelectionRange(text.length, text.length);
    fireEvent.keyDown(input, { key: 'Backspace', ...init });
    expect(props.onRemoveSelection).not.toHaveBeenCalled();
  });

  test('deletes selected text before any area', () => {
    const { props, input } = withAreas('카라', 1);
    input.setSelectionRange(0, 2);
    fireEvent.keyDown(input, { key: 'Backspace' });
    expect(props.onRemoveSelection).not.toHaveBeenCalled();
  });
});
