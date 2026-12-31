/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { ApiKeyDialogProps, ExportDialogProps, PieceDialogProps } from '../shared/ui';
import { Dialog } from './Dialog';
import { ApiKeyDialog, ExportDialog, ExportDoneDialog, PieceDialog } from './index';

function exportDialog(overrides: Partial<ExportDialogProps> = {}) {
  const props: ExportDialogProps = {
    fileName: 'SAMPLE_v2.dxf', format: 'ASTM', pieceCount: 3, size: 'M', otherSizeCount: 4, warnings: [],
    isSaving: false, error: null, onCancel: jest.fn(), onExport: jest.fn(), ...overrides,
  };
  return { props, ...render(<ExportDialog {...props} />) };
}

test('the export window lists what will be saved and what to check', () => {
  exportDialog({ warnings: ['노치 위치가 바뀌었습니다.'] });
  const dialog = screen.getByRole('dialog', { name: '새 버전을 DXF로 내보내기' });
  expect(dialog).toHaveAttribute('aria-modal', 'true');
  expect(dialog).toHaveTextContent('파일 이름SAMPLE_v2.dxf');
  expect(dialog).toHaveTextContent('형식ASTM');
  expect(dialog).toHaveTextContent('패턴 조각3개 전체');
  expect(dialog).toHaveTextContent('사이즈M');
  expect(dialog).toHaveTextContent('사이즈 M만 바뀌었습니다. 나머지 4개 사이즈의 그레이딩과 바뀐 선의 시접, 노치를 확인해 주세요.');
  expect(dialog).toHaveTextContent('노치 위치가 바뀌었습니다.');
});

test('the format row shows what the app read from the file', () => {
  exportDialog({ format: 'AAMA' });
  expect(screen.getByRole('dialog')).toHaveTextContent('형식AAMA');
  expect(screen.getByRole('dialog')).not.toHaveTextContent('ASTM');
});

test('a file with one size does not mention other sizes', () => {
  exportDialog({ otherSizeCount: 0 });
  expect(screen.getByRole('dialog')).toHaveTextContent('바뀐 선의 시접, 노치를 확인해 주세요.');
  expect(screen.getByRole('dialog')).not.toHaveTextContent('나머지');
});

test('export and cancel report to the app, and Escape cancels', async () => {
  const { props } = exportDialog();
  await userEvent.click(screen.getByRole('button', { name: '내보내기' }));
  await userEvent.click(screen.getByRole('button', { name: '취소' }));
  await userEvent.keyboard('{Escape}');
  expect(props.onExport).toHaveBeenCalledTimes(1);
  expect(props.onCancel).toHaveBeenCalledTimes(2);
});

test('nothing can be pressed or dismissed while saving', async () => {
  const { props } = exportDialog({ isSaving: true });
  expect(screen.getByRole('button', { name: '내보내는 중' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '취소' })).toBeDisabled();
  await userEvent.keyboard('{Escape}');
  expect(props.onCancel).not.toHaveBeenCalled();
});

test('a failed export is announced', () => {
  exportDialog({ error: '저장한 파일의 치수가 달라 취소했습니다.' });
  expect(screen.getByRole('alert')).toHaveTextContent('저장한 파일의 치수가 달라 취소했습니다.');
});

test('focus starts inside the window, stays there and returns when it closes', async () => {
  const opener = document.body.appendChild(document.createElement('button'));
  opener.focus();
  const { unmount } = exportDialog();
  const cancel = screen.getByRole('button', { name: '취소' });
  const confirm = screen.getByRole('button', { name: '내보내기' });
  expect(confirm).toHaveFocus();
  await userEvent.tab();
  expect(cancel).toHaveFocus();
  await userEvent.tab({ shift: true });
  expect(confirm).toHaveFocus();
  unmount();
  expect(opener).toHaveFocus();
  opener.remove();
});

test('the done window names the new file and the kept original', async () => {
  const onClose = jest.fn();
  render(<ExportDoneDialog fileName="SAMPLE_v2.dxf" originalFileName="SAMPLE.dxf" onClose={onClose} />);
  const dialog = screen.getByRole('dialog', { name: 'DXF로 내보냈습니다' });
  expect(dialog).toHaveTextContent('새 파일SAMPLE_v2.dxf');
  expect(dialog).toHaveTextContent('원본SAMPLE.dxf 그대로 보관');
  expect(dialog).toHaveTextContent('새 파일을 열어 단위, 곡선, 노치가 그대로인지 확인해 주세요.');
  expect(screen.getByRole('button', { name: '완료' })).toHaveFocus();
  await userEvent.keyboard('{Enter}{Escape}');
  expect(onClose).toHaveBeenCalledTimes(2);
});

function pieceDialog(overrides: Partial<PieceDialogProps> = {}) {
  const props: PieceDialogProps = {
    pieces: [
      { id: 'a', name: 'P1', role: 'front' },
      { id: 'b', name: 'P2', role: 'back' },
      { id: 'c', name: 'P3', role: null },
    ],
    edges: [], message: '조각을 확인하지 못했습니다.', onCancel: jest.fn(), onConfirm: jest.fn(), ...overrides,
  };
  return { props, ...render(<PieceDialog {...props} />) };
}

test('pieces can only be confirmed once front, back and collar are each assigned', async () => {
  const { props } = pieceDialog();
  expect(screen.getByRole('dialog', { name: '조각 지정' })).toHaveTextContent('조각을 확인하지 못했습니다.');
  expect(screen.getByRole('combobox', { name: 'P1' })).toHaveValue('front');
  expect(screen.getByRole('button', { name: '확인' })).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('카라');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'P3' }), '카라');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '확인' }));
  expect(props.onConfirm).toHaveBeenCalledWith({ pieceRoles: { a: 'front', b: 'back', c: 'collar' }, edgeRoles: {} });
});

test('missing front, back or collar disables confirm and names what is missing even when every piece has a role', async () => {
  pieceDialog({
    pieces: [
      { id: 'a', name: 'P1', role: 'front' },
      { id: 'b', name: 'P2', role: 'back' },
      { id: 'c', name: 'P3', role: null },
    ],
  });
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'P3' }), '기타');
  expect(screen.getByRole('button', { name: '확인' })).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('카라');
});

test('duplicate core roles already present in props disable confirm and show an alert', () => {
  pieceDialog({
    pieces: [
      { id: 'f1', name: 'P1', role: 'front' },
      { id: 'f2', name: 'P2', role: 'front' },
      { id: 'b', name: 'P3', role: 'back' },
      { id: 'c', name: 'P4', role: 'collar' },
    ],
  });
  expect(screen.getByRole('button', { name: '확인' })).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('하나씩');
});

test('lines are keyed by piece and edge', async () => {
  const { props } = pieceDialog({
    pieces: [
      { id: 'a', name: 'P1', role: 'front' },
      { id: 'b', name: 'P2', role: 'back' },
      { id: 'c', name: 'P3', role: 'collar' },
    ],
    edges: [{ ref: { pieceId: 'a', edgeId: 'e1' }, label: 'P1 선 1', role: 'other' }],
  });
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'P1 선 1' }), '앞목둘레');
  await userEvent.click(screen.getByRole('button', { name: '확인' }));
  expect(props.onConfirm).toHaveBeenCalledWith({
    pieceRoles: { a: 'front', b: 'back', c: 'collar' },
    edgeRoles: { 'a/e1': 'front-neck' },
  });
});

test('Escape cancels the piece window', async () => {
  const { props } = pieceDialog();
  await userEvent.keyboard('{Escape}');
  expect(props.onCancel).toHaveBeenCalledTimes(1);
});

test('remaining pieces default to other once front, back and collar are each assigned', async () => {
  const { props } = pieceDialog({
    pieces: [
      { id: 'f', name: 'Body_Front', role: null },
      { id: 'b', name: 'Body_Back', role: null },
      { id: 'c', name: 'Collar', role: 'collar' },
      { id: 's', name: 'Sleeves', role: null },
      { id: 'p', name: 'Pocket', role: null },
    ],
  });
  expect(screen.getByRole('button', { name: '확인' })).toBeDisabled();
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Body_Front' }), '앞판');
  expect(screen.getByRole('button', { name: '확인' })).toBeDisabled();
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Body_Back' }), '뒤판');
  expect(screen.getByRole('combobox', { name: 'Sleeves' })).toHaveValue('other');
  expect(screen.getByRole('combobox', { name: 'Pocket' })).toHaveValue('other');
  expect(screen.getByRole('button', { name: '확인' })).toBeEnabled();
  await userEvent.click(screen.getByRole('button', { name: '확인' }));
  expect(props.onConfirm).toHaveBeenCalledWith({
    pieceRoles: { f: 'front', b: 'back', c: 'collar', s: 'other', p: 'other' },
    edgeRoles: {},
  });
});

test('duplicate front, back or collar assignments disable confirm and show a warning', async () => {
  pieceDialog({
    pieces: [
      { id: 'f1', name: 'Body_Front', role: 'front' },
      { id: 'f2', name: 'Other_Front', role: null },
      { id: 'b', name: 'Body_Back', role: 'back' },
      { id: 'c', name: 'Collar', role: 'collar' },
    ],
  });
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Other_Front' }), '앞판');
  expect(screen.getByRole('button', { name: '확인' })).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('하나씩');
});

const keyProps: ApiKeyDialogProps = {
  hasKey: false, isSaving: false, error: null, onSave: jest.fn(), onClear: jest.fn(), onClose: jest.fn(),
};
const keyInput = () => screen.getByLabelText('API 키');

test('the key is typed hidden and saved without surrounding spaces', async () => {
  const onSave = jest.fn();
  render(<ApiKeyDialog {...keyProps} onSave={onSave} />);
  expect(keyInput()).toHaveAttribute('type', 'password');
  expect(keyInput()).toHaveFocus();
  expect(screen.getByRole('button', { name: '저장' })).toBeDisabled();
  await userEvent.type(keyInput(), '  test-key {Enter}');
  expect(onSave).toHaveBeenCalledWith('test-key');
});

test('without a key the window says Gemini is used with automatic GPT fallback', () => {
  const { rerender } = render(<ApiKeyDialog {...keyProps} />);
  const notice = 'API 키가 없으면 이 Mac에 로그인된 Antigravity CLI(Gemini Helium)를 사용합니다.';
  expect(screen.getByRole('dialog')).toHaveTextContent(notice);
  expect(screen.getByRole('dialog')).toHaveTextContent(/Codex CLI\(GPT Sol 6\.2\)로 자동 전환/);
  rerender(<ApiKeyDialog {...keyProps} hasKey />);
  expect(screen.getByRole('dialog')).not.toHaveTextContent('CLI');
  expect(screen.getByRole('dialog')).not.toHaveTextContent('Gemini');
});

test('a blank whitespace API key cannot be saved', async () => {
  const onSave = jest.fn();
  render(<ApiKeyDialog {...keyProps} onSave={onSave} />);
  await userEvent.type(keyInput(), '   {Enter}');
  expect(screen.getByRole('button', { name: '저장' })).toBeDisabled();
  expect(onSave).not.toHaveBeenCalled();
});

test('a stored key is never shown again and can be removed', async () => {
  const onClear = jest.fn();
  render(<ApiKeyDialog {...keyProps} hasKey onClear={onClear} />);
  expect(keyInput()).toHaveValue('');
  expect(screen.getByRole('dialog', { name: 'API 키 설정' })).toHaveTextContent('저장된 키가 있습니다.');
  await userEvent.click(screen.getByRole('button', { name: '키 삭제' }));
  expect(onClear).toHaveBeenCalledTimes(1);
});

test('the typed key is dropped after a successful save and kept after a failed one', async () => {
  const { rerender } = render(<ApiKeyDialog {...keyProps} />);
  await userEvent.type(keyInput(), 'test-key');
  rerender(<ApiKeyDialog {...keyProps} isSaving />);
  rerender(<ApiKeyDialog {...keyProps} error="키를 확인해 주세요." />);
  expect(screen.getByRole('alert')).toHaveTextContent('키를 확인해 주세요.');
  expect(keyInput()).toHaveValue('test-key');
  rerender(<ApiKeyDialog {...keyProps} isSaving />);
  rerender(<ApiKeyDialog {...keyProps} hasKey />);
  expect(keyInput()).toHaveValue('');
});

const swappable: Partial<PieceDialogProps> = {
  pieces: [
    { id: 'a', name: 'P1', role: 'front' },
    { id: 'b', name: 'P2', role: 'back' },
    { id: 'c', name: 'P3', role: 'collar' },
  ],
  edges: [
    { ref: { pieceId: 'a', edgeId: 'e1' }, label: 'P1 선 1', role: 'front-neck' },
    { ref: { pieceId: 'b', edgeId: 'e1' }, label: 'P2 선 1', role: 'other' },
  ],
};
const choose = (name: string, option: string) => userEvent.selectOptions(screen.getByRole('combobox', { name }), option);
const confirmPieces = () => userEvent.click(screen.getByRole('button', { name: '확인' }));

test('swapping piece roles sends no line roles, so the lines can be read again', async () => {
  const { props } = pieceDialog(swappable);
  await choose('P1', '뒤판');
  await choose('P2', '앞판');
  await confirmPieces();
  expect(props.onConfirm).toHaveBeenCalledWith({ pieceRoles: { a: 'back', b: 'front', c: 'collar' }, edgeRoles: {} });
});

test('a line put back to what it was is not sent', async () => {
  const { props } = pieceDialog(swappable);
  await choose('P1 선 1', '앞암홀');
  await choose('P1 선 1', '앞목둘레');
  await choose('P2 선 1', '뒤어깨선');
  await confirmPieces();
  expect(props.onConfirm).toHaveBeenCalledWith({ pieceRoles: { a: 'front', b: 'back', c: 'collar' }, edgeRoles: { 'b/e1': 'back-shoulder' } });
});

test('the lines of a piece with a new role are locked and their earlier choices are dropped', async () => {
  const { props } = pieceDialog(swappable);
  const hint = '역할을 바꾼 조각의 선은 확인을 누르면 다시 읽습니다.';
  await choose('P1 선 1', '앞암홀');
  expect(screen.queryByText(hint)).not.toBeInTheDocument();
  await choose('P1', '뒤판');
  expect(screen.getByRole('combobox', { name: 'P1 선 1' })).toBeDisabled();
  expect(screen.getByRole('combobox', { name: 'P1 선 1' })).toHaveValue('front-neck');
  expect(screen.getByRole('combobox', { name: 'P2 선 1' })).toBeEnabled();
  expect(screen.getByText(hint)).toBeInTheDocument();
  await choose('P1', '앞판');
  await confirmPieces();
  expect(props.onConfirm).toHaveBeenCalledWith({ pieceRoles: { a: 'front', b: 'back', c: 'collar' }, edgeRoles: {} });
});

test('the key window cannot be changed or closed while the key is being saved', async () => {
  const onClose = jest.fn();
  render(<ApiKeyDialog {...keyProps} isSaving onClose={onClose} />);
  expect(screen.getByRole('button', { name: '닫기' })).toBeDisabled();
  expect(keyInput()).toHaveAttribute('readonly');
  await userEvent.keyboard('{Escape}');
  expect(onClose).not.toHaveBeenCalled();
});

test('Escape that only ends a Hangul syllable leaves the window open', () => {
  const onClose = jest.fn();
  render(<ApiKeyDialog {...keyProps} onClose={onClose} />);
  fireEvent.keyDown(keyInput(), { key: 'Escape', isComposing: true });
  fireEvent.keyDown(keyInput(), { key: 'Escape', keyCode: 229 });
  expect(onClose).not.toHaveBeenCalled();
});

test('Escape that closes a window is marked as handled for the rest of the app', () => {
  const onClose = jest.fn();
  render(<ApiKeyDialog {...keyProps} onClose={onClose} />);
  expect(fireEvent.keyDown(keyInput(), { key: 'Escape' })).toBe(false);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('Dialog handles Tab without focusable children and reclaims focus when the active button disables', async () => {
  const { unmount } = render(
    <Dialog labelledBy="empty-title" onClose={jest.fn()}>
      <h2 id="empty-title">안내</h2>
    </Dialog>,
  );
  const emptyDialog = screen.getByRole('dialog', { name: '안내' });
  expect(emptyDialog).toHaveFocus();
  await userEvent.tab();
  await userEvent.tab({ shift: true });
  expect(emptyDialog).toHaveFocus();
  unmount();

  function DisablingDialog() {
    const [disabled, setDisabled] = useState(false);
    return (
      <Dialog labelledBy="disable-title" onClose={jest.fn()}>
        <h2 id="disable-title">잠금</h2>
        <button type="button" disabled={disabled} onClick={() => setDisabled(true)}>실행</button>
      </Dialog>
    );
  }
  render(<DisablingDialog />);
  const dialog = screen.getByRole('dialog', { name: '잠금' });
  await userEvent.click(screen.getByRole('button', { name: '실행' }));
  expect(dialog).toHaveFocus();
});

test('PieceDialog renders a drawing for each piece via renderPieceDrawing, keeps confirm outside the scroll area, and identifies piece ownership in edges', () => {
  const renderPieceDrawing = jest.fn((pieceId: string) => <svg data-testid={`piece-svg-${pieceId}`} />);
  pieceDialog({
    pieces: [
      { id: 'a', name: 'Body_Front', role: 'front' },
      { id: 'b', name: 'Body_Back', role: 'back' },
      { id: 'c', name: 'Collar_Stand', role: 'collar' },
    ],
    edges: [
      { ref: { pieceId: 'a', edgeId: 'e1' }, label: '1번 선 (위쪽, 가로 곡선)', role: 'other' },
      { ref: { pieceId: 'b', edgeId: 'e2' }, label: '2번 선 (오른쪽, 세로 곡선)', role: 'other' },
    ],
    renderPieceDrawing,
  });

  expect(renderPieceDrawing).toHaveBeenCalledWith('a');
  expect(renderPieceDrawing).toHaveBeenCalledWith('b');
  expect(renderPieceDrawing).toHaveBeenCalledWith('c');
  expect(screen.getAllByTestId('piece-svg-a').length).toBeGreaterThanOrEqual(1);
  expect(screen.getAllByTestId('piece-svg-b').length).toBeGreaterThanOrEqual(1);
  expect(screen.getAllByTestId('piece-svg-c').length).toBeGreaterThanOrEqual(1);

  // Scrollable list container holds the pieces/edges while the confirm button stays outside it
  const scrollArea = screen.getByTestId('piece-dialog-scroll');
  const confirmButton = screen.getByRole('button', { name: '확인' });
  expect(scrollArea).toContainElement(screen.getByRole('combobox', { name: 'Body_Front' }));
  expect(scrollArea).not.toContainElement(confirmButton);

  // Edge list identifies which piece each edge belongs to
  const edgeSection = screen.getByRole('group', { name: '선' });
  expect(edgeSection).toHaveTextContent('Body_Front');
  expect(edgeSection).toHaveTextContent('Body_Back');
});
