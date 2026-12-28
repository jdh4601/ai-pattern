/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { ApiKeyDialogProps, ExportDialogProps, PieceDialogProps } from '../shared/ui';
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
    pieces: [{ id: 'a', name: 'P1', role: 'front' }, { id: 'b', name: 'P2', role: null }],
    edges: [], message: '조각을 확인하지 못했습니다.', onCancel: jest.fn(), onConfirm: jest.fn(), ...overrides,
  };
  return { props, ...render(<PieceDialog {...props} />) };
}

test('pieces can only be confirmed once every one has a role', async () => {
  const { props } = pieceDialog();
  expect(screen.getByRole('dialog', { name: '조각 지정' })).toHaveTextContent('조각을 확인하지 못했습니다.');
  expect(screen.getByRole('combobox', { name: 'P1' })).toHaveValue('front');
  expect(screen.getByRole('button', { name: '확인' })).toBeDisabled();
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'P2' }), '카라');
  await userEvent.click(screen.getByRole('button', { name: '확인' }));
  expect(props.onConfirm).toHaveBeenCalledWith({ pieceRoles: { a: 'front', b: 'collar' }, edgeRoles: {} });
});

test('lines are keyed by piece and edge', async () => {
  const { props } = pieceDialog({
    pieces: [{ id: 'a', name: 'P1', role: 'front' }],
    edges: [{ ref: { pieceId: 'a', edgeId: 'e1' }, label: 'P1 선 1', role: 'other' }],
  });
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'P1 선 1' }), '앞목둘레');
  await userEvent.click(screen.getByRole('button', { name: '확인' }));
  expect(props.onConfirm).toHaveBeenCalledWith({ pieceRoles: { a: 'front' }, edgeRoles: { 'a/e1': 'front-neck' } });
});

test('Escape cancels the piece window', async () => {
  const { props } = pieceDialog();
  await userEvent.keyboard('{Escape}');
  expect(props.onCancel).toHaveBeenCalledTimes(1);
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

test('without a key the window says the signed-in Claude CLI is used', () => {
  const { rerender } = render(<ApiKeyDialog {...keyProps} />);
  const notice = 'API 키가 없으면 이 Mac에 로그인된 Claude CLI(Sonnet)를 사용합니다.';
  expect(screen.getByRole('dialog')).toHaveTextContent(notice);
  rerender(<ApiKeyDialog {...keyProps} hasKey />);
  expect(screen.getByRole('dialog')).not.toHaveTextContent('CLI');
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
