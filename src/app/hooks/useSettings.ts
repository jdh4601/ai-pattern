import type { AiError } from '../../shared/ai';
import type { DesktopApi } from '../../shared/desktop';
import { err, type Result } from '../../shared/result';
import type { Screen } from './useScreen';

type Change = () => Promise<Result<void, AiError>>;

const attempt = async (change: Change, message: string): Promise<Result<void, AiError>> => {
  try {
    return await change();
  } catch (error) {
    console.error(message, error);
    return err({ code: 'missing-key', message });
  }
};

export function useSettings(desktop: DesktopApi, screen: Screen) {
  const openSettings = async () => {
    const shown = screen.latestDialog();
    try {
      const hasKey = await desktop.hasApiKey();
      if (screen.latestDialog() !== shown) return;
      screen.showDialog({ name: 'settings', hasKey, isSaving: false, error: null });
    } catch (error) {
      screen.reportFailure('설정을 불러오지 못했습니다. 다시 시도해 주세요.', error);
    }
  };

  const change = async (run: Change, failure: string, hasKey: boolean | null) => {
    const dialog = screen.latestDialog();
    if (dialog?.name !== 'settings' || dialog.isSaving) return;
    const saving = { ...dialog, isSaving: true, error: null };
    screen.showDialog(saving);
    const result = await attempt(run, failure);
    if (!result.ok) screen.updateDialog(saving, { ...dialog, error: result.error.message });
    else screen.updateDialog(saving, hasKey === null ? null : { ...dialog, hasKey, error: null });
  };

  return {
    openSettings,
    /** Closes the window when the key was saved. */
    saveApiKey: (key: string) => change(() => desktop.setApiKey(key), 'API 키를 저장하지 못했습니다. 다시 시도해 주세요.', null),
    clearApiKey: () => change(() => desktop.clearApiKey(), 'API 키를 삭제하지 못했습니다. 다시 시도해 주세요.', false),
  };
}
