import type { DesktopApi, FileError, SavedDxf } from '../../shared/desktop';
import type { PatternEngine } from '../../shared/pattern';
import { err, type Result } from '../../shared/result';
import type { Screen } from './useScreen';
import { ORIGINAL_VERSION } from '../../shared/version-history';

const SAVE_FAILED: FileError = { code: 'write-failed', message: '파일을 저장하지 못했습니다. 다시 시도해 주세요.' };

export function useExport(desktop: DesktopApi, engine: PatternEngine, screen: Screen) {
  const startExport = async () => {
    const { document, versionHistory, step } = screen.latestState();
    if (!document) { screen.showNotice('열린 패턴이 없어 내보낼 내용이 없습니다.'); return; }
    if (!versionHistory || versionHistory.currentId === ORIGINAL_VERSION) { screen.showNotice('적용한 수정이 없어 내보낼 내용이 없습니다.'); return; }
    if (step.name === 'solutions') {
      screen.showNotice('보고 있는 해결안은 아직 적용되지 않았습니다. 적용하거나 이전 단계로 돌아간 뒤 내보내 주세요.');
      return;
    }
    const { id: documentId, session } = document;
    const shown = screen.latestDialog();
    try {
      const fileName = await desktop.suggestExportName(documentId);
      if (screen.latestState().document?.session !== session || screen.latestDialog() !== shown) return;
      screen.showDialog({ name: 'export', documentId, session, fileName, isSaving: false, error: null });
    } catch (error) {
      screen.reportFailure('내보낼 파일 이름을 만들지 못했습니다. 다시 시도해 주세요.', error);
    }
  };

  const save = async (documentId: string, fileName: string, text: string): Promise<Result<SavedDxf, FileError>> => {
    try {
      return await desktop.saveDxf(documentId, fileName, text);
    } catch (error) {
      console.error('The export did not reach the main process', error);
      return err(SAVE_FAILED);
    }
  };

  const confirmExport = async () => {
    const dialog = screen.latestDialog();
    if (dialog?.name !== 'export' || dialog.isSaving) return;
    const checked = engine.exportDxf(dialog.session);
    if (!checked.ok) { screen.showDialog({ ...dialog, error: checked.error.message }); return; }
    const saving = { ...dialog, isSaving: true, error: null };
    screen.showDialog(saving);
    const saved = await save(dialog.documentId, dialog.fileName, checked.value);
    if (saved.ok) {
      const isShown = screen.updateDialog(saving, { name: 'exported', ...saved.value });
      if (!isShown) screen.showNotice(`${saved.value.fileName} 파일로 저장했습니다.`);
      return;
    }
    const error = saved.error.code === 'cancelled' ? null : saved.error.message;
    if (!screen.updateDialog(saving, { ...dialog, error })) screen.report(saved.error);
  };

  return { startExport, confirmExport };
}
