import type Anthropic from '@anthropic-ai/sdk';

import type { AiError, AttachmentEvidence, ContextUsage, DiagnosedSymptom, OnDraft, PatternAdvisor, PatternContext, SymptomAnalysis } from '../shared/ai';
import { err, ok } from '../shared/result';
import type { Result } from '../shared/result';
import { sendWithAgyCli, thinkWithAgy } from './agy-cli';
import { sendWithApi } from './api';
import type { ApiClient } from './api';
import { readAttachments } from './attachments';
import type { ReadAttachment } from './attachments';
import { checkAdvice, checkAnalysis } from './check-numbers';
import { sendWithCli } from './cli';
import { withCollarProposals, withCollarTarget } from './collar';
import type { CliOptions } from './cli';
import { ADVICE_FORMAT, ANALYSIS_FORMAT, parseAdvice, parseAnalysis } from './contract';
import { readDraft } from './draft';
import { aiError } from './errors';
import { checkEvidence, hideUnsupportedNumbers, readKnownNumbers } from './evidence';
import type { KnownNumbers } from './evidence';
import { sendWithFallback } from './fallback';
import {
  ANALYSIS_SYSTEM, SOLUTION_SYSTEM, describeQuestion, describeSolutionRequest, knownNumbersForSolution, knownNumbersSource, namesOf, possibleChanges } from './prompt';
import { START_NUMBERS } from './start-values';
import { finishedSentences } from './reason';
import type { SendRequest } from './request';
import { withThoughts } from './thinking';

export type AdvisorClient = ApiClient;
export interface AdvisorOptions { client: AdvisorClient; readAttachment: ReadAttachment }
export interface CliAdvisorOptions extends CliOptions {
  readAttachment: ReadAttachment;
  /** Antigravity CLI (`agy`) path. Without it every question goes to the Codex CLI. */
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
  /** The field of the reply that is shown while it is written. */
  draftField: string;
  parse(text: string, attachmentIds: readonly string[]): Result<T, string>;
  check(reply: T, known: KnownNumbers): T;
}

/**
 * What the reply may quote: the values of the app, the attached texts, and what the model
 * read in a file that cannot be compared as text, because the user can see that note.
 */
const knownNumbersFor = (
  { knownNumbers, names, attachmentIds }: Pick<Task<unknown>, 'knownNumbers' | 'names' | 'attachmentIds'>,
  texts: ReadonlyMap<string, string>, evidence: readonly AttachmentEvidence[],
): KnownNumbers => {
  const notes = evidence.filter(({ attachmentId }) => attachmentIds.includes(attachmentId) && !texts.has(attachmentId)).map(({ note }) => note);
  return [...readKnownNumbers([knownNumbers, ...texts.values(), ...notes].join('\n'), names), ...START_NUMBERS];
};

/** Passes on each new sentence once its numbers are checked, so that a wrong measurement never appears. */
const createDraftReader = (task: Task<unknown>, texts: ReadonlyMap<string, string>, onDraft: OnDraft): ((reply: string) => void) => {
  let finished = '';
  let shown = '';
  return (reply) => {
    const draft = readDraft(reply, task.draftField);
    const next = draft ? (draft.isFinished ? draft.text : finishedSentences(draft.text)) : '';
    if (next === finished) return;
    finished = next;
    const text = draft ? hideUnsupportedNumbers(next, knownNumbersFor(task, texts, draft.evidence)) : '';
    if (text === shown) return;
    shown = text;
    onDraft(text);
  };
};

const run = async <T extends { evidence: readonly AttachmentEvidence[] }>(
  send: SendRequest, readAttachment: ReadAttachment, task: Task<T>, signal: AbortSignal | undefined, onDraft: OnDraft | undefined,
): Promise<Result<T & { usage?: ContextUsage }, AiError>> => {
  if (signal?.aborted) return err(aiError('cancelled'));
  const attachments = await readAttachments(task.attachmentIds, readAttachment);
  if (signal?.aborted) return err(aiError('cancelled'));
  if (!attachments.ok) return attachments;

  const { system, format } = task;
  const texts = new Map(attachments.value.texts);
  let usage: ContextUsage | undefined;
  const reply = await send({
    system,
    format,
    content: [...attachments.value.blocks, { type: 'text', text: task.prompt }],
    onExtractedText: (id, text) => { texts.set(id, text); },
    onText: onDraft && createDraftReader(task, texts, onDraft),
    onUsage: (next) => { usage = next; },
    accepts: (text) => task.parse(text, task.attachmentIds).ok,
  }, signal);
  if (signal?.aborted) return err(aiError('cancelled'));
  if (!reply.ok) return reply;

  const parsed = task.parse(reply.value, task.attachmentIds);
  if (!parsed.ok) {
    return err(aiError('invalid-response', `AI 응답의 형식이 맞지 않습니다. 다시 보내 주세요. (${parsed.error})`));
  }
  const { evidence } = parsed.value;
  const checked = task.check(parsed.value, knownNumbersFor(task, texts, evidence));
  return ok({ ...checked, evidence: checkEvidence(evidence, texts), ...(usage ? { usage } : {}) });
};

/** Some patterns cannot be adjusted at all, whatever the reply says. */
const withoutChanges = (analysis: SymptomAnalysis, context: PatternContext): SymptomAnalysis => (possibleChanges(context).length > 0
  ? analysis : { ...analysis, symptoms: analysis.symptoms.map((symptom) => ({ ...symptom, canModify: false })) });

/** Only what the user can press becomes a card. Anything else belongs to the answer itself. */
const withoutDeadEnds = (analysis: SymptomAnalysis): SymptomAnalysis => {
  const canPress = ({ canModify, clarification }: DiagnosedSymptom): boolean => canModify || clarification !== undefined;
  const notes = analysis.symptoms.filter((symptom) => !canPress(symptom)).map(({ summary, checkPoint }) => `${summary} ${checkPoint}`);
  return { ...analysis, intro: [analysis.intro, ...notes].join('\n\n'), symptoms: analysis.symptoms.filter(canPress) };
};

const createAdvisorWith = (send: SendRequest, readAttachment: ReadAttachment): PatternAdvisor => ({
  analyze: (context, signal, onDraft) => run(send, readAttachment, {
    system: ANALYSIS_SYSTEM,
    prompt: describeQuestion(context),
    format: ANALYSIS_FORMAT,
    attachmentIds: context.attachmentIds,
    knownNumbers: knownNumbersSource(context),
    names: namesOf(context),
    draftField: 'intro',
    parse: parseAnalysis,
    check: (reply, known) => withoutDeadEnds(withoutChanges(withCollarTarget(checkAnalysis(reply, known), context), context)),
  }, signal, onDraft),
  propose: (request, signal, onDraft) => run(send, readAttachment, {
    system: SOLUTION_SYSTEM,
    prompt: describeSolutionRequest(request),
    format: ADVICE_FORMAT,
    attachmentIds: request.attachmentIds,
    knownNumbers: knownNumbersForSolution(request),
    names: namesOf(request),
    draftField: 'summary',
    parse: parseAdvice,
    check: (reply, known) => withCollarProposals(checkAdvice(reply, known), request),
  }, signal, onDraft),
});

/** Claude API with claude-opus-5-6. */
export const createAdvisor = ({ client, readAttachment }: AdvisorOptions): PatternAdvisor =>
  createAdvisorWith(sendWithApi(client), readAttachment);

/**
 * Gemini Helium via Antigravity CLI (`agy`), automatically falling back to gpt-6.2-sol via Codex CLI
 * when Gemini usage is exhausted or `agy` is unavailable.
 */
export const createCliAdvisor = ({ readAttachment, agyExecutable = null, ...cli }: CliAdvisorOptions): PatternAdvisor => {
  const gpt = sendWithCli(cli);
  if (!agyExecutable) return createAdvisorWith(gpt, readAttachment);
  const agy = { ...cli, executable: agyExecutable };
  return withThoughts(createAdvisorWith(sendWithFallback(sendWithAgyCli(agy), gpt), readAttachment), thinkWithAgy(agy));
};
