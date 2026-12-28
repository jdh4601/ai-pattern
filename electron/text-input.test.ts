/** @jest-environment jsdom */
import { isEditingText } from './text-input';

const focus = (html: string): Element | null => {
  document.body.innerHTML = html;
  document.querySelector<HTMLElement>('#x')?.focus();
  return document.activeElement;
};

it.each(['<textarea id="x"></textarea>', '<input id="x">', '<input id="x" type="password">'])('is true in %s', (html) => {
  expect(isEditingText(focus(html))).toBe(true);
});

it.each([
  '<button id="x"></button>', '<input id="x" type="checkbox">', '<input id="x" type="radio">',
  '<textarea id="x" readonly></textarea>', '<div></div>',
])('is false in %s', (html) => {
  expect(isEditingText(focus(html))).toBe(false);
});

it('is true in editable content and false without focus', () => {
  const element = document.createElement('div');
  Object.defineProperty(element, 'isContentEditable', { value: true });
  expect(isEditingText(element)).toBe(true);
  expect(isEditingText(null)).toBe(false);
});

it('is false in an input that got the cursor by itself and was not typed in yet', () => {
  expect(isEditingText(focus('<textarea id="x" data-awaiting-input="true"></textarea>'))).toBe(false);
});
