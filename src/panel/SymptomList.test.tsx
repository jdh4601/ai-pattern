/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SYMPTOM_IDS, type SymptomAnalysis, type SymptomId } from '../shared/ai';
import type { PanelView } from '../shared/ui';
import { drawing, photo, renderPanel } from './testFixtures';

const question = { text: '카라가 처져요', attachments: [photo, drawing], selectionLabels: ['앞목둘레', '앞어깨선'] };
const order: readonly SymptomId[] = ['collar-stands-away', 'seam-wavy', 'collar-sags-over-time', 'collar-tip-drops'];

interface Options { reason?: string; evidence?: SymptomAnalysis['evidence']; attachments?: typeof question.attachments }

function symptoms(ids: readonly SymptomId[] = SYMPTOM_IDS, options: Options = {}): PanelView {
  const analysis: SymptomAnalysis = {
    conversationTitle: '카라 처짐',
    symptoms: ids.map((id) => ({ id, reason: options.reason ?? `${id} 근거` })),
    evidence: options.evidence ?? [],
  };
  return { step: 'symptoms', question: { ...question, attachments: options.attachments ?? question.attachments }, analysis };
}

const list = () => screen.getByRole('list', { name: '증상 선택' });

test('the question is repeated with its attachments and a selection area badge', () => {
  renderPanel({ view: symptoms() });
  const bubble = screen.getByRole('article', { name: '내 질문' });
  expect(bubble).toHaveTextContent('착용 사진');
  expect(bubble).toHaveTextContent('SAMPLE.dxf');
  expect(bubble).toHaveTextContent('선택 영역');
  expect(bubble).not.toHaveTextContent('앞목둘레, 앞어깨선');
  expect(bubble).toHaveTextContent('카라가 처져요');
});

test('the four symptoms follow the order of the analysis', () => {
  renderPanel({ view: symptoms(order) });
  expect(within(list()).getAllByRole('button').map((button) => button.querySelector('strong')?.textContent)).toEqual([
    '카라 전체가 목에서 떠요',
    '카라가 붙는 선이 울거나 늘어나요',
    '입다 보면 카라가 처져요',
    '카라 끝만 아래로 떨어져요',
  ]);
});

test('only the seam symptom has an arrow and leads to solutions', async () => {
  const { props } = renderPanel({ view: symptoms() });
  expect(screen.getAllByText('›', { selector: 'li span' })).toHaveLength(1);
  const seam = screen.getByRole('button', { name: /울거나 늘어나요/ });
  expect(seam).toHaveTextContent('›');
  expect(seam).toHaveAccessibleDescription('seam-wavy 근거');
  await userEvent.click(seam);
  expect(props.onChooseSymptom).toHaveBeenCalledWith('seam-wavy');
});

test.each([
  ['카라 끝만 아래로 떨어져요', 'collar-tip-drops'],
  ['카라 전체가 목에서 떠요', 'collar-stands-away'],
  ['입다 보면 카라가 처져요', 'collar-sags-over-time'],
])('%s opens in place and says the drawing is not changed', async (title, id) => {
  const { props } = renderPanel({ view: symptoms() });
  const card = screen.getByRole('button', { name: new RegExp(title) });
  expect(card).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText(`${id} 근거`)).not.toBeInTheDocument();
  await userEvent.click(card);
  expect(card).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText(`${id} 근거`)).toBeInTheDocument();
  expect(screen.getByText('첫 버전에서는 이 증상의 도면을 수정하지 않습니다.')).toBeInTheDocument();
  expect(props.onChooseSymptom).not.toHaveBeenCalled();
  await userEvent.click(card);
  expect(card).toHaveAttribute('aria-expanded', 'false');
});

const summary = () => screen.queryByText('첨부에서 AI가 읽은 내용');
const evidence = [
  { attachmentId: 'dxf', note: '카라 달림선이 목둘레보다 짧습니다.' },
  { attachmentId: 'gone', note: '없는 첨부의 설명' },
  { attachmentId: 'photo', note: '카라 끝이 뜹니다.' },
];

test('what was read in the attachments opens below the symptoms', async () => {
  renderPanel({ view: symptoms(SYMPTOM_IDS, { evidence }) });
  const title = summary()!;
  expect(list().compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText('카라 끝이 뜹니다.')).not.toBeVisible();
  await userEvent.click(title);
  expect(screen.getByText('카라 끝이 뜹니다.')).toBeVisible();
  const details = title.closest('details')!;
  expect(within(details).getAllByRole('term').map((term) => term.textContent)).toEqual(['SAMPLE.dxf', '착용 사진']);
  expect(within(details).queryByText('없는 첨부의 설명')).not.toBeInTheDocument();
});

test('opening what was read reminds the user to check the numbers', async () => {
  renderPanel({ view: symptoms(SYMPTOM_IDS, { evidence }) });
  const reminder = screen.getByText('숫자는 원본과 비교해 확인해 주세요.');
  expect(reminder).not.toBeVisible();
  await userEvent.click(summary()!);
  expect(reminder).toBeVisible();
});

test.each([
  ['there is no evidence', {}],
  ['there are no attachments', { evidence, attachments: [] }],
  ['no evidence matches an attachment', { evidence: [{ attachmentId: 'gone', note: '설명' }] }],
])('the screen stays as designed when %s', (_case, options) => {
  renderPanel({ view: symptoms(SYMPTOM_IDS, options) });
  expect(summary()).not.toBeInTheDocument();
});

test('an attachment whose whole note was hidden says so', async () => {
  renderPanel({ view: symptoms(SYMPTOM_IDS, { evidence: [{ attachmentId: 'dxf', note: '' }] }) });
  await userEvent.click(summary()!);
  expect(screen.getByRole('definition')).toHaveTextContent('원본에서 확인되지 않은 숫자가 있어 설명을 숨겼습니다.');
});

test('an empty reason leaves no empty description behind', async () => {
  renderPanel({ view: symptoms(SYMPTOM_IDS, { reason: '' }) });
  expect(screen.getByRole('button', { name: /울거나 늘어나요/ })).not.toHaveAttribute('title');
  await userEvent.click(screen.getByRole('button', { name: /끝만 아래로/ }));
  const notice = screen.getByText('첫 버전에서는 이 증상의 도면을 수정하지 않습니다.');
  expect(notice.parentElement?.children).toHaveLength(1);
});

test('a shortened attachment name in the question can be read in full', () => {
  renderPanel({ view: symptoms() });
  const bubble = within(screen.getByRole('article', { name: '내 질문' }));
  expect(bubble.getByTitle('착용 사진')).toBeInTheDocument();
  expect(bubble.getByTitle('SAMPLE.dxf')).toBeInTheDocument();
});
