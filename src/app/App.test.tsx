/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';

import { patternEngine } from '../core';
import { garment } from '../core/sample';
import type { DesktopApi, MenuCommand } from '../shared/desktop';
import { err, ok } from '../shared/result';
import { App } from './App';

const actualOpen = patternEngine.open;

function createDesktop() {
  let onMenu: (command: MenuCommand) => void = () => undefined;
  const desktop = {
    openDxf: jest.fn(async () => ok({ documentId: 'doc-1', fileName: 'demo.dxf', text: garment() })),
    suggestExportName: jest.fn(async () => 'demo_v2.dxf'),
    saveDxf: jest.fn(async () => ok({ fileName: 'demo_v2.dxf', originalFileName: 'demo.dxf' })),
    pickAttachments: jest.fn(async () => ok([])),
    removeAttachment: jest.fn(async () => undefined),
    analyze: jest.fn(),
    propose: jest.fn(),
    cancelAi: jest.fn(async () => undefined),
    hasApiKey: jest.fn(async () => false),
    setApiKey: jest.fn(async () => ok(undefined)),
    clearApiKey: jest.fn(async () => ok(undefined)),
    listConversations: jest.fn(async () => []),
    loadConversation: jest.fn(async () => null),
    saveConversation: jest.fn(async () => undefined),
    onMenuCommand: jest.fn((listener: (command: MenuCommand) => void) => {
      onMenu = listener;
      return () => undefined;
    }),
  } as unknown as jest.Mocked<DesktopApi>;
  return { desktop, triggerMenu: (command: MenuCommand) => act(async () => { onMenu(command); }) };
}

test('starts on an empty grid without a floating open button and opens DXF via the File menu', async () => {
  const { desktop, triggerMenu } = createDesktop();
  const { container } = render(<App desktop={desktop} />);

  expect(screen.queryByRole('heading', { name: '패턴을 열어 주세요' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'DXF 열기' })).not.toBeInTheDocument();
  expect(screen.getByRole('img', { name: '패턴 도면' })).toBeInTheDocument();
  expect(container.querySelector('[data-part="grid"]')).toBeInTheDocument();
  expect(screen.getByRole('toolbar', { name: '도면 도구' })).toBeInTheDocument();
  expect(screen.getByRole('complementary', { name: '도우미' })).toBeInTheDocument();
  expect(screen.getByText('열린 파일 없음')).toBeInTheDocument();

  await triggerMenu('open');
  expect(await screen.findByText('Demo')).toBeInTheDocument();
});

test('a file that asks for its units and then for a size opens with both choices', async () => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  const { desktop, triggerMenu } = createDesktop();
  const text = garment();
  const open = jest.spyOn(patternEngine, 'open').mockImplementation((_source, options) => {
    if (!options?.units) return err({ code: 'unknown-units', message: '단위를 알려 주세요.' });
    if (!options.size) return err({ code: 'size-required', message: '사이즈를 골라 주세요.', sizes: ['S', 'M'] });
    return actualOpen(text);
  });
  render(<App desktop={desktop} />);
  await triggerMenu('open');
  fireEvent.change(screen.getByRole('combobox', { name: '길이 단위' }), { target: { value: 'inch' } });
  fireEvent.click(screen.getByRole('button', { name: '열기' }));
  expect(screen.getByRole('combobox', { name: '사이즈' })).toHaveValue('S');
  fireEvent.click(screen.getByRole('button', { name: '열기' }));
  expect(open).toHaveBeenLastCalledWith(text, { units: 'inch', size: 'S' });
  expect(await screen.findByText('Demo')).toBeInTheDocument();
  open.mockRestore();
});
