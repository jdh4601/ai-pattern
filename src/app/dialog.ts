import type { OpenedDxf } from '../shared/desktop';
import type { OpenOptions, Pattern, PatternSession } from '../shared/pattern';
import type { PieceState } from './piece-states';

/** A file whose size or units must be chosen before it can be opened. */
interface OpenOptionsDialog {
  name: 'open-options';
  file: OpenedDxf;
  options: OpenOptions;
  message: string;
  sizes: readonly string[];
  needsUnits: boolean;
}
/** A pattern from the template folder, read in its base size. With `needsUnits` only its shape can be trusted. */
export interface Template { file: OpenedDxf; pattern: Pattern; needsUnits: boolean }
export type Dialog =
  | OpenOptionsDialog
  /** `skipped` are the names of files that need more choices or cannot be read. */
  | { name: 'templates'; templates: readonly Template[]; skipped: readonly string[] }
  | { name: 'pieces'; message: string }
  /** What can be changed on each piece of the drawing on screen, and which end is up. */
  | { name: 'piece-status'; pattern: Pattern; states: readonly PieceState[] }
  | { name: 'export'; documentId: string; session: PatternSession; fileName: string; isSaving: boolean; error: string | null }
  | { name: 'exported'; fileName: string; originalFileName: string }
  | { name: 'settings'; hasKey: boolean; isSaving: boolean; error: string | null };
