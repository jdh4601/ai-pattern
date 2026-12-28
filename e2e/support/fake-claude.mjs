#!/usr/bin/env node
// Stands in for the Claude CLI. It answers in the CLI's stream-json format and never uses the network.
import { appendFileSync } from 'node:fs';

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const { message } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
const text = message.content.filter(({ type }) => type === 'text').map((block) => block.text).join('\n');
const documents = message.content.flatMap(({ source }) => (source?.type === 'text' ? [source.data] : []));
if (process.env.FAKE_CLAUDE_LOG) {
  appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify({ types: message.content.map(({ type }) => type), text, documents })}\n`);
}
if (text.includes('연결을 끊어')) {
  console.error('API Error: Connection error. (ENOTFOUND)');
  process.exit(1);
}

const attachmentIds = [...text.matchAll(/첨부 자료 id="([^"]+)"/g)].map(([, id]) => id);
const evidence = attachmentIds.map((attachmentId) => ({ attachmentId, note: '메모에서 요청 내용을 확인했습니다.' }));
const schema = process.argv[process.argv.indexOf('--json-schema') + 1];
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
console.log(JSON.stringify({ type: 'system', subtype: 'init', model: 'claude-sonnet-5-6' }));
console.log(JSON.stringify({
  type: 'result', subtype: 'success', is_error: false, stop_reason: 'tool_use',
  result: JSON.stringify(reply), structured_output: reply,
}));
