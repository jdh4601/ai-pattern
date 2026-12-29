import { useEffect, useState } from 'react';

const SLOWEST_STEP = 2;
/** Sentences arrive in bursts, so a long backlog is shown faster than a short one. */
const BACKLOG_SHARE = 10;

/** How much of the text is visible one frame later. */
export const nextLength = (current: number, target: number): number =>
  Math.min(target, current + Math.max(SLOWEST_STEP, Math.ceil((target - current) / BACKLOG_SHARE)));

const TABLE_ROWS = /^(?:[ \t]*\|.*(?:\n|$))+/;

/** Bold text is closed early and a table appears as a whole, so that no Markdown marks flash by. */
export function visiblePart(text: string, length: number): string {
  const lineStart = text.lastIndexOf('\n', length - 1) + 1;
  const table = length > lineStart ? TABLE_ROWS.exec(text.slice(lineStart))?.[0] : undefined;
  if (table) return text.slice(0, lineStart + table.length).trimEnd();
  const before = text.slice(0, lineStart);
  const line = text.slice(lineStart, length);
  const endsInsideMark = (/\*+$/.exec(line)?.[0].length ?? 0) % 2 === 1;
  const whole = (endsInsideMark ? line.slice(0, -1) : line).trimEnd();
  if (whole.split('**').length % 2 === 1) return `${before}${whole}`.trimEnd();
  return whole.endsWith('**') ? `${before}${whole.slice(0, -2)}`.trimEnd() : `${before}${whole}**`;
}

const prefersReducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** The part of a growing text that has been typed so far. */
export function useTypedText(text: string): string {
  const [length, setLength] = useState(() => (prefersReducedMotion() ? Infinity : 0));
  const isBehind = length < text.length;
  useEffect(() => {
    if (!isBehind) return undefined;
    const frame = requestAnimationFrame(() => setLength((current) => nextLength(current, text.length)));
    return () => cancelAnimationFrame(frame);
  }, [isBehind, length, text]);
  return visiblePart(text, Math.min(length, text.length));
}
