import type { ConversationTurn, PatternContext } from '../shared/ai';
import type { EdgeRef, EdgeRole, PatternEdge, PatternEngine, PatternSession } from '../shared/pattern';
import type { MeasureRow, SentQuestion } from '../shared/ui';
import { describeAbilities, describeRefusals, groupRefusals } from './abilities';
import { describeFitRanges } from './fit-ranges';
import { kindLabelOf } from './piece-labels';
import { describeLengthPieces, describeLines, lengthOf, lineLabel } from './lines';

type RowKey = 'frontNeckWidth' | 'backNeckWidth' | 'frontShoulder' | 'backShoulder' | 'collarLength' | 'neckTotal' | 'armholeTotal';
interface RoleInfo { label: string; row: RowKey; related: readonly RowKey[] }

/** Also the display order. */
const ROW_LABELS: Readonly<Record<RowKey, string>> = {
  neckTotal: '목둘레 전체',
  frontNeckWidth: '앞목너비 (반쪽)',
  backNeckWidth: '뒤목너비 (반쪽)',
  frontShoulder: '앞어깨선',
  backShoulder: '뒤어깨선',
  collarLength: '카라 달림선',
  armholeTotal: '암홀 전체',
};
const ROW_ORDER = Object.keys(ROW_LABELS) as RowKey[];

/** `related` lists the lines sewn to the selected one. */
const ROLE_INFO: Readonly<Partial<Record<EdgeRole, RoleInfo>>> = {
  'front-neck': { label: '앞목둘레', row: 'frontNeckWidth', related: ['collarLength'] },
  'back-neck': { label: '뒤목둘레', row: 'backNeckWidth', related: ['collarLength'] },
  'front-shoulder': { label: '앞어깨선', row: 'frontShoulder', related: ['backShoulder'] },
  'back-shoulder': { label: '뒤어깨선', row: 'backShoulder', related: ['frontShoulder'] },
  'collar-attach': { label: '카라 달림선', row: 'collarLength', related: ['neckTotal'] },
  'front-armhole': { label: '앞암홀', row: 'armholeTotal', related: [] },
  'back-armhole': { label: '뒤암홀', row: 'armholeTotal', related: [] },
};
const UNNAMED_LINE = '선택한 선';

export interface SelectionDescription {
  labels: readonly string[];
  selected: readonly MeasureRow[];
  related: readonly MeasureRow[];
}

const labelOf = (edge: PatternEdge): string => ROLE_INFO[edge.role]?.label ?? UNNAMED_LINE;

function findEdges(session: PatternSession, refs: readonly EdgeRef[]): readonly PatternEdge[] {
  const keys = new Set(refs.map(({ pieceId, edgeId }) => `${pieceId}/${edgeId}`));
  return session.pattern.pieces.flatMap((piece) => piece.edges.filter((edge) => keys.has(`${piece.id}/${edge.id}`)));
}

export function describeSelection(session: PatternSession, refs: readonly EdgeRef[]): SelectionDescription {
  const edges = findEdges(session, refs);
  const labels = [...new Set(edges.map(labelOf))];
  const ownLength = (edge: PatternEdge): MeasureRow => ({ label: `${labelOf(edge)} 길이`, mm: lengthOf(edge) });
  if (!session.measurements.ok) return { labels, selected: edges.map(ownLength), related: [] };

  const values = session.measurements.value;
  const infos = edges.flatMap((edge) => ROLE_INFO[edge.role] ?? []);
  const selectedKeys = new Set(infos.map(({ row }) => row));
  const relatedKeys = new Set(infos.flatMap(({ related }) => related));
  const rows = (isShown: (key: RowKey) => boolean): MeasureRow[] =>
    ROW_ORDER.filter(isShown).map((key) => ({ label: ROW_LABELS[key], mm: values[key] }));
  return {
    labels,
    selected: [...rows((key) => selectedKeys.has(key)), ...edges.filter(({ role }) => !ROLE_INFO[role]).map(ownLength)],
    related: rows((key) => relatedKeys.has(key) && !selectedKeys.has(key)),
  };
}

/** The panel shows garment totals; the model also needs to know exactly which lines were chosen. */
function contextSelection(session: PatternSession, refs: readonly EdgeRef[]): readonly MeasureRow[] {
  if (!session.measurements.ok) {
    const chosen = new Set(findEdges(session, refs));
    return session.pattern.pieces.flatMap((piece) => piece.edges.filter((edge) => chosen.has(edge))
      .map((edge) => ({ label: lineLabel(session.pattern, piece, edge), mm: lengthOf(edge) })));
  }
  const named = findEdges(session, refs).filter(({ role }) => ROLE_INFO[role]);
  return [...describeSelection(session, refs).selected, ...named.map((edge) => ({ label: `선택한 선: ${labelOf(edge)}`, mm: lengthOf(edge) }))];
}

export function toPatternContext(
  engine: Pick<PatternEngine, 'preview'>, session: PatternSession, question: SentQuestion, refs: readonly EdgeRef[],
  history?: readonly ConversationTurn[],
): PatternContext {
  const lengthPieces = describeLengthPieces(session.pattern);
  const refusedChanges = groupRefusals(describeRefusals(engine, session));
  const fittingRanges = describeFitRanges(engine, session);
  return {
    question: question.text,
    styleName: session.pattern.styleName,
    size: session.pattern.size,
    pieceNames: session.pattern.pieces.map(({ name }) => name),
    pieceKinds: session.pattern.pieces.map(kindLabelOf),
    selection: contextSelection(session, refs),
    ...(session.measurements.ok
      ? { measurements: session.measurements.value } : { measurements: null, lines: describeLines(session.pattern) }),
    ...(lengthPieces.length > 0 ? { lengthPieces } : {}),
    ...describeAbilities(engine, session),
    ...(refusedChanges.length > 0 ? { refusedChanges } : {}),
    ...(fittingRanges.length > 0 ? { fittingRanges } : {}),
    attachmentIds: question.attachments.map(({ id }) => id),
    ...(history && history.length > 0 ? { history } : {}),
  };
}
