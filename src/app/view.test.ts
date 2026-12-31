import type { SymptomAnalysis } from '../shared/ai';
import type { SolutionCard } from '../shared/ui';
import { initialState, type AppState } from './state';
import { statusMessage, toPanelView, toPastBlocks } from './view';

const question = { text: '질문', attachments: [], selectionLabels: [], edges: [], lostAttachments: [] };
const analysisWith = (canModify: boolean) =>
  ({ symptoms: [{ id: 'a', canModify: false }, { id: 'b', canModify }] }) as unknown as SymptomAnalysis;
const analysis = analysisWith(true);
const card = { title: '안' } as SolutionCard;
const solutions = { name: 'solutions' as const, question, analysis, summary: '요약', cards: [card], index: 0, evidence: [{ attachmentId: 'a', note: '근거' }] };
const document = { id: 'd', fileName: 'a.dxf' } as unknown as AppState['document'];
const at = (step: AppState['step'], rest: Partial<AppState> = {}): AppState => ({ ...initialState, document, step, ...rest });

describe('toPanelView', () => {
  test('without a pattern there are no measurements', () => {
    expect(toPanelView(initialState)).toEqual({ step: 'compose' });
  });

  test('symptoms carry the diagnosis that failed', () => {
    expect(toPanelView(at({ name: 'symptoms', question, analysis }, { failedSymptomId: 'b' }))).toMatchObject({ step: 'symptoms', failedSymptomId: 'b' });
  });

  test('solutions carry the evidence, also when there is no card', () => {
    expect(toPanelView(at({ ...solutions, cards: [] }))).toMatchObject({ step: 'solutions', cards: [], evidence: solutions.evidence });
  });

  test('an applied step shows its own card and never a missing one', () => {
    expect(toPanelView(at({ name: 'applied', from: solutions }))).toEqual({ step: 'applied', card });
    expect(() => toPanelView(at({ name: 'applied', from: { ...solutions, index: 3 } }))).toThrow('own cards');
  });
});

describe('statusMessage', () => {
  test('shows a short empty-state message that does not duplicate the centered start screen', () => {
    expect(statusMessage(initialState)).toBe('열린 패턴이 없습니다');
  });

  test('asks for a choice only when there is something to choose', () => {
    expect(statusMessage(at({ name: 'symptoms', question, analysis }))).toContain('고르세요');
    expect(statusMessage(at({ name: 'symptoms', question, analysis: analysisWith(false) }))).not.toContain('고르세요');
  });

  test('asks for an answer when the request is unclear', () => {
    const unclear = { symptoms: [{ id: 'a', canModify: false, clarification: { question: '?', options: ['가', '나'] } }] } as unknown as SymptomAnalysis;
    expect(statusMessage(at({ name: 'symptoms', question, analysis: unclear }))).toContain('답을 골라 주세요');
  });

  test('describes the drawing only when a solution is drawn', () => {
    expect(statusMessage(at(solutions))).toBe('주황색 선이 수정될 모양입니다. 적용을 누르면 바뀝니다');
    expect(statusMessage(at({ ...solutions, cards: [] }))).not.toContain('주황색 선');
  });

  test('leaves the hint of the tool while composing', () => {
    expect(statusMessage(at({ name: 'compose' }))).toBeNull();
  });
});

describe('toPastBlocks', () => {
  const symptomsStep = { name: 'symptoms' as const, question, analysis };
  const kinds = (state: AppState) => toPastBlocks(state).map(({ kind }) => kind);

  test('the diagnosis stays above its solutions and above the applied result', () => {
    expect(kinds(at(symptomsStep))).toEqual([]);
    expect(kinds(at(solutions))).toEqual(['question', 'diagnosis']);
    expect(kinds(at({ name: 'applied', from: solutions }))).toEqual(['question', 'diagnosis']);
  });

  test('while a follow-up is analysed the last answer stays, whatever it was', () => {
    const analyzing = { name: 'analyzing' as const, requestId: 'r', question };
    expect(kinds(at({ ...analyzing, previous: { name: 'compose' } }))).toEqual([]);
    expect(kinds(at({ ...analyzing, previous: solutions }))).toEqual(['question', 'diagnosis', 'solutions']);
    expect(kinds(at({ ...analyzing, previous: { name: 'applied', from: solutions } }, { log: [symptomsStep] })))
      .toEqual(['question', 'diagnosis', 'question', 'diagnosis', 'applied']);
  });
});
