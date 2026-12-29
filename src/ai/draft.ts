import { z } from 'zod';

import type { AttachmentEvidence } from '../shared/ai';

export interface ReplyDraft {
  text: string;
  isFinished: boolean;
  /** Empty unless the reply gives its evidence before the text. */
  evidence: readonly AttachmentEvidence[];
}

const STRING_BODY = /^(?:[^"\\]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*/;
const withEvidence = z.object({ evidence: z.array(z.object({ attachmentId: z.string(), note: z.string() })) });

const parse = (source: string): unknown => {
  try {
    return JSON.parse(source);
  } catch {
    return undefined; // An unfinished or broken reply simply has nothing to show yet.
  }
};

/** Reads one text field out of a JSON reply that is still being written. */
export const readDraft = (json: string, field: string): ReplyDraft | null => {
  // Quotes inside a value are escaped, so this cannot match the text of another field.
  const start = new RegExp(`[{,]\\s*"${field}"\\s*:\\s*"`).exec(json);
  if (!start) return null;
  const rest = json.slice(start.index + start[0].length);
  const body = STRING_BODY.exec(rest)?.[0] ?? '';
  const text = parse(`"${body}"`);
  if (typeof text !== 'string') return null;
  const before = withEvidence.safeParse(parse(`${json.slice(0, start.index)}}`));
  return { text, isFinished: rest[body.length] === '"', evidence: before.success ? before.data.evidence : [] };
};
