import { useId, useState, type ReactNode } from 'react';

import type { EdgeRole, PieceRole } from '../shared/pattern';
import type { PieceDialogProps } from '../shared/ui';
import { Dialog } from './Dialog';
import styles from './Dialog.module.css';

const CORE_ROLES: readonly PieceRole[] = ['front', 'back', 'collar'];
const PIECE_ROLES: Record<PieceRole, string> = { front: '앞판', back: '뒤판', collar: '카라', other: '기타' };
const EDGE_ROLES: Record<EdgeRole, string> = {
  'front-neck': '앞목둘레', 'back-neck': '뒤목둘레', 'front-shoulder': '앞어깨선', 'back-shoulder': '뒤어깨선',
  'front-armhole': '앞암홀', 'back-armhole': '뒤암홀', 'collar-attach': '카라 달림선', other: '기타',
};

interface ChoiceProps<Role extends string> {
  label: string;
  value: Role | '';
  roles: Record<Role, string>;
  disabled?: boolean;
  drawing?: ReactNode;
  onChange(role: Role): void;
}

function Choice<Role extends string>({ label, value, roles, disabled, drawing, onChange }: ChoiceProps<Role>) {
  return (
    <label className={drawing ? `${styles.choice} ${styles.pieceRow}` : styles.choice}>
      {drawing !== undefined && <span className={styles.pieceDrawing} aria-hidden="true">{drawing}</span>}
      <span className={styles.choiceLabel}>{label}</span>
      <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value as Role)}>
        {value === '' && <option value="" disabled>선택해 주세요</option>}
        {Object.entries<string>(roles).map(([role, name]) => <option key={role} value={role}>{name}</option>)}
      </select>
    </label>
  );
}

interface EdgeChoiceItem {
  readonly key: string;
  readonly pieceId: string;
  readonly label: string;
  readonly isLocked: boolean;
  readonly original: EdgeRole;
  readonly role: EdgeRole;
}

function groupEdgesByPiece(edges: readonly EdgeChoiceItem[]): readonly { readonly pieceId: string; readonly items: readonly EdgeChoiceItem[] }[] {
  const groups: { pieceId: string; items: EdgeChoiceItem[] }[] = [];
  const byPiece = new Map<string, EdgeChoiceItem[]>();
  for (const item of edges) {
    let list = byPiece.get(item.pieceId);
    if (!list) {
      list = [];
      byPiece.set(item.pieceId, list);
      groups.push({ pieceId: item.pieceId, items: list });
    }
    list.push(item);
  }
  return groups;
}

export function PieceDialog({ pieces, edges, message, renderPieceDrawing, onCancel, onConfirm }: PieceDialogProps) {
  const titleId = useId();
  // Only the user's changes are kept, so new props from the app are never hidden by old state.
  const [pieceChoices, setPieceChoices] = useState<Readonly<Record<string, PieceRole>>>({});
  const [edgeChoices, setEdgeChoices] = useState<Readonly<Record<string, EdgeRole>>>({});

  const pickedPieces = pieces.map(({ id, name, role }) => ({ id, name, role: pieceChoices[id] ?? role }));
  const count = (target: PieceRole) => pickedPieces.filter(({ role }) => role === target).length;
  const hasCoreRoles = CORE_ROLES.every((role) => count(role) === 1);
  const hasDuplicateCore = CORE_ROLES.some((role) => count(role) > 1);
  const missingCore = CORE_ROLES.filter((role) => count(role) === 0).map((role) => PIECE_ROLES[role]);
  const roleWarning = hasDuplicateCore
    ? '앞판, 뒤판, 카라는 각각 하나씩만 지정해 주세요.'
    : missingCore.length > 0
      ? `${missingCore.join(', ')} 역할을 지정해 주세요.`
      : null;
  const chosenPieces = pickedPieces.map((piece) => ({ ...piece, role: piece.role ?? (hasCoreRoles ? 'other' : null) }));
  const pieceById = new Map(chosenPieces.map((piece) => [piece.id, piece]));
  // The lines of a piece with a new role are read again by the app, so their old roles must not be sent back.
  const changedPieces = new Set(pieces.filter(({ id, role }) => {
    const next = chosenPieces.find((piece) => piece.id === id)?.role ?? null;
    return next !== role;
  }).map(({ id }) => id));
  const chosenEdges: readonly EdgeChoiceItem[] = edges.map(({ ref, label, role }) => {
    const key = `${ref.pieceId}/${ref.edgeId}`;
    const isLocked = changedPieces.has(ref.pieceId);
    return { key, pieceId: ref.pieceId, label, isLocked, original: role, role: isLocked ? role : edgeChoices[key] ?? role };
  });
  const edgeGroups = groupEdgesByPiece(chosenEdges);
  const isComplete = hasCoreRoles && chosenPieces.every(({ role }) => role !== null) && !hasDuplicateCore;

  function choosePiece(pieceId: string, next: PieceRole) {
    setPieceChoices({ ...pieceChoices, [pieceId]: next });
    const otherPieces = Object.entries(edgeChoices).filter(([key]) => !key.startsWith(`${pieceId}/`));
    setEdgeChoices(Object.fromEntries(otherPieces));
  }

  function confirm() {
    const changedEdges = chosenEdges.filter(({ role, original }) => role !== original);
    onConfirm({
      pieceRoles: Object.fromEntries(chosenPieces.flatMap(({ id, role }) => (role ? [[id, role]] : []))),
      edgeRoles: Object.fromEntries(changedEdges.map(({ key, role }) => [key, role])),
    });
  }

  return (
    <Dialog labelledBy={titleId} className={styles.pieceDialog} onClose={onCancel}>
      <div className={styles.pieceHeader}>
        <h2 id={titleId} className={styles.title}>조각 지정</h2>
        <p className={styles.text}>{message}</p>
        <p className={styles.pieceNote}>지정하면 도면 수정까지 할 수 있습니다. 지정하지 않아도 AI에 질문할 수 있습니다.</p>
      </div>
      <div className={styles.pieceBody} data-testid="piece-dialog-scroll">
        <fieldset className={styles.group}>
          <legend>조각</legend>
          {chosenPieces.map(({ id, name, role }) => (
            <Choice
              key={id}
              label={name}
              value={role ?? ''}
              roles={PIECE_ROLES}
              drawing={renderPieceDrawing ? renderPieceDrawing(id) : undefined}
              onChange={(next) => choosePiece(id, next)}
            />
          ))}
        </fieldset>
        {chosenEdges.length > 0 && (
          <fieldset className={styles.group}>
            <legend>선</legend>
            {chosenEdges.some(({ isLocked }) => isLocked) && (
              <p className={styles.pieceNote}>역할을 바꾼 조각의 선은 확인을 누르면 다시 읽습니다.</p>
            )}
            {edgeGroups.map(({ pieceId, items }) => {
              const piece = pieceById.get(pieceId);
              const pieceTitle = piece
                ? `${piece.name}${piece.role ? ` (${PIECE_ROLES[piece.role]})` : ''}`
                : pieceId;
              return (
                <div key={pieceId} className={styles.edgeGroup}>
                  <div className={styles.edgePieceHeader}>
                    {renderPieceDrawing && (
                      <span className={styles.edgePieceDrawing} aria-hidden="true">{renderPieceDrawing(pieceId)}</span>
                    )}
                    <span className={styles.edgePieceName}>{pieceTitle}</span>
                  </div>
                  {items.map(({ key, label, role, isLocked }) => (
                    <Choice
                      key={key}
                      label={label}
                      value={role}
                      roles={EDGE_ROLES}
                      disabled={isLocked}
                      onChange={(next) => setEdgeChoices({ ...edgeChoices, [key]: next })}
                    />
                  ))}
                </div>
              );
            })}
          </fieldset>
        )}
      </div>
      <div className={styles.pieceFooter}>
        {roleWarning && (
          <p className={styles.alert} role="alert">{roleWarning}</p>
        )}
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} onClick={onCancel}>지정하지 않고 질문하기</button>
          <button type="button" className={styles.primary} disabled={!isComplete} onClick={confirm}>확인</button>
        </div>
      </div>
    </Dialog>
  );
}
