import { z } from 'zod';

import type { PatternEngine } from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import { toSolutionCards } from './solutions';
import type { AppState, SettledStep } from './state';

const evidence = z.array(z.object({ attachmentId: z.string(), note: z.string() }));
const adjustment = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('raise-front-neck'), mm: z.number() }),
  z.object({ kind: z.literal('narrow-neck'), mm: z.number() }),
  z.object({ kind: z.literal('match-collar') }),
]);
/** Drawings and measurements are left out: they are recalculated from the open pattern. */
const snapshotSchema = z.object({
  version: z.literal(2),
  fileName: z.string(),
  edges: z.array(z.object({ pieceId: z.string(), edgeId: z.string() })),
  question: z.object({ text: z.string(), selectionLabels: z.array(z.string()), attachmentNames: z.array(z.string()) }),
  analysis: z.object({
    conversationTitle: z.string(),
    heading: z.string(),
    intro: z.string(),
    symptoms: z.array(z.object({
      id: z.string(),
      title: z.string(),
      summary: z.string(),
      checkPoint: z.string(),
      canModify: z.boolean(),
    })),
    evidence,
  }),
  summary: z.string(),
  proposals: z.array(z.object({
    adjustment,
    title: z.string(),
    guide: z.string(),
    description: z.array(z.string()),
    appliedSummary: z.string(),
    reason: z.string(),
  })),
  chosen: z.enum(['raise-front-neck', 'narrow-neck', 'match-collar']).nullable(),
});
type Snapshot = z.infer<typeof snapshotSchema>;

export function toSnapshot(state: AppState): Snapshot | null {
  const step = state.step.name === 'applied' ? state.step.from : state.step;
  if (!state.document || (step.name !== 'symptoms' && step.name !== 'solutions')) return null;
  const { question, analysis } = step;
  return {
    version: 2,
    fileName: state.document.fileName,
    edges: [...question.edges],
    // Attachment ids are only valid while the app that issued them is running.
    question: {
      text: question.text,
      selectionLabels: [...question.selectionLabels],
      attachmentNames: [...question.attachments.map(({ name }) => name), ...question.lostAttachments],
    },
    analysis: { ...analysis, symptoms: [...analysis.symptoms], evidence: [...analysis.evidence] },
    summary: step.name === 'solutions' ? step.summary : '',
    proposals: step.name === 'solutions'
      ? step.cards.map(({ preview, title, guide, description, appliedSummary, reason }) => ({
          adjustment: preview.adjustment,
          title,
          guide,
          description: [...description],
          appliedSummary,
          reason: reason ?? '',
        }))
      : [],
    chosen: step.name === 'solutions' ? step.cards[step.index]?.preview.adjustment.kind ?? null : null,
  };
}

export function restoreStep(
  engine: Pick<PatternEngine, 'preview'>, document: NonNullable<AppState['document']>, saved: unknown,
): Result<SettledStep, string> {
  const parsed = snapshotSchema.safeParse(saved);
  if (!parsed.success) return err('저장된 대화를 읽지 못했습니다.');
  const { fileName, edges, analysis, summary, proposals, chosen } = parsed.data;
  if (fileName !== document.fileName) return err(`${fileName}에서 나눈 대화입니다. 해당 파일을 먼저 열어 주세요.`);
  const { text, selectionLabels, attachmentNames } = parsed.data.question;
  const question = { text, selectionLabels, edges, attachments: [], lostAttachments: attachmentNames };
  const { cards } = toSolutionCards(engine, document.session, { summary, proposals, evidence: [] });
  if (cards.length === 0) return ok({ name: 'symptoms', question, analysis });
  const index = Math.max(0, cards.findIndex(({ preview }) => preview.adjustment.kind === chosen));
  return ok({ name: 'solutions', question, analysis, summary, cards, index, evidence: [] });
}
