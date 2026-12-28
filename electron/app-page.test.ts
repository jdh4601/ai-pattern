import { pathToFileURL } from 'node:url';

import { createAppPage } from './app-page';

const INDEX = '/Applications/AI 패턴.app/Contents/dist/index.html';

it('recognizes only the bundled page', () => {
  const page = createAppPage(INDEX, undefined);
  const url = pathToFileURL(INDEX).href;
  expect(page.isAppUrl(url)).toBe(true);
  expect(page.isAppUrl(`${url}#settings`)).toBe(true);
  for (const other of ['file:///etc/passwd', 'https://example.com/index.html', 'http://localhost:5173/', 'about:blank', 'data:text/html,x', '']) {
    expect(page.isAppUrl(other)).toBe(false);
  }
});

it('recognizes the development server by its origin', () => {
  const page = createAppPage(INDEX, 'http://localhost:5173');
  expect(page.isAppUrl('http://localhost:5173/index.html')).toBe(true);
  for (const other of ['http://localhost:51730/', 'http://localhost:5173.example.com/', pathToFileURL(INDEX).href]) {
    expect(page.isAppUrl(other)).toBe(false);
  }
});
