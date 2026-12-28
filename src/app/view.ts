import type { PanelView } from '../shared/ui';
import { describeSelection } from './selection';
import type { AppState } from './state';

export function toPanelView({ document, step, selection, failedSymptomId }: AppState): PanelView {
  switch (step.name) {
    case 'compose': {
      const { selected, related } = document
        ? describeSelection(document.session, selection.edges) : { selected: [], related: [] };
      return { step: 'compose', selected, related };
    }
    case 'analyzing':
    case 'proposing': return { step: step.name, question: step.question };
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
