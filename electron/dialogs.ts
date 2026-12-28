import type { MessageBoxOptions, OpenDialogOptions, SaveDialogOptions } from 'electron';

/** The system dialogs, reduced to what the file modules need so that they can be tested without Electron. */
export interface Dialogs {
  /** Returns an empty array when cancelled. */
  openFiles(options: OpenDialogOptions): Promise<readonly string[]>;
  /** Returns null when cancelled. */
  saveFile(options: SaveDialogOptions): Promise<string | null>;
  /** The first button means yes. */
  confirm(options: MessageBoxOptions): Promise<boolean>;
}
