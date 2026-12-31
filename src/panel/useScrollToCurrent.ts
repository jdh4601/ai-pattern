import { useEffect, useLayoutEffect, useRef } from 'react';

/** Matches the space above the first message. */
const MARGIN = 14;

interface Reading {
  /** A request is currently in flight (`analyzing` or `proposing`). */
  isPending: boolean;
  /** The answer is being written on the screen. */
  isWriting: boolean;
  isAnswered: boolean;
  isSolutions: boolean;
}

/**
 * Shows the start of the current answer whenever `key` changes. Earlier messages stay above it.
 * When solutions arrive, scrolls the solution header (`해결안 1 / N`) to the top unless the user
 * manually scrolled while waiting. A streamed diagnosis that was already being read stays put.
 */
export function useScrollToCurrent(key: string, { isPending, isWriting, isAnswered, isSolutions }: Reading) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLDivElement>(null);
  const wasWriting = useRef(false);
  const userScrolled = useRef(false);
  const programmaticTop = useRef<number | null>(null);
  const latest = useRef({ isPending, isAnswered, isSolutions });
  latest.current = { isPending, isAnswered, isSolutions };

  useEffect(() => {
    if (!isPending) return;
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const onScroll = () => {
      if (programmaticTop.current !== null && Math.abs(scroller.scrollTop - programmaticTop.current) <= 1) {
        return;
      }
      userScrolled.current = true;
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, [isPending]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const current = currentRef.current;
    const state = latest.current;
    if (state.isPending) {
      userScrolled.current = false;
    }
    if (!scroller || !current) return;
    if (state.isSolutions) {
      if (userScrolled.current) return;
      const target = current.querySelector<HTMLElement>('[data-solution-head]') ?? current;
      scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - MARGIN;
      programmaticTop.current = scroller.scrollTop;
      return;
    }
    if (wasWriting.current && state.isAnswered) return;
    scroller.scrollTop += current.getBoundingClientRect().top - scroller.getBoundingClientRect().top - MARGIN;
    programmaticTop.current = scroller.scrollTop;
  }, [key]);

  useEffect(() => { wasWriting.current = isWriting; });
  return { scrollerRef, currentRef };
}
