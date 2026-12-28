import { useEffect, useState } from 'react';

import type { PanelProps } from '../shared/ui';

/**
 * The contract has no retry callback. A failed proposal returns to the symptom step with the
 * sent question already cleared from the draft, so it has to be asked through onChooseSymptom.
 */
export function useRetry({ view, draft, onSend, onChooseSymptom }: PanelProps): (() => void) | null {
  const { step } = view;
  const [lastRequest, setLastRequest] = useState<'analyzing' | 'proposing' | null>(null);

  useEffect(() => {
    if (step === 'analyzing' || step === 'proposing') setLastRequest(step);
  }, [step]);

  const hasText = draft.text.trim() !== '';
  if (step === 'symptoms' && (lastRequest === 'proposing' || !hasText)) return () => onChooseSymptom('seam-wavy');
  return hasText ? onSend : null;
}
