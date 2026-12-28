import { z } from 'zod';

import { SYMPTOM_IDS } from '../shared/ai';
import type { EdgeRef, PatternEngine } from '../shared/pattern';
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
  version: z.literal(1),
  fileName: z.string(),
  edges: z.array(z.object({ pieceId: z.string(), edgeId: z.string() })),
  question: z.object({ text: z.string(), selectionLabels: z.array(z.string()) }),
  analysis: z.object({
    conversationTitle: z.string(),
    symptoms: z.array(z.object({ id: z.enum(SYMPTOM_IDS), reason: z.string() })),
    evidence,
  }),
  proposals: z.array(z.object({ adjustment, reason: z.string() })),
  index: z.number().int().min(0),
});
type Snapshot = z.infer<typeof snapshotSchema>;

export function toSnapshot(state: AppState, edges: readonly EdgeRef[]): Snapshot | null {
  const step = state.step.name === 'applied' ? state.step.from : state.step;
  if (!state.document || (step.name !== 'symptoms' && step.name !== 'solutions')) return null;
  const { question, analysis } = step;
  return {
    version: 1,
    fileName: state.document.fileName,
    edges: [...edges],
    // Attachment ids are only valid while the app that issued them is running.
    question: { text: question.text, selectionLabels: [...question.selectionLabels] },
    analysis: { ...analysis, symptoms: [...analysis.symptoms], evidence: [...analysis.evidence] },
    proposals: step.name === 'solutions'
      ? step.cards.map(({ preview, reason }) => ({ adjustment: preview.adjustment, reason: reason ?? '' })) : [],
    index: step.name === 'solutions' ? step.index : 0,
  };
}

export function restoreStep(
  engine: Pick<PatternEngine, 'preview'>, document: NonNullable<AppState['document']>, saved: unknown,
): Result<{ step: SettledStep; edges: readonly EdgeRef[] }, string> {
  const parsed = snapshotSchema.safeParse(saved);
  if (!parsed.success) return err('저장된 대화를 읽지 못했습니다.');
  const { fileName, edges, analysis, proposals, index } = parsed.data;
  if (fileName !== document.fileName) return err(`${fileName}에서 나눈 대화입니다. 해당 파일을 먼저 열어 주세요.`);
  const question = { ...parsed.data.question, attachments: [] };
  const { cards } = toSolutionCards(engine, document.session, { proposals, evidence: [] });
  const step: SettledStep = cards.length > 0
    ? { name: 'solutions', question, analysis, cards, index: Math.min(index, cards.length - 1) }
    : { name: 'symptoms', question, analysis };
  return ok({ step, edges });
}
