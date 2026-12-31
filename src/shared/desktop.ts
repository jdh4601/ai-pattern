import type { AiError, AttachmentInfo, PatternContext, SolutionAdvice, SolutionRequest, SymptomAnalysis } from './ai';
import type { ConfirmedSeam, PieceDirections } from './pattern';
import type { Result } from './result';
import type { VersionRecord, VersionScope } from './version-history';

export interface FileError {
  code: 'cancelled' | 'unreadable' | 'unsupported' | 'would-overwrite-original' | 'write-failed';
  message: string;
}

/** `documentId` stands for a path that only the main process knows. */
export interface OpenedDxf {
  documentId: string;
  fileName: string;
  text: string;
  /** The directions that the user has confirmed for a file with the same bytes. */
  pieceUp?: PieceDirections;
  /** The seams that the user has confirmed for a file with the same bytes. */
  seamPairs?: readonly ConfirmedSeam[];
}
export interface SavedDxf { fileName: string; originalFileName: string }

export interface ConversationSummary { id: string; title: string; updatedAt: string }
/** `state` is JSON owned by src/app. */
export interface ConversationRecord extends ConversationSummary { state: unknown }

/** The checked text of an answer that is still being written. An empty text means that it starts over. */
export interface AiDraft { requestId: string; text: string; isThought?: boolean }

export type MenuCommand = 'open' | 'export' | 'undo' | 'redo' | 'new-conversation' | 'settings' | 'toggle-panel' | 'toggle-version-history' | 'fit-view';

/** Exposed by the preload script as `window.desktop`. The API key never reaches the renderer. */
export interface DesktopApi {
  openDxf(): Promise<Result<OpenedDxf, FileError>>;
  /** The patterns that the user keeps in the template folder, to start from without choosing a file. */
  listTemplates(): Promise<Result<readonly OpenedDxf[], FileError>>;
  /** Shows the template folder in Finder, where files can be added and removed. */
  openTemplateFolder(): Promise<Result<void, FileError>>;
  suggestExportName(documentId: string): Promise<string>;
  saveDxf(documentId: string, suggestedName: string, text: string): Promise<Result<SavedDxf, FileError>>;
  /** Remembers confirmed directions for this file and for everything exported from it. */
  saveDirections(documentId: string, pieceUp: PieceDirections): Promise<void>;
  /** Remembers all confirmed seams of this file, in place of the earlier list, also for everything exported from it. */
  saveSeams(documentId: string, seamPairs: readonly ConfirmedSeam[]): Promise<void>;
  pickAttachments(source: 'files' | 'folder'): Promise<Result<readonly AttachmentInfo[], FileError>>;
  /** Files that the user dropped on the window. A folder stands for the files in it. */
  attachDropped(files: readonly File[]): Promise<Result<readonly AttachmentInfo[], FileError>>;
  removeAttachment(id: string): Promise<void>;
  analyze(requestId: string, context: PatternContext): Promise<Result<SymptomAnalysis, AiError>>;
  propose(requestId: string, request: SolutionRequest): Promise<Result<SolutionAdvice, AiError>>;
  cancelAi(requestId: string): Promise<void>;
  hasApiKey(): Promise<boolean>;
  setApiKey(key: string): Promise<Result<void, AiError>>;
  clearApiKey(): Promise<Result<void, AiError>>;
  listConversations(): Promise<readonly ConversationSummary[]>;
  loadConversation(id: string): Promise<ConversationRecord | null>;
  saveConversation(record: ConversationRecord): Promise<void>;
  loadVersionHistory(documentId: string, scope: VersionScope): Promise<readonly VersionRecord[]>;
  appendVersion(documentId: string, scope: VersionScope, record: VersionRecord): Promise<void>;
  onAiDraft(listener: (draft: AiDraft) => void): () => void;
  onMenuCommand(listener: (command: MenuCommand) => void): () => void;
}
