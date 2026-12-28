import type Anthropic from '@anthropic-ai/sdk';

import type { AiError } from '../shared/ai';
import type { Result } from '../shared/result';

export interface ModelRequest {
  system: string;
  content: Anthropic.ContentBlockParam[];
  format: Anthropic.JSONOutputFormat;
  /** Called when the transport extracts text from a binary attachment (e.g. PDF) for evidence checking. */
  onExtractedText?(attachmentId: string, text: string): void;
}

/** Sends one request and returns the JSON text of the reply. This is all that differs between the API and the CLI. */
export type SendRequest = (request: ModelRequest, signal?: AbortSignal) => Promise<Result<string, AiError>>;
