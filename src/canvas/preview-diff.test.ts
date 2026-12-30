import { patternEngine } from '../core';
import { block, dxf, garment, jacket, JACKET_UP, line, point, poly, unwrap } from '../core/sample';
import { openConfirmed, openTemplate, rotated } from '../core/testing-templates';
import type { Pattern, PatternPiece, PatternSession, Point, SolutionPreview } from '../shared/pattern';
import {
  alignSessionToBase,
  alignedAfterMatrix,
  computePatternDiff,
  diffPolyline,
} from './preview-diff';
import {
  createCollarMatchPreview,
  createNeckRaisePreview,
  createSampleSession,
} from './test-fixture';

function movePoints(points: readonly Point[], dx: number, dy: number): Point[] {
  return points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
}

function makePieceWithSeamAndGrain(): { before: Pattern; after: Pattern } {
  const basePiece: PatternPiece = {
    id: 'p1',
    name: 'Front',
    role: 'front',
    outline: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 200 },
      { x: 0, y: 200 },
    ],
    edges: [
      { id: 'seam-top', role: 'other', points: [{ x: 10, y: 10 }, { x: 90, y: 10 }] },
      { id: 'seam-bottom', role: 'other', points: [{ x: 10, y: 190 }, { x: 90, y: 190 }] },
    ],
    internalLines: [
      [{ x: 50, y: 40 }, { x: 50, y: 120 }],
      [{ x: 20, y: 160 }, { x: 80, y: 160 }],
    ],
    grainline: [{ x: 50, y: 50 }, { x: 50, y: 150 }],
    notches: [{ x: 50, y: 0 }, { x: 100, y: 180 }],
  };

  const movedPiece: PatternPiece = {
    ...basePiece,
    outline: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 220 },
      { x: 0, y: 220 },
    ],
    edges: [
      basePiece.edges[0]!,
      { id: 'seam-bottom', role: 'other', points: [{ x: 10, y: 210 }, { x: 90, y: 210 }] },
    ],
    internalLines: [
      basePiece.internalLines[0]!,
      [{ x: 20, y: 180 }, { x: 80, y: 180 }],
    ],
    grainline: [{ x: 50, y: 60 }, { x: 50, y: 160 }],
    notches: [basePiece.notches[0]!, { x: 100, y: 200 }],
  };

  const placements = [{ pieceId: 'p1', matrix: { a: 1, b: 0, c: 0, d: 1, e: 15, f: 25 } }];
  const pattern = (pieces: readonly PatternPiece[]): Pattern => ({
    styleName: 'Test',
    units: 'mm',
    size: 'M',
    sizes: ['M'],
    pieces,
    placements,
  });
  return { before: pattern([basePiece]), after: pattern([movedPiece]) };
}

describe('diffPolyline', () => {
  it('omits unchanged segments and trims collinear overlap on outline extensions', () => {
    const before: readonly Point[] = [
      { x: 0, y: 720 },
      { x: 0, y: 80 },
      { x: 40, y: 72 },
      { x: 78, y: 30 },
      { x: 220, y: 60 },
    ];
    const after: readonly Point[] = [
      { x: 0, y: 720 },
      { x: 0, y: 75 },
      { x: 40, y: 69 },
      { x: 78, y: 30 },
      { x: 220, y: 60 },
    ];

    const diffs = diffPolyline(before, after, false, true);
    // Only the 5mm CF extension (0,80)->(0,75) merged with the raised neck (0,75)->(40,69)->(78,30)
    expect(diffs).toHaveLength(1);
    expect(diffs[0]).toEqual([
      { x: 0, y: 80 },
      { x: 0, y: 75 },
      { x: 40, y: 69 },
      { x: 78, y: 30 },
    ]);
  });

  it('omits collinearly shortened segments on outline while keeping moved non-collinear segments', () => {
    const before: readonly Point[] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 200 },
      { x: 0, y: 200 },
    ];
    const after: readonly Point[] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 170 },
      { x: 0, y: 170 },
    ];

    const diffs = diffPolyline(before, after, true, true);
    expect(diffs).toEqual([[{ x: 100, y: 170 }, { x: 0, y: 170 }]]);
  });

  it('keeps collinearly shifted open internal lines when trimCollinear is false', () => {
    const before: readonly Point[] = [{ x: 10, y: 100 }, { x: 10, y: 200 }];
    const after: readonly Point[] = [{ x: 10, y: 130 }, { x: 10, y: 230 }];

    const diffs = diffPolyline(before, after, false, false);
    expect(diffs).toEqual([after]);
  });
});

describe('computePatternDiff placement alignment and piece elements', () => {
  it('aligns overlay pieces to base pattern placements even when after placements drift', () => {
    const before = createSampleSession();
    const preview = createCollarMatchPreview(before);
    const shiftedAfter: Pattern = {
      ...preview.after.pattern,
      placements: preview.after.pattern.placements.map((p) =>
        p.pieceId === 'collar' ? { ...p, matrix: { ...p.matrix, e: 999, f: 888 } } : p,
      ),
    };

    const matrix = alignedAfterMatrix(before.pattern, shiftedAfter, 'collar');
    expect(matrix).toEqual(before.pattern.placements.find((p) => p.pieceId === 'collar')!.matrix);

    const aligned = alignSessionToBase(before.pattern, { ...preview.after, pattern: shiftedAfter });
    expect(aligned.pattern.placements).toEqual(before.pattern.placements);
  });

  it('includes moved outline, internal lines, standalone seams, grainline, and notches while excluding unchanged ones', () => {
    const { before, after } = makePieceWithSeamAndGrain();
    const diffs = computePatternDiff(before, after);
    expect(diffs).toHaveLength(1);
    const diff = diffs[0]!;

    expect(diff.diffFill).not.toBeNull();
    // Side extensions (200->220) + moved hem (100,220)->(0,220) merge into one continuous path
    expect(diff.outlinePaths).toEqual([
      [
        { x: 100, y: 200 },
        { x: 100, y: 220 },
        { x: 0, y: 220 },
        { x: 0, y: 200 },
      ],
    ]);
    // Only the second internal line moved; the first stays out of orange
    expect(diff.internalPaths).toEqual([[{ x: 20, y: 180 }, { x: 80, y: 180 }]]);
    // Only the moved standalone seam edge appears
    expect(diff.seamPaths).toEqual([[{ x: 10, y: 210 }, { x: 90, y: 210 }]]);
    // Grainline moved
    expect(diff.grainline).toEqual([{ x: 50, y: 60 }, { x: 50, y: 160 }]);
    // Only the second notch moved; the first unchanged notch is omitted
    expect(diff.notches).toHaveLength(1);
    expect(diff.notches[0]!.point).toEqual({ x: 100, y: 200 });
  });

  it('does not hide the center-front extension on neck raise as filterHighlightedChangedEdges did', () => {
    const before = createSampleSession();
    const preview = createNeckRaisePreview(before);
    const diffs = computePatternDiff(before.pattern, preview.after.pattern);

    const frontDiff = diffs.find((d) => d.pieceId === 'front');
    expect(frontDiff).toBeDefined();
    // Must contain both the 5mm CF extension (0,80)->(0,75) and the raised neck curve
    const flatPoints = frontDiff!.outlinePaths.flat();
    expect(flatPoints).toContainEqual({ x: 0, y: 80 });
    expect(flatPoints).toContainEqual({ x: 0, y: 75 });
    expect(flatPoints).toContainEqual({ x: 40, y: 69 });
    expect(flatPoints).toContainEqual({ x: 78, y: 30 });
    // Unchanged hem/side points must NOT be drawn in orange
    expect(flatPoints).not.toContainEqual({ x: 0, y: 720 });
    expect(flatPoints).not.toContainEqual({ x: 270, y: 720 });
    // Unchanged back and sleeve pieces must not appear at all
    expect(diffs.some((d) => d.pieceId === 'back')).toBe(false);
    expect(diffs.some((d) => d.pieceId === 'sleeve')).toBe(false);
  });

  it('handles moved points even when outline vertex count changes', () => {
    const { before, after } = makePieceWithSeamAndGrain();
    const extraVertex: Pattern = {
      ...after,
      pieces: [
        {
          ...after.pieces[0]!,
          outline: movePoints([...after.pieces[0]!.outline, { x: 0, y: 110 }], 0, 0),
        },
      ],
    };
    const diffs = computePatternDiff(before, extraVertex);
    expect(diffs).toHaveLength(1);
    expect(diffs[0]!.outlinePaths).toHaveLength(1);
  });
});

describe('computePatternDiff on real templates and all adjustment kinds', () => {
  const polo = openTemplate('SS17_M_POLO_REG_ASTM.DXF');
  const sideways = openTemplate('GMX1016S18_AAMA.DXF');

  const diffFor = (session: PatternSession, preview: SolutionPreview) =>
    computePatternDiff(session.pattern, preview.after.pattern);

  it('neck raise on polo template includes front neck, CF extension, moved internal lines, moved notches, and collar', () => {
    const preview = unwrap(patternEngine.preview(polo, { kind: 'raise-front-neck', mm: 10 }));
    const diffs = diffFor(polo, preview);
    const ids = diffs.map((d) => d.pieceId);

    const front = polo.pattern.pieces.find((p) => p.role === 'front')!;
    const back = polo.pattern.pieces.find((p) => p.role === 'back')!;
    const collar = polo.pattern.pieces.find((p) => p.role === 'collar')!;

    expect(ids).toContain(front.id);
    expect(ids).toContain(collar.id);
    expect(ids).not.toContain(back.id);

    const frontDiff = diffs.find((d) => d.pieceId === front.id)!;
    expect(frontDiff.outlinePaths.length).toBeGreaterThan(0);
    expect(frontDiff.diffFill).not.toBeNull();
    expect(frontDiff.internalPaths).toHaveLength(4);
    expect(frontDiff.notches).toHaveLength(1);
    expect(frontDiff.grainline).toBeNull();

    const collarDiff = diffs.find((d) => d.pieceId === collar.id)!;
    expect(collarDiff.outlinePaths.length).toBeGreaterThan(0);
    expect(collarDiff.internalPaths.length).toBeGreaterThan(0);
    expect(collarDiff.notches).toHaveLength(2);
  });

  it('neck narrow on polo template highlights front and back neck/shoulder, internal lines and notches without touching collar', () => {
    const preview = unwrap(patternEngine.preview(polo, { kind: 'narrow-neck', mm: 10 }));
    const diffs = diffFor(polo, preview);

    const front = polo.pattern.pieces.find((p) => p.role === 'front')!;
    const back = polo.pattern.pieces.find((p) => p.role === 'back')!;
    const collar = polo.pattern.pieces.find((p) => p.role === 'collar')!;

    expect(diffs.map((d) => d.pieceId).sort()).toEqual([front.id, back.id].sort());
    expect(diffs.some((d) => d.pieceId === collar.id)).toBe(false);
    expect(diffs.find((d) => d.pieceId === front.id)!.notches).toHaveLength(1);
    expect(diffs.find((d) => d.pieceId === back.id)!.notches).toHaveLength(2);
  });

  it('collar match on polo template highlights only the collar piece', () => {
    const preview = unwrap(patternEngine.preview(polo, { kind: 'match-collar' }));
    const diffs = diffFor(polo, preview);
    const collar = polo.pattern.pieces.find((p) => p.role === 'collar')!;

    expect(diffs.map((d) => d.pieceId)).toEqual([collar.id]);
    expect(diffs[0]!.outlinePaths.length).toBeGreaterThan(0);
    expect(diffs[0]!.notches).toHaveLength(2);
    expect(diffs[0]!.diffFill).not.toBeNull();
  });

  it('length change on polo and jacket highlights only moved hem region and leaves unchanged upper seams/darts untouched', () => {
    const poloPreview = unwrap(
      patternEngine.preview(polo, {
        kind: 'change-length',
        mm: -30,
        pieceNames: ['SS17_M POLO REG FR', 'SS17_M POLO REG BK'],
      }),
    );
    const poloDiffs = diffFor(polo, poloPreview);
    expect(poloDiffs).toHaveLength(2);
    for (const d of poloDiffs) {
      expect(d.outlinePaths.length).toBeGreaterThan(0);
      expect(d.internalPaths.length).toBeGreaterThan(0);
      expect(d.notches).toHaveLength(1);
      expect(d.diffFill).not.toBeNull();
    }

    const jacketSession = unwrap(patternEngine.open(jacket(), JACKET_UP));
    const jacketPreview = unwrap(
      patternEngine.preview(jacketSession, {
        kind: 'change-length',
        mm: -30,
        pieceNames: ['Body_Front', 'Body_Back', 'Body_Panel'],
      }),
    );
    const jacketDiffs = diffFor(jacketSession, jacketPreview);
    expect(jacketDiffs).toHaveLength(3);
    const frontPiece = jacketSession.pattern.pieces.find((p) => p.name === 'Body_Front')!;
    const frontDiff = jacketDiffs.find((d) => d.pieceId === frontPiece.id)!;
    // The front dart (internalLine) did not move so it must not turn orange
    expect(frontDiff.internalPaths).toHaveLength(0);
    // Unchanged shoulder point (100, 770) must not appear in orange outline segments
    expect(frontDiff.outlinePaths.flat()).not.toContainEqual({ x: 100, y: 770 });
  });

  it('armhole change highlights armhole curve, side seam, sleeve cap and moved notch without touching neck or hem', () => {
    const sleevePts = [[0, 0], [80, 0], [80, 100], [60, 112], [52, 125], [40, 130], [28, 125], [20, 112], [0, 100]] as const;
    const panelPts = [[0, 0], [50, 0], [50, 80], [35, 68], [15, 68], [0, 80]] as const;
    const bodyPts = [[0, 150], [15, 155], [30, 170], [60, 160], [59, 145], [65, 130], [80, 120], [80, 0], [0, 0]] as const;
    const bodyLayers = [...poly(1, bodyPts), ...poly(84, bodyPts), ...line(7, [20, 20], [20, 100]), ...point(4, [65, 130])];
    const source = dxf([
      ...block('Body_Front', 'M', bodyLayers),
      ...block('Body_Back', 'M', bodyLayers),
      ...block('Side_Panel', 'M', [...poly(1, panelPts), ...line(7, [25, 10], [25, 50])]),
      ...block('Sleeve', 'M', [...poly(1, sleevePts), ...line(7, [40, 20], [40, 80])]),
    ]);
    const session = openConfirmed(source);
    const preview = unwrap(
      patternEngine.preview(session, {
        kind: 'change-armhole',
        basis: 'depth',
        mm: -5,
        armholes: [
          { pieceName: 'Body_Front', lineNumbers: [3] },
          { pieceName: 'Body_Back', lineNumbers: [3] },
          { pieceName: 'Side_Panel', lineNumbers: [3] },
        ],
      }),
    );

    const diffs = diffFor(session, preview);
    expect(diffs).toHaveLength(4);
    const frontPiece = session.pattern.pieces.find((p) => p.name === 'Body_Front')!;
    const frontDiff = diffs.find((d) => d.pieceId === frontPiece.id)!;
    expect(frontDiff.notches).toHaveLength(1);
    expect(frontDiff.outlinePaths.flat()).not.toContainEqual({ x: 0, y: 150 });
    expect(frontDiff.outlinePaths.flat()).not.toContainEqual({ x: 0, y: 0 });
    expect(frontDiff.grainline).toBeNull();

    // Also test measured garment() armhole change
    const demo = unwrap(patternEngine.open(garment()));
    const demoPreview = unwrap(patternEngine.preview(demo, { kind: 'change-armhole', basis: 'depth', mm: 5 }));
    const demoDiffs = diffFor(demo, demoPreview);
    expect(demoDiffs).toHaveLength(2);
  });

  it('width change on jacket highlights widened side seams while leaving unchanged neck and dart untouched', () => {
    const jacketSession = unwrap(patternEngine.open(jacket(), JACKET_UP));
    const preview = unwrap(
      patternEngine.preview(jacketSession, {
        kind: 'change-width',
        part: 'body',
        basis: 'girth',
        mm: 40,
        pieces: [
          { pieceName: 'Body_Front', copies: 1 },
          { pieceName: 'Body_Back', copies: 1 },
          { pieceName: 'Body_Panel', copies: 2 },
        ],
      }),
    );
    const diffs = diffFor(jacketSession, preview);
    expect(diffs).toHaveLength(3);
    const frontPiece = jacketSession.pattern.pieces.find((p) => p.name === 'Body_Front')!;
    const frontDiff = diffs.find((d) => d.pieceId === frontPiece.id)!;
    expect(frontDiff.outlinePaths.length).toBeGreaterThan(0);
    expect(frontDiff.internalPaths).toHaveLength(0);
    expect(frontDiff.outlinePaths.flat()).not.toContainEqual({ x: 0, y: 740 });
  });

  it('sideways patterns (real template and rotated jacket) align unchanged lines and highlight moved parts', () => {
    const sideNeck = unwrap(patternEngine.preview(sideways, { kind: 'raise-front-neck', mm: 10 }));
    const sideNeckDiffs = diffFor(sideways, sideNeck);
    expect(sideNeckDiffs).toHaveLength(2);
    const sideFront = sideways.pattern.pieces.find((p) => p.role === 'front')!;
    const sideFrontDiff = sideNeckDiffs.find((d) => d.pieceId === sideFront.id)!;
    expect(sideFrontDiff.internalPaths).toHaveLength(4);
    expect(sideFrontDiff.notches).toHaveLength(1);

    const sideLength = unwrap(
      patternEngine.preview(sideways, {
        kind: 'change-length',
        mm: -30,
        pieceNames: ['GMX1016S18FR', 'GMX1016S18BK'],
      }),
    );
    const sideLengthDiffs = diffFor(sideways, sideLength);
    expect(sideLengthDiffs).toHaveLength(2);

    const rotatedSession = unwrap(patternEngine.open(rotated(jacket(), 3), {
      pieceUp: {
        Body_Front_M: 'right',
        Body_Panel_M: 'right',
      },
    }));
    const rotatedPreview = unwrap(
      patternEngine.preview(rotatedSession, {
        kind: 'change-length',
        mm: -30,
        pieceNames: ['Body_Front', 'Body_Back', 'Body_Panel'],
      }),
    );
    const rotatedDiffs = diffFor(rotatedSession, rotatedPreview);
    expect(rotatedDiffs).toHaveLength(3);
    for (const d of rotatedDiffs) {
      expect(d.outlinePaths.length).toBeGreaterThan(0);
      expect(d.diffFill).not.toBeNull();
    }
  });
});
