import type Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';

import type { SolutionAdvice, SymptomAnalysis } from '../shared/ai';
import { err, ok } from '../shared/result';
import type { Result } from '../shared/result';
import { hideUnsupportedNumbers } from './evidence';
import { removeNumbersFromTitle } from './reason';

const hasEachOnce = (actual: readonly string[], expected: readonly string[]): boolean =>
  actual.length === expected.length && new Set(actual).size === actual.length
  && expected.every((item) => actual.includes(item));

const hasUnique = (items: readonly string[]): boolean => new Set(items).size === items.length;

const text = z.string().trim().min(1);
const amount = z.number().positive().describe('조정량. 단위는 mm이고 0보다 커야 한다.');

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
  canModify: z.boolean().describe('현재 도면 자동 수정 엔진(앞목 올리기·목너비 줄이기·카라 길이 맞춤)으로 안전하게 수정 가능한 항목일 때만 true.'),
});

const analysisSchema = z.object({
  conversationTitle: text.describe('대화 목록에 표시할 짧은 제목'),
  heading: text.describe('진단 화면 상단에 표시할 질문 맞춤형 제목 (예: 암홀·소매 불편 원인 진단, 카라 남음 주름 원인 분석)'),
  intro: text.describe('사용자의 질문과 현재 DXF 치수를 종합한 핵심 답변 1~2문장. 불가능하거나 모순된 요청이면 이유를 바로 설명한다.'),
  symptoms: z
    .array(symptomItem)
    .refine((items) => items.length >= 1 && items.length <= 5, '진단 항목은 1개에서 5개 사이여야 합니다')
    .refine((items) => hasUnique(items.map(({ id }) => id)), '진단 항목 id는 서로 달라야 합니다')
    .describe('질문과 패턴에 맞는 동적 진단 항목 1~5개를 관련도가 높은 순서로 적는다.'),
  evidence,
});

const proposalItem = z.object({
  adjustment: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('raise-front-neck'), mm: amount }),
    z.object({ kind: z.literal('narrow-neck'), mm: amount }),
    z.object({ kind: z.literal('match-collar') }),
  ]),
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
  summary: text.describe('제안 전략 요약. 안전하게 적용할 수정안이 없으면(proposals가 빈 배열) 왜 자동 수정이 불가능한지와 대안을 설명한다.'),
  proposals: z
    .array(proposalItem)
    .refine((items) => items.length <= 3, '해결안은 최대 3개까지 제안할 수 있습니다')
    .refine((items) => hasUnique(items.map(({ adjustment }) => adjustment.kind)), '같은 종류의 해결안은 한 번씩만 제안해야 합니다')
    .describe('현재 패턴과 질문 조건에 실제로 적합하고 정합성에 맞는 해결안 0~3개를 추천 순서대로 적는다. 모순·불가능 요청이면 빈 배열을 반환한다.'),
  evidence,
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
  const usedIds = parsed.data.evidence.map(({ attachmentId }) => attachmentId);
  if (!hasEachOnce(usedIds, attachmentIds)) return err('첨부 자료가 근거에 한 번씩 있어야 합니다');
  return ok(parsed.data);
};

const filterNumbers = (value: string, knownSource: string | undefined): string =>
  knownSource === undefined ? value : hideUnsupportedNumbers(value, knownSource);

/** The error is a short Korean description of what was wrong with the reply. */
export const parseAnalysis = (
  source: string, attachmentIds: readonly string[], knownSource?: string,
): Result<SymptomAnalysis, string> => {
  const reply = parseReply(analysisSchema, source, attachmentIds);
  if (!reply.ok) return reply;
  const { conversationTitle, heading, intro, symptoms } = reply.value;
  return ok({
    ...reply.value,
    conversationTitle: removeNumbersFromTitle(conversationTitle),
    heading: filterNumbers(heading, knownSource) || heading,
    intro: filterNumbers(intro, knownSource) || intro,
    symptoms: symptoms.map((item) => ({
      ...item,
      summary: filterNumbers(item.summary, knownSource) || item.summary,
      checkPoint: filterNumbers(item.checkPoint, knownSource) || item.checkPoint,
    })),
  });
};

export const parseAdvice = (
  source: string, attachmentIds: readonly string[], knownSource?: string,
): Result<SolutionAdvice, string> => {
  const reply = parseReply(adviceSchema, source, attachmentIds);
  if (!reply.ok) return reply;
  const { summary, proposals } = reply.value;
  return ok({
    ...reply.value,
    summary: filterNumbers(summary, knownSource) || summary,
    proposals: proposals.map((proposal) => ({
      ...proposal,
      guide: filterNumbers(proposal.guide, knownSource) || proposal.guide,
      description: proposal.description
        .map((line) => filterNumbers(line, knownSource))
        .filter((line) => line !== ''),
      appliedSummary: filterNumbers(proposal.appliedSummary, knownSource) || proposal.appliedSummary,
      reason: filterNumbers(proposal.reason, knownSource),
    })),
  });
};
