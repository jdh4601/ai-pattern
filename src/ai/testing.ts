/** Test helpers. The real SDK runs against a fake `fetch`, so no request leaves the process. */
import Anthropic from '@anthropic-ai/sdk';

import type { PatternContext, SolutionAdvice, SolutionRequest, SymptomAnalysis } from '../shared/ai';

export const analysisReply: SymptomAnalysis = {
  conversationTitle: '카라 달림선 울음',
  heading: '카라 달림선 당김 원인 분석',
  intro: '목둘레가 카라보다 길어 봉제 시 당김으로 달림선이 울고 있습니다.',
  symptoms: [
    {
      id: 'neck-collar-tension',
      title: '목둘레와 카라 길이 불일치',
      summary: '목둘레가 카라보다 길어 이음선이 웁니다.',
      checkPoint: '목둘레 전체 길이와 카라 달림선 길이를 비교해 보세요.',
      canModify: true,
    },
    {
      id: 'fabric-recovery',
      title: '원단 복원력 및 심지 점검',
      summary: '착용 중 늘어짐은 원단 복원력과 심지 강성에 영향을 받습니다.',
      checkPoint: '카라 원단과 심지의 신축 회복 상태를 확인하세요.',
      canModify: true,
    },
  ],
  evidence: [],
};

export const adviceReply: SolutionAdvice = {
  summary: '현재 목둘레가 카라보다 길어 앞목 보정, 목너비 축소, 카라 길이 맞춤 순으로 제안합니다.',
  proposals: [
    {
      adjustment: { kind: 'raise-front-neck', mm: 5 },
      title: '앞목 깊이 올려 카라 당김 완화',
      guide: '목둘레와 카라 차이를 유지하며 앞목을 보정합니다',
      description: ['앞중심 목점을 올려 앞목 처짐을 줄입니다.', '줄어든 목둘레만큼 카라도 함께 조정합니다.'],
      appliedSummary: '앞목 깊이와 카라 길이를 연동해 보정했습니다.',
      reason: '앞목이 깊어 먼저 올립니다.',
    },
    {
      adjustment: { kind: 'narrow-neck', mm: 5 },
      title: '목너비를 줄여 목둘레 축소',
      guide: '카라 길이는 유지하고 목둘레 차이를 좁힙니다',
      description: ['앞뒤 옆목점을 안쪽으로 옮겨 목둘레를 줄입니다.', '어깨 끝점과 암홀은 유지합니다.'],
      appliedSummary: '목너비를 줄여 목둘레와 카라 길이 차이를 좁혔습니다.',
      reason: '카라를 유지하고 싶을 때 적합합니다.',
    },
    {
      adjustment: { kind: 'match-collar', ratio: 1 },
      title: '카라 길이를 목둘레에 직접 맞춤',
      guide: '몸판은 그대로 두고 카라만 조정합니다',
      description: ['몸판 치수는 유지하고 카라 길이를 늘려 맞춥니다.'],
      appliedSummary: '몸판은 유지하고 카라 길이만 목둘레에 맞췄습니다.',
      reason: '몸판을 유지하고 싶을 때 적합합니다.',
    },
  ],
  evidence: [],
};

/** A reply that passes the advisor unchanged: a collar card needs a target that the user named. */
export const neckAdviceReply = {
  ...adviceReply,
  proposals: adviceReply.proposals.filter(({ adjustment }) => adjustment.kind !== 'match-collar'),
};

export const context = {
  question: '카라 다는 선이 울어요. 앞목을 7mm 올리고 싶어요.',
  styleName: 'SAMPLE-1',
  size: '50',
  pieceNames: ['FRONT', 'BACK', 'COLLAR'],
  selection: [{ label: '앞목둘레', mm: 123.4 }],
  measurements: {
    frontNeckHalf: 130, backNeckHalf: 101, neckTotal: 462, collarLength: 440, frontNeckDepth: 81,
    frontNeckWidth: 78, backNeckWidth: 89, frontShoulder: 147, backShoulder: 146, armholeTotal: 515,
  },
  attachmentIds: [],
} satisfies PatternContext;

export const solutionRequest: SolutionRequest = {
  ...context,
  symptomId: 'neck-collar-tension',
  analysis: analysisReply,
};

interface Reply { text?: string; stopReason?: string }

const sse = (event: { type: string }): string => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;

export const messageEvents = ({ text = '', stopReason = 'end_turn' }: Reply): string[] => [
  sse({ type: 'message_start', message: {
    id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [],
    stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
  } } as { type: string }),
  sse({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } as { type: string }),
  sse({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } as { type: string }),
  sse({ type: 'content_block_stop', index: 0 } as { type: string }),
  sse({ type: 'message_delta', delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 1 } } as { type: string }),
  sse({ type: 'message_stop' }),
];

export const streamOf = (body: BodyInit): Response =>
  new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });

export const replyWith = (reply: Reply): Response => streamOf(messageEvents(reply).join(''));

export const streamErrorOf = (type: string): Response =>
  streamOf(messageEvents({}).slice(0, 2).join('') + sse({ type: 'error', error: { type, message: 'test' } } as { type: string }));

export const httpError = (status: number, type: string, errorCode?: string): Response =>
  new Response(JSON.stringify({
    type: 'error',
    error: { type, message: 'test', ...(errorCode ? { details: { error_code: errorCode } } : {}) },
  }), { status, headers: { 'content-type': 'application/json' } });

export interface FakeClient { client: Anthropic; bodies: Anthropic.MessageStreamParams[] }

export const createFakeClient = (respond: () => Response | Promise<Response>): FakeClient => {
  const bodies: Anthropic.MessageStreamParams[] = [];
  const client = new Anthropic({
    apiKey: 'test-key',
    authToken: null,
    baseURL: 'http://fake.invalid',
    maxRetries: 0,
    fetch: async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)) as Anthropic.MessageStreamParams);
      init?.signal?.throwIfAborted();
      return respond();
    },
  });
  return { client, bodies };
};
