#!/usr/bin/env node
// Stands in for the Antigravity CLI. It answers in its stream-json format and never uses the network.
import { appendFileSync, readFileSync } from 'node:fs';

import { replyTo } from './replies.mjs';

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const { message } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
const argv = process.argv.slice(2);
const read = (option) => readFileSync(argv[argv.indexOf(option) + 1], 'utf8');

if (process.env.FAKE_AGY_LOG) {
  appendFileSync(process.env.FAKE_AGY_LOG, `${JSON.stringify({ text: message.content, settings: JSON.parse(read('--settings')) })}\n`);
}
const structured = replyTo(message.content, argv.includes('--json-schema') ? read('--json-schema') : message.content.split('[응답 형식]')[1]);
console.log(JSON.stringify({ event: 'init' }));
console.log(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: JSON.stringify(structured) } }));
