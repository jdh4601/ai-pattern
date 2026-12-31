import type { AiError, PatternContext, SymptomId } from '../../shared/ai';
import type { DesktopApi } from '../../shared/desktop';
import type { PatternEngine } from '../../shared/pattern';
import { err, type Result } from '../../shared/result';
import { selectedEdges } from '../../shared/selection';
import { describeSelection, toPatternContext } from '../selection';
import { toSolutionCards } from '../solutions';
import { isPending, type AskedQuestion } from '../state';
import type { Screen } from './useScreen';
import { contextTurns } from '../versions';

const CONNECTION_FAILED: AiError = { code: 'connection-failed', message: '연결 실패. 잠시 후 다시 보내 주세요.' };
const noSolution = (refusal: string): AiError =>
  ({ code: 'invalid-response', message: `이 패턴에 적용할 수 있는 해결안을 만들지 못했습니다. ${refusal || '질문을 바꿔 다시 보내 주세요.'}` });

/** A rejected bridge call must never leave the screen waiting. */
async function callAi<T>(call: () => Promise<Result<T, AiError>>): Promise<Result<T, AiError>> {
  try {
    return await call();
  } catch (error) {
    console.error('AI request failed before reaching the main process', error);
    return err(CONNECTION_FAILED);
  }
}

export async function stopRequest(desktop: DesktopApi, requestId: string): Promise<void> {
  try {
    await desktop.cancelAi(requestId);
  } catch (error) {
    // The screen already moved on, and a late answer is ignored by its id.
    console.error('The AI request could not be cancelled', error);
  }
}

export function useQuestions(desktop: DesktopApi, engine: PatternEngine, screen: Screen) {
  const { dispatch, latestState, showNotice } = screen;

  const analyze = async (requestId: string, context: PatternContext) => {
    const result = await callAi(() => desktop.analyze(requestId, context));
    dispatch(result.ok ? { type: 'analyzed', requestId, analysis: result.value } : { type: 'ai-failed', requestId, error: result.error });
  };

  const send = async () => {
    const { document, draft, step, selection, turns, versionHistory } = latestState();
    if (!draft.text.trim() || isPending(step)) return;
    if (!document) { showNotice('먼저 DXF 패턴을 열어 주세요.'); return; }
    const { session } = document;
    const edges = selectedEdges(selection);
    const requestId = crypto.randomUUID();
    const { labels } = describeSelection(session, edges);
    showNotice(null);
    dispatch({ type: 'send', requestId, conversationId: crypto.randomUUID(), selectionLabels: labels });
    const question = {
      text: draft.text.trim(), attachments: draft.attachments, selectionLabels: labels,
      selectionCount: selection.areas.length,
    };
    const context = toPatternContext(engine, session, question, edges, contextTurns(turns, versionHistory));
    await analyze(requestId, context);
  };

  const hasLostFiles = ({ lostAttachments }: AskedQuestion): boolean => {
    if (lostAttachments.length === 0) return false;
    showNotice(`이 대화에 첨부했던 파일(${lostAttachments.join(', ')})을 다시 넣고 질문을 다시 보내 주세요.`);
    return true;
  };

  const answerSymptom = async (symptomId: SymptomId, answer: string) => {
    const { document, step, turns, versionHistory } = latestState();
    if (!document || step.name !== 'symptoms') return;
    const clarification = step.analysis.symptoms.find(({ id }) => id === symptomId)?.clarification;
    if (!clarification || hasLostFiles(step.question)) return;
    // The next request only sees the summaries of earlier turns, so the answer carries its question.
    const text = `${clarification.question}\n→ ${answer}`;
    const requestId = crypto.randomUUID();
    const context = toPatternContext(engine, document.session, { ...step.question, text }, step.question.edges, contextTurns(turns, versionHistory));
    showNotice(null);
    dispatch({ type: 'answer', requestId, text });
    await analyze(requestId, context);
  };

  const chooseSymptom = async (symptomId: SymptomId) => {
    const { document, step, turns, versionHistory } = latestState();
    if (!document || step.name !== 'symptoms') return;
    const { question, analysis } = step;
    const symptom = analysis.symptoms.find(({ id }) => id === symptomId);
    if (!symptom?.canModify || symptom.clarification || hasLostFiles(question)) return;
    const { session } = document;
    const requestId = crypto.randomUUID();
    // The last turn is the question itself.
    const context = toPatternContext(engine, session, question, question.edges, contextTurns(turns.slice(0, -1), versionHistory));
    showNotice(null);
    dispatch({ type: 'propose', requestId, symptomId });
    const result = await callAi(() => desktop.propose(requestId, { ...context, symptomId, analysis }));
    if (!result.ok) { dispatch({ type: 'ai-failed', requestId, error: result.error }); return; }
    const now = latestState().step;
    if (now.name !== 'proposing' || now.requestId !== requestId) return;
    const { summary, evidence, proposals } = result.value;
    const { cards, rejected, refusal, skipped } = toSolutionCards(engine, session, result.value);
    if (proposals.length > 0 && cards.length === 0) {
      dispatch({ type: 'ai-failed', requestId, error: noSolution(refusal) });
      return;
    }
    dispatch({ type: 'proposed', requestId, summary, cards, evidence, usage: result.value.usage });
    if (rejected > 0) {
      const reasons = skipped.map(({ title, reason }) => `‘${title}’: ${reason}`).join(' / ');
      showNotice(`적용할 수 없는 해결안 ${rejected}개를 제외했습니다. ${reasons}`);
    }
  };

  const cancel = async () => {
    const { step } = latestState();
    if (!isPending(step)) return;
    dispatch({ type: 'ai-failed', requestId: step.requestId, error: { code: 'cancelled', message: '' } });
    await stopRequest(desktop, step.requestId);
  };

  return { send, answerSymptom, chooseSymptom, cancel };
}
