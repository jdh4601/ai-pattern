import { z } from 'zod';

import { EMPTY_OUTCOME, withAgentMessage } from './cli-result';
import type { CliOutcome } from './cli-result';
import { EFFORT, MODEL } from './codex-options';
import { readCodexServerUsage } from './usage';

export interface CodexQuestion { prompt: string; images: readonly string[]; schema: object }

/** Where a conversation with `codex app-server` stands. */
export interface ServerSession {
  threadId: string;
  model: string;
  hasAsked: boolean;
  /** Something is not as expected, so this way of asking must not be used. */
  isUnusable: boolean;
  outcome: CliOutcome;
  /** Notes about the progress, which are not part of the answer. */
  commentaryIds: readonly string[];
  itemId: string;
  text: string;
}
export const NEW_SESSION: ServerSession = {
  threadId: '', model: MODEL, hasAsked: false, isUnusable: false, outcome: EMPTY_OUTCOME, commentaryIds: [], itemId: '', text: '',
};
export interface Step { session: ServerSession; send: readonly object[] }

const ID = { initialize: 1, thread: 2, servers: 3, turn: 4 } as const;
/** Any other item means that the model used a tool. */
const HARMLESS_ITEMS: ReadonlySet<string> = new Set(['userMessage', 'reasoning', 'agentMessage', 'plan', 'contextCompaction']);

export const FIRST_MESSAGE = { id: ID.initialize, method: 'initialize', params: { clientInfo: { name: 'desktop-app', version: '1' } } };

const START_THREAD = {
  id: ID.thread, method: 'thread/start',
  params: { model: MODEL, modelProvider: 'openai', ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never' },
};

const response = z.object({ id: z.number(), result: z.unknown() }).refine((value) => value.result !== undefined);
const lockedThread = z.object({
  thread: z.object({ id: z.string().min(1) }),
  model: z.string().min(1).optional(),
  modelProvider: z.literal('openai'), approvalPolicy: z.literal('never'), sandbox: z.object({ type: z.literal('readOnly') }),
});
const noTools = z.object({
  data: z.array(z.object({ tools: z.record(z.string(), z.unknown()).refine((tools) => Object.keys(tools).length === 0) })),
  nextCursor: z.null().optional(),
});
const notification = z.object({ method: z.string(), params: z.unknown(), id: z.undefined().optional() });
const itemParams = z.object({ item: z.object({
  type: z.string(), id: z.string().default(''), text: z.string().default(''), phase: z.string().nullish(),
}) });
const deltaParams = z.object({ itemId: z.string(), delta: z.string() });
const errorParams = z.object({ error: z.object({ message: z.string() }) });
const turnParams = z.object({ turn: z.object({ status: z.string(), error: z.object({ message: z.string() }).nullish() }) });

const unusable = (session: ServerSession): Step => ({ session: { ...session, isUnusable: true }, send: [] });
const stay = (session: ServerSession): Step => ({ session, send: [] });

const askQuestion = (threadId: string, { prompt, images, schema }: CodexQuestion): object => ({
  id: ID.turn, method: 'turn/start',
  params: {
    threadId, effort: EFFORT, outputSchema: schema,
    input: [{ type: 'text', text: prompt }, ...images.map((path) => ({ type: 'localImage', path }))],
  },
});

const onResponse = (session: ServerSession, id: number, result: unknown, question: CodexQuestion): Step => {
  if (id === ID.initialize) return { session, send: [{ method: 'initialized' }, START_THREAD] };
  if (id === ID.thread) {
    const thread = lockedThread.safeParse(result);
    if (!thread.success) return unusable(session);
    const threadId = thread.data.thread.id;
    const model = thread.data.model ?? session.model;
    return { session: { ...session, threadId, model }, send: [{ id: ID.servers, method: 'mcpServerStatus/list', params: {} }] };
  }
  if (id === ID.servers) {
    if (!noTools.safeParse(result).success) return unusable(session);
    return { session: { ...session, hasAsked: true }, send: [askQuestion(session.threadId, question)] };
  }
  return stay(session);
};

const onItem = (session: ServerSession, isCompleted: boolean, params: unknown): Step => {
  const parsed = itemParams.safeParse(params);
  if (!parsed.success || !HARMLESS_ITEMS.has(parsed.data.item.type)) return unusable(session);
  const { type, id, text, phase } = parsed.data.item;
  if (type !== 'agentMessage') return stay(session);
  if (isCompleted) return stay({ ...session, outcome: withAgentMessage(session.outcome, text, phase ?? undefined) });
  return stay(phase === 'commentary' ? { ...session, commentaryIds: [...session.commentaryIds, id] } : session);
};

const onDelta = (session: ServerSession, params: unknown): Step => {
  const parsed = deltaParams.safeParse(params);
  if (!parsed.success || session.commentaryIds.includes(parsed.data.itemId)) return stay(session);
  const { itemId, delta } = parsed.data;
  return stay({ ...session, itemId, text: itemId === session.itemId ? session.text + delta : delta });
};

const onTurnEnd = (session: ServerSession, params: unknown): Step => {
  const parsed = turnParams.safeParse(params);
  const { outcome } = session;
  if (parsed.success && parsed.data.turn.status === 'completed') return stay({ ...session, outcome: { ...outcome, completed: true } });
  const errorMessage = (parsed.success ? parsed.data.turn.error?.message : undefined) ?? outcome.errorMessage;
  return stay({ ...session, outcome: { ...outcome, failed: true, errorMessage } });
};

const onNotification = (session: ServerSession, method: string, params: unknown): Step => {
  switch (method) {
    case 'item/started': return onItem(session, false, params);
    case 'item/completed': return onItem(session, true, params);
    case 'item/agentMessage/delta': return onDelta(session, params);
    case 'thread/tokenUsage/updated': {
      const usage = readCodexServerUsage(params, session.model);
      return stay(usage ? { ...session, outcome: { ...session.outcome, usage } } : session);
    }
    case 'turn/completed': return onTurnEnd(session, params);
    case 'error': {
      const parsed = errorParams.safeParse(params);
      return stay(parsed.success ? { ...session, outcome: { ...session.outcome, errorMessage: parsed.data.error.message } } : session);
    }
    default: return stay(session);
  }
};

const parseLine = (line: string): unknown => {
  try {
    return JSON.parse(line);
  } catch {
    return null; // A notice that is not part of the protocol.
  }
};

/** The next state after one line, and what to send back. A refused request and a question of the server both end this way of asking. */
export const readServerLine = (session: ServerSession, line: string, question: CodexQuestion): Step => {
  const message = parseLine(line);
  if (message === null || typeof message !== 'object') return stay(session);
  const answer = response.safeParse(message);
  if (answer.success) return onResponse(session, answer.data.id, answer.data.result, question);
  const event = notification.safeParse(message);
  return event.success ? onNotification(session, event.data.method, event.data.params) : unusable(session);
};
