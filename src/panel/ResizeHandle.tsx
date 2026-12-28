import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';

import styles from './Panel.module.css';

const MIN_WIDTH = 360;
const MAX_WIDTH = 720;
const DEFAULT_WIDTH = 440;
const KEY_STEP = 16;
/** What the toolbar beside the panel needs to show every tool. The app's style sheet uses the same number. */
const TOOLBAR_ROOM = 590;

const widestPanel = (): number => Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, window.innerWidth - TOOLBAR_ROOM));

function useWidestPanel(): number {
  const [widest, setWidest] = useState(widestPanel);
  useEffect(() => {
    const update = () => setWidest(widestPanel());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return widest;
}

interface ResizeHandleProps {
  panelRef: RefObject<HTMLElement | null>;
  onWidthChange(width: number): void;
}

/** The panel sits on the right, so moving the separator to the left widens it. */
export function ResizeHandle({ panelRef, onWidthChange }: ResizeHandleProps) {
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const drag = useRef<AbortController | null>(null);
  const widest = useWidestPanel();
  useEffect(() => () => drag.current?.abort(), []);

  const measure = (): number => panelRef.current?.getBoundingClientRect().width || DEFAULT_WIDTH;

  function change(next: number) {
    const clamped = Math.round(Math.min(Math.max(next, MIN_WIDTH), widestPanel()));
    setWidth(clamped);
    onWidthChange(clamped);
  }

  function handleKeyDown(event: KeyboardEvent) {
    const direction = event.key === 'ArrowLeft' ? 1 : event.key === 'ArrowRight' ? -1 : 0;
    if (!direction) return;
    event.preventDefault();
    change(measure() + direction * KEY_STEP);
  }

  function handlePointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    const startX = event.clientX;
    const startWidth = measure();
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    drag.current?.abort();
    drag.current = listeners;
    // Keeps the release even when it happens outside the window.
    event.currentTarget.setPointerCapture?.(event.pointerId);
    window.addEventListener('pointermove', (move) => change(startWidth + startX - move.clientX), options);
    window.addEventListener('pointerup', () => listeners.abort(), options);
    window.addEventListener('pointercancel', () => listeners.abort(), options);
    window.addEventListener('blur', () => listeners.abort(), options);
  }

  return (
    <div className={styles.resize} role="separator" aria-orientation="vertical" aria-label="대화 패널 폭 조절"
      aria-valuemin={MIN_WIDTH} aria-valuemax={widest} aria-valuenow={Math.min(width, widest)} tabIndex={0}
      onKeyDown={handleKeyDown} onPointerDown={handlePointerDown} onFocus={() => setWidth(Math.round(measure()))}>
      <span className={styles.grip} />
    </div>
  );
}
