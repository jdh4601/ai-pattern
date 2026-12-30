#!/usr/bin/env node
// Stands in for the Codex CLI. It speaks the app server protocol and the `codex exec` JSONL format, and never uses the network.
import { appendFileSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

import { replyTo } from './replies.mjs';

const argv = process.argv.slice(2);
const emit = (message) => console.log(JSON.stringify(message));
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const log = (text, images, way) => {
  if (process.env.FAKE_CODEX_LOG) appendFileSync(process.env.FAKE_CODEX_LOG, `${JSON.stringify({ text, images, way })}\n`);
};
const failureFor = (text) => {
  if (text.includes('연결을 끊어')) return 'Unable to connect to server (ENOTFOUND)';
  return text.includes('한도를 넘겨') ? 'You have hit your usage limit' : null;
};

const runExec = async () => {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString('utf8');
  log(text, argv.filter((_, i) => argv[i - 1] === '-i'), 'exec');
  const message = failureFor(text);
  if (message) { emit({ type: 'turn.failed', error: { message } }); process.exit(1); }
  const reply = replyTo(text, readFileSync(argv[argv.indexOf('--output-schema') + 1], 'utf8'));
  emit({ type: 'item.completed', item: { id: 'item_1', type: 'agent_message', text: JSON.stringify(reply), phase: 'final_answer' } });
  emit({ type: 'turn.completed', usage: { input_tokens: 100, output_tokens: 50 } });
};

/** "천천히" makes the answer slow enough for a test to look at it while it is written. */
const answer = async ({ input, outputSchema }) => {
  const [{ text }, ...images] = input;
  log(text, images.map(({ path }) => path), 'app-server');
  const message = failureFor(text);
  if (message) { emit({ method: 'turn/completed', params: { turn: { status: 'failed', error: { message } } } }); return; }
  const { evidence, ...rest } = replyTo(text, JSON.stringify(outputSchema));
  const reply = JSON.stringify({ evidence, ...rest });
  const item = { type: 'agentMessage', id: 'm', phase: 'final_answer' };
  emit({ method: 'item/started', params: { item: { ...item, text: '' } } });
  for (let i = 0; i < reply.length; i += 10) {
    emit({ method: 'item/agentMessage/delta', params: { itemId: 'm', delta: reply.slice(i, i + 10) } });
    if (text.includes('천천히')) await wait(60);
  }
  emit({ method: 'item/completed', params: { item: { ...item, text: reply } } });
  emit({
    method: 'thread/tokenUsage/updated',
    params: {
      threadId: 't',
      turnId: 'turn-1',
      tokenUsage: {
        total: { totalTokens: 12_920, inputTokens: 11_000, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 1_920, reasoningOutputTokens: 0 },
        last: { totalTokens: 12_920, inputTokens: 11_000, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 1_920, reasoningOutputTokens: 0 },
        modelContextWindow: 258_400,
      },
    },
  });
  emit({ method: 'turn/completed', params: { turn: { status: 'completed', error: null } } });
};

const RESULTS = {
  initialize: {},
  'thread/start': { thread: { id: 't' }, model: 'gpt-6.2-sol', approvalPolicy: 'never', modelProvider: 'openai', sandbox: { type: 'readOnly' } },
  'mcpServerStatus/list': { data: [] },
  'turn/start': {},
};
const runServer = () => createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id !== undefined) emit({ id, result: RESULTS[method] });
  if (method === 'turn/start') void answer(params);
});

if (argv[0] === 'mcp') emit([]);
else if (argv[0] === 'app-server') runServer();
else await runExec();
