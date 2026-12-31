import type { AttachedPart, PatternPiece, PieceKind } from '../shared/pattern';

interface PieceLabels { name: string; category?: string | undefined }

const AUXILIARY = /pocket|cuff|placket|yoke|facing|lining|interlin|hood|flap|waist\s?band|주머니|안단|안감|커프스|(?:^|[\s_-])(?:tab|stand)(?:$|[\s_-])/i;
const LOWER = /(?:^|[\s_-])(?:leg|pants?|trousers?|shorts?)(?:$|[\s_-])|바지|팬츠/i;
const SKIRT = /skirt|스커트|치마/i;
const SLEEVE = /sleeve|소매|(?:^|[\s_-])SL\d*(?:$|[\s_-])/i;
const NECK_RIB = /(?:^|[\s_-])rib(?:$|[\s_-])/i;

const FRONT = /(?:(?:^|[\s_\d-]|\d[A-Z])FR|(?:^|[\s_-])(?:FRONT(?:[\s_-](?:BODY|BODICE))?|앞판|앞몸판))$/i;
const BACK = /(?:(?:^|[\s_\d-]|\d[A-Z])BK|(?:^|[\s_-])(?:BACK(?:[\s_-](?:BODY|BODICE))?|뒤판|뒤몸판))$/i;
const COLLAR = /(?:(?:^|[\s_\d-]|\d[A-Z])CO|(?:^|[\s_-])(?:COLLAR|카라|칼라|에리))$/i;

function ofName(name: string): PieceKind | null {
  const base = name.trim().replace(/(?:[\s_-]self(?:fabric)?)(?:[\s_-]\d+)?$/i, '');
  if (AUXILIARY.test(base) || /(?:^|[\s_-])panel(?:$|[\s_-])/i.test(base)) return null;
  if (SLEEVE.test(base)) return 'sleeve';
  if (FRONT.test(base)) return 'front';
  if (BACK.test(base)) return 'back';
  return COLLAR.test(base) ? 'collar' : null;
}

/** For the halves of trousers, whose names go on after the word, as in "Pants Front Left". Null when the name has none or both. */
export function frontOrBack({ name }: Pick<PatternPiece, 'name'>): 'front' | 'back' | null {
  const isFront = /(?:^|[\s_-])(?:front|FR|F)(?:$|[\s_\d-])|앞/i.test(name), isBack = /(?:^|[\s_-])(?:back|BK|B)(?:$|[\s_\d-])|뒤|뒷/i.test(name);
  return isFront === isBack ? null : isFront ? 'front' : 'back';
}

function ofCategory(label: string): PieceKind | null {
  const category = label.replace(/\bwith cuffs?\b/i, '');
  if (AUXILIARY.test(category)) return 'auxiliary';
  if (SLEEVE.test(category)) return 'sleeve';
  if (LOWER.test(category)) return 'lower';
  if (/\bCOLLAR\b/i.test(category)) return 'collar';
  if (NECK_RIB.test(category)) return 'auxiliary';
  if (/\bFRONT\b/i.test(category)) return 'front';
  return /\bBACK\b/i.test(category) ? 'back' : null;
}

/** `prefix` is the start that all piece names of a file share, such as "REGULAR TEE" in "REGULAR TEEFR". */
export function kindOf({ name, category = '' }: PieceLabels, prefix = ''): PieceKind | null {
  // Its front and back are no body: they have a waist where a body has a neck.
  if (SKIRT.test(`${name} ${category}`)) return AUXILIARY.test(name) ? 'auxiliary' : 'skirt';
  if (LOWER.test(name)) return AUXILIARY.test(name) ? 'auxiliary' : 'lower';
  const rest = prefix && name.startsWith(prefix) ? name.slice(prefix.length) : '';
  const named = ofName(rest) ?? ofName(name);
  const listed = ofCategory(category);
  if (named && listed && named !== listed) return null;
  return named ?? listed;
}

/** Only for a piece of the kind `auxiliary`: a facing or lining is sewn to its own part, not to the body. */
export function attachedPart({ name, category = '' }: PieceLabels): AttachedPart | undefined {
  const label = `${name} ${category}`;
  if (/facing|lining|interlin|안단|안감/i.test(label)) return undefined;
  if (/hood|후드/i.test(label)) return 'hood';
  if (/cuff|커프스/i.test(label)) return 'cuff';
  return /waist\s?band|허리단/i.test(label) ? 'waistband' : undefined;
}

function sharedPrefix(names: readonly string[]): string {
  const [first = '', ...others] = names;
  const end = [...first].findIndex((letter, i) => others.some((name) => name[i] !== letter));
  return end === -1 || others.length === 0 ? '' : first.slice(0, end);
}

/** The unnamed pieces of trousers must not be taken for a body or a sleeve because of their curves. */
export function kindsOf(pieces: readonly PieceLabels[]): (PieceKind | null)[] {
  const prefix = sharedPrefix(pieces.map(({ name }) => name));
  const kinds = pieces.map((piece) => kindOf(piece, prefix));
  return kinds.includes('lower') ? kinds.map((kind) => kind ?? 'lower') : kinds;
}

/** A file with two collars has no piece in the role of the collar, but both are still collars. */
export const isCollar = ({ role, kind }: PatternPiece): boolean =>
  role === 'collar' || (kind === 'collar' && role !== 'front' && role !== 'back');

/** Nothing on the piece itself shows which end is up, and the user has not said it either. */
export const isUnconfirmed = ({ upSource }: PatternPiece): boolean => upSource === 'guess' || upSource === 'convention';
