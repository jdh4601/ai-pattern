#!/usr/bin/env node
// Stands in for the Codex CLI. It answers in the Codex JSONL format and never uses the network.
import { appendFileSync, readFileSync } from 'node:fs';

import { replyTo } from './replies.mjs';

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const stdin = Buffer.concat(chunks).toString('utf8');
const argv = process.argv.slice(2);
const schemaPath = argv[argv.indexOf('--output-schema') + 1];
const schema = schemaPath ? readFileSync(schemaPath, 'utf8') : '';
const images = [];
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i] === '-i' && argv[i + 1]) images.push(argv[i + 1]);
}

if (process.env.FAKE_CODEX_LOG) {
  appendFileSync(process.env.FAKE_CODEX_LOG, `${JSON.stringify({ text: stdin, images })}\n`);
}
if (stdin.includes('연결을 끊어')) {
  console.log(JSON.stringify({ type: 'turn.failed', error: { message: 'Unable to connect to server (ENOTFOUND)' } }));
  process.exit(1);
}

if (stdin.includes('한도를 넘겨')) {
  console.log(JSON.stringify({ type: 'turn.failed', error: { message: 'You have hit your usage limit' } }));
  process.exit(1);
}

const reply = replyTo(stdin, schema);
console.log(JSON.stringify({ type: 'thread.started', thread_id: 'fake-thread' }));
console.log(JSON.stringify({ type: 'turn.started' }));
console.log(JSON.stringify({
  type: 'item.completed',
  item: { id: 'item_1', type: 'agent_message', text: JSON.stringify(reply), phase: 'final_answer' },
}));
console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 100, output_tokens: 50 } }));
