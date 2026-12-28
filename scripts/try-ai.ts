/**
 * Asks the real AI twice (analysis, then solutions) and prints the results.
 *
 *   npx tsx scripts/try-ai.ts "카라 다는 선이 울어요" photo.jpg order.pdf memo.txt
 *   npx tsx scripts/try-ai.ts --cli "카라 다는 선이 울어요" photo.jpg
 *
 * Without `--cli` it calls the Claude API, which costs money. With `--cli` it uses the Codex CLI (gpt-6.2-sol)
 * that is logged in on this Mac, which counts towards the usage limit of that account.
 */
import { mkdtemp, readFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';

import Anthropic from '@anthropic-ai/sdk';

import { createAdvisor, createCliAdvisor } from '../src/ai/advisor';
import type { AttachmentContent, ReadAttachment } from '../src/ai/attachments';
import { findAgy, findCodex, searchDirectories } from '../src/ai/cli-path';
import type { AiError, PatternAdvisor, PatternContext } from '../src/shared/ai';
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

const connect = async (useCli: boolean, readAttachment: ReadAttachment): Promise<PatternAdvisor> => {
  if (!useCli) return createAdvisor({ client: new Anthropic(), readAttachment });
  const dirs = searchDirectories(process.env, homedir());
  const [executable, agyExecutable] = await Promise.all([findCodex(dirs), findAgy(dirs)]);
  const workingDirectory = await mkdtemp(join(tmpdir(), 'try-ai-'));
  return createCliAdvisor({ executable, agyExecutable, workingDirectory, env: process.env, readAttachment });
};

const main = async (): Promise<void> => {
  const args = process.argv.slice(2);
  const [question, ...files] = args.filter((arg) => arg !== '--cli');
  if (!question) {
    console.error('사용법: npx tsx scripts/try-ai.ts [--cli] "질문" [이미지, PDF, 텍스트 파일...]\n'
      + '실제 AI를 두 번 호출합니다. API 방식은 Claude 요금이 발생하고, --cli는 로그인한 Codex 계정의 사용 한도를 씁니다.');
    process.exitCode = 1;
    return;
  }

  const controller = new AbortController();
  process.once('SIGINT', () => controller.abort());
  const paths = new Map(files.map((path, index) => [`file-${index + 1}`, path]));
  const advisor = await connect(args.includes('--cli'), readFrom(paths));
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

  const modifiable = analysis.value.symptoms.find(({ canModify }) => canModify);
  const { measurements } = context;
  if (!modifiable || !measurements) {
    console.log('\n[해결안] 자동 수정 가능한 항목이 없어 진단 단계에서 종료합니다.');
    return;
  }

  const adviceStart = Date.now();
  const advice = await advisor.propose({ ...context, measurements, symptomId: modifiable.id, analysis: analysis.value }, controller.signal);
  report('해결안', adviceStart, advice);
  if (!advice.ok) process.exitCode = 1;
};

void main();
