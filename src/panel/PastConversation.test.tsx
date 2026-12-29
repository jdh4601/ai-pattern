/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { Measurements } from '../shared/pattern';
import type { PastBlock, ReadCard } from '../shared/ui';
import { drawing, photo, renderPanel } from './testFixtures';

const before: Measurements = {
  frontNeckHalf: 130, backNeckHalf: 110, neckTotal: 480, collarLength: 449, frontNeckDepth: 90,
  frontNeckWidth: 82, backNeckWidth: 94, frontShoulder: 151, backShoulder: 149, armholeTotal: 530,
};
const after: Measurements = { ...before, neckTotal: 472, collarLength: 441, frontNeckDepth: 84 };
const emptyPreview: ReadCard['preview'] = {
  measurementsBefore: null, measurementsAfter: null, pieceLengths: [], warnings: [],
};
const readCard = (overrides: Partial<ReadCard> = {}): ReadCard => ({
  title: '첫 수정안',
  guide: '안내',
  description: ['앞목점을 올려 처짐을 완화합니다.'],
  appliedSummary: '앞목 깊이를 보정했습니다.',
  reason: null,
  preview: emptyPreview,
  ...overrides,
});

const currentView = {
  step: 'analyzing' as const,
  question: { text: '새 질문', attachments: [], selectionLabels: [] },
};

test('PastDiagnosis shows title, summary, and check point as read-only text under 이전 답변', () => {
  const past: readonly PastBlock[] = [
    { kind: 'question', question: { text: '처음 질문', attachments: [], selectionLabels: [] } },
    {
      kind: 'diagnosis',
      analysis: {
        conversationTitle: '',
        heading: '처음 진단',
        intro: '처음 요약',
        symptoms: [
          { id: 'a', title: '기장 줄이기', summary: '밑단을 정리합니다.', checkPoint: '옆선 길이를 확인하세요.', canModify: true },
        ],
        evidence: [],
      },
    },
  ];
  renderPanel({ past, view: currentView });
  const earlier = screen.getByRole('region', { name: '이전 대화' });
  const answer = within(earlier).getByRole('article', { name: '이전 답변' });
  expect(within(answer).getByText('기장 줄이기')).toBeVisible();
  expect(within(answer).getByText('밑단을 정리합니다.')).toBeVisible();
  expect(within(answer).getByText('확인할 점: 옆선 길이를 확인하세요.')).toBeVisible();
  expect(within(answer).queryByText(/수정안 보기/)).not.toBeInTheDocument();
  expect(within(earlier).queryAllByRole('button')).toEqual([]);
});

test('PastDiagnosis renders clarification question, text options, and evidence from the immediately preceding question', async () => {
  const clarification = { question: '둘레와 깊이 중 무엇을 줄일까요?', options: ['둘레를 줄입니다', '깊이를 줄입니다'] };
  const past: readonly PastBlock[] = [
    { kind: 'question', question: { text: '앞선 질문', attachments: [photo], selectionLabels: [] } },
    { kind: 'question', question: { text: '암홀이 커요', attachments: [drawing], selectionLabels: [] } },
    {
      kind: 'diagnosis',
      analysis: {
        conversationTitle: '',
        heading: '암홀 확인',
        intro: '기준을 정해야 합니다.',
        symptoms: [
          { id: 'armhole', title: '암홀 축소', summary: '요약', checkPoint: '점검', canModify: true, clarification },
        ],
        evidence: [
          { attachmentId: 'dxf', note: '소매산 길이가 암홀보다 깁니다.' },
          { attachmentId: 'photo', note: '이전 질문의 첨부는 여기서 쓰지 않습니다.' },
        ],
      },
    },
  ];
  renderPanel({ past, view: currentView });
  const answer = within(screen.getByRole('region', { name: '이전 대화' })).getByRole('article', { name: '이전 답변' });
  expect(within(answer).getByText(clarification.question)).toBeVisible();
  expect(within(answer).getByText('둘레를 줄입니다')).toBeVisible();
  expect(within(answer).getByText('깊이를 줄입니다')).toBeVisible();
  expect(within(answer).queryAllByRole('button')).toEqual([]);

  const trigger = within(answer).getByText('첨부에서 AI가 읽은 내용');
  await userEvent.click(trigger);
  expect(within(answer).getByText('SAMPLE.dxf')).toBeVisible();
  expect(within(answer).getByText('소매산 길이가 암홀보다 깁니다.')).toBeVisible();
  expect(within(answer).queryByText('이전 질문의 첨부는 여기서 쓰지 않습니다.')).not.toBeInTheDocument();
});

test('past solutions show title, guide, description, reason, comparison table, and warnings for every card', () => {
  const detailed = readCard({
    title: '앞목 중심 보정 및 카라 연동',
    guide: '현재 목둘레와 카라 차이를 유지하며 앞목을 높입니다',
    description: ['앞목점을 올려 처짐을 완화합니다.', '카라도 동일 비율로 줄입니다.'],
    reason: '사진에서 달림선이 울어 보입니다.',
    preview: {
      measurementsBefore: before,
      measurementsAfter: after,
      pieceLengths: [],
      warnings: ['수정한 선의 시접을 확인해 주세요.'],
    },
  });
  const withoutMeasures = readCard({
    title: '치수 없는 예전 안',
    guide: '예전 대화에서 불러온 안내',
    description: ['예전 기록의 설명입니다.'],
    reason: null,
    preview: emptyPreview,
  });
  renderPanel({
    past: [{ kind: 'solutions', summary: '두 가지 안을 제안했습니다.', cards: [detailed, withoutMeasures] }],
    view: currentView,
  });
  const earlier = screen.getByRole('region', { name: '이전 대화' });
  expect(within(earlier).getByText('두 가지 안을 제안했습니다.')).toBeVisible();
  expect(within(earlier).getByRole('heading', { name: '앞목 중심 보정 및 카라 연동' })).toBeVisible();
  expect(within(earlier).getByText('현재 목둘레와 카라 차이를 유지하며 앞목을 높입니다')).toBeVisible();
  expect(within(earlier).getByText('앞목점을 올려 처짐을 완화합니다.')).toBeVisible();
  expect(within(earlier).getByText('카라도 동일 비율로 줄입니다.')).toBeVisible();
  expect(within(earlier).getByText('사진에서 달림선이 울어 보입니다.')).toBeVisible();
  expect(within(earlier).getAllByRole('heading', { name: '계산한 값 (cm)' })).toHaveLength(1);
  const neckRow = within(earlier).getByText('목둘레 전체', { selector: 'dt' }).parentElement as HTMLElement;
  expect(within(neckRow).getByRole('definition')).toHaveTextContent('48.0 → 47.2');
  const warningsRegion = within(earlier).getByRole('region', { name: '확인할 점' });
  expect(within(warningsRegion).getByText('수정한 선의 시접을 확인해 주세요.')).toBeVisible();

  expect(within(earlier).getByRole('heading', { name: '치수 없는 예전 안' })).toBeVisible();
  expect(within(earlier).getByText('예전 대화에서 불러온 안내')).toBeVisible();
  expect(within(earlier).getByText('예전 기록의 설명입니다.')).toBeVisible();
  expect(within(earlier).queryAllByRole('button')).toEqual([]);
});

test('past solutions omit the measurement table and heading when measureColumns is empty', () => {
  renderPanel({
    past: [{ kind: 'solutions', summary: '제안 요약', cards: [readCard()] }],
    view: currentView,
  });
  const earlier = screen.getByRole('region', { name: '이전 대화' });
  expect(within(earlier).queryByRole('heading', { name: '계산한 값 (cm)' })).not.toBeInTheDocument();
  expect(within(earlier).queryByRole('definition')).not.toBeInTheDocument();
});
