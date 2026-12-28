/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { garment } from '../core/sample';
import type { DesktopApi } from '../shared/desktop';
import { ok } from '../shared/result';
import { App } from './App';

function createDesktop(): jest.Mocked<DesktopApi> {
  return {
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
    onMenuCommand: jest.fn(() => () => undefined),
  } as unknown as jest.Mocked<DesktopApi>;
}

test('starts directly on an empty grid workspace with toolbar, panel and a non-blocking open button', async () => {
  const desktop = createDesktop();
  const { container } = render(<App desktop={desktop} />);

  expect(screen.queryByRole('heading', { name: '패턴을 열어 주세요' })).not.toBeInTheDocument();
  expect(screen.getByRole('img', { name: '패턴 도면' })).toBeInTheDocument();
  expect(container.querySelector('[data-part="grid"]')).toBeInTheDocument();
  expect(screen.getByRole('toolbar', { name: '도면 도구' })).toBeInTheDocument();
  expect(screen.getByRole('complementary', { name: '도우미' })).toBeInTheDocument();
  expect(screen.getByText('열린 파일 없음')).toBeInTheDocument();

  const openButton = screen.getByRole('button', { name: 'DXF 열기' });
  await userEvent.click(openButton);
  expect(await screen.findByText('Demo')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'DXF 열기' })).not.toBeInTheDocument();
});
