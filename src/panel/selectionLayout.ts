import { useLayoutEffect, useRef, useState } from 'react';

/** Space between the last selection chip and the start of the first text line. */
const CHIP_TEXT_GAP = 6;
/** Vertical space between wrapped rows of selection chips. Matches `.selections` row-gap. */
const CHIP_ROW_GAP = 4;
/** If less than this width remains after the last chip, typing starts on the next line. */
const MIN_TEXT_WIDTH = 64;

export interface SelectionInset {
  readonly paddingTop: number;
  readonly textIndent: number;
}

export const ZERO_INSET: SelectionInset = { paddingTop: 0, textIndent: 0 };

interface ContainerBox { readonly top: number; readonly left: number; readonly width: number }
interface ChipBox { readonly top: number; readonly bottom: number; readonly right: number }

export function selectionLabel(index: number, count: number): string {
  return count > 1 ? `선택 영역 ${index + 1}` : '선택 영역';
}

export function computeSelectionInset(container: ContainerBox, lastChip: ChipBox): SelectionInset {
  if (container.width <= 0) return ZERO_INSET;
  const chipTop = Math.max(0, lastChip.top - container.top);
  const chipBottom = Math.max(chipTop, lastChip.bottom - container.top);
  const chipRight = Math.max(0, lastChip.right - container.left);
  const indent = Math.ceil(chipRight + CHIP_TEXT_GAP);
  if (container.width - indent < MIN_TEXT_WIDTH) {
    return { paddingTop: Math.ceil(chipBottom + CHIP_ROW_GAP), textIndent: 0 };
  }
  return { paddingTop: Math.round(chipTop), textIndent: indent };
}

/** Measures the overlaid selection chips so the textarea's first line starts right after the last chip. */
export function useSelectionInset(selectionCount: number) {
  const chipsRef = useRef<HTMLDivElement>(null);
  const [inset, setInset] = useState<SelectionInset>(ZERO_INSET);

  useLayoutEffect(() => {
    if (selectionCount <= 0) {
      setInset((prev) => (prev.paddingTop === 0 && prev.textIndent === 0 ? prev : ZERO_INSET));
      return;
    }
    const chips = chipsRef.current;
    if (!chips) return;

    const measure = () => {
      const lastChip = chips.lastElementChild;
      const next = lastChip
        ? computeSelectionInset(chips.getBoundingClientRect(), lastChip.getBoundingClientRect())
        : ZERO_INSET;
      setInset((prev) => (prev.paddingTop === next.paddingTop && prev.textIndent === next.textIndent ? prev : next));
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(chips);
    if (chips.lastElementChild) observer.observe(chips.lastElementChild);
    return () => observer.disconnect();
  }, [selectionCount]);

  return { chipsRef, inset };
}
