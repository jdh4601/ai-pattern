#!/usr/bin/env node
// Stands in for the Codex CLI. It answers in the Codex JSONL format and never uses the network.
import { appendFileSync, readFileSync } from 'node:fs';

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

const attachmentIds = [...stdin.matchAll(/첨부 자료 id="([^"]+)"/g)].map(([, id]) => id);
const evidence = attachmentIds.map((attachmentId) => ({ attachmentId, note: '메모에서 요청 내용을 확인했습니다.' }));
const reply = schema.includes('raise-front-neck')
  ? {
      proposals: [
        { adjustment: { kind: 'raise-front-neck', mm: 5 }, reason: '앞목이 깊어 먼저 올립니다.' },
        { adjustment: { kind: 'narrow-neck', mm: 5 }, reason: '카라를 유지할 때 적합합니다.' },
        { adjustment: { kind: 'match-collar' }, reason: '몸판을 유지할 때 적합합니다.' },
      ],
      evidence,
    }
  : {
      conversationTitle: '카라 처짐',
      symptoms: ['seam-wavy', 'collar-tip-drops', 'collar-stands-away', 'collar-sags-over-time']
        .map((id) => ({ id, reason: '목둘레가 카라보다 깁니다.' })),
      evidence,
    };

console.log(JSON.stringify({ type: 'thread.started', thread_id: 'fake-thread' }));
console.log(JSON.stringify({ type: 'turn.started' }));
console.log(JSON.stringify({
  type: 'item.completed',
  item: { id: 'item_1', type: 'agent_message', text: JSON.stringify(reply), phase: 'final_answer' },
}));
console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 100, output_tokens: 50 } }));
