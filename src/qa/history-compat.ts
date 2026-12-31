/**
 * Run in each git archive with tsx: history-compat.ts <record|replay> <template> <directory> [size].
 * QA_CALCULATION is the calculationVersion that the recording code wrote. Leave it unset for code before PR #31.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { patternEngine as engine } from '../core';
import { openConfirmed, templateText } from '../core/testing-templates';
import { emptyHistory, mergeRecords, replayVersion } from '../app/versions';
import { createVersionStore } from '../../electron/version-history';
import { versionRecord } from '../../electron/ipc-schemas';
import type { Adjustment, PatternSession, SingleAdjustment } from '../shared/pattern';
import type { VersionRecord } from '../shared/version-history';

const calculation = Number(process.env.QA_CALCULATION) || undefined;
const versioned = (record: VersionRecord) => (calculation ? { ...record, calculationVersion: calculation } as VersionRecord : record);
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
function drawing(session: PatternSession): string {
  const result = engine.exportDxf(session);
  if (!result.ok) throw Error(result.error.message);
  return digest(result.value);
}
function candidates(session: PatternSession): SingleAdjustment[] {
  const names = session.pattern.pieces.map(p => p.name);
  const selections = [names, ...names.map(name => [name])];
  return [{ kind: 'match-collar' }, { kind: 'match-collar', ratio: 0.95 }, ...[3, -3, 10, -10].flatMap((mm): SingleAdjustment[] => [
    { kind: 'raise-front-neck', mm }, { kind: 'narrow-neck', mm },
    { kind: 'change-armhole', basis: 'depth', mm }, { kind: 'change-armhole', basis: 'girth', mm },
    ...selections.flatMap((pieceNames): SingleAdjustment[] => [
      { kind: 'change-length', mm, pieceNames }, { kind: 'shift-shoulder-seam', mm, pieceNames },
      { kind: 'change-body-balance', mm, pieceNames }, { kind: 'change-shoulder-slope', mm, pieceNames },
      { kind: 'change-sleeve-cap', mm, pieceNames },
      ...(['body', 'sleeve'] as const).flatMap(part => (['piece', 'girth'] as const).map(basis => ({
        kind: 'change-width' as const, part, basis, mm, pieces: pieceNames.map(pieceName => ({ pieceName, copies: 1 })),
      }))),
    ]),
  ])];
}
interface Saved { record: VersionRecord; hash: string }
async function main() {
  const [mode, file, directory, size] = process.argv.slice(2) as [string, string, string, string?];
  const source = templateText(file), fingerprint = digest(source);
  const options = file === 'clo2-pattern.dxf' ? { units: 'cm' as const } : {};
  const root = openConfirmed(source, { ...options, ...(size ? { size } : {}) });
  const scope = { size: root.pattern.size, units: root.pattern.units };
  const store = createVersionStore(path.join(directory, 'store'), versionRecord);
  const label = size ? `${file}.${size}` : file;
  const manifest = path.join(directory, `${label}.json`);
  if (mode === 'record') {
    const saved: Saved[] = [];
    for (const adjustment of candidates(root)) {
      const result = engine.preview(root, adjustment);
      if (!result.ok) continue;
      const record = versioned({ id: randomUUID(), parentId: 'original', createdAt: new Date().toISOString(), title: adjustment.kind, adjustment });
      if (!versionRecord.safeParse(record).success) continue;
      await store.append(fingerprint, scope, record);
      saved.push({ record, hash: drawing(result.value.after) });
    }
    // Also preserve several old multi-step branches and bundled edits.
    const representative = [...new Map(saved.map(item => [item.record.adjustment.kind, item])).values()];
    for (const first of representative) {
      const parent = engine.preview(root, first.record.adjustment);
      if (!parent.ok) continue;
      for (const second of representative) {
        const steps = [first.record.adjustment, second.record.adjustment] as SingleAdjustment[];
        for (const [adjustment, parentId, session] of [[steps[1]!, first.record.id, parent.value.after], [{ kind: 'compound', steps }, 'original', root]] as const) {
          const result = engine.preview(session, adjustment as Adjustment);
          if (!result.ok) continue;
          const record = versioned({ id: randomUUID(), parentId, createdAt: new Date().toISOString(), title: adjustment.kind, adjustment: adjustment as Adjustment });
          if (!versionRecord.safeParse(record).success) continue;
          await store.append(fingerprint, scope, record);
          saved.push({ record, hash: drawing(result.value.after) });
        }
      }
    }
    mkdirSync(directory, { recursive: true });
    writeFileSync(manifest, JSON.stringify(saved));
    console.log(label, saved.length);
  } else {
    const saved: Saved[] = JSON.parse(readFileSync(manifest, 'utf8'));
    const records = await store.load(fingerprint, scope);
    const history = mergeRecords(emptyHistory(root), records);
    const failures = [];
    for (const { record, hash } of saved) {
      const replay = await replayVersion(history, record.id, engine, () => true, async () => {});
      const session = replay.sessions.at(-1)?.session;
      if (replay.failedId || !session || drawing(session) !== hash) failures.push({ record, reason: replay.failedId || !session ? 'unavailable' : 'changed' });
    }
    writeFileSync(path.join(directory, `${label}.failures.json`), JSON.stringify(failures, null, 2));
    console.log(label, `saved=${saved.length} loaded=${records.length} unavailable=${failures.filter(f => f.reason === 'unavailable').length} changed=${failures.filter(f => f.reason === 'changed').length}`);
  }
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
