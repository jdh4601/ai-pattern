/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { AiError, AiErrorCode, SymptomAnalysis } from '../shared/ai';
import type { PanelView } from '../shared/ui';
import { renderPanel } from './testFixtures';

const question = { text: '카라가 처져요', attachments: [], selectionLabels: [] };
const analysis: SymptomAnalysis = {
  conversationTitle: '카라 처짐',
  heading: '카라 진단',
  intro: '원인을 확인했습니다.',
  symptoms: [
    { id: 'neck-tension', title: '목둘레 당김', summary: '근거', checkPoint: '점검', canModify: true },
    { id: 'collar-shorten', title: '카라 남음', summary: '근거 2', checkPoint: '점검 2', canModify: true },
    { id: 'shoulder-slope', title: '어깨 경사', summary: '근거 3', checkPoint: '점검 3', canModify: false },
  ],
  evidence: [],
};
const symptoms = (failedSymptomId: string | null = null): PanelView =>
  ({ step: 'symptoms', question, analysis, failedSymptomId });
const failed = (code: AiErrorCode, message = '다시 시도해 주세요.'): AiError => ({ code, message });
const written = { text: '카라가 처져요', attachments: [], hasSelection: false };
const empty = { text: '', attachments: [], hasSelection: false };
const retry = () => screen.queryByRole('button', { name: '다시 보내기' });

test.each([
  ['analyzing', '증상을 확인하고 있어요'],
  ['proposing', '해결안을 만들고 있어요'],
] as const)('while %s the panel shows progress and can cancel', async (step, message) => {
  const { props } = renderPanel({ view: { step, question } });
  expect(screen.getByRole('status')).toHaveTextContent(message);
  expect(screen.getByRole('article', { name: '내 질문' })).toHaveTextContent('카라가 처져요');
  await userEvent.click(screen.getByRole('button', { name: '취소' }));
  expect(props.onCancel).toHaveBeenCalledTimes(1);
});

test('nothing is announced without an error or a request', () => {
  renderPanel();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

test('a failed connection is announced above the input and can be sent again', async () => {
  const { props } = renderPanel({ draft: written, error: failed('connection-failed', '인터넷 연결을 확인해 주세요.') });
  const alert = screen.getByRole('alert');
  expect(alert).toHaveTextContent('연결 실패');
  expect(alert).toHaveTextContent('인터넷 연결을 확인해 주세요.');
  const input = screen.getByRole('textbox', { name: '질문' });
  expect(alert.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await userEvent.click(retry()!);
  expect(props.onSend).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button', { name: 'API 키 설정' })).not.toBeInTheDocument();
});

test('without any way to reach the AI the message from the app is shown as written', () => {
  renderPanel({ draft: written, error: failed('missing-key', 'Claude CLI에 로그인하거나 API 키를 등록해 주세요.') });
  const alert = screen.getByRole('alert');
  expect(alert).toHaveTextContent('AI를 사용할 준비가 되지 않았습니다');
  expect(alert).toHaveTextContent('Claude CLI에 로그인하거나 API 키를 등록해 주세요.');
});

test.each(['missing-key', 'invalid-key', 'rate-limited', 'no-credit'] as const)('%s offers the settings', async (code) => {
  const { props } = renderPanel({ draft: written, error: failed(code) });
  await userEvent.click(screen.getByRole('button', { name: 'API 키 설정' }));
  expect(props.onOpenSettings).toHaveBeenCalledTimes(1);
});

test.each([
  ['missing-key', 'AI를 사용할 준비가 되지 않았습니다'],
  ['invalid-key', '계정 또는 API 키를 확인해 주세요'],
  ['connection-failed', '연결 실패'],
  ['rate-limited', '요청이 잠시 제한되었습니다'],
  ['no-credit', '사용할 수 있는 크레딧이 없습니다'],
  ['refused', 'AI가 요청을 거절했습니다'],
  ['invalid-response', '응답을 읽지 못했습니다'],
  ['attachment-unreadable', '첨부를 읽지 못했습니다'],
  ['cancelled', '요청을 취소했습니다'],
] as const)('ErrorNotice maps %s to its Korean heading and gates settings button', (code, title) => {
  renderPanel({ draft: written, error: failed(code, '상세 안내입니다.') });
  const alert = screen.getByRole('alert');
  expect(alert).toHaveTextContent(title);
  expect(alert).toHaveTextContent('상세 안내입니다.');
  const expectsSettings = ['missing-key', 'invalid-key', 'rate-limited', 'no-credit'].includes(code);
  if (expectsSettings) expect(screen.getByRole('button', { name: 'API 키 설정' })).toBeInTheDocument();
  else expect(screen.queryByRole('button', { name: 'API 키 설정' })).not.toBeInTheDocument();
});

test('connection-failed strips duplicate leading heading prefix from the message body', () => {
  const { update } = renderPanel({
    draft: written,
    error: failed('connection-failed', '연결 실패: Gemini가 오랫동안 응답하지 않아 중단했습니다.'),
  });
  const alert = screen.getByRole('alert');
  expect(alert).toHaveTextContent('연결 실패');
  expect(alert).toHaveTextContent('Gemini가 오랫동안 응답하지 않아 중단했습니다.');
  expect(alert.textContent?.match(/연결 실패/g)).toHaveLength(1);

  update({ error: failed('connection-failed', '연결 실패. 잠시 후 다시 보내 주세요.') });
  expect(alert).toHaveTextContent('잠시 후 다시 보내 주세요.');
  expect(alert.textContent?.match(/연결 실패/g)).toHaveLength(1);

  update({ error: failed('connection-failed', '연결 실패') });
  expect(alert.textContent?.match(/연결 실패/g)).toHaveLength(1);
});

test('a failed proposal asks for solutions again with the failedSymptomId', async () => {
  const { props, update } = renderPanel({ view: { step: 'proposing', question } });
  update({ view: symptoms('collar-shorten'), draft: empty, error: failed('connection-failed') });
  await userEvent.click(retry()!);
  expect(props.onChooseSymptom).toHaveBeenCalledWith('collar-shorten');
  expect(props.onSend).not.toHaveBeenCalled();
});

test('retry picks the exact failedSymptomId even when an earlier diagnosis is non-modifiable', async () => {
  const customAnalysis: SymptomAnalysis = {
    ...analysis,
    symptoms: [
      { id: 'first-readonly', title: '어깨 경사', summary: '근거', checkPoint: '점검', canModify: false },
      { id: 'second-dyn', title: '카라 길이', summary: '근거', checkPoint: '점검', canModify: true },
    ],
  };
  const { props } = renderPanel({
    view: { step: 'symptoms', question, analysis: customAnalysis, failedSymptomId: 'second-dyn' },
    draft: empty,
    error: failed('connection-failed'),
  });
  await userEvent.click(retry()!);
  expect(props.onChooseSymptom).toHaveBeenCalledWith('second-dyn');
});

test.each([
  ['null', null],
  ['missing from the list', 'unknown-id'],
  ['not modifiable', 'shoulder-slope'],
] as const)('there is no retry when failedSymptomId is %s', (_label, failedSymptomId) => {
  renderPanel({ view: symptoms(failedSymptomId), draft: empty, error: failed('connection-failed') });
  expect(retry()).not.toBeInTheDocument();
});

test('a new question written after a failed proposal is what gets sent', async () => {
  const { props, update } = renderPanel({ view: { step: 'proposing', question } });
  update({ view: symptoms('neck-tension'), draft: written, error: failed('invalid-response') });
  await userEvent.click(retry()!);
  expect(props.onSend).toHaveBeenCalledTimes(1);
  expect(props.onChooseSymptom).not.toHaveBeenCalled();
});

test('clearing the input after a failed follow-up question leaves nothing to retry', () => {
  const { update } = renderPanel({ view: { step: 'analyzing', question } });
  update({ view: symptoms(null), draft: empty, error: failed('connection-failed') });
  expect(retry()).not.toBeInTheDocument();
});

test('a failed follow-up question from the symptom step is sent again', async () => {
  const { props, update } = renderPanel({ view: { step: 'analyzing', question } });
  update({ view: symptoms(null), draft: written, error: failed('connection-failed') });
  await userEvent.click(retry()!);
  expect(props.onSend).toHaveBeenCalledTimes(1);
  expect(props.onChooseSymptom).not.toHaveBeenCalled();
});

test('a proposal that failed before the panel was reopened can still be asked again', async () => {
  const { props } = renderPanel({ view: symptoms('neck-tension'), draft: empty, error: failed('rate-limited') });
  await userEvent.click(retry()!);
  expect(props.onChooseSymptom).toHaveBeenCalledWith('neck-tension');
});

test.each<PanelView>([
  { step: 'compose', selected: [], related: [] },
  { step: 'solutions', question, summary: '요약', cards: [], index: 0, evidence: [] },
])('there is no retry when the draft is blank whitespace on %o', (view) => {
  renderPanel({ view, draft: { text: '   \n ', attachments: [], hasSelection: false }, error: failed('connection-failed') });
  expect(retry()).not.toBeInTheDocument();
});

test('there is no retry when there is nothing to send', () => {
  renderPanel({ draft: empty, error: failed('connection-failed') });
  expect(retry()).not.toBeInTheDocument();
});
