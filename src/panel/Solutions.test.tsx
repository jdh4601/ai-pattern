/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { AttachmentEvidence, AttachmentInfo } from '../shared/ai';
import type { Adjustment, Measurements, SolutionPreview } from '../shared/pattern';
import type { PanelView, SolutionCard } from '../shared/ui';
import { measureColumns } from './measureColumns';
import { drawing, photo, renderPanel } from './testFixtures';

const before: Measurements = {
  frontNeckHalf: 130, backNeckHalf: 110, neckTotal: 480, collarLength: 449, frontNeckDepth: 90,
  frontNeckWidth: 82, backNeckWidth: 94, frontShoulder: 151, backShoulder: 149, armholeTotal: 530,
};
const raised: Measurements = { ...before, neckTotal: 472, collarLength: 441, frontNeckDepth: 84 };
const narrowed: Measurements = {
  ...before, neckTotal: 464, frontNeckWidth: 77, backNeckWidth: 89, frontShoulder: 156, backShoulder: 154,
};
const matched: Measurements = { ...before, collarLength: 480 };

function card(
  adjustment: Adjustment,
  after: Measurements,
  copy: Partial<Pick<SolutionCard, 'title' | 'guide' | 'description' | 'appliedSummary' | 'reason'>> = {},
  extra: Partial<SolutionPreview> = {},
): SolutionCard {
  const preview = { adjustment, measurementsBefore: before, measurementsAfter: after, pieceLengths: [], warnings: [], ...extra };
  return {
    preview: preview as unknown as SolutionPreview,
    title: copy.title ?? `${adjustment.kind} 수정안`,
    guide: copy.guide ?? `${adjustment.kind} 안내`,
    description: copy.description ?? ['동적으로 생성된 수정 설명입니다.'],
    appliedSummary: copy.appliedSummary ?? '동적으로 생성된 적용 완료 설명입니다.',
    reason: copy.reason ?? null,
  };
}

const cards = {
  raise: card({ kind: 'raise-front-neck', mm: 6 }, raised, {
    title: '앞목 중심 보정 및 카라 연동',
    guide: '현재 목둘레와 카라 차이를 유지하며 앞목을 높입니다',
    description: ['앞목점을 올려 처짐을 완화합니다.', '카라도 동일 비율로 줄여 차이를 유지합니다.'],
    appliedSummary: '앞목 깊이와 카라 길이를 함께 보정했습니다.',
  }),
  narrow: card({ kind: 'narrow-neck', mm: 5 }, narrowed, {
    title: '옆목너비 축소',
    guide: '카라 길이는 유지하고 목둘레만 줄입니다',
    description: ['앞뒤 옆목점을 안쪽으로 옮깁니다.'],
    appliedSummary: '목너비를 줄여 목둘레 차이를 좁혔습니다.',
  }),
  match: card({ kind: 'match-collar' }, matched, {
    title: '몸판 유지 및 카라 길이 일치',
    guide: '몸판은 건드리지 않고 카라만 조정합니다',
    description: ['카라 길이를 목둘레에 정확히 맞춥니다.'],
    appliedSummary: '몸판은 그대로 두고 카라 길이만 늘렸습니다.',
  }),
};

const question = { text: '카라가 처져요', attachments: [], selectionLabels: [] };
const solutions = (
  list: readonly SolutionCard[],
  index = 0,
  summary = '제안 요약입니다.',
  evidence: readonly AttachmentEvidence[] = [],
  attachments: readonly AttachmentInfo[] = question.attachments,
  skipped?: readonly { readonly title: string; readonly reason: string }[],
): PanelView => ({
  step: 'solutions',
  question: { ...question, attachments },
  summary,
  cards: list,
  index,
  evidence,
  ...(skipped ? { skipped } : {}),
});
const all = [cards.raise, cards.narrow, cards.match];

const term = (label: string) => screen.queryByText(label, { selector: 'dt' });
const row = (label: string) => term(label)?.parentElement as HTMLElement;
const value = (label: string) => within(row(label)).getByRole('definition').textContent;

test('renders dynamic summary, title, guide, description and pager from the LLM proposal', () => {
  renderPanel({ view: solutions(all, 0, '목둘레가 카라보다 길어 세 가지 보정안을 순서대로 제안합니다.') });
  expect(screen.getByText('목둘레가 카라보다 길어 세 가지 보정안을 순서대로 제안합니다.')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '앞목 중심 보정 및 카라 연동' })).toBeInTheDocument();
  expect(screen.getByText('현재 목둘레와 카라 차이를 유지하며 앞목을 높입니다')).toBeInTheDocument();
  expect(screen.getByText('앞목점을 올려 처짐을 완화합니다.')).toBeInTheDocument();
  expect(screen.getByText('1 / 3')).toBeInTheDocument();
});

test('shows all key computed measurements including both front neck depth and width', () => {
  renderPanel({ view: solutions(all) });
  expect(value('목둘레 전체')).toBe('48.0 → 47.2');
  expect(value('앞목 깊이')).toBe('9.0 → 8.4');
  expect(value('앞목너비 (반쪽)')).toBe('8.2');
  expect(value('목둘레와 카라의 차이')).toBe('3.1');
  expect(value('암홀 전체')).toBe('53.0');
});

test('a change below the displayed precision is not shown as a change', () => {
  const nearlySame = card({ kind: 'raise-front-neck', mm: 1 }, { ...before, armholeTotal: 530.4 });
  renderPanel({ view: solutions([nearlySame]) });
  expect(value('암홀 전체')).toBe('53.0');
});

test('the cards are shown in the given order with the real count', () => {
  renderPanel({ view: solutions([cards.match, cards.raise], 1) });
  expect(screen.getByRole('heading', { name: '앞목 중심 보정 및 카라 연동' })).toBeInTheDocument();
  expect(screen.getByText('2 / 2')).toBeInTheDocument();
});

test('previous and next report the new index and stop at the ends', async () => {
  const { props, update } = renderPanel({ view: solutions(all, 0) });
  expect(screen.getByRole('button', { name: '이전 해결안' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: '다음 해결안' }));
  expect(props.onSolutionIndexChange).toHaveBeenLastCalledWith(1);
  update({ view: solutions(all, 2) });
  expect(screen.getByRole('button', { name: '다음 해결안' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: '이전 해결안' }));
  expect(props.onSolutionIndexChange).toHaveBeenLastCalledWith(1);
});

test('the close-up comes from the app and follows the shown card', () => {
  const renderDrawing = jest.fn(() => <div>확대 그림</div>);
  renderPanel({ view: solutions(all, 1), renderDrawing });
  expect(screen.getByText('확대 그림')).toBeInTheDocument();
  expect(renderDrawing).toHaveBeenCalledWith(cards.narrow.preview);
});

test('the reason is shown when there is one', () => {
  const explained = card({ kind: 'match-collar' }, matched, { reason: '사진에서 달림선이 울어 보여요.' });
  const { update } = renderPanel({ view: solutions([explained]) });
  expect(screen.getByText('사진에서 달림선이 울어 보여요.')).toBeInTheDocument();
  update({ view: solutions([cards.match]) });
  expect(screen.queryByText('사진에서 달림선이 울어 보여요.')).not.toBeInTheDocument();
});

test('warnings are shown as a checklist before applying and after applying, and omitted when empty', () => {
  const warnings = ['수정한 선의 시접을 확인해 주세요.', '함께 이동한 노치의 위치를 확인해 주세요.'];
  const noisy = card({ kind: 'match-collar' }, matched, {}, { warnings });
  const { update } = renderPanel({ view: solutions([noisy]) });
  const region = screen.getByRole('region', { name: '확인할 점' });
  expect(within(region).getByRole('heading', { name: '확인할 점' })).toBeInTheDocument();
  expect(within(region).getAllByRole('listitem').map((item) => item.textContent)).toEqual(warnings);

  update({ view: { step: 'applied', card: noisy } });
  const appliedRegion = screen.getByRole('region', { name: '확인할 점' });
  expect(within(appliedRegion).getAllByRole('listitem').map((item) => item.textContent)).toEqual(warnings);

  update({ view: solutions([cards.match]) });
  expect(screen.queryByRole('region', { name: '확인할 점' })).not.toBeInTheDocument();
});

test('solution evidence is rendered via EvidenceDetails with cards and with zero proposals', async () => {
  const evidence: readonly AttachmentEvidence[] = [
    { attachmentId: 'photo', note: '카라 이음선 주변에 주름이 보입니다.' },
    { attachmentId: 'dxf', note: '카라 달림선이 목둘레보다 짧습니다.' },
  ];
  const { update } = renderPanel({ view: solutions(all, 0, '제안 요약', evidence, [photo, drawing]) });
  const trigger = screen.getByText('첨부에서 AI가 읽은 내용');
  await userEvent.click(trigger);
  expect(screen.getByText('카라 이음선 주변에 주름이 보입니다.')).toBeVisible();
  expect(screen.getByText('카라 달림선이 목둘레보다 짧습니다.')).toBeVisible();

  update({ view: solutions([], 0, '적용 가능한 안이 없습니다.', evidence, [photo, drawing]) });
  expect(screen.getByText('첨부에서 AI가 읽은 내용')).toBeInTheDocument();
});

test('a single proposal disables both pager buttons', () => {
  renderPanel({ view: solutions([cards.match]) });
  expect(screen.getByText('1 / 1')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '이전 해결안' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '다음 해결안' })).toBeDisabled();
});

test('with zero proposals and empty summary a default fallback notice is shown', () => {
  renderPanel({ view: solutions([], 0, '') });
  expect(screen.getByText('이 패턴에 안전하게 적용할 수 있는 해결안이 없습니다.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '돌아가기' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '적용' })).not.toBeInTheDocument();
});

test.each([5, -1])('an out-of-range solution index (%d) falls back without crashing', (index) => {
  renderPanel({ view: solutions(all, index, '대체 안내 문구입니다.') });
  expect(screen.getByText('대체 안내 문구입니다.')).toBeInTheDocument();
});

test('a proposal with an empty description array renders without crashing', () => {
  const brief = card({ kind: 'match-collar' }, matched, { description: [] });
  renderPanel({ view: solutions([brief]) });
  expect(screen.getByRole('heading', { name: brief.title })).toBeInTheDocument();
});

test('MeasureTable formats negative neck-collar differences for reversed patterns', () => {
  const reversedBefore: Measurements = { ...before, neckTotal: 440, collarLength: 462 };
  const reversedAfter: Measurements = { ...reversedBefore, collarLength: 440 };
  const reversed = card({ kind: 'match-collar' }, reversedAfter, {}, { measurementsBefore: reversedBefore });
  renderPanel({ view: solutions([reversed]) });
  expect(value('목둘레와 카라의 차이')).toBe('-2.2 → 0.0');
});

test('AppliedView falls back to card description when appliedSummary is empty', () => {
  const fallback = card({ kind: 'match-collar' }, matched, {
    appliedSummary: '',
    description: ['첫 번째 대체 설명입니다.', '두 번째 대체 설명입니다.'],
  });
  renderPanel({ view: { step: 'applied', card: fallback } });
  expect(screen.getByText('첫 번째 대체 설명입니다.')).toBeInTheDocument();
  expect(screen.getByText('두 번째 대체 설명입니다.')).toBeInTheDocument();
});

test('a solution can be applied or left', async () => {
  const { props } = renderPanel({ view: solutions(all) });
  await userEvent.click(screen.getByRole('button', { name: '취소' }));
  await userEvent.click(screen.getByRole('button', { name: '적용' }));
  expect(props.onBack).toHaveBeenCalledTimes(1);
  expect(props.onApply).toHaveBeenCalledTimes(1);
});

test('with zero proposals the panel displays the dynamic summary explaining why and hides apply', () => {
  renderPanel({ view: solutions([], 0, '목둘레와 카라를 모두 고정한 채 차이를 0으로 만드는 것은 기하학적으로 불가능합니다.') });
  expect(screen.getByText('목둘레와 카라를 모두 고정한 채 차이를 0으로 만드는 것은 기하학적으로 불가능합니다.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '돌아가기' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '적용' })).not.toBeInTheDocument();
});

test.each([
  [cards.raise, '앞목 깊이와 카라 길이를 함께 보정했습니다.', ['47.2', '44.1', '8.4']],
  [cards.narrow, '목너비를 줄여 목둘레 차이를 좁혔습니다.', ['1.5', '46.4', '7.7', '8.9', '15.6', '15.4']],
  [cards.match, '몸판은 그대로 두고 카라 길이만 늘렸습니다.', ['0.0', '48.0']],
])('the applied step shows the dynamic summary and marks changed measurements', (applied, summaryText, changed) => {
  renderPanel({ view: { step: 'applied', card: applied } });
  expect(screen.getByText('패턴 적용 완료')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '적용된 치수 (cm)' })).toBeInTheDocument();
  expect(screen.getByText(summaryText)).toBeInTheDocument();
  expect(screen.queryByText(/→/)).not.toBeInTheDocument();
  expect(screen.getAllByTitle(/에서 바뀜$/).map((element) => element.textContent).sort()).toEqual([...changed].sort());
  expect(screen.getAllByText('변경')).toHaveLength(changed.length);
  expect(screen.getAllByLabelText(/에서 바뀜$/)).toHaveLength(changed.length);
});

test('the applied step has no buttons besides the header and the input', () => {
  renderPanel({ view: { step: 'applied', card: cards.raise } });
  expect(screen.queryByRole('button', { name: /돌아가기|취소|내보내기|적용/ })).not.toBeInTheDocument();
});

test('a length change lists the changed pieces instead of the neck, also without neck measurements', () => {
  const length = card({ kind: 'change-length', mm: -30, pieceNames: ['앞판', '뒤판', '옆판'] }, raised, {}, {
    measurementsBefore: null, measurementsAfter: null,
    pieceLengths: [{ name: '앞판', before: 767, after: 737 }, { name: '뒤판', before: 768, after: 738 }, { name: '옆판', before: 573, after: 543 }],
  });
  expect(measureColumns(length.preview)).toEqual([
    [{ label: '앞판 기장', before: '76.7', after: '73.7' }, { label: '뒤판 기장', before: '76.8', after: '73.8' }],
    [{ label: '옆판 기장', before: '57.3', after: '54.3' }],
  ]);
});

test.each([10, 20])('navigates and displays %d solutions cleanly in the pager and past conversation', async (total) => {
  const many = Array.from({ length: total }, (_, i) => card(
    { kind: 'raise-front-neck', mm: i + 1 },
    raised,
    { title: `해결안 제목 ${i + 1}`, guide: `안내 ${i + 1}` },
  ));
  const { props, update } = renderPanel({ view: solutions(many, 2) });
  expect(screen.getByText(`3 / ${total}`)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '해결안 제목 3' })).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: '다음 해결안' }));
  expect(props.onSolutionIndexChange).toHaveBeenLastCalledWith(3);

  update({ view: solutions(many, total - 1) });
  expect(screen.getByText(`${total} / ${total}`)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '다음 해결안' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: '이전 해결안' }));
  expect(props.onSolutionIndexChange).toHaveBeenLastCalledWith(total - 2);

  update({
    view: { step: 'compose' },
    past: [{ kind: 'solutions', summary: `${total}개 제안 요약`, cards: many }],
  });
  const earlier = screen.getByRole('region', { name: '이전 대화' });
  expect(within(earlier).getByText(`1 / ${total}`)).toBeVisible();
  expect(within(earlier).getByText(`${total} / ${total}`)).toBeVisible();
  expect(within(earlier).getAllByRole('listitem')).toHaveLength(total);
});

test('notes that affect cutting stand above the description with a label, and the others stay below', () => {
  const warnings = ['소매를 맞추지 못했습니다.', '재단선 기준으로 계산했습니다.'];
  const noisy = card({ kind: 'match-collar' }, matched, { description: ['설명 첫 줄'] }, { warnings, cutWarnings: [warnings[0]!] });
  renderPanel({ view: solutions([noisy]) });
  const urgent = screen.getByRole('region', { name: '확인 필요' });
  expect(within(urgent).getAllByRole('listitem').map((item) => item.textContent)).toEqual([warnings[0]]);
  expect(urgent.compareDocumentPosition(screen.getByText('설명 첫 줄')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const rest = screen.getByRole('region', { name: '확인할 점' });
  expect(within(rest).getAllByRole('listitem').map((item) => item.textContent)).toEqual([warnings[1]]);
});

test('shows the selected solution title next to the footer actions and lists skipped solutions inside a collapsed details block', async () => {
  const skipped = [
    { title: '소매통 6cm 늘리기', reason: '소매산 이음각이 기준을 넘어 적용할 수 없습니다.' },
    { title: '카라 8cm 줄이기', reason: '카라 길이가 최소 범위를 벗어납니다.' },
  ];
  renderPanel({
    view: solutions(all, 1, '제안 요약입니다.', [], question.attachments, skipped),
  });

  // Footer shows current solution title next to 취소 / 적용, the names used on the drawing
  const footer = screen.getByRole('group', { name: '선택한 해결안' });
  expect(within(footer).getAllByRole('button').map((button) => button.textContent)).toEqual(['취소', '적용']);
  expect(within(footer).getByText(cards.narrow.title)).toHaveAttribute('title', cards.narrow.title);

  // Skipped solutions are inside a collapsed <details> with full reasons intact
  const summary = screen.getByText('제외한 해결안 2개');
  const details = summary.closest('details') as HTMLDetailsElement;
  expect(details).toBeInTheDocument();
  expect(details.open).toBe(false);
  await userEvent.click(summary);
  expect(details.open).toBe(true);
  expect(details).toHaveTextContent('소매통 6cm 늘리기');
  expect(details).toHaveTextContent('소매산 이음각이 기준을 넘어 적용할 수 없습니다.');
  expect(details).toHaveTextContent('카라 8cm 줄이기');
  expect(details).toHaveTextContent('카라 길이가 최소 범위를 벗어납니다.');
});

test('scrolls the solution header to the top when solutions arrive, unless the user scrolled while proposing', () => {
  const tops = jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function top(this: Element) {
    if (this.hasAttribute('data-solution-head')) return { top: 420 } as DOMRect;
    if (this.hasAttribute('data-current')) return { top: 200 } as DOMRect;
    return { top: 0 } as DOMRect;
  });

  try {
    // 1. User did NOT scroll while proposing -> scrolls [data-solution-head] to top
    const { update, unmount } = renderPanel({ view: { step: 'proposing', question, draft: '검토 중입니다.' } });
    const scroller1 = screen.getByTestId('conversation');
    scroller1.scrollTop = 50;
    update({ view: solutions(all, 0) });
    // 50 + (420 - 0 - 14) = 456
    expect(scroller1.scrollTop).toBe(456);
    unmount();

    // 2. User manually scrolled while proposing -> keeps their scroll position
    const second = renderPanel({ view: { step: 'proposing', question, draft: '검토 중입니다.' } });
    const scroller2 = screen.getByTestId('conversation');
    scroller2.scrollTop = 90;
    scroller2.dispatchEvent(new Event('scroll'));
    second.update({ view: solutions(all, 0) });
    expect(scroller2.scrollTop).toBe(90);
  } finally {
    tops.mockRestore();
  }
});
