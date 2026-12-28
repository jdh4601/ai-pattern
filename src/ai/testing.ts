/** Test helpers. The real SDK runs against a fake `fetch`, so no request leaves the process. */
import Anthropic from '@anthropic-ai/sdk';

import type { PatternContext, SolutionAdvice, SolutionRequest, SymptomAnalysis } from '../shared/ai';

export const analysisReply: SymptomAnalysis = {
  conversationTitle: '카라 달림선 울음',
  symptoms: [
    { id: 'seam-wavy', reason: '목둘레가 카라보다 길어 이음선이 웁니다.' },
    { id: 'collar-stands-away', reason: '목둘레에 여유가 있어 카라가 뜰 수 있습니다.' },
    { id: 'collar-tip-drops', reason: '카라 끝의 처짐은 보이지 않습니다.' },
    { id: 'collar-sags-over-time', reason: '착용 기간에 대한 언급이 없습니다.' },
  ],
  evidence: [],
};

export const adviceReply: SolutionAdvice = {
  proposals: [
    { adjustment: { kind: 'raise-front-neck', mm: 5 }, reason: '앞목이 깊어 먼저 올립니다.' },
    { adjustment: { kind: 'narrow-neck', mm: 5 }, reason: '카라를 유지하고 싶을 때 적합합니다.' },
    { adjustment: { kind: 'match-collar' }, reason: '몸판을 유지하고 싶을 때 적합합니다.' },
  ],
  evidence: [],
};

export const context: PatternContext = {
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
};

export const solutionRequest: SolutionRequest = { ...context, symptomId: 'seam-wavy', analysis: analysisReply };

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
