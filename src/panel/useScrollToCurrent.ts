import { useLayoutEffect, useRef } from 'react';

/** Matches the space above the first message. */
const MARGIN = 14;

/** Shows the start of the current answer whenever `key` changes. Earlier messages stay above it. */
export function useScrollToCurrent(key: string) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const current = currentRef.current;
    if (!scroller || !current) return;
    scroller.scrollTop += current.getBoundingClientRect().top - scroller.getBoundingClientRect().top - MARGIN;
  }, [key]);
  return { scrollerRef, currentRef };
}
