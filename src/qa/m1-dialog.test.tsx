/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { SeamPairDialog } from '../app/SeamPairDialog';
import { seamEngine } from '../core';
import { openConfirmed, templateText } from '../core/testing-templates';
import type { SeamPart } from '../shared/pattern';

const length = (parts: readonly SeamPart[]) => parts.reduce((total, part) => total + part.copies * part.points.slice(1).reduce((sum, point, i) => sum + Math.hypot(point.x - part.points[i]!.x, point.y - part.points[i]!.y), 0), 0);

test('TEE 실제 옆선과 소매산을 고르면 기존 짝과 5% 초과 차이를 보여 주고 두 번째 클릭에서만 확인한다', () => {
  const session = openConfirmed(templateText('MEN_CLASSIC_TEE.DXF'));
  const { seams, questions } = seamEngine.measureSeams(session);
  const side = seams.find(s => s.pair.kind === 'side')!.pair;
  const question = questions.find(q => q.kind === 'armhole-cap')!;
  const cap = question.options![0]!.b;
  const a = side.a, b = cap;
  const gap = Math.abs(length(a) - length(b));
  const share = 100 * gap / Math.max(length(a), length(b));
  expect(share).toBeGreaterThan(5);
  const onConfirm = jest.fn(() => null);
  render(<SeamPairDialog pattern={session.pattern} selection={[]} questions={[{ ...question, options: [{ id: 'wrong', kind: 'armhole-cap', a, b }] }]}
    confirmed={[]} isBusy={false} cautions={(kind, first, second) => seamEngine.cautionsFor(session, kind, first, second)} onConfirm={onConfirm} onClose={jest.fn()} onRemove={jest.fn()} />);
  fireEvent.click(screen.getByRole('radio'));
  fireEvent.click(screen.getByRole('button', { name: '이 짝으로 확인' }));
  expect(screen.getByRole('alert')).toHaveTextContent(/이미 옆선/);
  expect(screen.getByRole('alert')).toHaveTextContent(`${gap.toFixed(1)}mm(${share.toFixed(1)}%)`);
  expect(onConfirm).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '그래도 확인' }));
  expect(onConfirm).toHaveBeenCalledWith('armhole-cap', a, b);
});
