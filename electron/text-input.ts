import { isAwaitingInput } from '../src/shared/awaiting-input';

const TEXT_TYPES: readonly string[] = ['text', 'search', 'url', 'tel', 'email', 'password', 'number'];

/** Whether ⌘Z should undo typing rather than a change to the pattern. */
export const isEditingText = (element: Element | null): boolean => {
  if (isAwaitingInput(element)) return false;
  if (element instanceof HTMLTextAreaElement) return !element.readOnly && !element.disabled;
  if (element instanceof HTMLInputElement) return TEXT_TYPES.includes(element.type) && !element.readOnly && !element.disabled;
  return element instanceof HTMLElement && element.isContentEditable === true;
};
