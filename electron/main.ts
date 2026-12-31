import path from 'node:path';

import { app, BrowserWindow, dialog, ipcMain, Menu, session } from 'electron';

import type { AiDraft, MenuCommand } from '../src/shared/desktop';
import { createAppPage } from './app-page';
import type { AppPage } from './app-page';
import { AI_DRAFT, EDIT_TEXT, MENU_COMMAND } from './channels';
import { registerIpc } from './ipc';
import { createMenuTemplate } from './menu';
import { createServices } from './services';
import { createSystemDialogs } from './system-dialogs';
import { denyPermissions, isAppFrame, keepOnPage } from './window-policy';

const APP_NAME = 'AI 패턴';

let mainWindow: BrowserWindow | null = null;
const dialogs = createSystemDialogs(dialog, () => mainWindow);

function createWindow(page: AppPage): BrowserWindow {
  const window = new BrowserWindow({
    width: 1416,
    height: 850,
    minWidth: 1100,
    minHeight: 700,
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 20, y: 19 },
    backgroundColor: '#1f1f21',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  keepOnPage(window.webContents, page);
  window.on('closed', () => { mainWindow = null; });
  void window.loadURL(page.url);
  mainWindow = window;
  return window;
}

function showWindow(page: AppPage): void {
  if (mainWindow) mainWindow.show();
  else createWindow(page);
}

function sendCommand(page: AppPage, command: MenuCommand): void {
  if (dialogs.isOpen()) {
    // The file name in a save dialog is text too. Other commands would act on the window behind the dialog.
    if (command === 'undo' || command === 'redo') Menu.sendActionToFirstResponder(`${command}:`);
    return;
  }
  // Without a window there is no pattern or conversation to act on, so the command only brings one back.
  if (mainWindow) mainWindow.webContents.send(MENU_COMMAND, command);
  else createWindow(page);
}

function connect(page: AppPage): void {
  const { handlers, ai } = createServices(dialogs, (requestId, text, isThought) => {
    mainWindow?.webContents.send(AI_DRAFT, { requestId, text, isThought } satisfies AiDraft);
  });
  registerIpc(ipcMain, handlers, (event) => isAppFrame(event, mainWindow?.webContents, page));
  ipcMain.on(EDIT_TEXT, (event, command: unknown) => {
    if (!isAppFrame(event, mainWindow?.webContents, page)) return;
    if (command === 'undo') event.sender.undo();
    if (command === 'redo') event.sender.redo();
  });
  // Nobody is left to read the answer, and a CLI process must not outlive the app.
  app.on('window-all-closed', ai.cancelAll);
  app.on('before-quit', ai.cancelAll);
}

async function start(): Promise<void> {
  await app.whenReady();
  const page = createAppPage(
    path.join(__dirname, '../dist/index.html'), app.isPackaged ? undefined : process.env.VITE_DEV_SERVER_URL);
  denyPermissions(session.defaultSession);
  Menu.setApplicationMenu(Menu.buildFromTemplate(createMenuTemplate({
    appName: APP_NAME, isDevelopment: !app.isPackaged, onCommand: (command) => sendCommand(page, command),
  })));
  connect(page);
  createWindow(page);
  app.on('activate', () => showWindow(page));
}

void start();
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
