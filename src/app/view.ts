import { selectedEdges } from '../shared/selection';
import type { PanelView, PastBlock } from '../shared/ui';
import { describeSelection } from './selection';
import type { AppState, LoggedStep, SavedStep, SettledStep } from './state';

export function toPanelView({ document, step, selection, failedSymptomId }: AppState): PanelView {
  switch (step.name) {
    case 'compose': {
      const { selected, related } = document
        ? describeSelection(document.session, selectedEdges(selection)) : { selected: [], related: [] };
      return { step: 'compose', selected, related };
    }
    case 'analyzing':
    case 'proposing': return { step: step.name, question: step.question, draft: step.draft };
    case 'symptoms': return { step: 'symptoms', question: step.question, analysis: step.analysis, failedSymptomId };
    case 'solutions': {
      const { question, summary, cards, index, evidence } = step;
      return { step: 'solutions', question, summary, cards, index, evidence };
    }
    case 'applied': {
      const card = step.from.cards[step.from.index];
      if (!card) throw new Error('An applied step always refers to one of its own cards');
      return { step: 'applied', card };
    }
  }
}

const askedBlocks = ({ question, analysis }: Extract<SettledStep, { name: 'symptoms' | 'solutions' }> | SavedStep): readonly PastBlock[] =>
  [{ kind: 'question', question }, { kind: 'diagnosis', analysis }];

function answeredBlocks(step: LoggedStep): readonly PastBlock[] {
  switch (step.name) {
    case 'compose': return [];
    case 'symptoms': return askedBlocks(step);
    case 'saved': return [
      ...askedBlocks(step),
      ...(step.applied ? [{ kind: 'applied' as const, card: step.applied }]
        : step.solutions ? [{ kind: 'solutions' as const, ...step.solutions }] : []),
    ];
    case 'solutions': return [...askedBlocks(step), { kind: 'solutions', summary: step.summary, cards: step.cards }];
    case 'applied': {
      const card = step.from.cards[step.from.index];
      return [...askedBlocks(step.from), ...(card ? [{ kind: 'applied' as const, card }] : [])];
    }
  }
}

/** Everything above the current step: the earlier answers, and the diagnosis that led to the current solutions. */
export function toPastBlocks({ log, step }: AppState): readonly PastBlock[] {
  const earlier = log.flatMap(answeredBlocks);
  switch (step.name) {
    case 'analyzing':
    case 'proposing': return [...earlier, ...answeredBlocks(step.previous)];
    case 'solutions': return [...earlier, ...askedBlocks(step)];
    case 'applied': return [...earlier, ...askedBlocks(step.from)];
    default: return earlier;
  }
}

/** null leaves the hint of the current tool in place. */
export function statusMessage({ document, step }: AppState): string | null {
  if (!document) return '위쪽의 원형 버튼이나 파일 > DXF 가져오기(⌘O)로 시작할 수 있습니다';
  switch (step.name) {
    case 'symptoms':
      if (step.analysis.symptoms.length === 0) return null;
      if (step.analysis.symptoms.some(({ clarification }) => clarification)) return '오른쪽에서 답을 골라 주세요';
      return step.analysis.symptoms.some(({ canModify }) => canModify)
        ? '오른쪽에서 도면에 반영할 진단을 고르세요' : '오른쪽에서 진단과 확인할 점을 살펴보세요';
    case 'solutions':
      return step.cards.length > 0 ? '주황색 선이 수정될 모양입니다. 적용하기를 누르면 바뀝니다' : '오른쪽에서 수정안이 없는 이유를 확인하세요';
    case 'applied': return '변경한 패턴이 적용되었습니다';
    default: return null;
  }
}
