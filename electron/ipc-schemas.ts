import { z } from 'zod';

import type { PatternContext, SolutionRequest, SymptomAnalysis } from '../src/shared/ai';
import type { DesktopApi } from '../src/shared/desktop';
import type { Adjustment, Measurements } from '../src/shared/pattern';
import { conversationId, conversationRecord } from './conversations';

export type DesktopHandlers = Omit<DesktopApi, 'onMenuCommand'>;

const id = z.string().min(1).max(200);
const mm = z.number();

const measurements = z.object({
  frontNeckHalf: mm, backNeckHalf: mm, neckTotal: mm, collarLength: mm, frontNeckDepth: mm,
  frontNeckWidth: mm, backNeckWidth: mm, frontShoulder: mm, backShoulder: mm, armholeTotal: mm,
}) satisfies z.ZodType<Measurements>;

const adjustment = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('raise-front-neck'), mm }),
  z.object({ kind: z.literal('narrow-neck'), mm }),
  z.object({ kind: z.literal('match-collar') }),
]) satisfies z.ZodType<Adjustment>;

const turn = z.object({
  question: z.string(),
  heading: z.string(),
  intro: z.string(),
  appliedTitle: z.string().optional(),
  appliedAdjustment: adjustment.optional(),
});

const context = z.object({
  question: z.string(),
  styleName: z.string(),
  size: z.string(),
  pieceNames: z.array(z.string()),
  selection: z.array(z.object({ label: z.string(), mm })),
  measurements,
  attachmentIds: z.array(id),
  history: z.array(turn).optional(),
}) satisfies z.ZodType<PatternContext>;

const analysis = z.object({
  conversationTitle: z.string(),
  heading: z.string(),
  intro: z.string(),
  symptoms: z.array(z.object({
    id: z.string().min(1),
    title: z.string(),
    summary: z.string(),
    checkPoint: z.string(),
    canModify: z.boolean(),
  })),
  evidence: z.array(z.object({ attachmentId: z.string(), note: z.string() })),
}) satisfies z.ZodType<SymptomAnalysis>;

const solutionRequest = context.extend({ symptomId: z.string().min(1), analysis }) satisfies z.ZodType<SolutionRequest>;

const nothing = z.tuple([]);

/** The arguments of each function the window may call. */
export const ARGUMENTS: { readonly [Name in keyof DesktopHandlers]: z.ZodType<Parameters<DesktopHandlers[Name]>> } = {
  openDxf: nothing,
  suggestExportName: z.tuple([id]),
  saveDxf: z.tuple([id, z.string().max(1000), z.string()]),
  pickAttachments: z.tuple([z.enum(['files', 'folder'])]),
  removeAttachment: z.tuple([id]),
  analyze: z.tuple([id, context]),
  propose: z.tuple([id, solutionRequest]),
  cancelAi: z.tuple([id]),
  hasApiKey: nothing,
  setApiKey: z.tuple([z.string().max(1000)]),
  clearApiKey: nothing,
  listConversations: nothing,
  loadConversation: z.tuple([conversationId]),
  saveConversation: z.tuple([conversationRecord]),
};
