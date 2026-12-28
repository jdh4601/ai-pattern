import path from 'node:path';

import { app, BrowserWindow, Menu, session } from 'electron';

import type { MenuCommand } from '../src/shared/desktop';
import { createAppPage } from './app-page';
import type { AppPage } from './app-page';
import { MENU_COMMAND } from './channels';
import { createMenuTemplate } from './menu';
import { denyPermissions, keepOnPage } from './window-policy';

const APP_NAME = 'AI 패턴';

let mainWindow: BrowserWindow | null = null;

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
  // Without a window there is no pattern or conversation to act on, so the command only brings one back.
  if (mainWindow) mainWindow.webContents.send(MENU_COMMAND, command);
  else createWindow(page);
}

async function start(): Promise<void> {
  await app.whenReady();
  const page = createAppPage(
    path.join(__dirname, '../dist/index.html'), app.isPackaged ? undefined : process.env.VITE_DEV_SERVER_URL);
  denyPermissions(session.defaultSession);
  Menu.setApplicationMenu(Menu.buildFromTemplate(createMenuTemplate({
    appName: APP_NAME, isDevelopment: !app.isPackaged, onCommand: (command) => sendCommand(page, command),
  })));
  createWindow(page);
  app.on('activate', () => showWindow(page));
}

void start();
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
