import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';

import styles from './Dialog.module.css';
import { isComposing } from './isComposing';

interface DialogProps {
  labelledBy: string;
  className?: string;
  /** Called on Escape. */
  onClose(): void;
  children: ReactNode;
}

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]';

function keepFocusInside(event: KeyboardEvent, container: HTMLElement): void {
  const items = [...container.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const first = items[0];
  const last = items.at(-1);
  const active = document.activeElement;
  const isLeaving = event.shiftKey ? active === first || active === container : active === last;
  if (!isLeaving && first) return;
  event.preventDefault();
  (event.shiftKey ? last : first)?.focus();
}

/** A modal window: moves focus in, keeps it in and gives it back when closed. */
export function Dialog({ labelledBy, className, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const container = ref.current;
    const target = container?.querySelector<HTMLElement>('[data-autofocus]')
      ?? container?.querySelector<HTMLElement>(FOCUSABLE);
    (target ?? container)?.focus();
    return () => opener?.focus();
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && !isComposing(event)) {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
    if (event.key === 'Tab') keepFocusInside(event, event.currentTarget);
  }

  // A button that becomes disabled would otherwise drop focus out of the window.
  useEffect(() => {
    const active = document.activeElement;
    if (active === document.body || active?.matches(':disabled')) ref.current?.focus();
  });

  return (
    <div className={styles.backdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) event.preventDefault(); }}>
      <div ref={ref} className={className ? `${styles.dialog} ${className}` : styles.dialog} role="dialog" aria-modal="true" aria-labelledby={labelledBy}
        tabIndex={-1} onKeyDown={handleKeyDown}>
        {children}
      </div>
    </div>
  );
}
