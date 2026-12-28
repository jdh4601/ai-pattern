/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { DiagnosedSymptom, SymptomAnalysis } from '../shared/ai';
import type { PanelView } from '../shared/ui';
import { drawing, photo, renderPanel } from './testFixtures';

const question = { text: '어깨가 흘러내리고 카라가 떠요', attachments: [photo, drawing], selectionLabels: ['앞목둘레', '앞어깨선'] };

const defaultSymptoms: readonly DiagnosedSymptom[] = [
  {
    id: 'neck-collar-mismatch',
    title: '목둘레와 카라 달림선 길이 불일치',
    summary: '목둘레가 카라보다 길어 봉제 시 당김이 생깁니다.',
    checkPoint: '목둘레 전체와 카라 달림선 길이를 비교해 보세요.',
    canModify: true,
  },
  {
    id: 'shoulder-excess',
    title: '어깨선 길이 과다로 인한 끝 처짐',
    summary: '어깨선이 길어 어깨 끝이 아래로 흘러내립니다.',
    checkPoint: '목점을 유지한 채 어깨 끝점 위치를 점검해 보세요.',
    canModify: false,
  },
];

interface Options {
  heading?: string;
  intro?: string;
  symptoms?: readonly DiagnosedSymptom[];
  evidence?: SymptomAnalysis['evidence'];
  attachments?: typeof question.attachments;
}

function symptomsView(options: Options = {}): PanelView {
  const analysis: SymptomAnalysis = {
    conversationTitle: '어깨·카라 진단',
    heading: options.heading ?? '어깨선과 목둘레 원인 진단',
    intro: options.intro ?? '질문과 치수를 바탕으로 두 가지 원인을 확인했습니다.',
    symptoms: options.symptoms ?? defaultSymptoms,
    evidence: options.evidence ?? [],
  };
  return { step: 'symptoms', question: { ...question, attachments: options.attachments ?? question.attachments }, analysis, failedSymptomId: null };
}

const list = () => screen.getByRole('list', { name: '진단 항목' });

test('the question is repeated with its attachments and a selection area badge', () => {
  renderPanel({ view: symptomsView() });
  const bubble = screen.getByRole('article', { name: '내 질문' });
  expect(bubble).toHaveTextContent('착용 사진');
  expect(bubble).toHaveTextContent('SAMPLE.dxf');
  expect(bubble).toHaveTextContent('선택 영역');
  expect(bubble).not.toHaveTextContent('앞목둘레, 앞어깨선');
  expect(bubble).toHaveTextContent('어깨가 흘러내리고 카라가 떠요');
});

const answer = () => screen.getByRole('article', { name: '답변' });

test('the answer reads as conversation text and comes before what can be pressed', () => {
  renderPanel({ view: symptomsView() });
  const intro = within(answer()).getByText('질문과 치수를 바탕으로 두 가지 원인을 확인했습니다.');
  const heading = screen.getByRole('heading', { name: '어깨선과 목둘레 원인 진단' });
  expect(intro.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(heading.compareDocumentPosition(list()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('a modifiable diagnosis is one button that says what pressing it does', async () => {
  const { props } = renderPanel({ view: symptomsView() });
  const action = screen.getByRole('button', { name: /목둘레와 카라 달림선 길이 불일치/ });
  expect(action).toHaveTextContent('목둘레가 카라보다 길어 봉제 시 당김이 생깁니다.');
  expect(action).toHaveTextContent('확인할 점: 목둘레 전체와 카라 달림선 길이를 비교해 보세요.');
  expect(action).toHaveTextContent('수정안 보기');
  await userEvent.click(action);
  expect(props.onChooseSymptom).toHaveBeenCalledWith('neck-collar-mismatch');
});

test('a diagnosis from an older conversation that cannot be pressed is part of the answer text', () => {
  renderPanel({ view: symptomsView() });
  expect(within(answer()).getByText('어깨선 길이 과다로 인한 끝 처짐')).toBeVisible();
  expect(within(answer()).getByText(/어깨선이 길어 어깨 끝이 아래로 흘러내립니다\. 목점을 유지한 채/)).toBeVisible();
  expect(within(list()).getAllByRole('listitem')).toHaveLength(1);
  expect(screen.queryByRole('button', { name: /어깨선 길이 과다/ })).not.toBeInTheDocument();
  expect(screen.queryByText('자동 수정 미지원')).not.toBeInTheDocument();
});

test('there is no action list when nothing can be pressed', () => {
  renderPanel({ view: symptomsView({ symptoms: defaultSymptoms.slice(1) }) });
  expect(screen.queryByRole('list', { name: '진단 항목' })).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: '어깨선과 목둘레 원인 진단' })).not.toBeInTheDocument();
});

test('renders the pressable diagnoses in order and dispatches each modifiable id', async () => {
  const five: readonly DiagnosedSymptom[] = [1, 2, 3, 4, 5].map((n) => (
    { id: `d${n}`, title: `진단 ${n}`, summary: `요약 ${n}`, checkPoint: `점검 ${n}`, canModify: true }
  ));
  const { props } = renderPanel({ view: symptomsView({ symptoms: five }) });
  const items = within(list()).getAllByRole('listitem');
  expect(items.map((item) => item.querySelector('strong')?.textContent)).toEqual(['진단 1', '진단 2', '진단 3', '진단 4', '진단 5']);
  await userEvent.click(screen.getByRole('button', { name: /진단 5/ }));
  expect(props.onChooseSymptom).toHaveBeenCalledWith('d5');
});

test('QuestionBubble omits attachment list and selection badge when neither is present', () => {
  renderPanel({
    view: {
      step: 'symptoms',
      question: { text: '단순 질문입니다.', attachments: [], selectionLabels: [] },
      analysis: {
        conversationTitle: '상담',
        heading: '진단',
        intro: '안내',
        symptoms: defaultSymptoms,
        evidence: [],
      },
      failedSymptomId: null,
    },
  });
  const bubble = screen.getByRole('article', { name: '내 질문' });
  expect(bubble).toHaveTextContent('단순 질문입니다.');
  expect(within(bubble).queryByRole('list')).not.toBeInTheDocument();
  expect(bubble).not.toHaveTextContent('선택 영역');
});

const summary = () => screen.queryByText('첨부에서 AI가 읽은 내용');
const evidence = [
  { attachmentId: 'dxf', note: '카라 달림선이 목둘레보다 짧습니다.' },
  { attachmentId: 'gone', note: '없는 첨부의 설명' },
  { attachmentId: 'photo', note: '어깨 끝이 처져 보입니다.' },
];

test('what was read in the attachments opens below the diagnoses', async () => {
  renderPanel({ view: symptomsView({ evidence }) });
  const title = summary()!;
  expect(list().compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText('어깨 끝이 처져 보입니다.')).not.toBeVisible();
  await userEvent.click(title);
  expect(screen.getByText('어깨 끝이 처져 보입니다.')).toBeVisible();
  const details = title.closest('details')!;
  expect(within(details).getAllByRole('term').map((term) => term.textContent)).toEqual(['SAMPLE.dxf', '착용 사진']);
  expect(within(details).queryByText('없는 첨부의 설명')).not.toBeInTheDocument();
});

test('opening what was read reminds the user to check the numbers', async () => {
  renderPanel({ view: symptomsView({ evidence }) });
  const reminder = screen.getByText('숫자는 원본과 비교해 확인해 주세요.');
  expect(reminder).not.toBeVisible();
  await userEvent.click(summary()!);
  expect(reminder).toBeVisible();
});

test.each([
  ['there is no evidence', {}],
  ['there are no attachments', { evidence, attachments: [] }],
  ['no evidence matches an attachment', { evidence: [{ attachmentId: 'gone', note: '설명' }] }],
])('hides evidence accordion when %s', (_case, options) => {
  renderPanel({ view: symptomsView(options) });
  expect(summary()).not.toBeInTheDocument();
});

test('an attachment whose whole note was hidden says so', async () => {
  renderPanel({ view: symptomsView({ evidence: [{ attachmentId: 'dxf', note: '' }] }) });
  await userEvent.click(summary()!);
  expect(screen.getByRole('definition')).toHaveTextContent('원본에서 확인되지 않은 숫자가 있어 설명을 숨겼습니다.');
});

test('a shortened attachment name in the question can be read in full', () => {
  renderPanel({ view: symptomsView() });
  const bubble = within(screen.getByRole('article', { name: '내 질문' }));
  expect(bubble.getByTitle('착용 사진')).toBeInTheDocument();
  expect(bubble.getByTitle('SAMPLE.dxf')).toBeInTheDocument();
});

describe('an unclear diagnosis', () => {
  const clarification = { question: '둘레와 깊이 중 무엇을 줄일까요?', options: ['둘레를 줄입니다', '깊이를 줄입니다'] };
  const unclear = (canModify: boolean): readonly DiagnosedSymptom[] => [
    { id: 'armhole', title: '암홀 축소', summary: '기준이 필요합니다.', checkPoint: '소매산을 함께 확인하세요.', canModify, clarification },
  ];

  const group = () => screen.getByRole('group', { name: clarification.question });

  test('shows its question and answers at once, and one click sends the answer', async () => {
    const { props } = renderPanel({ view: symptomsView({ symptoms: unclear(true) }) });
    expect(screen.getByText(clarification.question)).toBeVisible();
    expect(within(group()).getAllByRole('button').map((button) => button.textContent)).toEqual(clarification.options);
    expect(screen.queryByRole('button', { expanded: false, name: /암홀 축소/ })).not.toBeInTheDocument();
    await userEvent.click(within(group()).getByRole('button', { name: '깊이를 줄입니다' }));
    expect(props.onAnswerSymptom).toHaveBeenCalledWith('armhole', '깊이를 줄입니다');
    expect(props.onChooseSymptom).not.toHaveBeenCalled();
  });

  test.each([
    [true, /그 조건으로 다시 진단/],
    [false, /직접 고치는 방법/],
  ])('says what an answer leads to when canModify is %s', (canModify, expected) => {
    renderPanel({ view: symptomsView({ symptoms: unclear(canModify) }) });
    expect(group()).toHaveAccessibleDescription(expected);
  });

  test('can be answered with the keyboard alone', async () => {
    const { props } = renderPanel({ view: symptomsView({ symptoms: unclear(true) }) });
    within(group()).getByRole('button', { name: '둘레를 줄입니다' }).focus();
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    expect(props.onAnswerSymptom).toHaveBeenCalledWith('armhole', '깊이를 줄입니다');
  });

  test('keeps its question readable in the earlier conversation without answer buttons', () => {
    const analysis = { conversationTitle: '', heading: '암홀 확인', intro: '기준이 필요합니다.', symptoms: unclear(true), evidence: [] };
    renderPanel({ past: [{ kind: 'diagnosis', analysis }] });
    const earlier = screen.getByRole('region', { name: '이전 대화' });
    expect(within(earlier).getByText(clarification.question)).toBeVisible();
    expect(within(earlier).queryAllByRole('button')).toEqual([]);
  });
});

test('a question that only needs an answer gets plain text without a heading or cards', () => {
  renderPanel({ view: symptomsView({ heading: '부위 명칭', intro: '뒤목둘레선입니다.', symptoms: [] }) });
  expect(screen.getByText('뒤목둘레선입니다.')).toBeVisible();
  expect(screen.queryByRole('heading', { name: '부위 명칭' })).not.toBeInTheDocument();
  expect(screen.queryByRole('list', { name: '진단 항목' })).not.toBeInTheDocument();
});
