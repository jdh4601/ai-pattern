import type Anthropic from '@anthropic-ai/sdk';

import type { AiError, ContextUsage } from '../shared/ai';
import type { Result } from '../shared/result';

export interface ModelRequest {
  system: string;
  content: Anthropic.ContentBlockParam[];
  format: Anthropic.JSONOutputFormat;
  /** Called when the transport extracts text from a binary attachment (e.g. PDF) for evidence checking. */
  onExtractedText?(attachmentId: string, text: string): void;
  /** Receives the whole reply so far each time it grows. An empty text means that the reply starts over. */
  onText?(text: string): void;
  /** Receives token usage reported by the model when the reply succeeds. */
  onUsage?(usage: ContextUsage): void;
  /** Whether a reply has the requested format, for services that cannot enforce it while streaming. */
  accepts?(text: string): boolean;
}

/** Sends one request and returns the JSON text of the reply. This is all that differs between the API and the CLI. */
export type SendRequest = (request: ModelRequest, signal?: AbortSignal) => Promise<Result<string, AiError>>;
