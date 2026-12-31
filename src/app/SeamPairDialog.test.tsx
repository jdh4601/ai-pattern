/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import type { SeamPart, SeamQuestion } from '../shared/pattern';
import { SeamPairDialog } from './SeamPairDialog';

const part = (pieceName: string): SeamPart => ({ pieceId: pieceName, pieceName, edgeIds: ['e'], points: [{ x: 0, y: 0 }, { x: 0, y: 100 }], copies: 1 });
const question: SeamQuestion = {
  kind: 'side', reason: '옆선 짝을 알 수 없습니다.', candidates: [],
  options: [{ id: 'o', kind: 'side', a: [part('FR')], b: [part('BK')] }],
};
const WARNING = '이 선은 어깨선 짝에 있습니다. 그 짝은 지워집니다.';

test('a choice with something to think about is told first, and confirmed only when asked again', () => {
  const onConfirm = jest.fn(() => null);
  render(<SeamPairDialog pattern={{ pieces: [] } as never} questions={[question]} confirmed={[]} originals={[]} selection={[]} isBusy={false}
    cautions={() => [WARNING]} onConfirm={onConfirm} onRemove={jest.fn()} onClose={jest.fn()} />);
  fireEvent.click(screen.getByRole('radio'));
  fireEvent.click(screen.getByRole('button', { name: '이 짝으로 확인' }));
  expect(screen.getByRole('alert')).toHaveTextContent(WARNING);
  expect(onConfirm).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '그래도 확인' }));
  expect(onConfirm).toHaveBeenCalledTimes(1);
});
