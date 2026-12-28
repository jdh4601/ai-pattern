/**
 * Calls the real Claude API twice (analysis, then solutions) and prints the results. This costs money.
 *
 *   npx tsx scripts/try-ai.ts "카라 다는 선이 울어요" photo.jpg order.pdf memo.txt
 *
 * The SDK finds the credentials (ANTHROPIC_API_KEY or an `ant auth login` profile). They are never printed.
 */
import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';

import Anthropic from '@anthropic-ai/sdk';

import { createAdvisor } from '../src/ai/advisor';
import type { AttachmentContent, ReadAttachment } from '../src/ai/attachments';
import type { AiError, PatternContext } from '../src/shared/ai';
import { err, ok } from '../src/shared/result';
import type { Result } from '../src/shared/result';

/** Size 50 values from section 5 of the design. The two neck halves are examples that add up to the total. */
const MEASUREMENTS: PatternContext['measurements'] = {
  frontNeckHalf: 130, backNeckHalf: 101, neckTotal: 462, collarLength: 440, frontNeckDepth: 81,
  frontNeckWidth: 78, backNeckWidth: 89, frontShoulder: 147, backShoulder: 146, armholeTotal: 515,
};

const IMAGE_TYPES: Readonly<Record<string, Anthropic.Base64ImageSource['media_type']>> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp',
};
const TEXT_TYPES: readonly string[] = ['.txt', '.md', '.csv'];

const toContent = (name: string, data: Buffer): AttachmentContent | null => {
  const extension = extname(name).toLowerCase();
  const mediaType = IMAGE_TYPES[extension];
  if (mediaType) return { kind: 'image', name, mediaType, data };
  if (extension === '.pdf') return { kind: 'pdf', name, data };
  if (TEXT_TYPES.includes(extension)) return { kind: 'text', name, text: data.toString('utf8') };
  return null;
};

const readFrom = (paths: ReadonlyMap<string, string>): ReadAttachment => async (id) => {
  const path = paths.get(id) ?? id;
  const content = toContent(basename(path), await readFile(path));
  // DXF summaries need src/core, which is not part of this trial.
  return content ? ok(content) : err({ message: `${basename(path)}: 이 스크립트가 지원하지 않는 형식입니다.` });
};

const report = <T>(title: string, startedAt: number, result: Result<T, AiError>): void => {
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`\n[${title}] ${result.ok ? '성공' : '실패'} (${seconds}초)`);
  console.log(JSON.stringify(result.ok ? result.value : result.error, null, 2));
};

const main = async (): Promise<void> => {
  const [question, ...files] = process.argv.slice(2);
  if (!question) {
    console.error('사용법: npx tsx scripts/try-ai.ts "질문" [이미지, PDF, 텍스트 파일...]\n실제 API를 두 번 호출하며 요금이 발생합니다.');
    process.exitCode = 1;
    return;
  }

  const controller = new AbortController();
  process.once('SIGINT', () => controller.abort());
  const paths = new Map(files.map((path, index) => [`file-${index + 1}`, path]));
  const advisor = createAdvisor({ client: new Anthropic(), readAttachment: readFrom(paths) });
  const context: PatternContext = {
    question, styleName: '시험 폴로', size: '50', pieceNames: ['앞판', '뒤판', '카라'],
    selection: [], measurements: MEASUREMENTS, attachmentIds: [...paths.keys()],
  };

  const analysisStart = Date.now();
  const analysis = await advisor.analyze(context, controller.signal);
  report('증상 분석', analysisStart, analysis);
  if (!analysis.ok) {
    process.exitCode = 1;
    return;
  }

  const adviceStart = Date.now();
  const advice = await advisor.propose({ ...context, symptomId: 'seam-wavy', analysis: analysis.value }, controller.signal);
  report('해결안', adviceStart, advice);
  if (!advice.ok) process.exitCode = 1;
};

void main();
