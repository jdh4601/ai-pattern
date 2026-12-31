import path from 'node:path';

import { z } from 'zod';

import type { ContextUsage, PatternContext, SolutionRequest, SymptomAnalysis } from '../src/shared/ai';
import { COLLAR_RATIO } from '../src/shared/collar';
import type { DesktopApi } from '../src/shared/desktop';
import type { Adjustment, Measurements } from '../src/shared/pattern';
import { conversationId, conversationRecord } from './conversations';
import { directionsSchema, seamsSchema } from './file-notes';
import { makeVersionRecordSchema, versionScope } from './version-history';

/** The preload script turns dropped files into paths, which the page itself never sees. */
export type DesktopHandlers = Omit<DesktopApi, 'onMenuCommand' | 'onAiDraft' | 'attachDropped'> & {
  attachDropped(paths: readonly string[]): ReturnType<DesktopApi['attachDropped']>;
};

const id = z.string().min(1).max(200);
const mm = z.number().finite();
const positiveMm = z.number().finite().positive();

const measurements = z.object({
  frontNeckHalf: mm, backNeckHalf: mm, neckTotal: mm, collarLength: mm, frontNeckDepth: mm,
  frontNeckWidth: mm, backNeckWidth: mm, frontShoulder: mm, backShoulder: mm, armholeTotal: mm,
}) satisfies z.ZodType<Measurements>;

const fitAmount = mm.refine((value) => value !== 0);
const fitPieces = z.array(z.string().max(1000)).min(1).max(100);
const individualAdjustment = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('raise-front-neck'), mm: positiveMm }),
  z.object({ kind: z.literal('narrow-neck'), mm: positiveMm }),
  z.object({ kind: z.literal('match-collar'), ratio: z.number().min(COLLAR_RATIO.min).max(COLLAR_RATIO.max).optional() }),
  z.object({ kind: z.literal('change-length'), mm: mm.refine((value) => value !== 0), pieceNames: z.array(z.string().max(1000)).min(1).max(100) }),
  z.object({ kind: z.literal('change-armhole'), basis: z.enum(['depth', 'girth']), mm: mm.refine((value) => value !== 0) }),
  z.object({
    kind: z.literal('change-width'), part: z.enum(['body', 'sleeve']), basis: z.enum(['piece', 'girth']), mm: mm.refine((value) => value !== 0),
    pieces: z.array(z.object({ pieceName: z.string().max(1000), copies: z.number().int().min(1).max(100) })).min(1).max(100),
  }),
  z.object({ kind: z.literal('change-shoulder-slope'), mm: fitAmount, pieceNames: fitPieces }),
  z.object({ kind: z.literal('shift-shoulder-seam'), mm: fitAmount, pieceNames: fitPieces.length(2) }),
  z.object({ kind: z.literal('change-body-balance'), mm: fitAmount, pieceNames: fitPieces }),
  z.object({ kind: z.literal('change-sleeve-cap'), mm: fitAmount, pieceNames: fitPieces }),
]);
const adjustment = z.union([
  individualAdjustment,
  z.object({ kind: z.literal('compound'), steps: z.array(individualAdjustment).min(2).max(4) }),
]) satisfies z.ZodType<Adjustment>;

export const versionRecord = makeVersionRecordSchema(adjustment);

const turn = z.object({
  question: z.string().max(100_000),
  heading: z.string().max(2000),
  intro: z.string().max(20_000),
  appliedTitle: z.string().max(2000).optional(),
  appliedAdjustment: adjustment.optional(),
});

const line = z.object({ label: z.string().max(3000), mm });

const context = z.object({
  question: z.string().max(100_000),
  styleName: z.string().max(1000),
  size: z.string().max(1000),
  pieceNames: z.array(z.string().max(1000)).max(2000),
  pieceKinds: z.array(z.string().max(100).nullable()).max(2000).optional(),
  selection: z.array(line).max(500),
  measurements: measurements.nullable(),
  lines: z.array(line).max(500).optional(),
  lengthPieces: z.array(line).max(500).optional(),
  armhole: z.array(line).max(500).optional(),
  bodyWidthPieces: z.array(line).max(2000).optional(),
  sleeveWidthPieces: z.array(line).max(2000).optional(),
  shoulderSlopePieces: z.array(z.string().max(1000)).max(2000).optional(),
  shoulderSeamPairs: z.array(z.array(z.string().max(1000)).length(2)).max(2000).optional(),
  bodyBalancePieces: z.array(z.string().max(1000)).max(2000).optional(),
  sleeveCapPieces: z.array(z.string().max(1000)).max(2000).optional(),
  compoundAvailable: z.boolean().optional(),
  fittingRanges: z.array(z.object({
    change: z.string().max(100), pieces: z.array(z.array(z.string().max(1000)).max(2)).max(2000), plus: mm, minus: mm,
  })).max(500).optional(),
  refusedChanges: z.array(z.object({
    changes: z.array(z.string().max(100)).max(10), pieces: z.array(z.string().max(1000)).max(2000), reason: z.string().max(3000),
  })).max(500).optional(),
  attachmentIds: z.array(id).max(200),
  history: z.array(turn).max(50).optional(),
}) satisfies z.ZodType<PatternContext>;

export const contextUsage = z.object({
  model: z.string().min(1).max(200),
  usedTokens: z.number().int().positive(),
  contextWindow: z.number().int().positive().nullable(),
}) satisfies z.ZodType<ContextUsage>;

/** Strips invalid or extra fields from usage before it crosses IPC to the renderer. */
export const sanitizeAiReply = <T extends object>(value: T): T => {
  if (!('usage' in value) || value.usage === undefined) return value;
  const { usage, ...rest } = value as T & { usage?: unknown };
  const parsed = contextUsage.safeParse(usage);
  return (parsed.success ? { ...rest, usage: parsed.data } : rest) as T;
};

const analysis = z.object({
  conversationTitle: z.string().max(1000),
  heading: z.string().max(2000),
  intro: z.string().max(20_000),
  symptoms: z.array(z.object({
    id: z.string().min(1).max(200),
    title: z.string().max(2000),
    summary: z.string().max(20_000),
    checkPoint: z.string().max(20_000),
    canModify: z.boolean(),
    clarification: z.object({ question: z.string().max(4000), options: z.array(z.string().max(4000)).max(10) }).optional(),
  })).max(20),
  evidence: z.array(z.object({ attachmentId: z.string().max(200), note: z.string().max(20_000) })).max(200),
  usage: contextUsage.optional(),
}) satisfies z.ZodType<SymptomAnalysis>;

const solutionRequest = context.extend({ symptomId: z.string().min(1).max(200), analysis }) satisfies z.ZodType<SolutionRequest>;

const nothing = z.tuple([]);

/** The arguments of each function the window may call. */
export const ARGUMENTS: { readonly [Name in keyof DesktopHandlers]: z.ZodType<Parameters<DesktopHandlers[Name]>> } = {
  openDxf: nothing,
  listTemplates: nothing,
  openTemplateFolder: nothing,
  suggestExportName: z.tuple([id]),
  saveDxf: z.tuple([id, z.string().max(1000), z.string().max(60_000_000)]),
  saveDirections: z.tuple([id, directionsSchema]),
  saveSeams: z.tuple([id, seamsSchema]),
  pickAttachments: z.tuple([z.enum(['files', 'folder'])]),
  attachDropped: z.tuple([z.array(z.string().max(4096).refine((file) => path.isAbsolute(file))).min(1).max(1000)]),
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
  loadVersionHistory: z.tuple([id, versionScope]),
  appendVersion: z.tuple([id, versionScope, versionRecord]),
};
