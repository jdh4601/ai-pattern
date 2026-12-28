import type { MenuItemConstructorOptions } from 'electron';

import type { MenuCommand } from '../src/shared/desktop';
import { createMenuTemplate } from './menu';

const submenuOf = (item: MenuItemConstructorOptions): MenuItemConstructorOptions[] =>
  Array.isArray(item.submenu) ? item.submenu : [];

const setUp = (isDevelopment = false) => {
  const onCommand = jest.fn<void, [MenuCommand]>();
  const template = createMenuTemplate({ appName: 'AI 패턴', isDevelopment, onCommand });
  const items = template.flatMap(submenuOf);
  return { template, items, onCommand };
};

it('has the Korean top-level menus', () => {
  expect(setUp().template.map(({ label }) => label)).toEqual(['AI 패턴', '파일', '편집', '보기', '윈도우']);
});

it.each<[string, string, string | undefined, MenuCommand]>([
  ['AI 패턴', '설정…', 'Cmd+,', 'settings'],
  ['파일', '새 대화', 'Cmd+N', 'new-conversation'],
  ['파일', 'DXF 가져오기…', 'Cmd+O', 'open'],
  ['파일', 'DXF 내보내기…', 'Cmd+E', 'export'],
  ['편집', '실행 취소', 'Cmd+Z', 'undo'],
  ['편집', '다시 실행', 'Shift+Cmd+Z', 'redo'],
  ['보기', '대화 패널 보기/숨기기', undefined, 'toggle-panel'],
  ['보기', '수정 이력 보기/숨기기', undefined, 'toggle-version-history'],
])('%s > %s (%s) sends "%s"', (menu, label, accelerator, command) => {
  const { template, onCommand } = setUp();
  const item = submenuOf(template.find((top) => top.label === menu)!).find((entry) => entry.label === label);
  expect(item?.accelerator).toBe(accelerator);
  item?.click?.({} as never, undefined, {} as never);
  expect(onCommand.mock.calls).toEqual([[command]]);
});

it('leaves text editing to the system', () => {
  const edit = submenuOf(setUp().template[2]!);
  expect(edit.flatMap(({ role, label }) => (role ? [[role, label]] : [])))
    .toEqual([['cut', '잘라내기'], ['copy', '복사'], ['paste', '붙여넣기'], ['selectAll', '전체 선택']]);
});

it('gives every item a Korean label', () => {
  for (const { type, label } of setUp().items) if (type !== 'separator') expect(label).toMatch(/[가-힣]/);
});

it('offers developer tools only during development', () => {
  const hasTools = ({ items }: ReturnType<typeof setUp>) => items.some(({ role }) => role === 'toggleDevTools');
  expect(hasTools(setUp())).toBe(false);
  expect(hasTools(setUp(true))).toBe(true);
});
