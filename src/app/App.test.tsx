/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';

import { garment } from '../core/sample';
import type { DesktopApi, MenuCommand } from '../shared/desktop';
import { ok } from '../shared/result';
import { App } from './App';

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
