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
      summary: '현재 목둘레가 카라보다 길어 당김을 줄이거나 카라 길이를 맞추는 세 가지 안을 제안합니다.',
      proposals: [
        {
          adjustment: { kind: 'raise-front-neck', mm: 5 },
          title: '앞목 중심을 올려 카라 당김 완화',
          guide: '목둘레와 카라 차이를 유지하며 앞목을 보정합니다',
          description: ['앞중심 목점을 올려 앞목 처짐을 줄입니다.', '줄어든 목둘레에 맞춰 카라 길이도 함께 조정합니다.'],
          appliedSummary: '앞목 깊이를 올리고 카라 길이를 연동해 보정했습니다.',
          reason: '앞목이 깊어 우선 보정합니다.',
        },
        {
          adjustment: { kind: 'narrow-neck', mm: 5 },
          title: '옆목너비를 줄여 목둘레 축소',
          guide: '카라 길이를 유지하면서 목둘레 차이를 줄입니다',
          description: ['앞뒤 옆목점을 안쪽으로 옮겨 목둘레를 줄입니다.', '어깨 끝점과 암홀은 유지합니다.'],
          appliedSummary: '목너비를 줄여 목둘레와 카라 길이 차이를 좁혔습니다.',
          reason: '카라를 유지할 때 적합합니다.',
        },
        {
          adjustment: { kind: 'match-collar' },
          title: '카라 길이를 목둘레에 직접 맞춤',
          guide: '몸판 치수를 유지하고 카라만 조정합니다',
          description: ['몸판 목둘레와 어깨선은 그대로 둡니다.', '카라 길이를 늘려 봉제선 길이를 일치시킵니다.'],
          appliedSummary: '몸판은 유지하고 카라 길이만 목둘레에 맞췄습니다.',
          reason: '몸판을 유지할 때 적합합니다.',
        },
      ],
      evidence,
    }
  : {
      conversationTitle: '카라 처짐 진단',
      heading: '카라 달림선 당김 및 처짐 진단',
      intro: '현재 목둘레가 카라 길이보다 길어 봉제선 당김이 발생하고 있습니다.',
      symptoms: [
        {
          id: 'neck-collar-tension',
          title: '카라 달림선 길이 불일치로 인한 울음',
          summary: '목둘레가 카라보다 길어 봉제 시 카라가 당겨지며 울 수 있습니다.',
          checkPoint: '목둘레와 카라 달림선의 실제 봉제 길이와 신축성을 확인하세요.',
          canModify: true,
        },
        {
          id: 'collar-stand-support',
          title: '카라 지지력 및 심지 강성 점검',
          summary: '원단 복원력이나 심지가 약하면 착용 중 카라가 처질 수 있습니다.',
          checkPoint: '카라 심지 두께와 원단 탄성 회복률을 확인하세요.',
          canModify: false,
        },
      ],
      evidence,
    };

console.log(JSON.stringify({ type: 'thread.started', thread_id: 'fake-thread' }));
console.log(JSON.stringify({ type: 'turn.started' }));
console.log(JSON.stringify({
  type: 'item.completed',
  item: { id: 'item_1', type: 'agent_message', text: JSON.stringify(reply), phase: 'final_answer' },
}));
console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 100, output_tokens: 50 } }));
