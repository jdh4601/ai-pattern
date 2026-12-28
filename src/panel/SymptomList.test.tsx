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

test('renders dynamic heading, intro, and visible AI summary directly inside cards without hardcoded collar text', () => {
  renderPanel({ view: symptomsView() });
  expect(screen.getByRole('heading', { name: '어깨선과 목둘레 원인 진단' })).toBeInTheDocument();
  expect(screen.getByText('질문과 치수를 바탕으로 두 가지 원인을 확인했습니다.')).toBeInTheDocument();
  expect(screen.queryByText('카라 처짐 증상 확인')).not.toBeInTheDocument();
  expect(screen.getByText('목둘레가 카라보다 길어 봉제 시 당김이 생깁니다.')).toBeVisible();
  expect(screen.getByText('어깨선이 길어 어깨 끝이 아래로 흘러내립니다.')).toBeVisible();
});

test('modifiable diagnosis cards have an arrow and call onChooseSymptom with their dynamic id', async () => {
  const { props } = renderPanel({ view: symptomsView() });
  expect(screen.getAllByText('›', { selector: 'li span' })).toHaveLength(1);
  const modifiable = screen.getByRole('button', { name: /목둘레와 카라 달림선 길이 불일치/ });
  expect(modifiable).toHaveTextContent('›');
  await userEvent.click(modifiable);
  expect(props.onChooseSymptom).toHaveBeenCalledWith('neck-collar-mismatch');
});

test('non-modifiable diagnosis cards indicate auto-edit is unsupported even before expanding', async () => {
  const { props } = renderPanel({ view: symptomsView() });
  const modifiable = screen.getByRole('button', { name: /목둘레와 카라 달림선 길이 불일치/ });
  const card = screen.getByRole('button', { name: /어깨선 길이 과다/ });
  expect(modifiable).toHaveTextContent('확인할 점: 목둘레 전체와 카라 달림선 길이를 비교해 보세요.');
  expect(modifiable).not.toHaveTextContent('자동 수정 미지원');
  expect(card).toHaveTextContent('자동 수정 미지원');
  expect(card).toHaveAttribute('aria-expanded', 'false');
  expect(card).not.toHaveAttribute('aria-controls');
  expect(screen.queryByText('목점을 유지한 채 어깨 끝점 위치를 점검해 보세요.')).not.toBeInTheDocument();

  await userEvent.click(card);
  expect(card).toHaveAttribute('aria-expanded', 'true');
  const controlsId = card.getAttribute('aria-controls');
  expect(controlsId).toBeTruthy();
  expect(document.getElementById(controlsId!)).toHaveTextContent('목점을 유지한 채 어깨 끝점 위치를 점검해 보세요.');
  expect(screen.getByText('현재 버전에서는 이 항목의 도면 자동 수정을 지원하지 않습니다.')).toBeInTheDocument();
  expect(props.onChooseSymptom).not.toHaveBeenCalled();
  await userEvent.click(card);
  expect(card).toHaveAttribute('aria-expanded', 'false');
  expect(card).not.toHaveAttribute('aria-controls');
});

test('when every diagnosis is non-modifiable there are no action arrows and cards expand independently', async () => {
  const readonlyItems: readonly DiagnosedSymptom[] = [
    { id: 'armhole-depth', title: '암홀 깊이 부족', summary: '암홀이 얕습니다.', checkPoint: '암홀 깊이 점검', canModify: false },
    { id: 'sleeve-cap', title: '소매산 여유 과다', summary: '이세가 큽니다.', checkPoint: '소매산 높이 점검', canModify: false },
  ];
  const { props } = renderPanel({ view: symptomsView({ symptoms: readonlyItems }) });
  expect(screen.queryByText('›', { selector: 'li span' })).not.toBeInTheDocument();
  const first = screen.getByRole('button', { name: /암홀 깊이 부족/ });
  const second = screen.getByRole('button', { name: /소매산 여유 과다/ });
  await userEvent.click(first);
  expect(first).toHaveAttribute('aria-expanded', 'true');
  expect(second).toHaveAttribute('aria-expanded', 'false');
  await userEvent.click(second);
  expect(first).toHaveAttribute('aria-expanded', 'true');
  expect(second).toHaveAttribute('aria-expanded', 'true');
  expect(props.onChooseSymptom).not.toHaveBeenCalled();
});

test('renders up to five dynamic diagnoses in order and dispatches each modifiable id', async () => {
  const five: readonly DiagnosedSymptom[] = [
    { id: 'd1', title: '진단 1', summary: '요약 1', checkPoint: '점검 1', canModify: true },
    { id: 'd2', title: '진단 2', summary: '요약 2', checkPoint: '점검 2', canModify: false },
    { id: 'd3', title: '진단 3', summary: '요약 3', checkPoint: '점검 3', canModify: true },
    { id: 'd4', title: '진단 4', summary: '요약 4', checkPoint: '점검 4', canModify: false },
    { id: 'd5', title: '진단 5', summary: '요약 5', checkPoint: '점검 5', canModify: true },
  ];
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

  test('opens its question on a click and sends the chosen answer instead of asking for solutions', async () => {
    const { props } = renderPanel({ view: symptomsView({ symptoms: unclear(true) }) });
    const card = screen.getByRole('button', { name: /암홀 축소/ });
    expect(card).toHaveTextContent('확인 필요');
    expect(screen.queryByText(clarification.question)).not.toBeInTheDocument();
    await userEvent.click(card);
    expect(card).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(within(screen.getByRole('group', { name: clarification.question })).getByRole('button', { name: '깊이를 줄입니다' }));
    expect(props.onAnswerSymptom).toHaveBeenCalledWith('armhole', '깊이를 줄입니다');
    expect(props.onChooseSymptom).not.toHaveBeenCalled();
  });

  test('says before the answer when the drawing will have to be changed by hand', async () => {
    renderPanel({ view: symptomsView({ symptoms: unclear(false) }) });
    const card = screen.getByRole('button', { name: /암홀 축소/ });
    expect(card).not.toHaveTextContent('자동 수정 미지원');
    await userEvent.click(card);
    expect(screen.getByText(/직접 고치는 방법/)).toBeInTheDocument();
  });
});

test('a question that only needs an answer gets plain text without a heading or cards', () => {
  renderPanel({ view: symptomsView({ heading: '부위 명칭', intro: '뒤목둘레선입니다.', symptoms: [] }) });
  expect(screen.getByText('뒤목둘레선입니다.')).toBeVisible();
  expect(screen.queryByRole('heading', { name: '부위 명칭' })).not.toBeInTheDocument();
  expect(screen.queryByRole('list', { name: '진단 항목' })).not.toBeInTheDocument();
});
