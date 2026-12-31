import type { AiError, OnDraft, PatternAdvisor, PatternContext, SolutionAdvice, SolutionRequest, SymptomAnalysis } from '../src/shared/ai';
import { err, ok } from '../src/shared/result';
import type { Result } from '../src/shared/result';
import { aiError } from '../src/ai/errors';

export type ChooseAdvisor = () => Promise<Result<PatternAdvisor, AiError>>;

export interface AdvisorSources {
  readStoredKey(): Promise<Result<string | null, AiError>>;
  createApi(apiKey: string): PatternAdvisor;
  createCli(): Promise<PatternAdvisor>;
}

/** API with the key registered in the settings, CLI without one. A failure is reported as it is and never answered by the other way. */
export const chooseAdvisor = ({ readStoredKey, createApi, createCli }: AdvisorSources): ChooseAdvisor => async () => {
  const stored = await readStoredKey();
  if (!stored.ok) return stored;
  return ok(stored.value === null ? await createCli() : createApi(stored.value));
};

export interface AiServiceOptions {
  choose: ChooseAdvisor;
  checkAttachments(ids: readonly string[]): Result<void, { message: string }>;
  /** Receives the text of an answer while it is written. */
  onDraft?(requestId: string, text: string, isThought?: boolean): void;
}
export interface AiService {
  analyze(requestId: string, context: PatternContext): Promise<Result<SymptomAnalysis, AiError>>;
  propose(requestId: string, request: SolutionRequest): Promise<Result<SolutionAdvice, AiError>>;
  cancel(requestId: string): void;
  cancelAll(): void;
}

export const createAiService = ({ choose, checkAttachments, onDraft }: AiServiceOptions): AiService => {
  const running = new Map<string, AbortController>();

  const run = async <T>(
    requestId: string, attachmentIds: readonly string[],
    ask: (advisor: PatternAdvisor, signal: AbortSignal, uniqueAttachmentIds: readonly string[], draft: OnDraft) => Promise<Result<T, AiError>>,
  ): Promise<Result<T, AiError>> => {
    const uniqueIds = [...new Set(attachmentIds)];
    const total = checkAttachments(uniqueIds);
    if (!total.ok) return err(aiError('attachment-unreadable', total.error.message));
    const controller = new AbortController();
    running.get(requestId)?.abort();
    running.set(requestId, controller);
    const draft: OnDraft = (text, isThought) => { if (!controller.signal.aborted) onDraft?.(requestId, text, isThought); };
    try {
      const advisor = await choose();
      if (controller.signal.aborted) return err(aiError('cancelled'));
      return advisor.ok ? await ask(advisor.value, controller.signal, uniqueIds, draft) : advisor;
    } finally {
      if (running.get(requestId) === controller) running.delete(requestId);
    }
  };

  return {
    analyze: (requestId, context) =>
      run(requestId, context.attachmentIds, (advisor, signal, attachmentIds, draft) =>
        advisor.analyze({ ...context, attachmentIds }, signal, draft)),
    propose: (requestId, request) =>
      run(requestId, request.attachmentIds, (advisor, signal, attachmentIds, draft) =>
        advisor.propose({ ...request, attachmentIds }, signal, draft)),
    cancel: (requestId) => running.get(requestId)?.abort(),
    cancelAll: () => running.forEach((controller) => controller.abort()),
  };
};
