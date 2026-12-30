/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { patternEngine } from '../core';
import { garment } from '../core/sample';
import { templateText } from '../core/testing-templates';
import type { DesktopApi, MenuCommand } from '../shared/desktop';
import type { PatternSession } from '../shared/pattern';
import { ok } from '../shared/result';
import { App } from './App';

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
});

async function openFile(text: string) {
  let onMenu: (command: MenuCommand) => void = () => undefined;
  const desktop = {
    openDxf: async () => ok({ documentId: 'd', fileName: 'a.dxf', text }),
    listConversations: async () => [], saveConversation: async () => undefined,
    loadVersionHistory: async () => [], appendVersion: async () => undefined, onAiDraft: () => () => undefined,
    onMenuCommand: (listener: typeof onMenu) => { onMenu = listener; return () => undefined; },
  } as unknown as DesktopApi;
  const view = render(<App desktop={desktop} />);
  await act(async () => { onMenu('open'); });
  return view;
}
const dialog = () => within(screen.getByRole('dialog', { name: '조각 상태' }));
const openDialog = (name: RegExp) => { fireEvent.click(screen.getByRole('button', { name })); return dialog(); };

test('pieces whose upper end is unknown are counted, and confirming one makes it changeable', async () => {
  const { container } = await openFile(templateText('GMX1016S18_AAMA.DXF'));
  const row = openDialog(/^조각 상태 \(부속 5개 방향 미확인\)$/).getByRole('listitem', { name: 'GMX1016S18YP' });
  expect(row).toHaveTextContent('방향 확인 필요');
  expect(dialog().getByRole('button', { name: '적용' })).toBeDisabled();
  fireEvent.change(within(row).getByRole('combobox'), { target: { value: 'flip' } });
  const placement = () => container.querySelector('[data-piece-id^="GMX1016S18YP"]')?.getAttribute('transform');
  const before = placement();
  await act(async () => { fireEvent.click(dialog().getByRole('button', { name: '적용' })); });
  expect(screen.queryByRole('dialog', { name: '조각 상태' })).not.toBeInTheDocument();
  expect(placement()).not.toBe(before);
  const next = openDialog(/^조각 상태 \(부속 4개 방향 미확인\)$/).getByRole('listitem', { name: 'GMX1016S18YP' });
  expect(next).toHaveTextContent('수정 가능: 기장');
  expect(next).toHaveTextContent('직접 지정');
});

test('a drawing that cannot be changed at all says why, for each piece and when it is opened', async () => {
  await openFile(templateText('GMH2446F17_INCLALLOWANCE_AAMA.DXF'));
  expect(screen.getByText(/자동으로 수정할 수는 없지만.*완성선이 따로 있는/)).toBeInTheDocument();
  const row = openDialog(/^조각 상태$/).getByRole('listitem', { name: 'GMH2446F17FA' });
  expect(row).toHaveTextContent('수정할 수 없음');
  expect(row).toHaveTextContent('완성선이 따로 있는');
});

test('the drawing marks the upper end, with a question mark when it is not known', async () => {
  const { container } = await openFile(templateText('GMX1016S18_AAMA.DXF'));
  const marks = [...container.querySelectorAll('[data-part="up-mark"]')].map((mark) => mark.textContent);
  expect(marks.filter((text) => text?.includes('?'))).toHaveLength(5);
  expect(marks.filter((text) => !text?.includes('?'))).toHaveLength(4); // not the collar
});

test('a neck that proves the direction cannot be turned over, and nothing is shown without a file', async () => {
  await openFile(garment());
  expect(openDialog(/^조각 상태$/).getByRole('listitem', { name: 'Body FR' })).toHaveTextContent(/목·카라/);
  expect(within(dialog().getByRole('listitem', { name: 'Body FR' })).queryByRole('combobox')).not.toBeInTheDocument();
  fireEvent.click(dialog().getByRole('button', { name: '닫기' }));
  expect(screen.queryByRole('dialog', { name: '조각 상태' })).not.toBeInTheDocument();
});

test('the button is not there before a file is opened', () => {
  render(<App desktop={{ onAiDraft: () => () => undefined, onMenuCommand: () => () => undefined, listConversations: async () => [] } as unknown as DesktopApi} />);
  expect(screen.queryByRole('button', { name: /조각 상태|방향 확인/ })).not.toBeInTheDocument();
});

test('directions chosen by the user reach the engine with the other options', async () => {
  const open = jest.spyOn(patternEngine, 'open');
  await openFile(templateText('GMX1016S18_AAMA.DXF'));
  const row = openDialog(/^조각 상태/).getByRole('listitem', { name: 'GMX1016S18YP' });
  fireEvent.change(within(row).getByRole('combobox'), { target: { value: 'keep' } });
  await act(async () => { fireEvent.click(dialog().getByRole('button', { name: '적용' })); });
  const session = open.mock.results.at(-1)!.value as { value: PatternSession };
  const { id } = session.value.pattern.pieces.find(({ name }) => name === 'GMX1016S18YP')!;
  expect(open.mock.calls.at(-1)![1]).toEqual({ pieceUp: { [id]: 'right' } });
  open.mockRestore();
});

test('a main piece whose direction is unknown is asked for prominently', async () => {
  await openFile(templateText('ORILEGWB_AAMA.DXF'));
  expect(screen.getByRole('button', { name: '방향 확인 1개' })).toBeInTheDocument();
});

test('a piece without room for any change is not listed as changeable, and collars have no direction', async () => {
  const { container } = await openFile(templateText('MEN_CLASSIC_TEE.DXF'));
  expect(container.querySelectorAll('[data-part="up-mark"]')).toHaveLength(5);
  // The pieces must be identified first, which is asked in a dialog of its own.
  fireEvent.click(screen.getByRole('button', { name: '지정하지 않고 질문하기' }));
  const status = openDialog(/^조각 상태$/);
  expect(status.getByRole('listitem', { name: 'REGULAR TEESL1' })).toHaveTextContent(/수정할 수 없음.*자리가 없습니다/);
  expect(status.getByRole('listitem', { name: 'REGULAR TEEFR' })).toHaveTextContent('수정 가능: 기장');
  expect(status.getByRole('listitem', { name: 'REGULAR TEECO' })).toHaveTextContent('수정할 수 없음');
});
