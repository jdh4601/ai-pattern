import {
  SOLUTION_HEIGHT,
  SOLUTION_WIDTH,
  alignedBeforeMatrix,
  computeSolutionView,
  filterHighlightedChangedEdges,
  isCollarOnlyChange,
} from './solution-view';
import {
  createCollarMatchPreview,
  createNeckRaisePreview,
  createSampleSession,
} from './test-fixture';

describe('solution-view helpers', () => {
  it('detects collar-only changes versus body changes', () => {
    const before = createSampleSession();
    expect(isCollarOnlyChange(createCollarMatchPreview(before))).toBe(true);
    expect(isCollarOnlyChange(createNeckRaisePreview(before))).toBe(false);
  });

  it('excludes role=other edges on front and back pieces while keeping collar edges', () => {
    const before = createSampleSession();
    const preview = createNeckRaisePreview(before);
    const highlighted = filterHighlightedChangedEdges(preview);

    expect(highlighted.some((e) => e.pieceId === 'front' && e.edgeId === 'e-front-neck')).toBe(true);
    expect(highlighted.some((e) => e.pieceId === 'front' && e.edgeId === 'e-front-cf')).toBe(false);
    expect(highlighted.some((e) => e.pieceId === 'collar' && e.edgeId === 'e-collar-attach')).toBe(true);
  });

  it('aligns before piece using after placement matrix to avoid registration drift', () => {
    const before = createSampleSession();
    const preview = createCollarMatchPreview(before);
    const shiftedAfter = {
      ...preview.after.pattern,
      placements: preview.after.pattern.placements.map((p) =>
        p.pieceId === 'collar' ? { ...p, matrix: { ...p.matrix, f: 55 } } : p,
      ),
    };
    const matrix = alignedBeforeMatrix(preview.before.pattern, shiftedAfter, 'collar');
    expect(matrix.f).toBe(55);
  });

  it('frames front-neck, front-shoulder and front-armhole large inside 400x168 without including collar or hem', () => {
    const before = createSampleSession();
    const preview = createNeckRaisePreview(before);
    const view = computeSolutionView(preview, SOLUTION_WIDTH, SOLUTION_HEIGHT);

    expect(view.collarHorizontal).toBe(false);
    expect(view.rotateDeg).toBe(0);
    expect(view.focusPieceIds).toEqual(['front']);
    // Front neck+shoulder+armhole is 270mm wide x 210mm tall -> scale ~0.64-0.7px/mm (not shrunk for 720mm hem or collar at x=651)
    expect(view.scale).toBeGreaterThan(0.55);
    expect(view.scale).toBeLessThan(0.9);
  });

  it('rotates a vertical collar horizontally when only the collar changes', () => {
    const before = createSampleSession();
    const preview = createCollarMatchPreview(before);
    const view = computeSolutionView(preview, SOLUTION_WIDTH, SOLUTION_HEIGHT);

    expect(view.collarHorizontal).toBe(true);
    expect(view.rotateDeg).toBe(-90);
    expect(view.beforeCollarCm).toBe('44.0');
    expect(view.afterCollarCm).toBe('46.2');
    // Collar length 462mm should fill most of the 400px width (like 3-3)
    expect(462 * view.scale).toBeLessThanOrEqual(SOLUTION_WIDTH);
    expect(462 * view.scale).toBeGreaterThan(330);
  });
});
