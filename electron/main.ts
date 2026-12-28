import path from 'node:path';

import { app, BrowserWindow } from 'electron';

function createWindow(): void {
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
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  const devServer = app.isPackaged ? undefined : process.env.VITE_DEV_SERVER_URL;
  void (devServer ? window.loadURL(devServer) : window.loadFile(path.join(__dirname, '../dist/index.html')));
}

void app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
