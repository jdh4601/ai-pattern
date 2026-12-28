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
  symptoms: [{ id: 'neck-tension', title: '목둘레 당김', summary: '근거', checkPoint: '점검', canModify: true }],
  evidence: [],
};
const symptoms: PanelView = { step: 'symptoms', question, analysis, failedSymptomId: null };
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

test.each(['missing-key', 'invalid-key'] as const)('%s offers the settings', async (code) => {
  const { props } = renderPanel({ draft: written, error: failed(code) });
  await userEvent.click(screen.getByRole('button', { name: 'API 키 설정' }));
  expect(props.onOpenSettings).toHaveBeenCalledTimes(1);
});

test('a failed proposal asks for solutions again', async () => {
  const { props, update } = renderPanel({ view: { step: 'proposing', question } });
  update({ view: symptoms, draft: empty, error: failed('connection-failed') });
  await userEvent.click(retry()!);
  expect(props.onChooseSymptom).toHaveBeenCalledWith('neck-tension');
  expect(props.onSend).not.toHaveBeenCalled();
});

test('a new question written after a failed proposal is what gets sent', async () => {
  const { props, update } = renderPanel({ view: { step: 'proposing', question } });
  update({ view: symptoms, draft: written, error: failed('invalid-response') });
  await userEvent.click(retry()!);
  expect(props.onSend).toHaveBeenCalledTimes(1);
  expect(props.onChooseSymptom).not.toHaveBeenCalled();
});

test('clearing the input after a failed follow-up question leaves nothing to retry', () => {
  const { update } = renderPanel({ view: { step: 'analyzing', question } });
  update({ view: symptoms, draft: empty, error: failed('connection-failed') });
  expect(retry()).not.toBeInTheDocument();
});

test('a failed follow-up question from the symptom step is sent again', async () => {
  const { props, update } = renderPanel({ view: { step: 'analyzing', question } });
  update({ view: symptoms, draft: written, error: failed('connection-failed') });
  await userEvent.click(retry()!);
  expect(props.onSend).toHaveBeenCalledTimes(1);
  expect(props.onChooseSymptom).not.toHaveBeenCalled();
});

test('a proposal that failed before the panel was reopened can still be asked again', async () => {
  const { props } = renderPanel({ view: symptoms, draft: empty, error: failed('rate-limited') });
  await userEvent.click(retry()!);
  expect(props.onChooseSymptom).toHaveBeenCalledWith('neck-tension');
});

test('there is no retry when there is nothing to send', () => {
  renderPanel({ draft: empty, error: failed('connection-failed') });
  expect(retry()).not.toBeInTheDocument();
});
