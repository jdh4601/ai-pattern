import type { PanelProps } from '../shared/ui';

/**
 * A failed proposal returns to the diagnosis step with the sent question already cleared from
 * the draft, so retry re-requests solutions for the exact diagnosis that failed.
 */
export function useRetry({ view, draft, onSend, onChooseSymptom }: PanelProps): (() => void) | null {
  if (draft.text.trim() !== '') return onSend;
  if (view.step !== 'symptoms' || view.failedSymptomId === null) return null;
  const target = view.analysis.symptoms.find(
    ({ id, canModify }) => id === view.failedSymptomId && canModify,
  );
  return target ? () => onChooseSymptom(target.id) : null;
}
