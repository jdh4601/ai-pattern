import { useEffect, useLayoutEffect, useRef } from 'react';

/** Matches the space above the first message. */
const MARGIN = 14;

interface Reading {
  /** The answer is being written on the screen. */
  isWriting: boolean;
  isAnswered: boolean;
}

/**
 * Shows the start of the current answer whenever `key` changes. Earlier messages stay above it.
 * An answer that was already being read while it was written stays where it is.
 */
export function useScrollToCurrent(key: string, { isWriting, isAnswered }: Reading) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLDivElement>(null);
  const wasWriting = useRef(false);
  const latestIsAnswered = useRef(isAnswered);
  latestIsAnswered.current = isAnswered;
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const current = currentRef.current;
    if (!scroller || !current || (wasWriting.current && latestIsAnswered.current)) return;
    scroller.scrollTop += current.getBoundingClientRect().top - scroller.getBoundingClientRect().top - MARGIN;
  }, [key]);
  useEffect(() => { wasWriting.current = isWriting; });
  return { scrollerRef, currentRef };
}
