/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { garment, jacket } from '../core/sample';
import type { DesktopApi } from '../shared/desktop';
import { err, ok } from '../shared/result';
import { App } from './App';

const FILES = [
  { documentId: 't-tee', fileName: 'tee.dxf', text: garment().replace('Style Name: Demo', 'Style Name: Tee') },
  { documentId: 't-jacket', fileName: 'jacket.dxf', text: jacket().replace('Style Name: Demo', 'Style Name: Jacket') },
];

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
});

async function openTemplates(overrides: Partial<DesktopApi> = {}) {
  const desktop = {
    listTemplates: jest.fn(async () => ok(FILES)),
    openTemplateFolder: jest.fn(async () => ok(undefined)),
    listConversations: jest.fn(async () => []),
    saveConversation: jest.fn(async () => undefined),
    loadVersionHistory: jest.fn(async () => []),
    onAiDraft: () => () => undefined,
    onMenuCommand: () => () => undefined,
    ...overrides,
  } as unknown as jest.Mocked<DesktopApi>;
  render(<App desktop={desktop} />);
  const banner = within(screen.getByRole('banner', { name: '도구 막대' }));
  await act(async () => { fireEvent.click(banner.getByRole('button', { name: '원형' })); });
  return { desktop, banner };
}
const dialog = () => screen.getByRole('dialog', { name: '원형으로 시작' });
const start = () => act(async () => { fireEvent.click(within(dialog()).getByRole('button', { name: '시작하기' })); });

test('a template opens in its own size with two clicks after the toolbar button', async () => {
  const { desktop, banner } = await openTemplates();
  expect(within(dialog()).getAllByRole('radio')).toHaveLength(2);
  expect(within(dialog()).getByRole('radio', { name: /Tee/ })).toBeChecked();
  expect(within(dialog()).getByText(/사이즈 2개 · 조각 4개/)).toBeInTheDocument();
  fireEvent.click(within(dialog()).getByRole('radio', { name: /Jacket/ }));
  await start();
  expect(screen.queryByRole('dialog', { name: '원형으로 시작' })).not.toBeInTheDocument();
  expect(banner.getByText('Jacket')).toBeInTheDocument();
  expect(banner.getByText('사이즈 M')).toBeInTheDocument();
  expect(desktop.loadVersionHistory).toHaveBeenCalledWith('t-jacket', { size: 'M', units: 'mm' });
});

test('the size starts at the base size of the chosen template and can be changed', async () => {
  const { desktop } = await openTemplates();
  const size = within(dialog()).getByRole('combobox', { name: '사이즈' });
  expect(size).toHaveValue('M');
  fireEvent.change(size, { target: { value: 'L' } });
  await start();
  expect(desktop.loadVersionHistory).toHaveBeenCalledWith('t-tee', { size: 'L', units: 'mm' });
});

test('choosing another template forgets the size of the previous one', async () => {
  await openTemplates();
  const size = within(dialog()).getByRole('combobox', { name: '사이즈' });
  fireEvent.change(size, { target: { value: 'L' } });
  fireEvent.click(within(dialog()).getByRole('radio', { name: /Jacket/ }));
  expect(size).toHaveValue('M');
});

test('a template whose units are in doubt is listed and asks for them before it opens', async () => {
  const doubtful = garment(true, 'METRIC').replace('Style Name: Demo', 'Style Name: Tiny');
  const { banner, desktop } = await openTemplates({ listTemplates: async () => ok([{ documentId: 't-tiny', fileName: 'tiny.dxf', text: doubtful }]) });
  expect(within(dialog()).getByRole('radio', { name: /Tiny.*단위 확인 필요/ })).toBeChecked();
  fireEvent.change(within(dialog()).getByRole('combobox', { name: '사이즈' }), { target: { value: 'L' } });
  await start();
  const units = screen.getByRole('combobox', { name: '길이 단위' });
  expect(screen.getByRole('button', { name: '열기' })).toBeDisabled();
  fireEvent.change(units, { target: { value: 'cm' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '열기' })); });
  expect(banner.getByText('Tiny')).toBeInTheDocument();
  expect(desktop.loadVersionHistory).toHaveBeenCalledWith('t-tiny', { size: 'L', units: 'cm' });
});

test('cancelling keeps the drawing as it was', async () => {
  const { banner } = await openTemplates();
  fireEvent.click(within(dialog()).getByRole('button', { name: '취소' }));
  expect(screen.queryByRole('dialog', { name: '원형으로 시작' })).not.toBeInTheDocument();
  expect(banner.getByText('열린 파일 없음')).toBeInTheDocument();
});

test('without templates it explains how to add one and opens the folder', async () => {
  const { desktop } = await openTemplates({ listTemplates: async () => ok([]) });
  expect(within(dialog()).getByText(/원형 폴더에 DXF 파일을 넣으면/)).toBeInTheDocument();
  expect(within(dialog()).getByRole('button', { name: '시작하기' })).toBeDisabled();
  await act(async () => { fireEvent.click(within(dialog()).getByRole('button', { name: '원형 폴더 열기' })); });
  expect(desktop.openTemplateFolder).toHaveBeenCalledTimes(1);
});

test('a file that cannot be started right away is counted, not hidden silently', async () => {
  await openTemplates({ listTemplates: async () => ok([...FILES, { documentId: 'x', fileName: 'broken.dxf', text: 'no' }]) });
  expect(within(dialog()).getAllByRole('radio')).toHaveLength(2);
  expect(within(dialog()).getByText(/broken\.dxf/)).toBeInTheDocument();
});

test.each<[string, DesktopApi['listTemplates']]>([
  ['reported', async () => err({ code: 'unreadable', message: '원형을 불러오지 못했습니다.' })],
  ['unexpected', async () => { throw new Error('ipc'); }],
])('a %s failure to read the templates is shown', async (_name, listTemplates) => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await openTemplates({ listTemplates });
  expect(screen.getByText(/원형을 불러오지 못했습니다/)).toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: '원형으로 시작' })).not.toBeInTheDocument();
  log.mockRestore();
});
