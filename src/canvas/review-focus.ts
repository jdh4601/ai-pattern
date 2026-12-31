import { useCallback, useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';

let trackerInstalled = false;
let globalEnterHeld = false;
let globalComposing = false;
/** A button that is pressed with the keyboard and then disabled leaves the focus on the body. The next Enter still belongs to that button. */
let lastKeyControl: Element | null = null;

function ensureGlobalKeyTracker(): void {
  if (trackerInstalled || typeof window === 'undefined') return;
  trackerInstalled = true;
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Enter') globalEnterHeld = true;
      if (!isBodyFocused()) lastKeyControl = document.activeElement;
    },
    true,
  );
  window.addEventListener('pointerdown', () => {
    lastKeyControl = null;
  }, true);
  window.addEventListener(
    'keyup',
    (e) => {
      if (e.key === 'Enter') globalEnterHeld = false;
    },
    true,
  );
  window.addEventListener('blur', () => {
    globalEnterHeld = false;
    globalComposing = false;
  });
  window.addEventListener('compositionstart', () => {
    globalComposing = true;
  }, true);
  window.addEventListener('compositionend', () => {
    globalComposing = false;
  }, true);
}

// Install listeners as soon as the module loads in browser/jsdom so held Enter before mount is tracked.
ensureGlobalKeyTracker();

/** The seam box is a dialog too, but the drawing stays usable next to it. */
function hasOpenModalDialog(): boolean {
  return document.querySelector('[aria-modal="true"], dialog[open]') !== null;
}

export function canAutoFocusApply(active: Element | null, composing = globalComposing): boolean {
  if (composing || hasOpenModalDialog()) return false;
  if (!active || active === document.body || active === document.documentElement) return true;
  if (active.closest('[role="dialog"]')) return false;
  if (active instanceof HTMLTextAreaElement) {
    // Yield focus only when the question composer is completely empty; keep focus if typing or another textarea.
    return active.getAttribute('aria-label') === '질문' && active.value === '';
  }
  if (active instanceof HTMLInputElement || active instanceof HTMLSelectElement) return false;
  if (active instanceof HTMLElement && active.isContentEditable) return false;
  return true;
}

function isBodyFocused(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || active === document.documentElement;
}

function hasLostKeyControl(): boolean {
  return lastKeyControl !== null && (!lastKeyControl.isConnected || lastKeyControl.matches(':disabled'));
}

function isComposingKey(e: { readonly isComposing?: boolean; readonly keyCode?: number }): boolean {
  return Boolean(e.isComposing || e.keyCode === 229 || globalComposing);
}

export function useDecisionEnterApply(
  applyButtonRef: RefObject<HTMLButtonElement | null>,
  onApply: () => void,
  focusRequest: number | undefined,
  localFocusTick: number,
) {
  const onApplyRef = useRef(onApply);
  onApplyRef.current = onApply;
  const appliedRef = useRef(false);
  const ignoreUntilEnterUpRef = useRef(globalEnterHeld);

  useEffect(() => {
    lastKeyControl = null;
  }, []);

  useEffect(() => {
    appliedRef.current = false;
  }, [onApply, focusRequest]);

  const applyOnce = useCallback(() => {
    if (appliedRef.current || hasOpenModalDialog()) return;
    appliedRef.current = true;
    onApplyRef.current();
  }, []);

  // Auto-focus [적용] when solutions appear, after returning from compare selection, or after pointer nav.
  useEffect(() => {
    if (focusRequest === 0 && localFocusTick === 0) return;
    if (!canAutoFocusApply(document.activeElement)) return;
    applyButtonRef.current?.focus({ preventScroll: true });
  }, [applyButtonRef, focusRequest, localFocusTick]);

  // Handle Enter when focus is on document.body (after canvas click/drag/zoom) and release held-Enter guard.
  useEffect(() => {
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Enter') ignoreUntilEnterUpRef.current = false;
    };
    const onBlur = () => {
      ignoreUntilEnterUpRef.current = false;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter') return;
      if (e.repeat || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (isComposingKey(e) || ignoreUntilEnterUpRef.current || hasOpenModalDialog()) return;
      if (!isBodyFocused() || hasLostKeyControl()) return;
      e.preventDefault();
      applyOnce();
    };
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [applyOnce]);

  const handleApplyKeyDown = useCallback((e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'Enter') return;
    if (e.repeat || ignoreUntilEnterUpRef.current || isComposingKey(e)) {
      e.preventDefault();
    }
  }, []);

  return { applyOnce, handleApplyKeyDown };
}
