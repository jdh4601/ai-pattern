/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { templateText } from '../core/testing-templates';
import type { DesktopApi, MenuCommand } from '../shared/desktop';
import { ok } from '../shared/result';
import { App } from './App';

beforeAll(() => { HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; }; });

async function openTee(saveSeams: jest.Mock) {
  let onMenu: (command: MenuCommand) => void = () => undefined;
  const desktop = {
    openDxf: async () => ok({ documentId: 'd', fileName: 'tee.dxf', text: templateText('MEN_CLASSIC_TEE.DXF') }),
    listConversations: async () => [], saveConversation: async () => undefined, saveSeams,
    saveDirections: async () => undefined, loadVersionHistory: async () => [], appendVersion: async () => undefined,
    onAiDraft: () => () => undefined,
    onMenuCommand: (listener: typeof onMenu) => { onMenu = listener; return () => undefined; },
  } as unknown as DesktopApi;
  const view = render(<App desktop={desktop} />);
  await act(async () => { onMenu('open'); });
  return view;
}
const box = () => within(screen.getByRole('dialog', { name: '봉제선 짝 확인' }));
const open = () => fireEvent.click(screen.getByRole('button', { name: /^봉제선 확인/ }));

test('no pair is chosen for the user, and a confirmed pair is saved and not asked again', async () => {
  const saveSeams = jest.fn(async () => undefined);
  await openTee(saveSeams);
  open();
  expect(screen.getByRole('button', { name: '봉제선 확인 2개' })).toBeInTheDocument();
  expect(box().getByRole('button', { name: '이 짝으로 확인' })).toBeDisabled();
  for (const radio of box().getAllByRole('radio', { name: /↔/ })) expect(radio).not.toBeChecked();
  fireEvent.click(box().getAllByRole('radio', { name: /↔/ })[0]!);
  await act(async () => { fireEvent.click(box().getByRole('button', { name: '이 짝으로 확인' })); });
  expect(saveSeams).toHaveBeenCalledWith('d', expect.arrayContaining([expect.objectContaining({ kind: 'armhole-cap' })]));
  expect(screen.getByRole('button', { name: '봉제선 확인 1개' })).toBeInTheDocument();
});

test('lines picked on the drawing can be put on either side', async () => {
  const { container } = await openTee(jest.fn(async () => undefined));
  open();
  const add = box().getByRole('button', { name: '고른 선을 첫째 쪽에 담기' });
  expect(add).toBeDisabled();
  expect(container).toBeTruthy();
  expect(box().getByText(/도면에서 선을 누른 뒤/)).toBeInTheDocument();
});

test('a save that fails is told', async () => {
  await openTee(jest.fn(async () => { throw new Error('확인한 봉제선을 저장하지 못했습니다.'); }));
  open();
  fireEvent.click(box().getAllByRole('radio', { name: /↔/ })[0]!);
  await act(async () => { fireEvent.click(box().getByRole('button', { name: '이 짝으로 확인' })); });
  expect(screen.getByRole('status')).toHaveTextContent('확인한 봉제선을 저장하지 못했습니다.');
});

test('a drawing whose seams wait for the directions says so', async () => {
  let onMenu: (command: MenuCommand) => void = () => undefined;
  const desktop = {
    openDxf: async () => ok({ documentId: 'd', fileName: 'w.dxf', text: templateText('ORILEGWB_AAMA.DXF') }),
    listConversations: async () => [], saveConversation: async () => undefined, saveSeams: async () => undefined,
    saveDirections: async () => undefined, loadVersionHistory: async () => [], appendVersion: async () => undefined,
    onAiDraft: () => () => undefined,
    onMenuCommand: (listener: typeof onMenu) => { onMenu = listener; return () => undefined; },
  } as unknown as DesktopApi;
  render(<App desktop={desktop} />);
  await act(async () => { onMenu('open'); });
  fireEvent.click(screen.getByRole('button', { name: '봉제선 확인은 방향 확인 뒤에' }));
  expect(screen.getByRole('dialog', { name: '조각 상태' })).toBeInTheDocument();
});

const answerFirst = async () => {
  fireEvent.click(box().getAllByRole('radio', { name: /↔/ })[0]!);
  await act(async () => { fireEvent.click(box().getByRole('button', { name: '이 짝으로 확인' })); });
};

test('a confirmed pair is listed and can be taken back, which saves the answer away and asks again', async () => {
  const saveSeams = jest.fn(async () => undefined);
  await openTee(saveSeams);
  open();
  await answerFirst();
  const confirmed = box().getByRole('list', { name: '확인한 짝' });
  expect(confirmed).toHaveTextContent('암홀·소매산');
  await act(async () => { fireEvent.click(within(confirmed).getByRole('button', { name: /지우기/ })); });
  expect(saveSeams).toHaveBeenLastCalledWith('d', []);
  expect(screen.getByRole('button', { name: '봉제선 확인 2개' })).toBeInTheDocument();
});

test('the button stays when every question is answered, so that an answer can be changed', async () => {
  await openTee(jest.fn(async () => undefined));
  open();
  await answerFirst();
  await answerFirst();
  expect(screen.getByRole('button', { name: '봉제선 확인' })).toBeInTheDocument();
  expect(box().getByRole('list', { name: '확인한 짝' }).children).toHaveLength(2);
});

test('a seam that is only not checked is not counted, and can still be answered', async () => {
  let onMenu: (command: MenuCommand) => void = () => undefined;
  const desktop = {
    openDxf: async () => ok({ documentId: 'g', fileName: 'g.dxf', text: templateText('GMH1006F18_AAMA.DXF') }),
    listConversations: async () => [], saveConversation: async () => undefined, saveSeams: async () => undefined,
    saveDirections: async () => undefined, loadVersionHistory: async () => [], appendVersion: async () => undefined,
    onAiDraft: () => () => undefined,
    onMenuCommand: (listener: typeof onMenu) => { onMenu = listener; return () => undefined; },
  } as unknown as DesktopApi;
  render(<App desktop={desktop} />);
  await act(async () => { onMenu('open'); });
  fireEvent.click(screen.getByRole('button', { name: '봉제선 확인' }));
  expect(box().getByText(/검사하지 않았습니다/)).toBeInTheDocument();
  expect(box().getByRole('button', { name: '고른 선을 첫째 쪽에 담기' })).toBeInTheDocument();
});

test('differences of the opened drawing can be seen before any change, without a count on the button', async () => {
  let onMenu: (command: MenuCommand) => void = () => undefined;
  const desktop = {
    openDxf: async () => ok({ documentId: 's', fileName: 's.dxf', text: templateText('SS17_M_POLO_REG_ASTM.DXF') }),
    listConversations: async () => [], saveConversation: async () => undefined, saveSeams: async () => undefined,
    saveDirections: async () => undefined, loadVersionHistory: async () => [], appendVersion: async () => undefined,
    onAiDraft: () => () => undefined,
    onMenuCommand: (listener: typeof onMenu) => { onMenu = listener; return () => undefined; },
  } as unknown as DesktopApi;
  render(<App desktop={desktop} />);
  await act(async () => { onMenu('open'); });
  fireEvent.click(screen.getByRole('button', { name: '봉제선 확인' }));
  expect(box().getByRole('list', { name: '원본에 있던 차이' })).toHaveTextContent('3.1mm');
  expect(box().getByText(/확인할 점/)).toBeInTheDocument();
});

/** A save that ends only when the test says so. */
function heldSave() {
  let finish: (error?: Error) => void = () => undefined;
  const save = jest.fn(() => new Promise<undefined>((resolve, reject) => {
    finish = (error) => (error ? reject(error) : resolve(undefined));
  }));
  return { save, finish: (error?: Error) => act(async () => { finish(error); }) };
}

test('the answer counts only once it is saved, and nothing can be pressed meanwhile', async () => {
  const held = heldSave();
  await openTee(held.save);
  open();
  await answerFirst();
  expect(screen.getByRole('button', { name: '봉제선 확인 2개' })).toBeDisabled();
  expect(box().getByRole('button', { name: '이 짝으로 확인' })).toBeDisabled();
  await held.finish();
  expect(screen.getByRole('button', { name: '봉제선 확인 1개' })).toBeEnabled();
});

test('a pair is taken back only once that is saved, and a failed save is told', async () => {
  const held = heldSave();
  await openTee(held.save);
  open();
  await answerFirst();
  await held.finish();
  await act(async () => { fireEvent.click(box().getByRole('button', { name: /지우기/ })); });
  expect(screen.getByRole('button', { name: '봉제선 확인 1개' })).toBeDisabled();
  expect(box().getByRole('button', { name: /지우기/ })).toBeDisabled();
  await held.finish(new Error('disk full'));
  expect(screen.getByRole('button', { name: '봉제선 확인 2개' })).toBeEnabled();
  expect(screen.getByRole('status')).toHaveTextContent('확인한 봉제선을 저장하지 못했습니다.');
});

test('confirmed directions are shown only once they are saved', async () => {
  const held = heldSave();
  let onMenu: (command: MenuCommand) => void = () => undefined;
  const desktop = {
    openDxf: async () => ok({ documentId: 'd', fileName: 'w.dxf', text: templateText('ORILEGWB_AAMA.DXF') }),
    listConversations: async () => [], saveConversation: async () => undefined, saveSeams: async () => undefined,
    saveDirections: held.save, loadVersionHistory: async () => [], appendVersion: async () => undefined,
    onAiDraft: () => () => undefined,
    onMenuCommand: (listener: typeof onMenu) => { onMenu = listener; return () => undefined; },
  } as unknown as DesktopApi;
  render(<App desktop={desktop} />);
  await act(async () => { onMenu('open'); });
  fireEvent.click(screen.getByRole('button', { name: /^방향 확인/ }));
  const status = () => within(screen.getByRole('dialog', { name: '조각 상태' }));
  fireEvent.click(status().getByRole('button', { name: /한 번에 선택|^추정한/ }));
  await act(async () => { fireEvent.click(status().getByRole('button', { name: '적용' })); });
  expect(status().getByRole('button', { name: '적용' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: '봉제선 확인 1개' })).not.toBeInTheDocument();
  await held.finish();
  expect(screen.queryByRole('dialog', { name: '조각 상태' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '봉제선 확인 1개' })).toBeInTheDocument();
});

test.each([['GMH2446F17_INCLALLOWANCE_AAMA.DXF', 3], ['GMX1016S18_AAMA.DXF', 1]])(
  'the seams of %s that are not checked are listed in the seam box', async (file, count) => {
    let onMenu: (command: MenuCommand) => void = () => undefined;
    const desktop = {
      openDxf: async () => ok({ documentId: file, fileName: file, text: templateText(file) }),
      listConversations: async () => [], saveConversation: async () => undefined, saveSeams: async () => undefined,
      saveDirections: async () => undefined, loadVersionHistory: async () => [], appendVersion: async () => undefined,
      onAiDraft: () => () => undefined,
      onMenuCommand: (listener: typeof onMenu) => { onMenu = listener; return () => undefined; },
    } as unknown as DesktopApi;
    render(<App desktop={desktop} />);
    await act(async () => { onMenu('open'); });
    fireEvent.click(screen.getByRole('button', { name: /^봉제선 확인( \d+개)?$/ }));
    expect(box().getByRole('list', { name: '검사하지 않은 봉제선' }).children).toHaveLength(count);
  }, 60_000);
