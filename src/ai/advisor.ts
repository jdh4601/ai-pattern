import type Anthropic from '@anthropic-ai/sdk';

import type { AiError, AttachmentEvidence, DiagnosedSymptom, PatternAdvisor, PatternContext, SymptomAnalysis } from '../shared/ai';
import { err, ok } from '../shared/result';
import type { Result } from '../shared/result';
import { sendWithAgyCli } from './agy-cli';
import { sendWithApi } from './api';
import type { ApiClient } from './api';
import { readAttachments } from './attachments';
import type { ReadAttachment } from './attachments';
import { checkAdvice, checkAnalysis } from './check-numbers';
import { sendWithCli } from './cli';
import type { CliOptions } from './cli';
import { ADVICE_FORMAT, ANALYSIS_FORMAT, parseAdvice, parseAnalysis } from './contract';
import { aiError } from './errors';
import { checkEvidence, readKnownNumbers } from './evidence';
import type { KnownNumbers } from './evidence';
import { sendWithFallback } from './fallback';
import {
  ANALYSIS_SYSTEM, SOLUTION_SYSTEM, describeQuestion, describeSolutionRequest, knownNumbersForSolution, knownNumbersSource, namesOf,
} from './prompt';
import type { SendRequest } from './request';

export type AdvisorClient = ApiClient;
export interface AdvisorOptions { client: AdvisorClient; readAttachment: ReadAttachment }
export interface CliAdvisorOptions extends CliOptions {
  readAttachment: ReadAttachment;
  /** Optional Antigravity CLI (`agy`) path for automatic Gemini 4 Neon fallback when GPT usage is exhausted. */
  agyExecutable?: string | null;
}

interface Task<T> {
  system: string;
  prompt: string;
  format: Anthropic.JSONOutputFormat;
  attachmentIds: readonly string[];
  /** Everything the app itself knows and that the reply may quote. */
  knownNumbers: string;
  /** Texts whose numbers are not lengths. */
  names: string;
  parse(text: string, attachmentIds: readonly string[]): Result<T, string>;
  check(reply: T, known: KnownNumbers): T;
}

/**
 * What the reply may quote: the values of the app, the attached texts, and what the model
 * read in a file that cannot be compared as text, because the user can see that note.
 */
const knownNumbersFor = (
  { knownNumbers, names }: Pick<Task<unknown>, 'knownNumbers' | 'names'>, texts: ReadonlyMap<string, string>, evidence: readonly AttachmentEvidence[],
): KnownNumbers => {
  const notes = evidence.filter(({ attachmentId }) => !texts.has(attachmentId)).map(({ note }) => note);
  return readKnownNumbers([knownNumbers, ...texts.values(), ...notes].join('\n'), names);
};

const run = async <T extends { evidence: readonly AttachmentEvidence[] }>(
  send: SendRequest, readAttachment: ReadAttachment, task: Task<T>, signal: AbortSignal | undefined,
): Promise<Result<T, AiError>> => {
  if (signal?.aborted) return err(aiError('cancelled'));
  const attachments = await readAttachments(task.attachmentIds, readAttachment);
  if (signal?.aborted) return err(aiError('cancelled'));
  if (!attachments.ok) return attachments;

  const { system, format } = task;
  const texts = new Map(attachments.value.texts);
  const reply = await send({
    system,
    format,
    content: [...attachments.value.blocks, { type: 'text', text: task.prompt }],
    onExtractedText: (id, text) => { texts.set(id, text); },
  }, signal);
  if (signal?.aborted) return err(aiError('cancelled'));
  if (!reply.ok) return reply;

  const parsed = task.parse(reply.value, task.attachmentIds);
  if (!parsed.ok) {
    return err(aiError('invalid-response', `AI 응답의 형식이 맞지 않습니다. 다시 보내 주세요. (${parsed.error})`));
  }
  const { evidence } = parsed.value;
  const checked = task.check(parsed.value, knownNumbersFor(task, texts, evidence));
  return ok({ ...checked, evidence: checkEvidence(evidence, texts) });
};

/** A pattern that has neither measurements nor pieces with a movable hem cannot be adjusted, whatever the reply says. */
const withoutChanges = (analysis: SymptomAnalysis, { measurements, lengthPieces = [] }: PatternContext): SymptomAnalysis => (measurements || lengthPieces.length > 0
  ? analysis : { ...analysis, symptoms: analysis.symptoms.map((symptom) => ({ ...symptom, canModify: false })) });

/** Only what the user can press becomes a card. Anything else belongs to the answer itself. */
const withoutDeadEnds = (analysis: SymptomAnalysis): SymptomAnalysis => {
  const canPress = ({ canModify, clarification }: DiagnosedSymptom): boolean => canModify || clarification !== undefined;
  const notes = analysis.symptoms.filter((symptom) => !canPress(symptom)).map(({ summary, checkPoint }) => `${summary} ${checkPoint}`);
  return { ...analysis, intro: [analysis.intro, ...notes].join('\n\n'), symptoms: analysis.symptoms.filter(canPress) };
};

const createAdvisorWith = (send: SendRequest, readAttachment: ReadAttachment): PatternAdvisor => ({
  analyze: (context, signal) => run(send, readAttachment, {
    system: ANALYSIS_SYSTEM,
    prompt: describeQuestion(context),
    format: ANALYSIS_FORMAT,
    attachmentIds: context.attachmentIds,
    knownNumbers: knownNumbersSource(context),
    names: namesOf(context),
    parse: parseAnalysis,
    check: (reply, known) => withoutDeadEnds(withoutChanges(checkAnalysis(reply, known), context)),
  }, signal),
  propose: (request, signal) => run(send, readAttachment, {
    system: SOLUTION_SYSTEM,
    prompt: describeSolutionRequest(request),
    format: ADVICE_FORMAT,
    attachmentIds: request.attachmentIds,
    knownNumbers: knownNumbersForSolution(request),
    names: namesOf(request),
    parse: parseAdvice,
    check: checkAdvice,
  }, signal),
});

/** Claude API with claude-opus-5-6. */
export const createAdvisor = ({ client, readAttachment }: AdvisorOptions): PatternAdvisor =>
  createAdvisorWith(sendWithApi(client), readAttachment);

/**
 * Codex CLI with gpt-6.2-sol, automatically falling back to Gemini 4 Neon via Antigravity CLI (`agy`)
 * when GPT usage is exhausted or Codex CLI is unavailable.
 */
export const createCliAdvisor = ({ readAttachment, agyExecutable = null, ...cli }: CliAdvisorOptions): PatternAdvisor => {
  const primary = sendWithCli(cli);
  const send = agyExecutable
    ? sendWithFallback(primary, sendWithAgyCli({ ...cli, executable: agyExecutable }))
    : primary;
  return createAdvisorWith(send, readAttachment);
};
