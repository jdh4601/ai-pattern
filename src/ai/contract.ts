import type Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';

import type { DiagnosedSymptom, SolutionAdvice, SymptomAnalysis } from '../shared/ai';
import { err, ok } from '../shared/result';
import type { Result } from '../shared/result';
import { COLLAR_RATIO } from '../shared/collar';

const hasEachOnce = (actual: readonly string[], expected: readonly string[]): boolean =>
  actual.length === expected.length && new Set(actual).size === actual.length
  && expected.every((item) => actual.includes(item));

const hasUnique = (items: readonly string[]): boolean => new Set(items).size === items.length;

const MAX_SYMPTOMS = 5;
const MAX_OPTIONS = 4;

const text = z.string().trim().min(1);
const amount = z.number().positive().describe('조정량. 단위는 mm이고 0보다 커야 한다.');

const signedAmount = (name: string, direction = '늘리면 양수, 줄이면 음수다.') => z.number()
  .refine((value) => value !== 0, `${name}은 0이 아니어야 합니다`).describe(`${name}(mm). ${direction}`);

const evidence = z
  .array(z.object({
    attachmentId: z.string().describe('첨부 자료의 id를 그대로 적는다.'),
    note: text.describe('이 자료에서 확인한 내용과 판단에 반영한 방법'),
  }))
  .describe('모든 첨부 자료를 한 번씩 적는다. 첨부가 없으면 빈 배열이다.');

const symptomItem = z.object({
  id: text.describe('이 진단 항목을 구분하는 짧은 영문 슬러그 id (예: neck-collar-gap, shoulder-excess, armhole-tight).'),
  title: text.describe('질문과 도면 치수에 맞춘 구체적인 진단 항목 제목.'),
  summary: text.describe('이 항목이 원인인 이유 또는 질문에 대한 전문적인 판단 1~2문장.'),
  checkPoint: text.describe('패턴사가 도면이나 가봉에서 직접 확인할 구체적인 점검 포인트.'),
  canModify: z.boolean().describe("'이 도면에서 할 수 있는 수정'에 적힌 작업으로 안전하게 수정 가능한 항목일 때만 true. clarification이 있으면 답을 들은 뒤 자동 수정할 수 있는지로 정한다."),
  asksCollarTarget: z.boolean().default(false)
    .describe('카라 길이 맞춤(match-collar)을 해결책으로 다루는 항목이면 true. 목표 길이를 물을지는 앱이 정하므로 clarification은 null로 둔다.'),
  clarification: z.object({
    question: text.describe('사용자에게 되묻는 한 문장. 예: 암홀의 둘레와 깊이 중 어느 치수를 줄일까요?'),
    options: z.array(text).describe('바로 고를 수 있는 서로 다른 답 2~4개. 각각 짧은 한 문장으로 쓴다.'),
  }).nullable().default(null).describe('요청을 두 가지 이상으로 해석할 수 있어 답에 따라 수정 방법이 달라질 때만 적는다. 분명하면 null이다.'),
});

/** The evidence comes first, because the numbers in its notes decide which sentences may be shown while the rest is written. */
const analysisSchema = z.object({
  evidence,
  conversationTitle: text.describe('대화 목록에 표시할 짧은 제목'),
  heading: text.describe('진단 화면 상단에 표시할 질문 맞춤형 제목 (예: 암홀·소매 불편 원인 진단, 카라 남음 주름 원인 분석)'),
  intro: text.describe('질문에 대한 답변 본문. 질문에 맞는 길이와 구성으로 자유롭게 쓴다.'),
  symptoms: z
    .array(symptomItem)
    .refine((items) => hasUnique(items.map(({ id }) => id)), '진단 항목 id는 서로 달라야 합니다')
    .describe('사용자가 눌러 진행할 항목. 도면을 고칠 수 있거나 되물어야 할 때만 적는다. 답만 필요한 질문이면 빈 배열이다.'),
});

const fitPieces = z.array(text)
  .refine((names) => names.length >= 1 && hasUnique(names), '수정할 조각을 한 번씩 적어야 합니다')
  .describe('이 도면에서 해당 수정을 할 수 있다고 표시된 조각 이름만 그대로 적는다.');

const singleAdjustment = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('raise-front-neck'), mm: amount }),
  z.object({ kind: z.literal('narrow-neck'), mm: amount }),
  z.object({
    kind: z.literal('match-collar'),
    ratio: z.number().min(COLLAR_RATIO.min).max(COLLAR_RATIO.max)
      .describe('목표 카라 길이 ÷ 목둘레. 사용자가 말한 목표만 적는다. 96%는 0.96, 목둘레와 같게는 1이다.'),
  }),
  z.object({
    kind: z.literal('change-length'),
    mm: signedAmount('기장 조정량'),
    pieceNames: z.array(text)
      .refine((names) => names.length >= 1 && hasUnique(names), '기장을 바꿀 조각을 한 번씩 적어야 합니다')
      .describe("'기장을 바꿀 수 있는 조각'에 있는 이름을 그대로 적는다. 밑단이 이어지는 조각을 모두 적는다."),
  }),
  z.object({
    kind: z.literal('change-armhole'),
    basis: z.enum(['depth', 'girth']).describe('depth는 암홀 깊이, girth는 한쪽 암홀의 전체 둘레를 mm만큼 바꾼다.'),
    mm: signedAmount('암홀 조정량'),
  }),
  z.object({
    kind: z.literal('change-width'),
    part: z.enum(['body', 'sleeve']).describe('body는 몸판 품, sleeve는 소매통이다.'),
    basis: z.enum(['piece', 'girth']).describe('piece는 적은 조각마다 mm씩, girth는 완성된 전체 둘레를 mm만큼 바꾼다.'),
    mm: signedAmount('너비 조정량'),
    pieces: z.array(z.object({
      pieceName: text.describe('품 또는 소매통을 바꿀 수 있는 조각의 이름을 그대로 적는다.'),
      copies: z.number().int().min(1).max(20).describe('한 바퀴 둘레에 이 조각이 들어가는 장수'),
    }))
      .refine((pieces) => pieces.length >= 1 && hasUnique(pieces.map(({ pieceName }) => pieceName)), '너비를 바꿀 조각을 한 번씩 적어야 합니다'),
  }),
  z.object({ kind: z.literal('change-shoulder-slope'), mm: signedAmount('어깨 끝점 높이 조정량', '올리면 양수, 내리면 음수다.'), pieceNames: fitPieces }),
  z.object({ kind: z.literal('shift-shoulder-seam'), mm: signedAmount('어깨선 이동량', '앞으로 양수, 뒤로 음수다.'),
    pieceNames: fitPieces.refine((names) => names.length === 2, '앞판과 뒤판을 함께 적어야 합니다') }),
  z.object({ kind: z.literal('change-body-balance'), mm: signedAmount('가슴 위쪽 기장 조정량'), pieceNames: fitPieces }),
  z.object({ kind: z.literal('change-sleeve-cap'), mm: signedAmount('소매산 높이 조정량', '올리면 양수, 내리면 음수다.'), pieceNames: fitPieces }),
]);

const adjustment = z.union([
  singleAdjustment,
  z.object({ kind: z.literal('compound'), steps: z.array(singleAdjustment)
    .refine((steps) => steps.length >= 2 && steps.length <= 4, '묶음 수정은 2~4개여야 합니다')
    .describe('실제로 가능한 개별 수정을 적용할 순서대로 2~4개 적는다.') }),
]);

const proposalItem = z.object({
  adjustment,
  title: text.describe('이 수정안의 핵심을 드러내는 짧은 한국어 제목.'),
  guide: text.describe('이 수정안의 방향과 특성을 요약하는 한 줄 안내.'),
  description: z
    .array(text)
    .refine((lines) => lines.length >= 1 && lines.length <= 3, '설명은 1~3줄이어야 합니다')
    .describe('무엇을 어떻게 바꾸고 무엇을 유지하는지 설명하는 1~3개의 짧은 문장.'),
  appliedSummary: text.describe('이 수정안을 도면에 적용한 뒤 표시할 완료 요약 1~2문장.'),
  reason: text.describe('이 순서로 권하는 이유나 주의사항 1문장.'),
});

const adviceSchema = z.object({
  evidence,
  summary: text.describe('제안 전략 요약. 안전하게 적용할 수정안이 없으면(proposals가 빈 배열) 왜 자동 수정이 불가능한지와 대안을 설명한다.'),
  proposals: z
    .array(proposalItem)
    .describe('현재 패턴과 질문 조건에 실제로 적합하고 정합성에 맞는 해결안을 추천 순서대로 적는다. 개수 상한은 없다. 사용자가 개수를 말하면 그 수를 목표로 하고, 말하지 않으면 꼭 필요한 안만(보통 1~3개) 적는다. 근거 없는 안으로 채우지 않으며, 요청한 수를 못 채우면 summary에 이유를 쓴다. 모순·불가능 요청이면 빈 배열을 반환한다.'),
});

/** Without the SDK's `parse`, which would throw on cut-off JSON before `stop_reason` can be read. */
const toOutputFormat = (schema: z.ZodType): Anthropic.JSONOutputFormat => ({
  type: 'json_schema',
  schema: zodOutputFormat(schema).schema,
});

export const ANALYSIS_FORMAT = toOutputFormat(analysisSchema);
export const ADVICE_FORMAT = toOutputFormat(adviceSchema);

const parseJson = (source: string): unknown => {
  try {
    return JSON.parse(source);
  } catch {
    return undefined;
  }
};

const describeIssue = (issue: z.core.$ZodIssue | undefined): string => {
  if (issue?.code === 'custom') return issue.message;
  const path = issue?.path.join('.') ?? '';
  return path === '' ? 'JSON 형식이 아닙니다' : `${path} 항목이 올바르지 않습니다`;
};

const parseReply = <T extends { evidence: { attachmentId: string }[] }>(
  schema: z.ZodType<T>, source: string, attachmentIds: readonly string[],
): Result<T, string> => {
  const parsed = schema.safeParse(parseJson(source));
  if (!parsed.success) return err(describeIssue(parsed.error.issues[0]));
  if (attachmentIds.length === 0) return ok({ ...parsed.data, evidence: [] });
  const usedIds = parsed.data.evidence.map(({ attachmentId }) => attachmentId);
  if (!hasEachOnce(usedIds, attachmentIds)) return err('첨부 자료가 근거에 한 번씩 있어야 합니다');
  return ok(parsed.data);
};

/** A question without a real choice is left out, because the diagnosis itself is still useful. */
const withUsableQuestion = ({ clarification, asksCollarTarget, ...rest }: z.infer<typeof symptomItem>): DiagnosedSymptom => {
  const symptom = { ...rest, ...(asksCollarTarget ? { asksCollarTarget } : {}) };
  const options = [...new Set(clarification?.options)].slice(0, MAX_OPTIONS);
  return clarification && options.length >= 2 ? { ...symptom, clarification: { question: clarification.question, options } } : symptom;
};

/** The error is a short Korean description of what was wrong with the reply. */
export const parseAnalysis = (source: string, attachmentIds: readonly string[]): Result<SymptomAnalysis, string> => {
  const reply = parseReply(analysisSchema, source, attachmentIds);
  return reply.ok ? ok({ ...reply.value, symptoms: reply.value.symptoms.slice(0, MAX_SYMPTOMS).map(withUsableQuestion) }) : reply;
};

/** Repeated proposals are dropped, best first, without capping how many distinct solutions may be offered. */
export const parseAdvice = (source: string, attachmentIds: readonly string[]): Result<SolutionAdvice, string> => {
  const reply = parseReply(adviceSchema, source, attachmentIds);
  if (!reply.ok) return reply;
  const keys = reply.value.proposals.map(({ adjustment }) => JSON.stringify(adjustment));
  const proposals = reply.value.proposals.filter((_, i) => keys.indexOf(keys[i]!) === i);
  return ok({ ...reply.value, proposals });
};
