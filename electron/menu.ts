import type { MenuItemConstructorOptions } from 'electron';

import type { MenuCommand } from '../src/shared/desktop';

export interface MenuOptions {
  appName: string;
  isDevelopment: boolean;
  onCommand(command: MenuCommand): void;
}

const SEPARATOR: MenuItemConstructorOptions = { type: 'separator' };

export const createMenuTemplate = ({ appName, isDevelopment, onCommand }: MenuOptions): MenuItemConstructorOptions[] => {
  const command = (label: string, name: MenuCommand, accelerator?: string): MenuItemConstructorOptions =>
    ({ label, click: () => onCommand(name), ...(accelerator ? { accelerator } : {}) });

  return [
    { label: appName, submenu: [
      { role: 'about', label: `${appName}에 관하여` },
      SEPARATOR,
      command('설정…', 'settings', 'Cmd+,'),
      SEPARATOR,
      { role: 'hide', label: `${appName} 가리기` },
      { role: 'hideOthers', label: '기타 가리기' },
      { role: 'unhide', label: '모두 보기' },
      SEPARATOR,
      { role: 'quit', label: `${appName} 종료` },
    ] },
    { label: '파일', submenu: [
      command('새 대화', 'new-conversation', 'Cmd+N'),
      command('DXF 가져오기…', 'open', 'Cmd+O'),
      SEPARATOR,
      command('DXF 내보내기…', 'export', 'Cmd+E'),
      SEPARATOR,
      { role: 'close', label: '윈도우 닫기' },
    ] },
    { label: '편집', submenu: [
      // Not the undo and redo roles: outside a text field these undo a change to the pattern.
      command('실행 취소', 'undo', 'Cmd+Z'),
      command('다시 실행', 'redo', 'Shift+Cmd+Z'),
      SEPARATOR,
      { role: 'cut', label: '잘라내기' },
      { role: 'copy', label: '복사' },
      { role: 'paste', label: '붙여넣기' },
      { role: 'selectAll', label: '전체 선택' },
    ] },
    { label: '보기', submenu: [
      command('화면에 맞추기', 'fit-view', 'Cmd+0'),
      command('대화 패널 보기/숨기기', 'toggle-panel'),
      command('수정 이력 보기/숨기기', 'toggle-version-history'),
      { role: 'togglefullscreen', label: '전체 화면 전환' },
      ...(isDevelopment ? [SEPARATOR, { role: 'toggleDevTools', label: '개발자 도구' } as const] : []),
    ] },
    { role: 'window', label: '윈도우', submenu: [
      { role: 'minimize', label: '최소화' },
      { role: 'zoom', label: '확대/축소' },
      SEPARATOR,
      { role: 'front', label: '모두 앞으로 가져오기' },
    ] },
  ];
};
