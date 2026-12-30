import type { PatternPiece, PieceKind } from '../shared/pattern';

const LABELS: Readonly<Record<PieceKind, string>> = {
  front: '앞판', back: '뒤판', collar: '카라', sleeve: '소매', lower: '바지', skirt: '치마', auxiliary: '부속',
};

/** A role that the user or the app gave wins over the name in the file. null when neither says. */
export const kindLabelOf = ({ role, kind }: PatternPiece): string | null => {
  const known = role && role !== 'other' ? role : kind;
  return known ? LABELS[known] : null;
};
