import { PatternPreview } from '../canvas';
import { ApiKeyDialog, ExportDialog, ExportDoneDialog, PieceDialog } from '../panel';
import { OpenOptionsDialog } from './OpenOptionsDialog';
import { PieceStatusDialog } from './PieceStatusDialog';
import { TemplateDialog } from './TemplateDialog';
import { lineLabel } from './lines';
import type { useWorkspace } from './useWorkspace';
import { ancestry } from './versions';

/** The version text of the standard, and not a style or piece that is merely named after it. */
const ASTM_HEADER = /\bASTM\/D\d+/i;

export function Dialogs({ workspace }: { workspace: ReturnType<typeof useWorkspace> }) {
  const { dialog, closeDialog, state: { document, versionHistory } } = workspace;
  if (!dialog) return null;
  if (dialog.name === 'settings') {
    return (
      <ApiKeyDialog hasKey={dialog.hasKey} isSaving={dialog.isSaving} error={dialog.error}
        onSave={(key) => void workspace.saveApiKey(key)} onClear={() => void workspace.clearApiKey()} onClose={closeDialog} />
    );
  }
  if (dialog.name === 'open-options') {
    // A file may ask for its units first and then for a size, and each question starts with its own choice.
    const key = `${dialog.file.documentId}/${dialog.needsUnits ? 'units' : 'size'}`;
    return <OpenOptionsDialog key={key} dialog={dialog} onCancel={closeDialog} onConfirm={workspace.chooseOpenOptions} />;
  }
  if (dialog.name === 'templates') {
    return <TemplateDialog templates={dialog.templates} skipped={dialog.skipped} onCancel={closeDialog}
      onOpenFolder={() => void workspace.openTemplateFolder()} onStart={workspace.startTemplate} />;
  }
  if (dialog.name === 'piece-status') {
    return <PieceStatusDialog pattern={dialog.pattern} states={dialog.states} onCancel={closeDialog} isSaving={workspace.isSaving} onConfirm={(pieceUp) => void workspace.assignDirections(pieceUp)} />;
  }
  if (!document) return null;
  const { pattern, measurements } = document.session;
  if (dialog.name === 'pieces') {
    const needsEdges = !measurements.ok && measurements.error.code === 'edges-unidentified';
    const edges = needsEdges ? pattern.pieces.filter(({ role }) => role && role !== 'other').flatMap((piece) =>
      piece.edges.map((edge) => ({ ref: { pieceId: piece.id, edgeId: edge.id }, role: edge.role, label: lineLabel(pattern, piece, edge) }))) : [];
    return (
      <PieceDialog
        key={document.id}
        pieces={pattern.pieces}
        edges={edges}
        message={dialog.message}
        renderPieceDrawing={(pieceId) => {
          const piece = pattern.pieces.find(({ id }) => id === pieceId);
          return piece ? <PatternPreview pattern={{ ...pattern, pieces: [piece] }} /> : null;
        }}
        onCancel={closeDialog}
        onConfirm={workspace.assignRoles}
      />
    );
  }
  if (dialog.name === 'exported') {
    return <ExportDoneDialog fileName={dialog.fileName} originalFileName={dialog.originalFileName} onClose={closeDialog} />;
  }
  const warnings = [...new Set(versionHistory ? ancestry(versionHistory).flatMap(entry => entry.warnings ?? []) : [])];
  return (
    <ExportDialog fileName={dialog.fileName} format={ASTM_HEADER.test(document.session.source) ? 'ASTM' : '원본과 같은 DXF'} pieceCount={pattern.pieces.length} size={pattern.size}
      otherSizeCount={pattern.sizes.filter((size) => size !== pattern.size).length} warnings={warnings}
      isSaving={dialog.isSaving} error={dialog.error} onCancel={closeDialog} onExport={() => void workspace.confirmExport()} />
  );
}
