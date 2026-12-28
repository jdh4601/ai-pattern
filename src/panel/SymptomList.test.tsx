/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SYMPTOM_IDS, type SymptomAnalysis, type SymptomId } from '../shared/ai';
import type { PanelView } from '../shared/ui';
import { drawing, photo, renderPanel } from './testFixtures';

const question = { text: '카라가 처져요', attachments: [photo, drawing], selectionLabels: ['앞목둘레', '앞어깨선'] };
const order: readonly SymptomId[] = ['collar-stands-away', 'seam-wavy', 'collar-sags-over-time', 'collar-tip-drops'];

function symptoms(ids: readonly SymptomId[] = SYMPTOM_IDS): PanelView {
  const analysis: SymptomAnalysis = {
    conversationTitle: '카라 처짐',
    symptoms: ids.map((id) => ({ id, reason: `${id} 근거` })),
    evidence: [],
  };
  return { step: 'symptoms', question, analysis };
}

const list = () => screen.getByRole('list', { name: '증상 선택' });

test('the question is repeated with its attachments and selected lines', () => {
  renderPanel({ view: symptoms() });
  const bubble = screen.getByRole('article', { name: '내 질문' });
  expect(bubble).toHaveTextContent('착용 사진');
  expect(bubble).toHaveTextContent('SAMPLE.dxf');
  expect(bubble).toHaveTextContent('앞목둘레, 앞어깨선');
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
