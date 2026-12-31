/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { patternEngine, seamEngine } from '../core';
import { block, garment, jacket, poly } from '../core/sample';
import { openConfirmed, templateText } from '../core/testing-templates';
import type { DesktopApi, MenuCommand } from '../shared/desktop';
import type { ConfirmedSeam, PatternSession, PieceDirections } from '../shared/pattern';
import { mixedJacket } from '../qa/m0-dxf';
import { ok } from '../shared/result';
import { App } from './App';

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
});

const saveDirections = jest.fn(async () => undefined);
beforeEach(() => { saveDirections.mockClear(); });

async function openFile(text: string, pieceUp?: PieceDirections, seamPairs?: readonly ConfirmedSeam[]) {
  let onMenu: (command: MenuCommand) => void = () => undefined;
  const desktop = {
    openDxf: async () => ok({ documentId: 'd', fileName: 'a.dxf', text, ...(pieceUp && { pieceUp }), ...(seamPairs && { seamPairs }) }),
    listConversations: async () => [], saveConversation: async () => undefined,
    saveDirections, loadVersionHistory: async () => [], appendVersion: async () => undefined, onAiDraft: () => () => undefined,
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

test('the drawing marks a known upper end and leaves small parts whose direction is not known unmarked', async () => {
  const { container } = await openFile(templateText('GMX1016S18_AAMA.DXF'));
  const marks = [...container.querySelectorAll('[data-part="up-mark"]')].map((mark) => mark.textContent);
  expect(marks).toEqual(Array(4).fill('▲ 위')); // neither the collar nor the five small parts
  expect(screen.getByRole('button', { name: '조각 상태 (부속 5개 방향 미확인)' })).toBeInTheDocument();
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
  expect(screen.getByRole('button', { name: '방향 확인 2개' })).toBeInTheDocument();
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

const selectSuggested = () => fireEvent.click(dialog().getByRole('button', { name: /^추정한 \d+개 모두/ }));

test('a suggested direction that nobody chose is not confirmed along with another piece', async () => {
  await openFile(mixedJacket());
  const pocket = openDialog(/^방향 확인 3개$/).getByRole('listitem', { name: 'Pocket' });
  expect(dialog().getByRole('button', { name: '적용' })).toBeDisabled();
  fireEvent.change(within(pocket).getByRole('combobox'), { target: { value: 'keep' } });
  await act(async () => { fireEvent.click(dialog().getByRole('button', { name: '적용' })); });
  expect(saveDirections).toHaveBeenCalledWith('d', { Pocket_M: 'right' });
  expect(openDialog(/^방향 확인 2개$/).getByRole('listitem', { name: 'Body_Front' })).toHaveTextContent('방향 확인 필요');
});

test('suggested directions are confirmed together, a wrong one is turned over, and the answers are remembered', async () => {
  const { container } = await openFile(mixedJacket());
  expect(container.querySelector('[data-part="up-mark"]')).toHaveTextContent('방향 확인 필요');
  const front = openDialog(/^방향 확인 3개$/).getByRole('listitem', { name: 'Body_Front' });
  expect(front).toHaveTextContent('방향 확인 필요');
  expect(front).toHaveTextContent('다른 조각을 보고 추정');
  fireEvent.change(within(front).getByRole('combobox'), { target: { value: 'flip' } });
  selectSuggested(); // keeps the answer that was already given
  expect(dialog().getByText(/2개 조각의 방향을 확정/)).toBeInTheDocument();
  await act(async () => { fireEvent.click(dialog().getByRole('button', { name: '적용' })); });
  expect(saveDirections).toHaveBeenCalledWith('d', { Body_Front_M: 'down', Body_Panel_M: 'up' });
  // The pocket is drawn sideways, so nothing suggests its direction and it stays unknown.
  const rows = openDialog(/^방향 확인 1개$/);
  expect(rows.getByRole('listitem', { name: 'Body_Panel' })).toHaveTextContent(/수정 가능: 기장.*직접 지정/);
  expect(rows.getByRole('listitem', { name: 'Pocket' })).toHaveTextContent('방향 확인 필요');
});

test('a file whose directions were confirmed before is not asked about again', async () => {
  await openFile(mixedJacket(), { Body_Front_M: 'down', Body_Panel_M: 'up', Pocket_M: 'up' });
  expect(openDialog(/^조각 상태$/).getByRole('listitem', { name: 'Body_Front' })).toHaveTextContent(/수정 가능: .*직접 지정/);
});

test('pieces that nothing identifies are confirmed together from their pictures, and the reason is not another piece', async () => {
  await openFile(templateText('clo-pattern.dxf'));
  fireEvent.click(screen.getByRole('button', { name: '지정하지 않고 질문하기' }));
  const status = openDialog(/^방향 확인 9개$/);
  for (const row of status.getAllByRole('listitem')) {
    expect(row.querySelector('svg')).toBeInTheDocument();
    expect(row).toHaveTextContent('▲ 위');
    expect(row).not.toHaveTextContent('위?');
    expect(row).not.toHaveTextContent('다른 조각');
  }
  expect(status.getByRole('listitem', { name: '11' })).toHaveTextContent('조각의 종류를 몰라 모양만 보고 표시한 방향');
  expect(status.getByRole('listitem', { name: 'Pattern2D_768516' })).toHaveTextContent('식서선만 보고 표시한 방향');
  fireEvent.click(status.getByRole('button', { name: '그림의 방향이 모두 맞으면 9개를 한 번에 선택' }));
  await act(async () => { fireEvent.click(dialog().getByRole('button', { name: '적용' })); });
  const [, answers] = saveDirections.mock.calls.at(-1)! as unknown as [string, Record<string, string>];
  expect(Object.values(answers)).toEqual(Array(9).fill('up'));
});

test('a direction that cannot be remembered is reported', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await openFile(jacket());
  saveDirections.mockRejectedValueOnce(new Error('disk full'));
  openDialog(/^방향 확인/);
  selectSuggested();
  await act(async () => { fireEvent.click(dialog().getByRole('button', { name: '적용' })); });
  expect(screen.getByText(/확인한 방향을 저장하지 못했습니다/)).toBeInTheDocument();
  log.mockRestore();
});

test('a piece with an open outline is named when the file is opened and in the list', async () => {
  const sleeve = block('Sleeve', 'M', poly(1, [[0, 0], [200, 0], [200, 300], [0, 300]], false)).join('\r\n');
  await openFile(jacket().replace('BLOCKS\r\n', `BLOCKS\r\n${sleeve}\r\n`));
  expect(screen.getByText(/‘Sleeve’ 조각: 외곽선/)).toBeInTheDocument();
  expect(openDialog(/^방향 확인/).getByRole('listitem', { name: 'Sleeve' })).toHaveTextContent(/수정할 수 없음외곽선/);
});

test('the changes of the shoulder and balance that do not work are listed with the reason of the engine', async () => {
  await openFile(templateText('GMX1416S18_AAMA.DXF'));
  const row = openDialog(/^조각 상태/).getByRole('listitem', { name: 'GMX1416S18FR' });
  expect(row).toHaveTextContent('할 수 없는 수정: 어깨 경사, 어깨선 위치, 앞뒤 기장 밸런스');
  expect(row).toHaveTextContent('‘GMX1416S18FR’에서 어깨선과 암홀을 구분할 수 없습니다.');
});

test('seams confirmed earlier are given to the engine with the file', async () => {
  const text = templateText('clo-pattern.dxf'), session = openConfirmed(text), pieceUp = session.options.pieceUp!;
  const { kind, a, b } = seamEngine.measureSeams(session).questions[0]!.options![0]!;
  const confirmed = seamEngine.confirmSeam(session, kind, a, b);
  if (!confirmed.ok) throw new Error(confirmed.error.message);
  const read = jest.spyOn(patternEngine, 'open');
  await openFile(text, pieceUp, confirmed.value);
  expect(read).toHaveBeenCalledWith(text, { pieceUp, seamPairs: confirmed.value });
  read.mockRestore();
});
