import type { OpenedDxf } from '../shared/desktop';
import type { OpenOptions, PatternSession } from '../shared/pattern';

/** A file whose size or units must be chosen before it can be opened. */
interface OpenOptionsDialog {
  name: 'open-options';
  file: OpenedDxf;
  options: OpenOptions;
  message: string;
  sizes: readonly string[];
  needsUnits: boolean;
}
export type Dialog =
  | OpenOptionsDialog
  | { name: 'pieces'; message: string }
  | { name: 'export'; documentId: string; session: PatternSession; fileName: string; isSaving: boolean; error: string | null }
  | { name: 'exported'; fileName: string; originalFileName: string }
  | { name: 'settings'; hasKey: boolean; isSaving: boolean; error: string | null };
