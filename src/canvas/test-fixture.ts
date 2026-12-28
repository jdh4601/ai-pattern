import type {
  EdgeRef,
  Measurements,
  Pattern,
  PatternEdge,
  PatternPiece,
  PatternSession,
  PiecePlacement,
  Point,
  SolutionPreview,
} from '../shared/pattern';
import { ok } from '../shared/result';

function makeEdge(id: string, role: PatternEdge['role'], points: readonly Point[]): PatternEdge {
  return { id, role, points };
}

export function createSampleSession(): PatternSession {
  // Realistic polo-like proportions (front ~270x720mm, back ~270x760mm, collar ~60x440mm, plus an 'other' piece far right)
  const frontOutline: readonly Point[] = [
    { x: 0, y: 80 },
    { x: 40, y: 72 },
    { x: 78, y: 30 },
    { x: 220, y: 60 },
    { x: 215, y: 150 },
    { x: 270, y: 240 },
    { x: 270, y: 720 },
    { x: 0, y: 720 },
  ];
  const frontPiece: PatternPiece = {
    id: 'front',
    name: 'Body FR',
    role: 'front',
    outline: frontOutline,
    edges: [
      makeEdge('e-front-neck', 'front-neck', [
        { x: 0, y: 80 },
        { x: 40, y: 72 },
        { x: 78, y: 30 },
      ]),
      makeEdge('e-front-shoulder', 'front-shoulder', [
        { x: 78, y: 30 },
        { x: 220, y: 60 },
      ]),
      makeEdge('e-front-armhole', 'front-armhole', [
        { x: 220, y: 60 },
        { x: 215, y: 150 },
        { x: 270, y: 240 },
      ]),
      makeEdge('e-front-side', 'other', [
        { x: 270, y: 240 },
        { x: 270, y: 720 },
      ]),
      makeEdge('e-front-hem', 'other', [
        { x: 270, y: 720 },
        { x: 0, y: 720 },
      ]),
      makeEdge('e-front-cf', 'other', [
        { x: 0, y: 720 },
        { x: 0, y: 80 },
      ]),
    ],
    internalLines: [
      [
        { x: 10, y: 120 },
        { x: 10, y: 240 },
      ],
    ],
    grainline: [
      { x: 110, y: 200 },
      { x: 110, y: 380 },
    ],
    notches: [{ x: 40, y: 72 }],
  };

  const backOutline: readonly Point[] = [
    { x: 0, y: 240 },
    { x: 55, y: 150 },
    { x: 50, y: 60 },
    { x: 192, y: 0 },
    { x: 270, y: 35 },
    { x: 270, y: 760 },
    { x: 0, y: 760 },
  ];
  const backPiece: PatternPiece = {
    id: 'back',
    name: 'Body BK',
    role: 'back',
    outline: backOutline,
    edges: [
      makeEdge('e-back-armhole', 'back-armhole', [
        { x: 0, y: 240 },
        { x: 55, y: 150 },
        { x: 50, y: 60 },
      ]),
      makeEdge('e-back-shoulder', 'back-shoulder', [
        { x: 50, y: 60 },
        { x: 192, y: 0 },
      ]),
      makeEdge('e-back-neck', 'back-neck', [
        { x: 192, y: 0 },
        { x: 270, y: 35 },
      ]),
      makeEdge('e-back-cb', 'other', [
        { x: 270, y: 35 },
        { x: 270, y: 760 },
      ]),
      makeEdge('e-back-hem', 'other', [
        { x: 270, y: 760 },
        { x: 0, y: 760 },
      ]),
      makeEdge('e-back-side', 'other', [
        { x: 0, y: 760 },
        { x: 0, y: 240 },
      ]),
    ],
    internalLines: [],
    grainline: [
      { x: 135, y: 200 },
      { x: 135, y: 380 },
    ],
    notches: [],
  };

  // Vertical collar in sheet coordinates (height 440mm, width 60mm)
  const collarOutline: readonly Point[] = [
    { x: 0, y: 0 },
    { x: 60, y: 0 },
    { x: 60, y: 440 },
    { x: 0, y: 440 },
  ];
  const collarPiece: PatternPiece = {
    id: 'collar',
    name: 'Band CO',
    role: 'collar',
    outline: collarOutline,
    edges: [
      makeEdge('e-collar-top', 'other', [
        { x: 0, y: 0 },
        { x: 60, y: 0 },
      ]),
      makeEdge('e-collar-attach', 'collar-attach', [
        { x: 60, y: 0 },
        { x: 60, y: 440 },
      ]),
      makeEdge('e-collar-bottom', 'other', [
        { x: 60, y: 440 },
        { x: 0, y: 440 },
      ]),
      makeEdge('e-collar-outer', 'other', [
        { x: 0, y: 440 },
        { x: 0, y: 0 },
      ]),
    ],
    internalLines: [],
    grainline: [
      { x: 30, y: 140 },
      { x: 30, y: 300 },
    ],
    notches: [],
  };

  // Extra piece ('other') placed far to the right, as in core's place()
  const sleeveOutline: readonly Point[] = [
    { x: 0, y: 0 },
    { x: 350, y: 0 },
    { x: 350, y: 300 },
    { x: 0, y: 300 },
  ];
  const sleevePiece: PatternPiece = {
    id: 'sleeve',
    name: 'Sleeve',
    role: 'other',
    outline: sleeveOutline,
    edges: [
      makeEdge('e-sleeve-top', 'other', [
        { x: 0, y: 0 },
        { x: 350, y: 0 },
      ]),
    ],
    internalLines: [],
    grainline: null,
    notches: [],
  };

  const placements: readonly PiecePlacement[] = [
    { pieceId: 'front', matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 40 } },
    { pieceId: 'back', matrix: { a: 1, b: 0, c: 0, d: 1, e: 323.4, f: 0 } },
    { pieceId: 'collar', matrix: { a: 1, b: 0, c: 0, d: 1, e: 651.7, f: 58.3 } },
    { pieceId: 'sleeve', matrix: { a: 1, b: 0, c: 0, d: 1, e: 900, f: 0 } },
  ];

  const pattern: Pattern = {
    styleName: 'TEST_POLO',
    units: 'mm',
    size: '50',
    sizes: ['48', '50', '52'],
    pieces: [frontPiece, backPiece, collarPiece, sleevePiece],
    placements,
  };

  const measurements: Measurements = {
    frontNeckHalf: 110,
    backNeckHalf: 121,
    neckTotal: 462,
    collarLength: 440,
    frontNeckDepth: 81,
    frontNeckWidth: 78,
    backNeckWidth: 89,
    frontShoulder: 146,
    backShoulder: 146,
    armholeTotal: 515,
  };

  return {
    source: 'SYNTHETIC',
    options: { size: '50' },
    pattern,
    measurements: ok(measurements),
  };
}

export function createNeckRaisePreview(before: PatternSession): SolutionPreview {
  const afterPieces = before.pattern.pieces.map((piece) => {
    if (piece.id === 'front') {
      const raisedNeck: readonly Point[] = [
        { x: 0, y: 75 },
        { x: 40, y: 69 },
        { x: 78, y: 30 },
      ];
      return {
        ...piece,
        outline: [raisedNeck[0]!, raisedNeck[1]!, ...piece.outline.slice(2)],
        edges: piece.edges.map((edge) => {
          if (edge.id === 'e-front-neck') return { ...edge, points: raisedNeck };
          if (edge.id === 'e-front-cf') {
            return {
              ...edge,
              points: [
                { x: 0, y: 720 },
                { x: 0, y: 75 },
              ],
            };
          }
          return edge;
        }),
      };
    }
    if (piece.id === 'collar') {
      const outline: readonly Point[] = [
        { x: 0, y: 3.5 },
        { x: 60, y: 3.5 },
        { x: 60, y: 436.5 },
        { x: 0, y: 436.5 },
      ];
      return {
        ...piece,
        outline,
        edges: [
          makeEdge('e-collar-top', 'other', [outline[0]!, outline[1]!]),
          makeEdge('e-collar-attach', 'collar-attach', [outline[1]!, outline[2]!]),
          makeEdge('e-collar-bottom', 'other', [outline[2]!, outline[3]!]),
          makeEdge('e-collar-outer', 'other', [outline[3]!, outline[0]!]),
        ],
      };
    }
    return piece;
  });

  const measurementsBefore = before.measurements.ok
    ? before.measurements.value
    : {
        frontNeckHalf: 110,
        backNeckHalf: 121,
        neckTotal: 462,
        collarLength: 440,
        frontNeckDepth: 81,
        frontNeckWidth: 78,
        backNeckWidth: 89,
        frontShoulder: 146,
        backShoulder: 146,
        armholeTotal: 515,
      };
  const measurementsAfter: Measurements = {
    ...measurementsBefore,
    frontNeckDepth: 76,
    neckTotal: 455,
    collarLength: 433,
  };
  const after: PatternSession = {
    ...before,
    source: 'SYNTHETIC_AFTER_NECK',
    pattern: { ...before.pattern, pieces: afterPieces },
    measurements: ok(measurementsAfter),
  };
  // Includes e-front-cf ('other') as real core solutions.ts does when CF endpoint moves,
  // plus collar edges!
  const changedEdges: readonly EdgeRef[] = [
    { pieceId: 'front', edgeId: 'e-front-neck' },
    { pieceId: 'front', edgeId: 'e-front-cf' },
    { pieceId: 'collar', edgeId: 'e-collar-top' },
    { pieceId: 'collar', edgeId: 'e-collar-attach' },
    { pieceId: 'collar', edgeId: 'e-collar-bottom' },
    { pieceId: 'collar', edgeId: 'e-collar-outer' },
  ];

  return {
    adjustment: { kind: 'raise-front-neck', mm: 5 },
    before,
    after,
    measurementsBefore,
    measurementsAfter,
    pieceLengths: [],
    changedEdges,
    warnings: ['수정한 선의 시접을 확인해 주세요.'],
  };
}

export function createCollarMatchPreview(before: PatternSession): SolutionPreview {
  const afterPieces = before.pattern.pieces.map((piece) => {
    if (piece.id !== 'collar') return piece;
    const outline: readonly Point[] = [
      { x: 0, y: -11 },
      { x: 60, y: -11 },
      { x: 60, y: 451 },
      { x: 0, y: 451 },
    ];
    return {
      ...piece,
      outline,
      edges: [
        makeEdge('e-collar-top', 'other', [outline[0]!, outline[1]!]),
        makeEdge('e-collar-attach', 'collar-attach', [outline[1]!, outline[2]!]),
        makeEdge('e-collar-bottom', 'other', [outline[2]!, outline[3]!]),
        makeEdge('e-collar-outer', 'other', [outline[3]!, outline[0]!]),
      ],
    };
  });

  const measurementsBefore = before.measurements.ok
    ? before.measurements.value
    : {
        frontNeckHalf: 110,
        backNeckHalf: 121,
        neckTotal: 462,
        collarLength: 440,
        frontNeckDepth: 81,
        frontNeckWidth: 78,
        backNeckWidth: 89,
        frontShoulder: 146,
        backShoulder: 146,
        armholeTotal: 515,
      };
  const measurementsAfter: Measurements = {
    ...measurementsBefore,
    collarLength: 462,
  };
  const after: PatternSession = {
    ...before,
    source: 'SYNTHETIC_AFTER_COLLAR',
    pattern: { ...before.pattern, pieces: afterPieces },
    measurements: ok(measurementsAfter),
  };
  const changedEdges: readonly EdgeRef[] = [
    { pieceId: 'collar', edgeId: 'e-collar-top' },
    { pieceId: 'collar', edgeId: 'e-collar-attach' },
    { pieceId: 'collar', edgeId: 'e-collar-bottom' },
    { pieceId: 'collar', edgeId: 'e-collar-outer' },
  ];

  return {
    adjustment: { kind: 'match-collar' },
    before,
    after,
    measurementsBefore,
    measurementsAfter,
    pieceLengths: [],
    changedEdges,
    warnings: ['수정한 선의 시접을 확인해 주세요.'],
  };
}
