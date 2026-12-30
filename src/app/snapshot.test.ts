import { readSnapshot } from './snapshot';

const makeCard = (n: number) => ({
  title: `수정안 ${n}`,
  guide: `안내 ${n}`,
  description: [`설명 ${n}`],
  appliedSummary: `적용 ${n}`,
  reason: `이유 ${n}`,
  preview: {
    measurementsBefore: null,
    measurementsAfter: null,
    pieceLengths: [],
    warnings: [],
  },
});

const makeProposal = (n: number) => ({
  adjustment: { kind: 'raise-front-neck' as const, mm: n },
  title: `수정안 ${n}`,
  guide: `안내 ${n}`,
  description: [`설명 ${n}`],
  appliedSummary: `적용 ${n}`,
  reason: `이유 ${n}`,
});

test.each([10, 20])('readSnapshot preserves %d proposals and cards in both current state and log', (count) => {
  const cards = Array.from({ length: count }, (_, i) => makeCard(i + 1));
  const proposals = Array.from({ length: count }, (_, i) => makeProposal(i + 1));
  const question = { text: `${count}개 제안해 주세요`, selectionLabels: [], attachments: [] };
  const analysis = { conversationTitle: '다수 제안', heading: '진단', intro: '요약', symptoms: [], evidence: [] };
  const saved = {
    version: 3,
    fileName: 'demo.dxf',
    edges: [],
    question,
    analysis,
    turns: [{ question: question.text, heading: analysis.heading, intro: analysis.intro }],
    summary: `${count}개 안입니다.`,
    proposals,
    cards,
    applied: null,
    solutionEvidence: [],
    chosen: proposals[count - 1]!.adjustment,
    log: [{ question, analysis, solutions: { summary: '이전 제안', cards }, applied: null }],
  };

  const parsed = readSnapshot(saved);
  expect(parsed).not.toBeNull();
  expect(parsed?.proposals).toHaveLength(count);
  expect(parsed?.cards).toHaveLength(count);
  expect(parsed?.log[0]?.solutions?.cards).toHaveLength(count);
});
