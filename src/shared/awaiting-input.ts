/**
 * Marks an input that got the cursor by itself, before anything was typed in it.
 * Until then ⌘Z, Space and Escape still belong to the drawing.
 */
export const AWAITING_INPUT = 'data-awaiting-input';

export const isAwaitingInput = (element: Element | null): boolean => element?.hasAttribute(AWAITING_INPUT) ?? false;
