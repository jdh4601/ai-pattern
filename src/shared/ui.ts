import type { ReactNode, Ref } from 'react';

import type { AiError, AttachmentEvidence, AttachmentInfo, ContextUsage, SymptomAnalysis, SymptomId } from './ai';
import type { ConversationSummary } from './desktop';
import type { ArmholeComparison, EdgeRef, EdgeRole, PatternEngine, PatternSession, PieceRole, Rect, SnapMode, SolutionPreview } from './pattern';

export type Tool = 'select' | 'length' | 'tape';
/** The lines found by one drag. `area` is null when only the lines are known. */
export interface SelectedArea { area: Rect | null; edges: readonly EdgeRef[] }
/** Oldest first. An area always has at least one line. */
export interface PatternSelection { areas: readonly SelectedArea[] }

// ---- src/canvas/index.ts exports PatternCanvas, Toolbar, StatusBar, SolutionDrawing ----

export interface SolutionReview {
  readonly title: string;
  readonly index: number;
  readonly count: number;
  readonly cutWarnings: readonly string[];
  /** Increments when the decision box [적용] button should receive focus; 0 suppresses auto-focus. */
  readonly focusApplyRequest?: number;
  onIndexChange(index: number): void;
  onApply(): void;
  onCancel(): void;
}

export interface PatternCanvasProps {
  session: PatternSession;
  engine: Pick<PatternEngine, 'selectEdges' | 'snap'>;
  tool: Tool;
  snapMode: SnapMode;
  selection: PatternSelection;
  /** Draws `after`, with the changed edges highlighted and the original edges faint. */
  preview: SolutionPreview | null;
  /** On-drawing decision box and bottom bar while reviewing a solution; null during compare or outside solutions. */
  review?: SolutionReview | null;
  /** Each increase fits all pieces into the view. The first value does nothing. */
  fitRequest: number;
  /** The whole new selection. Shift + drag adds an area to the current ones, and no areas clears the selection. */
  onSelect(selection: PatternSelection): void;
  onSnapModeChange(mode: SnapMode): void;
  /** The review hides or shows the changed lines. */
  onShowOriginalChange?(isShown: boolean): void;
}
/** Leaves the first 80px free for the native window buttons and is the window drag region. */
export interface ToolbarProps {
  styleName: string;
  size: string;
  tool: Tool;
  onToolChange(tool: Tool): void;
  isVersionHistoryOpen: boolean;
  /** Receives the focus when the history is closed from its own button. */
  versionHistoryButtonRef?: Ref<HTMLButtonElement>;
  onToggleVersionHistory(): void;
  onOpenTemplates(): void;
}
/** `message` replaces the tool hint, for example while a solution is shown. */
export interface StatusBarProps {
  tool: Tool;
  message: string | null;
  snapMode: SnapMode;
  onSnapModeChange(mode: SnapMode): void;
  /** Shown between the message and the snap modes. */
  children?: ReactNode;
}
/** The 400x168 close-up inside a solution. Fills its container. */
export interface SolutionDrawingProps { preview: SolutionPreview }

// ---- src/panel/index.ts exports Panel, ExportDialog, ExportDoneDialog, PieceDialog, ApiKeyDialog ----

export interface MeasureRow { label: string; mm: number }
export interface SentQuestion {
  text: string;
  attachments: readonly AttachmentInfo[];
  selectionLabels: readonly string[];
  /** Number of dragged areas when sent. Absent in older saved conversations. */
  selectionCount?: number;
}
export interface SolutionCard {
  preview: SolutionPreview;
  title: string;
  guide: string;
  description: readonly string[];
  appliedSummary: string;
  reason: string | null;
}

/** The numbers of a change without its drawings, so that they can be saved with a conversation. */
export interface MeasuredChange extends Pick<SolutionPreview, 'measurementsBefore' | 'measurementsAfter' | 'pieceLengths' | 'width' | 'warnings' | 'cutWarnings'> {
  armhole?: Pick<ArmholeComparison, 'girth' | 'sleeveCap'> & { pieces: readonly Pick<ArmholeComparison['pieces'][number], 'name' | 'depth' | 'curve'>[] };
}
/** A solution that can still be read but not chosen. */
export interface ReadCard extends Omit<SolutionCard, 'preview'> { preview: MeasuredChange }

export interface SkippedSolution {
  readonly title: string;
  readonly reason: string;
}

export type PanelView =
  | { step: 'compose' }
  /** `draft` is the checked text of the answer so far, `thought` what is being looked at before it begins. */
  | { step: 'analyzing' | 'proposing'; question: SentQuestion; draft?: string; thought?: string }
  /** `failedSymptomId` is the diagnosis whose solutions could not be made, so that the same one can be asked again. */
  | { step: 'symptoms'; question: SentQuestion; analysis: SymptomAnalysis; failedSymptomId: SymptomId | null }
  | {
      step: 'solutions'; question: SentQuestion; summary: string; cards: readonly SolutionCard[]; index: number;
      evidence: readonly AttachmentEvidence[];
      skipped?: readonly SkippedSolution[];
    }
  | { step: 'applied'; card: SolutionCard };

/** What was answered before the current step. It can be read but not pressed. */
export type PastBlock =
  | { kind: 'question'; question: SentQuestion }
  | { kind: 'diagnosis'; analysis: SymptomAnalysis }
  | { kind: 'solutions'; summary: string; cards: readonly ReadCard[] }
  | { kind: 'applied'; card: ReadCard };

export interface Draft { text: string; attachments: readonly AttachmentInfo[]; selectionCount: number }

export interface PanelProps {
  title: string;
  view: PanelView;
  /** Oldest first. */
  past: readonly PastBlock[];
  draft: Draft;
  /** Each increase moves the cursor to the input. */
  focusRequest: number;
  /** Shown above the input. The draft is kept so that the question can be sent again. */
  error: AiError | null;
  /** Token usage reported for the last completed reply in this conversation. */
  contextUsage?: ContextUsage | null;
  history: readonly ConversationSummary[];
  /** The panel cannot import src/canvas, so the app passes SolutionDrawing in. */
  renderDrawing(preview: SolutionPreview): ReactNode;
  onDraftTextChange(text: string): void;
  /** `index` counts from 0 in the order the areas were selected. */
  onRemoveSelection(index: number): void;
  onAttach(source: 'files' | 'folder'): void;
  onDropFiles(files: readonly File[]): void;
  onRemoveAttachment(id: string): void;
  onSend(): void;
  onCancel(): void;
  onOpenSettings(): void;
  onChooseSymptom(id: SymptomId): void;
  /** Sends the picked answer to the question of an unclear diagnosis. */
  onAnswerSymptom(id: SymptomId, answer: string): void;
  onSolutionIndexChange(index: number): void;
  /** Called when the panel pager buttons are clicked with a pointer so focus can return to the drawing [적용] button. */
  onSolutionPointerNav?: () => void;
  isComparingSolutions: boolean;
  onCompareSolutions(): void;
  onApply(): void;
  /** Solutions go back to symptoms. The applied step has no buttons: undo and export are in the macOS menu. */
  onBack(): void;
  onNewConversation(): void;
  onOpenConversation(id: string): void;
  onCollapse(): void;
  onWidthChange(width: number): void;
}

export interface ExportDialogProps {
  fileName: string;
  /** Name of the DXF convention of the opened file, shown as it is. */
  format: string;
  pieceCount: number;
  size: string;
  otherSizeCount: number;
  warnings: readonly string[];
  isSaving: boolean;
  error: string | null;
  onCancel(): void;
  onExport(): void;
}
export interface ExportDoneDialogProps { fileName: string; originalFileName: string; onClose(): void }
export interface PieceDialogProps {
  pieces: readonly { id: string; name: string; role: PieceRole | null }[];
  /** Empty when only pieces are missing. */
  edges: readonly { ref: EdgeRef; label: string; role: EdgeRole }[];
  message: string;
  /** The panel cannot import src/canvas, so the app passes a per-piece drawing renderer in. */
  renderPieceDrawing?: (pieceId: string) => ReactNode;
  onCancel(): void;
  onConfirm(roles: { pieceRoles: Readonly<Record<string, PieceRole>>; edgeRoles: Readonly<Record<string, EdgeRole>> }): void;
}
export interface ApiKeyDialogProps {
  hasKey: boolean;
  isSaving: boolean;
  error: string | null;
  onSave(key: string): void;
  onClear(): void;
  onClose(): void;
}
