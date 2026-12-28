import {
  SOLUTION_HEIGHT,
  SOLUTION_WIDTH,
  alignedBeforeMatrix,
  computeSolutionView,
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

  it('zooms into changed neck area inside 400x168 without rotating', () => {
    const before = createSampleSession();
    const preview = createNeckRaisePreview(before);
    const view = computeSolutionView(preview, SOLUTION_WIDTH, SOLUTION_HEIGHT);

    expect(view.collarHorizontal).toBe(false);
    expect(view.rotateDeg).toBe(0);
    expect(view.scale).toBeGreaterThan(0.5);
  });

  it('rotates a vertical collar horizontally when only the collar changes', () => {
    const before = createSampleSession();
    const preview = createCollarMatchPreview(before);
    const view = computeSolutionView(preview, SOLUTION_WIDTH, SOLUTION_HEIGHT);

    expect(view.collarHorizontal).toBe(true);
    expect(view.rotateDeg).toBe(-90);
    expect(view.beforeCollarCm).toBe('44.0');
    expect(view.afterCollarCm).toBe('46.2');
    // Collar length 462mm should fit cleanly within 400px width
    expect(462 * view.scale).toBeLessThanOrEqual(SOLUTION_WIDTH);
    expect(462 * view.scale).toBeGreaterThan(250);
  });
});
