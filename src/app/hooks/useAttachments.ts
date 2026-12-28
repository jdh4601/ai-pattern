import type { DesktopApi } from '../../shared/desktop';
import type { Screen } from './useScreen';

export function useAttachments(desktop: DesktopApi, screen: Screen) {
  const forget = async (id: string) => {
    try {
      await desktop.removeAttachment(id);
    } catch (error) {
      // The question no longer refers to it, so there is nothing for the user to do.
      console.error('An attachment could not be released', error);
    }
  };

  const add = async (choose: () => ReturnType<DesktopApi['pickAttachments']>) => {
    const startedAt = screen.visit();
    try {
      const picked = await choose();
      if (startedAt !== screen.visit()) {
        if (picked.ok) await Promise.all(picked.value.map(({ id }) => forget(id)));
        return;
      }
      if (picked.ok) screen.dispatch({ type: 'attached', attachments: picked.value });
      else screen.report(picked.error);
    } catch (error) {
      screen.reportFailure('파일을 첨부하지 못했습니다. 다시 시도해 주세요.', error);
    }
  };

  const attach = (source: 'files' | 'folder') => add(() => desktop.pickAttachments(source));
  const attachDropped = (files: readonly File[]) => add(() => desktop.attachDropped(files));

  const removeAttachment = async (id: string) => {
    screen.dispatch({ type: 'attachment-removed', id });
    await forget(id);
  };

  return { attach, attachDropped, removeAttachment };
}
