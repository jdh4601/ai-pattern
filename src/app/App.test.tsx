/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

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
    attachDropped: jest.fn(async () => ok([])),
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
    listTemplates: jest.fn(async () => ok([])),
    openTemplateFolder: jest.fn(async () => ok(undefined)),
    loadVersionHistory: jest.fn(async () => []),
    appendVersion: jest.fn(async () => undefined),
    onAiDraft: jest.fn(() => () => undefined),
    onMenuCommand: jest.fn((listener: (command: MenuCommand) => void) => {
      onMenu = listener;
      return () => undefined;
    }),
  } as unknown as jest.Mocked<DesktopApi>;
  return { desktop, triggerMenu: (command: MenuCommand) => act(async () => { onMenu(command); }) };
}

test('starts with a centered start screen over the grid, opens DXF or templates, and hides once a file opens', async () => {
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  const { desktop, triggerMenu } = createDesktop();
  const { container } = render(<App desktop={desktop} />);

  const startRegion = screen.getByRole('region', { name: '시작 화면' });
  expect(startRegion).not.toHaveTextContent('해결안을 골라 저장');
  const openBtn = within(startRegion).getByRole('button', { name: /DXF 열기/ });
  expect(openBtn).toHaveTextContent('⌘O');
  const templateBtn = within(startRegion).getByRole('button', { name: /원형으로 시작/ });
  expect(templateBtn.querySelector('svg')).toBeInTheDocument();

  expect(screen.getByRole('img', { name: '패턴 도면' })).toBeInTheDocument();
  expect(container.querySelector('[data-part="grid"]')).toBeInTheDocument();
  expect(screen.getByRole('toolbar', { name: '도면 도구' })).toBeInTheDocument();
  expect(screen.getByRole('complementary', { name: '도우미' })).toBeInTheDocument();
  expect(screen.getByText('열린 파일 없음')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: '수정 이력' })).not.toBeInTheDocument();
  await triggerMenu('toggle-version-history');
  expect(screen.getByRole('region', { name: '수정 이력' })).toBeInTheDocument();
  await triggerMenu('toggle-version-history');
  expect(screen.queryByRole('region', { name: '수정 이력' })).not.toBeInTheDocument();

  fireEvent.click(templateBtn);
  await act(async () => undefined);
  expect(desktop.listTemplates).toHaveBeenCalledTimes(1);
  // Close empty templates dialog if opened
  const cancelTemplates = screen.queryByRole('button', { name: '취소' });
  if (cancelTemplates) fireEvent.click(cancelTemplates);

  fireEvent.click(openBtn);
  expect(await screen.findByText('Demo')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: '시작 화면' })).not.toBeInTheDocument();
});

test('shows a read-only note on the start screen when viewing a saved conversation without an open file', async () => {
  const { desktop } = createDesktop();
  desktop.listConversations.mockResolvedValueOnce([
    { id: 'c-old', title: '이전 카라 진단', updatedAt: '2026-12-30T03:00:00.000Z' },
  ]);
  desktop.loadConversation.mockResolvedValueOnce({
    id: 'c-old',
    title: '이전 카라 진단',
    updatedAt: '2026-12-30T03:00:00.000Z',
    state: {
      version: 3,
      fileName: 'old.dxf',
      edges: [],
      question: { text: '카라가 울어요', selectionLabels: [], attachments: [] },
      analysis: {
        conversationTitle: '이전 카라 진단',
        heading: '진단',
        intro: '저장된 답변입니다.',
        symptoms: [],
        evidence: [],
      },
      turns: [],
      summary: '',
      proposals: [],
      solutionEvidence: [],
      chosen: null,
      cards: [],
      applied: null,
      log: [],
    },
  });

  render(<App desktop={desktop} />);
  await act(async () => undefined);
  fireEvent.click(screen.getByRole('button', { name: '대화 기록' }));
  fireEvent.click(await screen.findByRole('button', { name: /이전 카라 진단/ }));

  expect(await screen.findByText('저장된 답변입니다.')).toBeInTheDocument();
  const startRegion = screen.getByRole('region', { name: '시작 화면' });
  expect(startRegion).toHaveTextContent('읽기 전용');
  expect(within(startRegion).getByRole('button', { name: /DXF 열기/ })).toBeInTheDocument();
});

test('the history is opened and closed from the toolbar, which gets the focus back when the panel closes itself', () => {
  render(<App desktop={createDesktop().desktop} />);
  const button = within(screen.getByRole('banner', { name: '도구 막대' })).getByRole('button', { name: '수정 이력' });
  expect(button).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(screen.getByRole('button', { name: '수정 이력 접기' }));
  expect(screen.queryByRole('region', { name: '수정 이력' })).not.toBeInTheDocument();
  expect(button).toHaveFocus();
  expect(button).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(button);
  expect(screen.getByRole('region', { name: '수정 이력' })).toBeInTheDocument();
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

test('renders settings, pieces/edges, export (ASTM header vs style name), and exported dialogs', async () => {
  const { desktop, triggerMenu } = createDesktop();
  const astmText = garment().replace('Style Name: Demo', 'Style Name: ASTM_Style\r\n0\r\nTEXT\r\n1\r\nASTM/D6673');
  desktop.openDxf.mockResolvedValueOnce(ok({ documentId: 'd-astm', fileName: 'astm.dxf', text: astmText }));
  desktop.analyze.mockResolvedValueOnce(ok({
    conversationTitle: '진단',
    heading: '목둘레 진단',
    intro: '목둘레 확인',
    symptoms: [{ id: 's1', title: '목둘레 당김', summary: '당김', checkPoint: '확인', canModify: true }],
    evidence: [],
  }));
  desktop.propose.mockResolvedValueOnce(ok({
    summary: '요약',
    evidence: [],
    proposals: [{
      adjustment: { kind: 'match-collar' },
      title: '카라 맞춤',
      guide: '카라만 조정',
      description: ['카라 길이를 맞춥니다.'],
      appliedSummary: '적용했습니다.',
      reason: '',
    }],
  }));

  render(<App desktop={desktop} />);

  // Settings dialog save + close
  await triggerMenu('settings');
  const keyInput = await screen.findByLabelText('API 키');
  fireEvent.change(keyInput, { target: { value: 'sk-ant-api03-12345678901234567890' } });
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  await act(async () => undefined);
  expect(desktop.setApiKey).toHaveBeenCalledWith('sk-ant-api03-12345678901234567890');

  // Open ASTM/D6673 file, ask, choose symptom, apply, export -> ExportDialog (format ASTM) -> ExportDoneDialog
  await triggerMenu('open');
  expect(await screen.findByText('ASTM_Style')).toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox', { name: '질문' }), { target: { value: '카라가 울어요' } });
  fireEvent.click(screen.getByRole('button', { name: '보내기' }));
  fireEvent.click(await screen.findByRole('button', { name: /목둘레 당김/ }));
  fireEvent.click(within(await screen.findByRole('group', { name: '선택한 해결안' })).getByRole('button', { name: '적용' }));
  await triggerMenu('export');
  const exportDlg = await screen.findByRole('dialog', { name: '새 버전을 DXF로 내보내기' });
  expect(exportDlg).toHaveTextContent('형식ASTM');
  fireEvent.click(screen.getByRole('button', { name: '내보내기' }));
  expect(await screen.findByRole('dialog', { name: 'DXF로 내보냈습니다' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '완료' }));

  // Open file with missing folds (edges-unidentified) -> PieceDialog renders piece drawings and edge selectors
  desktop.openDxf.mockResolvedValueOnce(ok({ documentId: 'd-nofold', fileName: 'nofold.dxf', text: garment(false) }));
  await triggerMenu('open');
  const pieceDlg = await screen.findByRole('dialog', { name: '조각 지정' });
  expect(pieceDlg).toHaveTextContent('1번 선');
  expect(pieceDlg.querySelectorAll('svg').length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole('button', { name: '지정하지 않고 질문하기' }));
});

test('treats a file named ASTM without an ASTM/D header as plain DXF format in ExportDialog', async () => {
  const { desktop, triggerMenu } = createDesktop();
  const nonAstm = garment().replace('Style Name: Demo', 'Style Name: ASTM_SHIRT');
  desktop.openDxf.mockResolvedValueOnce(ok({ documentId: 'd-plain', fileName: 'plain.dxf', text: nonAstm }));
  desktop.analyze.mockResolvedValueOnce(ok({
    conversationTitle: '진단', heading: '진단', intro: '요약',
    symptoms: [{ id: 's1', title: '당김', summary: '당김', checkPoint: '확인', canModify: true }], evidence: [],
  }));
  desktop.propose.mockResolvedValueOnce(ok({
    summary: '요약', evidence: [],
    proposals: [{
      adjustment: { kind: 'match-collar' }, title: '맞춤', guide: '안내',
      description: ['설명'], appliedSummary: '완료', reason: '',
    }],
  }));
  render(<App desktop={desktop} />);
  await triggerMenu('open');
  fireEvent.change(screen.getByRole('textbox', { name: '질문' }), { target: { value: '질문' } });
  fireEvent.click(screen.getByRole('button', { name: '보내기' }));
  fireEvent.click(await screen.findByRole('button', { name: /당김/ }));
  fireEvent.click(within(await screen.findByRole('group', { name: '선택한 해결안' })).getByRole('button', { name: '적용' }));
  await triggerMenu('export');
  expect(await screen.findByRole('dialog', { name: '새 버전을 DXF로 내보내기' })).toHaveTextContent('원본과 같은 DXF');
});

test('compare selects a proposal without applying and can reopen after undo', async () => {
  const { desktop, triggerMenu } = createDesktop();
  desktop.analyze.mockResolvedValueOnce(ok({
    conversationTitle: '비교 진단', heading: '진단', intro: '요약',
    symptoms: [{ id: 's1', title: '당김', summary: '당김', checkPoint: '확인', canModify: true }], evidence: [],
  }));
  desktop.propose.mockResolvedValueOnce(ok({ summary: '요약', evidence: [], proposals: [2, 3, 4].map(mm => ({
    adjustment: { kind: 'raise-front-neck' as const, mm }, title: `앞목 ${mm}mm 올리기`, guide: '안내',
    description: ['설명'], appliedSummary: '완료', reason: '',
  })) }));
  render(<App desktop={desktop} />);
  await triggerMenu('open');
  fireEvent.change(screen.getByRole('textbox', { name: '질문' }), { target: { value: '질문' } });
  fireEvent.click(screen.getByRole('button', { name: '보내기' }));
  fireEvent.click(await screen.findByRole('button', { name: /당김/ }));
  const compare = await screen.findByRole('button', { name: '모두 비교' });
  fireEvent.click(compare);
  const dialog = screen.getByRole('dialog', { name: '해결안 비교' });
  expect(within(dialog).getAllByRole('button', { name: /^해결안 \d+/ })).toHaveLength(3);
  fireEvent.click(within(dialog).getByRole('button', { name: '해결안 3 앞목 4mm 올리기' }));
  expect(dialog).not.toBeInTheDocument();
  expect(within(screen.getByRole('region', { name: '해결안 결정' })).getByRole('button', { name: '적용' })).toHaveFocus();
  const panel = screen.getByRole('complementary', { name: '도우미' });
  expect(within(panel).getByText('3 / 3')).toBeInTheDocument();
  expect(within(screen.getByRole('region', { name: '해결안 탐색' })).getByText('3 / 3')).toBeInTheDocument();
  expect(desktop.appendVersion).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '모두 비교' }));
  // Decision box and bottom review bar are hidden while compare view is open
  expect(screen.queryByRole('region', { name: '해결안 결정' })).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: '해결안 탐색' })).not.toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('button', { name: '해결안 3 앞목 4mm 올리기' }), { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: '해결안 비교' })).not.toBeInTheDocument();
  expect(within(panel).getByText('3 / 3')).toBeInTheDocument();
  // Collapsing the panel keeps the decision box and bottom review bar visible on the drawing
  fireEvent.click(screen.getByRole('button', { name: '창 접기' }));
  expect(screen.getByRole('region', { name: '해결안 결정' })).toBeInTheDocument();
  expect(screen.getByRole('region', { name: '해결안 탐색' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '대화 열기' }));
  fireEvent.click(within(screen.getByRole('group', { name: '선택한 해결안' })).getByRole('button', { name: '적용' }));
  expect(screen.queryByRole('button', { name: '모두 비교' })).not.toBeInTheDocument();
  await triggerMenu('undo');
  expect(screen.getByRole('button', { name: '모두 비교' })).toBeInTheDocument();
  const reopenedPanel = screen.getByRole('complementary', { name: '도우미' });
  expect(within(reopenedPanel).getByText('3 / 3')).toBeInTheDocument();

  // Panel pager mouse click returns focus to [적용]; keyboard click keeps focus on panel pager
  const panelPrev = within(reopenedPanel).getByRole('button', { name: '이전 해결안' });
  panelPrev.focus();
  fireEvent.click(panelPrev, { detail: 1 });
  expect(within(screen.getByRole('region', { name: '해결안 결정' })).getByRole('button', { name: '적용' })).toHaveFocus();
  const panelNext = within(reopenedPanel).getByRole('button', { name: '다음 해결안' });
  panelNext.focus();
  fireEvent.click(panelNext, { detail: 0 });
  expect(panelNext).toHaveFocus();

  // Typing in composer and pressing Enter sends a question instead of applying the solution
  const composer = screen.getByRole('textbox', { name: '질문' });
  composer.focus();
  fireEvent.change(composer, { target: { value: '다른 질문' } });
  desktop.analyze.mockResolvedValueOnce(ok({
    conversationTitle: '후속 진단', heading: '후속', intro: '설명', symptoms: [], evidence: [],
  }));
  const versionsBefore = desktop.appendVersion.mock.calls.length;
  fireEvent.keyDown(composer, { key: 'Enter' });
  expect(desktop.appendVersion).toHaveBeenCalledTimes(versionsBefore);
  expect(desktop.analyze).toHaveBeenCalledTimes(2);
});

test('moves skipped proposals from a floating notice into a collapsed details block in the panel', async () => {
  const { desktop, triggerMenu } = createDesktop();
  desktop.analyze.mockResolvedValueOnce(ok({
    conversationTitle: '제외 테스트', heading: '진단', intro: '요약',
    symptoms: [{ id: 's1', title: '당김', summary: '당김', checkPoint: '확인', canModify: true }], evidence: [],
  }));
  desktop.propose.mockResolvedValueOnce(ok({
    summary: '요약', evidence: [],
    proposals: [
      {
        adjustment: { kind: 'match-collar' }, title: '카라 맞춤', guide: '안내',
        description: ['설명'], appliedSummary: '완료', reason: '',
      },
      {
        adjustment: { kind: 'raise-front-neck', mm: 500 }, title: '앞목 과도하게 올리기', guide: '안내',
        description: ['설명'], appliedSummary: '완료', reason: '',
      },
    ],
  }));
  render(<App desktop={desktop} />);
  await triggerMenu('open');
  fireEvent.change(screen.getByRole('textbox', { name: '질문' }), { target: { value: '질문' } });
  fireEvent.click(screen.getByRole('button', { name: '보내기' }));
  fireEvent.click(await screen.findByRole('button', { name: /당김/ }));

  const summary = await screen.findByText('제외한 해결안 1개');
  const details = summary.closest('details') as HTMLDetailsElement;
  expect(details.open).toBe(false);
  expect(details).toHaveTextContent('앞목 과도하게 올리기');
  // Floating status notice over drawing must not appear for skipped proposals
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});
