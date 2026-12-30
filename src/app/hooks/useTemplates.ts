import type { DesktopApi, OpenedDxf } from '../../shared/desktop';
import type { OpenOptions, PatternEngine } from '../../shared/pattern';
import type { Template } from '../dialog';
import type { Screen } from './useScreen';

/** The units are asked for when the template is started, so here they only have to show the shape. */
function readTemplate(engine: PatternEngine, file: OpenedDxf): Template | null {
  const opened = engine.open(file.text);
  if (opened.ok) return { file, pattern: opened.value.pattern, needsUnits: false };
  const guessed = opened.error.code === 'unknown-units' ? engine.open(file.text, { units: 'mm' }) : opened;
  return guessed.ok ? { file, pattern: guessed.value.pattern, needsUnits: true } : null;
}

type OpenFile = (file: OpenedDxf, options?: OpenOptions) => void;

/** Starts from a pattern in the template folder instead of a file chosen by the user. */
export function useTemplates(desktop: DesktopApi, engine: PatternEngine, screen: Screen, openFile: OpenFile) {
  const openTemplates = async () => {
    try {
      const files = await desktop.listTemplates();
      if (!files.ok) { screen.report(files.error); return; }
      // Another dialog may have been opened from the menu in the meantime.
      if (screen.latestDialog()) return;
      const read = files.value.map((file) => ({ file, template: readTemplate(engine, file) }));
      screen.showDialog({
        name: 'templates',
        templates: read.flatMap(({ template }) => template ?? []),
        skipped: read.flatMap(({ file, template }) => (template ? [] : [file.fileName])),
      });
    } catch (error) {
      screen.reportFailure('원형을 불러오지 못했습니다. 다시 시도해 주세요.', error);
    }
  };

  const startTemplate = ({ file, pattern }: Template, size: string) => {
    screen.showDialog(null);
    openFile(file, size === pattern.size ? {} : { size });
  };

  const openTemplateFolder = async () => {
    try {
      const opened = await desktop.openTemplateFolder();
      // The list is read again the next time, so it must not stay open while files are added.
      if (opened.ok) screen.showDialog(null);
      else screen.report(opened.error);
    } catch (error) {
      screen.reportFailure('원형 폴더를 열지 못했습니다. 다시 시도해 주세요.', error);
    }
  };

  return { openTemplates, startTemplate, openTemplateFolder };
}
