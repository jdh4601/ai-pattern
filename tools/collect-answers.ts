/**
 * Collects real answers of the app's AI for the pattern maker to review. It uses the CLI logins of this Mac.
 * Usage: npx tsx tools/collect-answers.ts <output.md> [Q1 Q2 ...]
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

import { createCliAdvisor } from '../src/ai/advisor';
import { findAgy, findCodex, searchDirectories } from '../src/ai/cli-path';
import { toPatternContext } from '../src/app/selection';
import { toSolutionCards } from '../src/app/solutions';
import { patternEngine } from '../src/core';
import type { PatternAdvisor } from '../src/shared/ai';

interface Question { id: string; template: string; question: string }

const root = path.join(__dirname, '..');
const quote = (text: string) => text.split('\n').map((line) => `> ${line}`).join('\n');

async function answer(advisor: PatternAdvisor, { id, template, question }: Question): Promise<string> {
  const head = `## ${id} · ${template}\n\n**질문:** ${question}\n`;
  const opened = patternEngine.open(readFileSync(path.join(root, 'templates', template), 'latin1'));
  if (!opened.ok) return `${head}\n열기 실패: ${opened.error.message}\n`;
  const session = opened.value;
  const context = toPatternContext(patternEngine, session, { text: question, attachments: [], selectionLabels: [] }, [], []);
  const started = Date.now();
  const analysis = await advisor.analyze(context);
  const seconds = Math.round((Date.now() - started) / 1000);
  if (!analysis.ok) return `${head}\n답변 실패 (${seconds}초): ${analysis.error.message}\n`;
  const { heading, intro, symptoms } = analysis.value;
  const cards = symptoms.map((s) => `- 카드 **${s.title}** (수정 ${s.canModify ? '가능' : '불가'}): ${s.summary} / 확인: ${s.checkPoint}`
    + (s.clarification ? ` / 되묻기: ${s.clarification.question} [${s.clarification.options.join(' | ')}]` : ''));
  const chosen = symptoms.find((s) => s.canModify && !s.clarification);
  const solution = chosen ? await advisor.propose({ ...context, symptomId: chosen.id, analysis: analysis.value }) : null;
  const proposed = !chosen || !solution ? '' : !solution.ok ? `\n수정안 실패: ${solution.error.message}\n` : [
    `\n**‘${chosen.title}’의 수정안:** ${solution.value.summary}`,
    ...solution.value.proposals.map((p) => `- ${p.title}: \`${JSON.stringify(p.adjustment)}\` / ${p.guide} / ${p.description.join(' ')} / 이유: ${p.reason}`),
    `- 도면에 적용할 수 있는 수정안: ${toSolutionCards(patternEngine, session, solution.value).cards.length}개\n`,
  ].join('\n');
  return `${head}\n**답변 (${seconds}초): ${heading}**\n\n${quote(intro)}\n\n${cards.join('\n')}\n${proposed}`;
}

async function main(): Promise<void> {
  const [output, ...ids] = process.argv.slice(2);
  if (!output) throw new Error('Usage: npx tsx tools/collect-answers.ts <output.md> [Q1 ...]');
  const all = JSON.parse(readFileSync(path.join(root, 'docs/pattern-cad/answer-questions.json'), 'utf8')) as readonly Question[];
  const questions = ids.length ? all.filter(({ id }) => ids.includes(id)) : all;
  const directories = searchDirectories(process.env, homedir());
  const advisor = createCliAdvisor({
    executable: await findCodex(directories),
    agyExecutable: await findAgy(directories),
    workingDirectory: mkdtempSync(path.join(tmpdir(), 'ai-pattern-answers-')),
    env: process.env,
    readAttachment: () => Promise.reject(new Error('These questions have no attachments.')),
  });
  const answers: string[] = [];
  // Four at a time keep the CLI logins under their rate limit.
  for (let i = 0; i < questions.length; i += 4) {
    answers.push(...await Promise.all(questions.slice(i, i + 4).map((question) => answer(advisor, question))));
    writeFileSync(output, `# 앱 AI의 실제 답변\n\n${answers.join('\n')}`);
  }
}

void main();
