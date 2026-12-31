import type { ConversationTurn } from '../shared/ai';
import { formatCollarRatio } from '../shared/collar';
import { formatCm } from '../shared/measure';
import type { Adjustment, PatternEngine, PatternSession } from '../shared/pattern';
import { CALCULATION_VERSION, ORIGINAL_VERSION, type VersionRecord } from '../shared/version-history';
import type { LoggedStep, SettledStep } from './state';

export interface TrackedTurn extends ConversationTurn {
  /** Kept in memory so switching back to a branch can restore its applied amount. */
  application?: { versionId: string; title: string; adjustment: Adjustment };
}

export interface ConversationCheckpoint {
  title: string;
  conversationId: string | null;
  turns: readonly TrackedTurn[];
  log: readonly LoggedStep[];
  step: SettledStep;
}

export interface VersionEntry {
  record: VersionRecord;
  session?: PatternSession;
  unavailable?: true;
  warnings?: readonly string[];
  /** The conversation before and after traversing this version's parent link using undo/redo. */
  before?: ConversationCheckpoint;
  after?: ConversationCheckpoint;
}

export interface VersionHistory {
  root: PatternSession;
  /** Append order, oldest first. Original is represented by root. */
  entries: readonly VersionEntry[];
  currentId: string;
  redoChild: Readonly<Record<string, string>>;
}

export const emptyHistory = (root: PatternSession): VersionHistory => ({ root, entries: [], currentId: ORIGINAL_VERSION, redoChild: {} });
export const entryOf = (history: VersionHistory, id: string) => history.entries.find(v => v.record.id === id);
export const sessionOf = (history: VersionHistory, id: string) => id === ORIGINAL_VERSION ? history.root : entryOf(history, id)?.session;

export function mergeRecords(history: VersionHistory, records: readonly VersionRecord[]): VersionHistory {
  const known = new Map(history.entries.map(entry => [entry.record.id, entry]));
  const entries = records.map(record => known.get(record.id) ?? { record });
  const ids = new Set(entries.map(entry => entry.record.id));
  return { ...history, entries: [...entries, ...history.entries.filter(entry => !ids.has(entry.record.id))] };
}

export function ancestry(history: VersionHistory, id = history.currentId): readonly VersionEntry[] {
  const entries: VersionEntry[] = [];
  const byId = new Map(history.entries.map(entry => [entry.record.id, entry]));
  const seen = new Set<string>();
  let next = id;
  while (next !== ORIGINAL_VERSION && !seen.has(next)) {
    seen.add(next);
    const entry = byId.get(next);
    if (!entry) break;
    entries.push(entry);
    next = entry.record.parentId;
  }
  return entries;
}

export function turnsAt(turns: readonly TrackedTurn[], history: VersionHistory): readonly TrackedTurn[] {
  const active = new Set(ancestry(history).map(entry => entry.record.id));
  return turns.map(({ appliedTitle: _title, appliedAdjustment: _adjustment, application, ...turn }) => ({
    ...turn,
    ...(application ? { application } : {}),
    ...(application && active.has(application.versionId) ? { appliedTitle: application.title, appliedAdjustment: application.adjustment } : {}),
  }));
}

/** The renderer's private version identifiers do not go to the model. */
export function contextTurns(turns: readonly TrackedTurn[], history: VersionHistory | null): readonly ConversationTurn[] {
  const active = history ? ancestry(history).slice().reverse() : [];
  const known = new Set(turns.map(turn => turn.application?.versionId));
  // A version reopened from disk has no original conversation in memory, but its edit is real.
  const edits = active.filter(entry => !known.has(entry.record.id)).map(({ record }) => ({
    question: '수정 이력에서 선택된 도면', heading: record.title, intro: '현재 도면에 반영된 수정',
    appliedTitle: record.title, appliedAdjustment: record.adjustment,
  }));
  const actual = history ? turnsAt(turns, history) : turns;
  return [...edits, ...actual.map(({ application: _application, ...turn }) => turn)].slice(-50);
}

/** When a click travels back to an ancestor, remember each child it just left. */
export function redoAfterVisit(history: VersionHistory, target: string): Readonly<Record<string, string>> {
  const path = ancestry(history);
  const index = path.findIndex(entry => entry.record.parentId === target);
  if (index < 0) return history.redoChild;
  return { ...history.redoChild, ...Object.fromEntries(path.slice(0, index + 1).map(e => [e.record.parentId, e.record.id])) };
}

export interface ReplayResult { sessions: readonly { id: string; session: PatternSession; warnings: readonly string[] }[]; failedId?: string; cancelled?: true }

/** Stored versions are calculated only when selected, starting at the nearest cached ancestor. */
export async function replayVersion(history: VersionHistory, id: string, engine: Pick<PatternEngine, 'preview' | 'replayLegacy'>,
  isCurrent: () => boolean = () => true, yieldStep: () => Promise<void> = () => new Promise(resolve => setTimeout(resolve, 0))): Promise<ReplayResult> {
  const pending: VersionEntry[] = [];
  const byId = new Map(history.entries.map(entry => [entry.record.id, entry]));
  const cached = (versionId: string) => versionId === ORIGINAL_VERSION ? history.root : byId.get(versionId)?.session;
  let next = id;
  let session: PatternSession | undefined = cached(id);
  const seen = new Set<string>();
  while (!session) {
    const entry = byId.get(next);
    if (!entry || entry.unavailable || seen.has(next)) return { sessions: [], failedId: next };
    seen.add(next);
    pending.push(entry);
    next = entry.record.parentId;
    session = cached(next);
  }
  const sessions: ReplayResult['sessions'][number][] = [];
  for (const entry of pending.reverse()) {
    await yieldStep();
    if (!isCurrent()) return { sessions, cancelled: true };
    try {
      const { adjustment, calculationVersion } = entry.record;
      const replayOld = calculationVersion !== CALCULATION_VERSION && engine.replayLegacy;
      const result: ReturnType<PatternEngine['preview']> = replayOld ? replayOld(session, adjustment, calculationVersion) : engine.preview(session, adjustment);
      if (!result.ok) return { sessions, failedId: entry.record.id };
      session = result.value.after;
      sessions.push({ id: entry.record.id, session, warnings: result.value.warnings });
    } catch {
      return { sessions, failedId: entry.record.id };
    }
  }
  return { sessions };
}

export function withReplay(history: VersionHistory, result: ReplayResult): VersionHistory {
  const sessions = new Map(result.sessions.map(entry => [entry.id, entry]));
  const failed = new Set(result.failedId ? [result.failedId] : []);
  const entries = history.entries.map(entry => {
    const { id, parentId } = entry.record;
    if (failed.has(id) || failed.has(parentId)) {
      failed.add(id);
      return { ...entry, unavailable: true as const };
    }
    const replayed = sessions.get(id);
    return replayed ? { ...entry, session: replayed.session, warnings: replayed.warnings } : entry;
  });
  return { ...history, entries };
}

/** Match-collar has no requested amount in its stored adjustment. Show its measured change once calculated. */
export function historyRows(history: VersionHistory | null) {
  if (!history) return [];
  return history.entries.map(entry => {
    const { adjustment } = entry.record;
    if (adjustment.kind !== 'match-collar') return entry;
    const before = sessionOf(history, entry.record.parentId)?.measurements;
    const after = entry.session?.measurements;
    if (!before?.ok || !after?.ok) return entry;
    const delta = after.value.collarLength - before.value.collarLength;
    return { ...entry, summary: `카라 길이 ${delta > 0 ? '+' : ''}${formatCm(delta)}cm (${formatCollarRatio(adjustment.ratio)})` };
  });
}
