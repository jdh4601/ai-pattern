import { useEffect, useState } from 'react';

import type { PanelProps } from '../shared/ui';

/**
 * A failed proposal returns to the diagnosis step with the sent question already cleared from
 * the draft, so retry re-requests solutions for the first modifiable diagnosis item.
 */
export function useRetry({ view, draft, onSend, onChooseSymptom }: PanelProps): (() => void) | null {
  const { step } = view;
  const [lastRequest, setLastRequest] = useState<'analyzing' | 'proposing' | null>(null);

  useEffect(() => {
    if (step === 'analyzing' || step === 'proposing') setLastRequest(step);
  }, [step]);

  const hasText = draft.text.trim() !== '';
  if (hasText) return onSend;
  if (step === 'symptoms' && lastRequest !== 'analyzing') {
    const modifiable = view.analysis.symptoms.find(({ canModify }) => canModify);
    if (modifiable) return () => onChooseSymptom(modifiable.id);
  }
  return null;
}
