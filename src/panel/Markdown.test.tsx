/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';

import { InlineMarkdown, Markdown } from './Markdown';

test('shows bold words, also when a Korean particle follows a bracket', () => {
  render(<Markdown text="**진동(Armhole)**은 *암홀*과 같습니다." />);
  expect(screen.getByText('진동(Armhole)').tagName).toBe('STRONG');
  expect(screen.getByText('암홀').tagName).toBe('EM');
  expect(document.body).toHaveTextContent('진동(Armhole)은 암홀과 같습니다.');
});

test('shows bullets, nested bullets and numbered steps as lists', () => {
  const { container } = render(<Markdown text={'설명입니다.\n- 둘레\n  - 앞\n- 깊이\n\n1. 올립니다.\n2. 다시 그립니다.'} />);
  expect(container.querySelectorAll('ul > li')).toHaveLength(3);
  expect(container.querySelectorAll('ul ul > li')).toHaveLength(1);
  expect([...container.querySelectorAll('ol > li')].map((item) => item.textContent)).toEqual(['올립니다.', '다시 그립니다.']);
});

test('shows a table that can be scrolled with the keyboard', () => {
  render(<Markdown text={'| 부위 | 뜻 |\n|---|---|\n| 진동둘레 | **곡선** 길이 |'} />);
  const table = within(screen.getByRole('region', { name: '표' })).getByRole('table');
  expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['부위', '뜻']);
  expect(within(table).getByRole('cell', { name: '곡선 길이' })).toBeInTheDocument();
  expect(screen.getByRole('region', { name: '표' })).toHaveAttribute('tabindex', '0');
});

test('keeps single line breaks, piece names and ranges as they are written', () => {
  const { container } = render(<Markdown text={'Body_Back_Panel은 3~5mm,\n소매는 10~15mm입니다.'} />);
  expect(container.querySelectorAll('br')).toHaveLength(1);
  expect(container.querySelector('del, em')).toBeNull();
  expect(container).toHaveTextContent('Body_Back_Panel은 3~5mm, 소매는 10~15mm입니다.');
});

test('never makes links, images or raw HTML from the answer', () => {
  const { container } = render(<Markdown text={'[안내](https://example.com) ![그림](https://example.com/a.png) <b>글</b>'} />);
  expect(container.querySelector('a, img, b')).toBeNull();
  expect(container).toHaveTextContent('안내');
});

test('a heading in an answer stays below the headings of the panel', () => {
  render(<Markdown text="# 순서" />);
  expect(screen.getByRole('heading', { name: '순서', level: 4 })).toBeInTheDocument();
});

test('the inline form shows emphasis without block elements, so that it fits in a button', () => {
  const { container } = render(<button type="button"><InlineMarkdown text="**기장**을 줄입니다." /></button>);
  expect(screen.getByRole('button').textContent).toBe('기장을 줄입니다.');
  expect(container.querySelector('p')).toBeNull();
  expect(screen.getByText('기장').tagName).toBe('STRONG');
});
