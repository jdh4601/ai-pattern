import type { Adjustment, Measurements } from './pattern';
import type { Result } from './result';

export const SYMPTOM_IDS = ['seam-wavy', 'collar-tip-drops', 'collar-stands-away', 'collar-sags-over-time'] as const;
export type SymptomId = (typeof SYMPTOM_IDS)[number];

export interface AttachmentInfo {
  id: string;
  name: string;
  kind: 'image' | 'pdf' | 'text' | 'dxf';
  bytes: number;
  /** data: URL for image chips only. */
  thumbnail?: string;
}

export interface PatternContext {
  question: string;
  styleName: string;
  size: string;
  pieceNames: readonly string[];
  selection: readonly { label: string; mm: number }[];
  measurements: Measurements;
  attachmentIds: readonly string[];
}

/** How the model used each attachment. Every attachment appears exactly once. */
/** `note` is empty when every sentence quoted a number that the attached text does not contain. */
export interface AttachmentEvidence { attachmentId: string; note: string }

export interface SymptomAnalysis {
  conversationTitle: string;
  /** All four symptoms, most likely first. */
  /** `reason` is empty when every sentence in it contained a number. */
  symptoms: readonly { id: SymptomId; reason: string }[];
  evidence: readonly AttachmentEvidence[];
}

export interface SolutionRequest extends PatternContext { symptomId: 'seam-wavy'; analysis: SymptomAnalysis }

/** The app computes every displayed measurement from `adjustment`. */
export interface SolutionProposal { adjustment: Adjustment; reason: string }
export interface SolutionAdvice {
  /** One of each adjustment kind, best first. */
  proposals: readonly SolutionProposal[];
  evidence: readonly AttachmentEvidence[];
}

export type AiErrorCode =
  | 'missing-key' | 'invalid-key' | 'connection-failed' | 'rate-limited' | 'no-credit'
  | 'refused' | 'invalid-response' | 'attachment-unreadable' | 'cancelled';
export interface AiError { code: AiErrorCode; message: string }

/** Implemented in src/ai and called only from the Electron main process. */
export interface PatternAdvisor {
  analyze(context: PatternContext, signal?: AbortSignal): Promise<Result<SymptomAnalysis, AiError>>;
  propose(request: SolutionRequest, signal?: AbortSignal): Promise<Result<SolutionAdvice, AiError>>;
}
