import { useCallback, useMemo, useRef, useState } from 'react';

import type { FileError } from '../../shared/desktop';
import type { Dialog } from '../dialog';
import { initialState, reduce, type AppAction, type AppState } from '../state';

/** Everything the parts of the workspace share. `latest*` is up to date before the next render. */
export interface Screen {
  state: AppState;
  dialog: Dialog | null;
  notice: string | null;
  dispatch(action: AppAction): void;
  latestState(): AppState;
  latestDialog(): Dialog | null;
  showDialog(dialog: Dialog | null): void;
  /** Does nothing and returns false when `shown` was closed or replaced in the meantime. */
  updateDialog(shown: Dialog, next: Dialog | null): boolean;
  showNotice(notice: string | null): void;
  report(error: FileError): void;
  /** Logs a call to the main process that did not even return an error, and tells the user. */
  reportFailure(message: string, error: unknown): void;
  /** Changes when the screen moves to another file or conversation, so that late answers can be dropped. */
  visit(): number;
  leave(): number;
}

export function useScreen(): Screen {
  const [state, setState] = useState(initialState);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, showNotice] = useState<string | null>(null);
  // Async code must not compare with an old render, and two clicks can arrive before the next one.
  const latest = useRef({ state, dialog, visit: 0 });

  const dispatch = useCallback((action: AppAction) => {
    latest.current.state = reduce(latest.current.state, action);
    setState(latest.current.state);
  }, []);
  const showDialog = useCallback((next: Dialog | null) => {
    latest.current.dialog = next;
    setDialog(next);
  }, []);

  const stable = useMemo(() => ({
    dispatch,
    showDialog,
    showNotice,
    latestState: () => latest.current.state,
    latestDialog: () => latest.current.dialog,
    updateDialog: (shown: Dialog, next: Dialog | null) => {
      if (latest.current.dialog !== shown) return false;
      showDialog(next);
      return true;
    },
    report: (error: FileError) => { if (error.code !== 'cancelled') showNotice(error.message); },
    reportFailure: (message: string, error: unknown) => {
      console.error(message, error);
      showNotice(message);
    },
    visit: () => latest.current.visit,
    leave: () => { latest.current.visit += 1; return latest.current.visit; },
  }), [dispatch, showDialog]);
  return useMemo(() => ({ ...stable, state, dialog, notice }), [stable, state, dialog, notice]);
}
