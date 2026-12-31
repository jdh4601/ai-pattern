import type { Result } from './result';

/** Lengths are millimetres. DXF points keep the file's own axes. */
export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; width: number; height: number }

export type PieceRole = 'front' | 'back' | 'collar' | 'other';
/** What the name and the category in the file say. `lower` is any part of trousers. */
export type PieceKind = 'front' | 'back' | 'collar' | 'sleeve' | 'lower' | 'skirt' | 'auxiliary';
export type EdgeRole =
  | 'front-neck' | 'back-neck' | 'front-shoulder' | 'back-shoulder'
  | 'front-armhole' | 'back-armhole' | 'collar-attach' | 'other';

/** A direction in the axes of the file, whose y grows upwards. */
export type UpDirection = 'up' | 'down' | 'left' | 'right';

/** Which end of each piece is up, by piece id. The id holds the size. */
export type PieceDirections = Readonly<Record<string, UpDirection>>;

export interface EdgeRef { pieceId: string; edgeId: string }

export interface PatternEdge {
  id: string;
  role: EdgeRole;
  points: readonly Point[];
}

export interface PatternPiece {
  id: string;
  name: string;
  /** null: the piece could not be identified and the user must choose. */
  role: PieceRole | null;
  /** null: the labels are missing or disagree. */
  kind?: PieceKind | null;
  outline: readonly Point[];
  edges: readonly PatternEdge[];
  internalLines: readonly (readonly Point[])[];
  grainline: readonly [Point, Point] | null;
  notches: readonly Point[];
  /** Points from the hem to the neck, waist or sleeve cap. */
  up?: Point;
  /**
   * `neck`: proven by the collar seam, or the neck and shoulder, and not up to the user. `shape`: has a hem at one end.
   * `convention`: only suggested by another piece of the file that is upright. `guess`: unknown.
   * The user must confirm both of these before the piece is changed.
   */
  upSource?: 'neck' | 'shape' | 'user' | 'convention' | 'guess';
  /**
   * Why `up` is probably right although `upSource` is `guess`: `shape`, the piece looks upright, but nothing says what it is.
   * `grainline`, only its arrow says so, in a file where no direction is proven.
   */
  upHint?: 'shape' | 'grainline';
  /** Set when it is known which way is down, so that the hem can be moved. Otherwise `blocked` says why not. */
  canChangeLength?: true;
  /** `direction`: can be changed once the user has said which end is up. `message` is Korean copy. */
  blocked?: { kind: 'direction' | 'drawing'; message: string };
}

/** Maps file points to the sheet: x' = a*x + c*y + e, y' = b*x + d*y + f. Sheet y grows down. */
export interface PiecePlacement {
  pieceId: string;
  matrix: { a: number; b: number; c: number; d: number; e: number; f: number };
}

export type LengthUnit = 'mm' | 'cm' | 'inch';

export interface Pattern {
  styleName: string;
  units: LengthUnit;
  size: string;
  sizes: readonly string[];
  pieces: readonly PatternPiece[];
  /** Pieces of this size that cannot be drawn. `message` is Korean copy. */
  unreadable?: readonly { name: string; message: string }[];
  placements: readonly PiecePlacement[];
}

export interface Measurements {
  frontNeckHalf: number;
  backNeckHalf: number;
  neckTotal: number;
  collarLength: number;
  frontNeckDepth: number;
  frontNeckWidth: number;
  backNeckWidth: number;
  frontShoulder: number;
  backShoulder: number;
  armholeTotal: number;
}

export type SingleAdjustment =
  | { kind: 'raise-front-neck'; mm: number }
  | { kind: 'narrow-neck'; mm: number }
  /** The collar becomes `ratio` times the whole neck. Only records saved by older builds have no ratio, which means 1. */
  | { kind: 'match-collar'; ratio?: number }
  /** Positive makes the named pieces longer and negative shorter. Works without neck measurements. */
  | { kind: 'change-length'; mm: number; pieceNames: readonly string[] }
  | ArmholeAdjustment
  | WidthAdjustment
  /** Positive lifts the shoulder tip; negative lowers it. */
  | { kind: 'change-shoulder-slope'; mm: number; pieceNames: readonly string[] }
  /** Positive shifts the seam toward the front, negative toward the back. Names both bodies. */
  | { kind: 'shift-shoulder-seam'; mm: number; pieceNames: readonly string[] }
  /** Positive adds length above the bust; negative removes it. */
  | { kind: 'change-body-balance'; mm: number; pieceNames: readonly string[] }
  /** Positive raises the cap; negative lowers it. */
  | { kind: 'change-sleeve-cap'; mm: number; pieceNames: readonly string[] };

export type Adjustment = SingleAdjustment | {
  kind: 'compound';
  /** Two to four individual changes, applied in order as one adjustment. */
  steps: readonly SingleAdjustment[];
};

/** One or more consecutive outline lines, numbered from 1 as shown to the AI. */
export interface NamedPatternLines { pieceName: string; lineNumbers: readonly number[] }

/** Positive increases the depth or perimeter of one complete armhole. */
export interface ArmholeAdjustment {
  kind: 'change-armhole';
  basis: 'depth' | 'girth';
  mm: number;
  armholes?: readonly NamedPatternLines[];
  sleeveCaps?: readonly NamedPatternLines[];
}

/**
 * `piece` changes the width of every named piece by mm. `girth` shares mm over one whole circumference,
 * in which each piece occurs `copies` times.
 */
export interface WidthAdjustment {
  kind: 'change-width';
  part: 'body' | 'sleeve';
  basis: 'piece' | 'girth';
  mm: number;
  pieces: readonly { pieceName: string; copies: number }[];
}

export interface LengthComparison { before: number; after: number }

export interface PieceLengthComparison extends LengthComparison {
  name: string;
  /** Actual sewn side lengths, distinct from the vertical height. Absent when their shape is unknown. */
  sideSeams?: readonly LengthComparison[];
}

/** `underarm`: the two edges of a one-piece sleeve. `inseam` and `outseam` belong to trousers. */
export type SeamKind = 'side' | 'shoulder' | 'armhole-cap' | 'neck-collar' | 'underarm' | 'inseam' | 'outseam';

/** One line of a piece that is sewn. `points` is only a part of the edges when the file draws two seams as one edge. */
export interface SeamPart {
  pieceId: string;
  pieceName: string;
  edgeIds: readonly string[];
  points: readonly Point[];
  /** How often the line occurs in the whole seam, such as 2 for the neck of a half front. */
  copies: number;
}

/** Lines that are sewn together. The parts of one side follow each other along the seam. */
export interface SeamPair {
  id: string;
  kind: SeamKind;
  a: readonly SeamPart[];
  b: readonly SeamPart[];
}

/** A seam that the file does not prove. The user must choose, and no value may be made up for it. */
export interface SeamQuestion {
  kind: SeamKind;
  /** Korean copy. */
  reason: string;
  candidates: readonly SeamPart[];
}
/** Lengths of the two sides of a seam in millimetres, with every copy. `difference` is b − a, and `ratio` is b ÷ a. */
export interface SeamLength { a: number; b: number; difference: number; ratio: number }

/** A seam of the drawing with the lengths between its matching notches, which are empty when none match. */
export interface MeasuredSeam {
  pair: SeamPair;
  length: SeamLength;
  sections: readonly SeamLength[];
  /** The lines are cutting lines, so the lengths may include seam allowance. */
  isCuttingLine: boolean;
}

export type SeamStatus = 'ok' | 'warning' | 'unresolved';
export interface SeamLengthChange {
  before: SeamLength;
  after: SeamLength;
  /** The difference that the change caused. For a collar it is measured from the first ratio to the neck. */
  newGap: number;
}

/** The angle across a seam where it ends, in degrees. 180 is a smooth line. */
export interface SeamJoint {
  /** Korean name of the place, such as the shoulder tip. */
  at: string;
  before: number;
  after: number;
  change: number;
  status: SeamStatus;
}

export interface SeamCheck extends SeamLengthChange {
  pair: SeamPair;
  /** Empty for a collar and for the cap of a set-in sleeve. */
  joints: readonly SeamJoint[];
  sections: readonly SeamLengthChange[];
  status: SeamStatus;
  /** Korean copy: what could not be compared. */
  note?: string;
}

export interface ArmholeComparison {
  depthChange: number;
  girth: LengthComparison;
  sleeveCap: LengthComparison | null;
  pieces: readonly { name: string; depth: LengthComparison | null; curve: LengthComparison; sideSeams: readonly LengthComparison[] }[];
  edges: readonly EdgeRef[];
  /** Original outline indices of the armhole itself, even when a DXF edge also includes the side seam. */
  focus: { pieceId: string; vertexIndices: readonly number[] };
}

export interface WidthComparison {
  /** A single sewn circumference, accounting for the supplied cut quantities. */
  girth: LengthComparison | null;
  pieces: readonly (LengthComparison & { name: string; part: 'body' | 'sleeve'; copies: number })[];
}

export type PatternErrorCode =
  | 'invalid-dxf' | 'unknown-units' | 'size-required' | 'size-not-found'
  | 'pieces-unidentified' | 'edges-unidentified'
  /** Can be shown but not measured or adjusted, whatever roles the user chooses. */
  | 'unsupported-pattern'
  | 'invalid-adjustment' | 'invalid-geometry' | 'verification-failed';

/** message is Korean copy that can be shown to the user. */
export interface PatternError { code: PatternErrorCode; message: string; sizes?: readonly string[] }

export interface OpenOptions {
  size?: string;
  units?: LengthUnit;
  pieceRoles?: Readonly<Record<string, PieceRole>>;
  pieceUp?: PieceDirections;
  /** Keyed by `${pieceId}/${edgeId}`. */
  edgeRoles?: Readonly<Record<string, EdgeRole>>;
}

/** Immutable. `source` is the complete DXF text including every applied change. */
export interface PatternSession {
  source: string;
  options: OpenOptions;
  pattern: Pattern;
  /** Fails when pieces or edges are unidentified; the pattern can still be viewed. */
  measurements: Result<Measurements, PatternError>;
  /** Set by a change: ids of pieces that were already broken in the opened file and are saved untouched. */
  brokenPieces?: readonly string[];
}

export interface SolutionPreview {
  adjustment: Adjustment;
  before: PatternSession;
  after: PatternSession;
  /** null when the neck and collar cannot be measured. */
  measurementsBefore: Measurements | null;
  measurementsAfter: Measurements | null;
  /** The pieces of a length change in millimetres, and empty for every other change. */
  pieceLengths: readonly PieceLengthComparison[];
  /** Independent armhole measurements, even if the garment neck cannot be measured. */
  armhole?: ArmholeComparison;
  width?: WidthComparison;
  changedEdges: readonly EdgeRef[];
  /** Every proven seam of the garment, before and after the change. */
  seams?: readonly SeamCheck[];
  /** Seams at the changed pieces that could not be checked. */
  seamQuestions?: readonly SeamQuestion[];
  /** Korean notes about notches, seam allowance or the placket. */
  warnings: readonly string[];
  /** Those of `warnings` that affect cutting, such as a cap that could not be fitted. They are shown first. */
  cutWarnings?: readonly string[];
}

export type SnapMode = 'endpoint' | 'free' | 'intersection' | 'midpoint';

/** Implemented by src/core/index.ts, which exports `patternEngine: PatternEngine`. */
export interface PatternEngine {
  open(source: string, options?: OpenOptions): Result<PatternSession, PatternError>;
  preview(session: PatternSession, adjustment: Adjustment): Result<SolutionPreview, PatternError>;
  /** Re-reads the text and checks measurements within 0.1 mm before returning it. */
  exportDxf(session: PatternSession): Result<string, PatternError>;
  /** `area` is in sheet millimetres. */
  selectEdges(session: PatternSession, area: Rect): readonly EdgeRef[];
  /** `point` and `radius` are in sheet millimetres. */
  snap(session: PatternSession, point: Point, mode: SnapMode, radius: number): Point | null;
}
