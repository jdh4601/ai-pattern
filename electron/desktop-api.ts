import type { IpcRenderer } from 'electron';

import type { AiDraft, DesktopApi, MenuCommand } from '../src/shared/desktop';
import { AI_DRAFT, EDIT_TEXT, MENU_COMMAND } from './channels';

type Ipc = Pick<IpcRenderer, 'invoke' | 'send'> & {
  on<T>(channel: string, listener: (event: unknown, value: T) => void): unknown;
  removeListener<T>(channel: string, listener: (event: unknown, value: T) => void): unknown;
};

/** The page is not trusted to name paths. An object with its own `map` could, so only a real array of dropped files is taken. */
const pathsOf = (files: unknown, pathOf: (file: File) => string): readonly string[] => {
  if (!Array.isArray(files)) throw new TypeError('Dropped files must be an array.');
  const paths = files.map((file: File) => pathOf(file));
  if (paths.includes('')) throw new TypeError('A dropped file has no path.');
  return paths;
};

/** Everything the window can do outside its own page. Each function has its own fixed channel. */
export const createDesktopApi = (ipc: Ipc, isTyping: () => boolean, pathOf: (file: File) => string): DesktopApi => ({
  openDxf: () => ipc.invoke('openDxf'),
  listTemplates: () => ipc.invoke('listTemplates'),
  openTemplateFolder: () => ipc.invoke('openTemplateFolder'),
  suggestExportName: (documentId) => ipc.invoke('suggestExportName', documentId),
  saveDxf: (documentId, suggestedName, text) => ipc.invoke('saveDxf', documentId, suggestedName, text),
  saveDirections: (documentId, pieceUp) => ipc.invoke('saveDirections', documentId, pieceUp),
  saveSeams: (documentId, seamPairs) => ipc.invoke('saveSeams', documentId, seamPairs),
  pickAttachments: (source) => ipc.invoke('pickAttachments', source),
  attachDropped: async (files) => ipc.invoke('attachDropped', pathsOf(files, pathOf)),
  removeAttachment: (id) => ipc.invoke('removeAttachment', id),
  analyze: (requestId, context) => ipc.invoke('analyze', requestId, context),
  propose: (requestId, request) => ipc.invoke('propose', requestId, request),
  cancelAi: (requestId) => ipc.invoke('cancelAi', requestId),
  hasApiKey: () => ipc.invoke('hasApiKey'),
  setApiKey: (key) => ipc.invoke('setApiKey', key),
  clearApiKey: () => ipc.invoke('clearApiKey'),
  listConversations: () => ipc.invoke('listConversations'),
  loadConversation: (id) => ipc.invoke('loadConversation', id),
  saveConversation: (record) => ipc.invoke('saveConversation', record),
  loadVersionHistory: (documentId, scope) => ipc.invoke('loadVersionHistory', documentId, scope),
  appendVersion: (documentId, scope, record) => ipc.invoke('appendVersion', documentId, scope, record),
  onAiDraft: (listener) => {
    const onDraft = (_event: unknown, draft: AiDraft): void => listener(draft);
    ipc.on(AI_DRAFT, onDraft);
    return () => { ipc.removeListener(AI_DRAFT, onDraft); };
  },
  onMenuCommand: (listener) => {
    const onCommand = (_event: unknown, command: MenuCommand): void => {
      if ((command === 'undo' || command === 'redo') && isTyping()) ipc.send(EDIT_TEXT, command);
      else listener(command);
    };
    ipc.on(MENU_COMMAND, onCommand);
    return () => { ipc.removeListener(MENU_COMMAND, onCommand); };
  },
});
