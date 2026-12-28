import type Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';

import { SYMPTOM_IDS } from '../shared/ai';
import type { SolutionAdvice, SymptomAnalysis } from '../shared/ai';
import type { Adjustment } from '../shared/pattern';
import { err, ok } from '../shared/result';
import type { Result } from '../shared/result';
import { hideSentencesWithNumbers, removeNumbersFromTitle } from './reason';

const ADJUSTMENT_KINDS = ['raise-front-neck', 'narrow-neck', 'match-collar'] as const satisfies readonly Adjustment['kind'][];

const hasEachOnce = (actual: readonly string[], expected: readonly string[]): boolean =>
  actual.length === expected.length && new Set(actual).size === actual.length
  && expected.every((item) => actual.includes(item));

const text = z.string().trim().min(1);
const amount = z.number().positive().describe('조정량. 단위는 mm이고 0보다 커야 한다. 상한은 없다.');

const evidence = z
  .array(z.object({
    attachmentId: z.string().describe('첨부 자료의 id를 그대로 적는다.'),
    note: text.describe('이 자료에서 확인한 내용과 판단에 반영한 방법'),
  }))
  .describe('모든 첨부 자료를 한 번씩 적는다. 첨부가 없으면 빈 배열이다.');

const analysisSchema = z.object({
  conversationTitle: text.describe('대화 목록에 표시할 짧은 제목'),
  symptoms: z
    .array(z.object({ id: z.enum(SYMPTOM_IDS), reason: text }))
    .refine((items) => hasEachOnce(items.map(({ id }) => id), SYMPTOM_IDS), '증상 네 가지가 한 번씩 있어야 합니다')
    .describe('네 가지 증상을 가능성이 높은 순서로 한 번씩 적는다.'),
  evidence,
});

const adviceSchema = z.object({
  proposals: z
    .array(z.object({
      adjustment: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('raise-front-neck'), mm: amount }),
        z.object({ kind: z.literal('narrow-neck'), mm: amount }),
        z.object({ kind: z.literal('match-collar') }),
      ]),
      reason: text,
    }))
    .refine(
      (items) => hasEachOnce(items.map(({ adjustment }) => adjustment.kind), ADJUSTMENT_KINDS),
      '해결안 세 종류가 하나씩 있어야 합니다',
    )
    .describe('세 종류의 해결안을 추천하는 순서로 하나씩 적는다.'),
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
    return undefined; // Fails schema validation below, which reports the error.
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

const withSafeReason = <T extends { reason: string }>(item: T): T =>
  ({ ...item, reason: hideSentencesWithNumbers(item.reason) });

/** The error is a short Korean description of what was wrong with the reply. */
export const parseAnalysis = (source: string, attachmentIds: readonly string[]): Result<SymptomAnalysis, string> => {
  const reply = parseReply(analysisSchema, source, attachmentIds);
  if (!reply.ok) return reply;
  const { conversationTitle, symptoms } = reply.value;
  return ok({
    ...reply.value,
    conversationTitle: removeNumbersFromTitle(conversationTitle),
    symptoms: symptoms.map(withSafeReason),
  });
};

export const parseAdvice = (source: string, attachmentIds: readonly string[]): Result<SolutionAdvice, string> => {
  const reply = parseReply(adviceSchema, source, attachmentIds);
  return reply.ok ? ok({ ...reply.value, proposals: reply.value.proposals.map(withSafeReason) }) : reply;
};
