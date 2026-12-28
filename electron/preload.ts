import { contextBridge, ipcRenderer, webUtils } from 'electron';

import { createDesktopApi } from './desktop-api';
import { isEditingText } from './text-input';

contextBridge.exposeInMainWorld('desktop', createDesktopApi(
  ipcRenderer, () => isEditingText(document.activeElement), (file) => webUtils.getPathForFile(file),
));
