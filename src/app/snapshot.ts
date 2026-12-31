import { z } from 'zod';

import { COLLAR_RATIO } from '../shared/collar';
import type { Adjustment } from '../shared/pattern';
import type { ReadCard } from '../shared/ui';

const edges = z.array(z.object({ pieceId: z.string(), edgeId: z.string() }));
const evidence = z.array(z.object({ attachmentId: z.string(), note: z.string() }));
const amount = z.number().positive();
/** The screen finds the choice by its id. A plain answer has nothing to choose from. */
const hasUniqueIds = (items: readonly { id: string }[]): boolean =>
  new Set(items.map(({ id }) => id)).size === items.length;
const neckAdjustments = [
  z.object({ kind: z.literal('raise-front-neck'), mm: amount }),
  z.object({ kind: z.literal('narrow-neck'), mm: amount }),
  z.object({ kind: z.literal('match-collar'), ratio: z.number().min(COLLAR_RATIO.min).max(COLLAR_RATIO.max).optional() }),
] as const;
const fitAmount = z.number().refine((mm) => mm !== 0);
const fitPieces = z.array(z.string()).min(1);
const individualAdjustment = z.discriminatedUnion('kind', [
  ...neckAdjustments,
  z.object({ kind: z.literal('change-length'), mm: z.number().refine((mm) => mm !== 0), pieceNames: z.array(z.string()).min(1) }),
  z.object({ kind: z.literal('change-armhole'), basis: z.enum(['depth', 'girth']), mm: z.number().refine((mm) => mm !== 0) }),
  z.object({
    kind: z.literal('change-width'), part: z.enum(['body', 'sleeve']), basis: z.enum(['piece', 'girth']),
    mm: z.number().refine((mm) => mm !== 0),
    pieces: z.array(z.object({ pieceName: z.string(), copies: z.number().int().positive() })).min(1),
  }),
  z.object({ kind: z.literal('change-shoulder-slope'), mm: fitAmount, pieceNames: fitPieces }),
  z.object({ kind: z.literal('shift-shoulder-seam'), mm: fitAmount, pieceNames: fitPieces.length(2) }),
  z.object({ kind: z.literal('change-body-balance'), mm: fitAmount, pieceNames: fitPieces }),
  z.object({ kind: z.literal('change-sleeve-cap'), mm: fitAmount, pieceNames: fitPieces }),
]);
const adjustment = z.union([
  individualAdjustment,
  z.object({ kind: z.literal('compound'), steps: z.array(individualAdjustment).min(2).max(4) }),
]);

/** Copies the adjustment into the validated, mutable saved form. */
export const toSavedAdjustment = (change: Adjustment) => adjustment.parse(change);
/** The kinds that existed when only the kind was saved. */
const kind = z.enum(['raise-front-neck', 'narrow-neck', 'match-collar']);

/** Drawings are left out. The solutions on screen are recalculated from the open pattern. */
const snapshotV2Schema = z.object({
  version: z.literal(2),
  fileName: z.string(),
  edges,
  question: z.object({ text: z.string(), selectionLabels: z.array(z.string()), attachmentNames: z.array(z.string()) }),
  analysis: z.object({
    conversationTitle: z.string(),
    heading: z.string(),
    intro: z.string(),
    symptoms: z.array(z.object({
      id: z.string(), title: z.string(), summary: z.string(), checkPoint: z.string(), canModify: z.boolean(),
      clarification: z.object({ question: z.string(), options: z.array(z.string()) }).optional(),
    })).refine(hasUniqueIds),
    evidence,
  }),
  /** Not saved by the first builds of version 2. */
  turns: z.array(z.object({ question: z.string(), heading: z.string(), intro: z.string() })).default([]),
  summary: z.string(),
  proposals: z.array(z.object({
    adjustment,
    title: z.string(),
    guide: z.string(),
    description: z.array(z.string()),
    appliedSummary: z.string(),
    reason: z.string(),
  })),
  solutionEvidence: evidence.default([]),
  /** The first builds of version 2 saved only the kind, when each kind could appear once. */
  chosen: z.union([adjustment, kind.transform((only) => ({ kind: only }))]).nullable(),
});
type SnapshotV2 = z.infer<typeof snapshotV2Schema>;

const comparison = z.object({ before: z.number(), after: z.number() });
const measurements = z.object({
  frontNeckHalf: z.number(), backNeckHalf: z.number(), neckTotal: z.number(), collarLength: z.number(), frontNeckDepth: z.number(),
  frontNeckWidth: z.number(), backNeckWidth: z.number(), frontShoulder: z.number(), backShoulder: z.number(), armholeTotal: z.number(),
}).nullable();
const card = z.object({
  title: z.string(),
  guide: z.string(),
  description: z.array(z.string()),
  appliedSummary: z.string(),
  reason: z.string().nullable(),
  /** Kept as it was, because the pattern that is open later may not include the change. */
  preview: z.object({
    measurementsBefore: measurements,
    measurementsAfter: measurements,
    pieceLengths: z.array(comparison.extend({ name: z.string(), sideSeams: z.array(comparison).optional() })),
    armhole: z.object({
      girth: comparison, sleeveCap: comparison.nullable(),
      pieces: z.array(z.object({ name: z.string(), depth: comparison.nullable(), curve: comparison })),
    }).optional(),
    width: z.object({
      girth: comparison.nullable(),
      pieces: z.array(comparison.extend({ name: z.string(), part: z.enum(['body', 'sleeve']), copies: z.number() })),
    }).optional(),
    warnings: z.array(z.string()),
    /** Not saved by the first builds of version 3. */
    cutWarnings: z.array(z.string()).optional(),
  }),
});
const question = z.object({
  text: z.string(),
  selectionLabels: z.array(z.string()),
  selectionCount: z.number().int().min(0).optional(),
  attachments: z.array(z.object({
    id: z.string(), name: z.string(), kind: z.enum(['image', 'pdf', 'text', 'dxf']), bytes: z.number(), thumbnail: z.string().optional(),
  })),
});
const snapshotSchema = snapshotV2Schema.extend({
  version: z.literal(3),
  question,
  /** The solutions as they were on screen, for reading them without the pattern. */
  cards: z.array(card),
  applied: card.nullable(),
  /** Every answer before the one on screen, oldest first. */
  log: z.array(z.object({
    question,
    analysis: snapshotV2Schema.shape.analysis,
    solutions: z.object({ summary: z.string(), cards: z.array(card) }).nullable(),
    applied: card.nullable(),
  })),
});
export type Snapshot = z.infer<typeof snapshotSchema>;
export type SavedCard = Snapshot['cards'][number];
/** Removes the drawings and everything else that is not saved. */
export const toSavedCard = (shown: ReadCard): SavedCard => card.parse(shown);

/** Version 2 kept only the question and the summary of the last earlier answers, and only the names of the files. */
const fromV2 = (saved: SnapshotV2): Snapshot => ({
  ...saved,
  version: 3,
  question: {
    text: saved.question.text,
    selectionLabels: saved.question.selectionLabels,
    attachments: saved.question.attachmentNames.map((name, i) => ({ id: `saved-${i}`, name, kind: 'text', bytes: 0 })),
  },
  cards: saved.proposals.map(({ adjustment: _adjustment, reason, ...copy }) => ({
    ...copy, reason: reason.trim() || null, preview: { measurementsBefore: null, measurementsAfter: null, pieceLengths: [], warnings: [] },
  })),
  applied: null,
  log: saved.turns.slice(0, -1).map(({ question: text, heading, intro }) => ({
    question: { text, selectionLabels: [], attachments: [] },
    analysis: { conversationTitle: heading, heading, intro: `**${heading}**\n\n${intro}`, symptoms: [], evidence: [] },
    solutions: null,
    applied: null,
  })),
});

/** Version 1 only stored ids and reasons, and the screen added these fixed texts. */
const SYMPTOMS_V1 = {
  'seam-wavy': { title: '카라가 붙는 선이 울거나 늘어나요', checkPoint: '달림선의 설계와 봉제 중 늘어남을 확인하세요.' },
  'collar-tip-drops': { title: '카라 끝만 아래로 떨어져요', checkPoint: '카라 끝의 형태와 보강 상태를 확인하세요.' },
  'collar-stands-away': { title: '카라 전체가 목에서 떠요', checkPoint: '카라가 붙는 각도와 받침 구조를 확인하세요.' },
  'collar-sags-over-time': { title: '입다 보면 카라가 처져요', checkPoint: '카라 원단을 늘린 뒤 원래 길이로 돌아오는지 확인하세요.' },
} as const;
const SOLUTIONS_V1: Readonly<Record<z.infer<typeof kind>, { title: string; guide: string; description: string; appliedSummary: string }>> = {
  'raise-front-neck': {
    title: '앞목 깊이 올리고 카라 줄이기',
    guide: '목둘레와 카라 길이의 차이를 유지하는 안입니다.',
    description: '앞목을 올리고, 줄어든 목둘레만큼 카라도 줄입니다.',
    appliedSummary: '앞목을 올리고 카라 길이를 함께 줄였습니다.',
  },
  'narrow-neck': {
    title: '목너비 줄이기, 어깨 끝점 유지',
    guide: '카라 길이는 그대로 두고 목둘레를 줄이는 안입니다.',
    description: '옆목점을 안쪽으로 옮기고 어깨 끝점과 암홀은 그대로 둡니다.',
    appliedSummary: '목너비를 줄였습니다. 카라 길이와 어깨 끝점은 그대로입니다.',
  },
  'match-collar': {
    title: '카라를 목둘레 길이에 맞추기',
    guide: '몸판은 그대로 두고 카라 길이만 맞추는 안입니다.',
    description: '카라 달림선의 길이를 목둘레와 같게 맞춥니다.',
    appliedSummary: '카라 길이를 목둘레에 맞췄습니다.',
  },
};

const snapshotV1Schema = z.object({
  version: z.literal(1),
  fileName: z.string(),
  edges,
  question: z.object({ text: z.string(), selectionLabels: z.array(z.string()), attachmentNames: z.array(z.string()).default([]) }),
  analysis: z.object({
    conversationTitle: z.string(),
    symptoms: z.array(z.object({
      id: z.enum(['seam-wavy', 'collar-tip-drops', 'collar-stands-away', 'collar-sags-over-time']), reason: z.string(),
    })).min(1).refine(hasUniqueIds),
    evidence,
  }),
  proposals: z.array(z.object({ adjustment: z.discriminatedUnion('kind', neckAdjustments), reason: z.string() })),
  /** The first builds saved a position instead of the kind. */
  chosen: kind.nullable().optional(),
  index: z.number().int().min(0).optional(),
});

const fromV1 = (saved: z.infer<typeof snapshotV1Schema>): SnapshotV2 => {
  const { analysis, proposals, chosen, index = 0, ...rest } = saved;
  return {
    ...rest,
    version: 2,
    analysis: {
      conversationTitle: analysis.conversationTitle,
      heading: analysis.conversationTitle,
      intro: '이전 버전에서 저장한 진단입니다.',
      symptoms: analysis.symptoms.map(({ id, reason }) => ({
        id, ...SYMPTOMS_V1[id], summary: reason || '저장된 설명이 없습니다.', canModify: id === 'seam-wavy',
      })),
      evidence: analysis.evidence,
    },
    turns: [],
    summary: proposals.length > 0 ? '이전 버전에서 저장한 해결안입니다.' : '',
    proposals: proposals.map(({ adjustment: change, reason }) => {
      const { description, ...copy } = SOLUTIONS_V1[change.kind];
      return { adjustment: change, ...copy, description: [description], reason };
    }),
    solutionEvidence: [],
    chosen: chosen === undefined ? proposals[index]?.adjustment ?? null : chosen && { kind: chosen },
  };
};

/** null when the record is damaged or was written by a newer version. */
export const readSnapshot = (saved: unknown): Snapshot | null => {
  const current = snapshotSchema.safeParse(saved);
  if (current.success) return current.data;
  const second = snapshotV2Schema.safeParse(saved);
  if (second.success) return fromV2(second.data);
  const first = snapshotV1Schema.safeParse(saved);
  return first.success ? fromV2(fromV1(first.data)) : null;
};
