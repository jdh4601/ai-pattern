import type { Adjustment, Measurements } from './pattern';
import type { Result } from './result';

export type SymptomId = string;

export interface AttachmentInfo {
  id: string;
  name: string;
  kind: 'image' | 'pdf' | 'text' | 'dxf';
  bytes: number;
  /** data: URL for image chips only. */
  thumbnail?: string;
}

export interface ConversationTurn {
  question: string;
  heading: string;
  intro: string;
  appliedTitle?: string;
  /** What was applied, so that a follow-up such as "a little less than that" has an amount to start from. */
  appliedAdjustment?: Adjustment;
}

export interface PatternContext {
  question: string;
  styleName: string;
  size: string;
  pieceNames: readonly string[];
  /** The kind of each piece in the order of `pieceNames`, as Korean copy. null: not known. */
  pieceKinds?: readonly (string | null)[];
  selection: readonly { label: string; mm: number }[];
  /** null when the neck and collar cannot be measured. Then neck-dependent adjustments cannot be calculated. */
  measurements: Measurements | null;
  /** Every line of the pattern with its place and shape, given when there are no measurements. */
  lines?: readonly { label: string; mm: number }[];
  /** The pieces whose length can be changed, with their present length from top to hem. */
  lengthPieces?: readonly { label: string; mm: number }[];
  /** The present armhole, and the sleeve cap when it can follow. Given only when the armhole can be changed. */
  armhole?: readonly { label: string; mm: number }[];
  /** The pieces whose width can be changed, with their present width. */
  bodyWidthPieces?: readonly { label: string; mm: number }[];
  sleeveWidthPieces?: readonly { label: string; mm: number }[];
  shoulderSlopePieces?: readonly string[];
  /** Front and back names, in that order, tested together. */
  shoulderSeamPairs?: readonly (readonly string[])[];
  bodyBalancePieces?: readonly string[];
  sleeveCapPieces?: readonly string[];
  /** A combination of different adjustments has passed a trial. */
  compoundAvailable?: boolean;
  /** The largest first fitting amount that applies to this drawing, for each change and direction. */
  fittingRanges?: readonly FittingRange[];
  /** Changes of the shoulder and balance that the engine refused on a trial. */
  refusedChanges?: readonly RefusedChange[];
  attachmentIds: readonly string[];
  history?: readonly ConversationTurn[];
}

/** `plus` raises, lengthens or moves forward. 0 means that neither 3mm nor 5mm applies. */
export interface FittingRange { change: string; pieces: readonly (readonly string[])[]; plus: number; minus: number }

/** Pieces that cannot be changed in these ways for the same reason. The reason is the message of the engine. */
export interface RefusedChange { changes: readonly string[]; pieces: readonly string[]; reason: string }

/** How the model used each attachment. Every attachment appears exactly once. */
/** `note` is empty when every sentence quoted a number that the attached text does not contain. */
export interface AttachmentEvidence { attachmentId: string; note: string }

/** `options` holds two to four answers that the user can pick. */
export interface Clarification { question: string; options: readonly string[] }

/** Token usage reported by the model for the last completed reply. */
export interface ContextUsage {
  /** Model identifier reported by the service or requested by the app. */
  model: string;
  /** Tokens used in the last reply. Always a positive integer. */
  usedTokens: number;
  /** Context window reported by the service, or null when not reported. */
  contextWindow: number | null;
}

export interface DiagnosedSymptom {
  id: string;
  title: string;
  summary: string;
  checkPoint: string;
  /** True only when the current geometry engine can safely modify the drawing for this diagnosis. */
  canModify: boolean;
  /** Asked before anything else when the request can be read in more than one way. */
  clarification?: Clarification;
}

export interface SymptomAnalysis {
  conversationTitle: string;
  heading: string;
  intro: string;
  /** Dynamic diagnoses tailored to the question and DXF measurements, most relevant first. */
  symptoms: readonly DiagnosedSymptom[];
  evidence: readonly AttachmentEvidence[];
  /** Token usage reported by the model for this reply, if available. */
  usage?: ContextUsage;
}

export interface SolutionRequest extends PatternContext { symptomId: SymptomId; analysis: SymptomAnalysis }

/** The app computes every displayed measurement from `adjustment`. */
export interface SolutionProposal {
  adjustment: Adjustment;
  title: string;
  guide: string;
  description: readonly string[];
  appliedSummary: string;
  reason: string;
}

export interface SolutionAdvice {
  summary: string;
  /** Zero to three applicable adjustments, best first. */
  proposals: readonly SolutionProposal[];
  evidence: readonly AttachmentEvidence[];
  /** Token usage reported by the model for this reply, if available. */
  usage?: ContextUsage;
}

export type AiErrorCode =
  | 'missing-key' | 'invalid-key' | 'connection-failed' | 'rate-limited' | 'no-credit'
  | 'refused' | 'invalid-response' | 'attachment-unreadable' | 'cancelled';
export interface AiError { code: AiErrorCode; message: string }

/**
 * Receives the checked text of the answer so far. An empty text means that the answer starts over.
 * `isThought` marks a note about what is being looked at, which is shown only until the answer begins.
 */
export type OnDraft = (text: string, isThought?: boolean) => void;

/** Implemented in src/ai and called only from the Electron main process. */
export interface PatternAdvisor {
  analyze(context: PatternContext, signal?: AbortSignal, onDraft?: OnDraft): Promise<Result<SymptomAnalysis, AiError>>;
  propose(request: SolutionRequest, signal?: AbortSignal, onDraft?: OnDraft): Promise<Result<SolutionAdvice, AiError>>;
}
