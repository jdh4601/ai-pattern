import { useEffect, type RefObject } from 'react';

export function useOutsideClose(ref: RefObject<HTMLElement | null>, isOpen: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!isOpen) return;
    const listeners = new AbortController();
    const closeIfOutside = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    document.addEventListener('pointerdown', closeIfOutside, { signal: listeners.signal });
    return () => listeners.abort();
  }, [ref, isOpen, onClose]);
}
