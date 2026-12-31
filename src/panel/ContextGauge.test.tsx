/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { screen } from '@testing-library/react';

import { renderPanel } from './testFixtures';

const usage = (usedTokens: number, contextWindow: number | null) => ({ model: 'gemini-helium-low', usedTokens, contextWindow });
const gauge = () => screen.queryByRole('img', { name: /대화 용량/ });

describe('ContextGauge in panel composer', () => {
  test('shows nothing when the usage or the size of the context is not known', () => {
    const { update } = renderPanel({ contextUsage: null });
    expect(gauge()).not.toBeInTheDocument();
    update({ contextUsage: usage(12_340, null) });
    expect(gauge()).not.toBeInTheDocument();
  });

  test('shows the used share as a small pie without the model or token counts', () => {
    renderPanel({ contextUsage: usage(250_000, 1_000_000) });
    expect(gauge()).toHaveAccessibleName('대화 용량 25% 사용');
    expect(gauge()).toHaveTextContent('');
    expect(gauge()!.querySelector('[data-part="used"]')).toHaveAttribute('stroke-dasharray', '25 100');
    expect(document.body).not.toHaveTextContent(/gemini|토큰|전체 크기/);
  });

  test('keeps a very small share visible and never exceeds a full pie', () => {
    const { update } = renderPanel({ contextUsage: usage(1_000, 1_000_000) });
    expect(gauge()).toHaveAccessibleName('대화 용량 1% 미만 사용');
    expect(gauge()!.querySelector('[data-part="used"]')).toHaveAttribute('stroke-dasharray', '3 100');
    update({ contextUsage: usage(1_200_000, 1_000_000) });
    expect(gauge()).toHaveAccessibleName(/대화 용량 100% 사용/);
  });

  test('says what to do in words when 80% or more is used', () => {
    const { update } = renderPanel({ contextUsage: usage(79, 100) });
    expect(gauge()).not.toHaveAttribute('data-high');
    update({ contextUsage: usage(80, 100) });
    expect(gauge()).toHaveAttribute('data-high', 'true');
    expect(gauge()).toHaveAccessibleName('대화 용량 80% 사용. 거의 찼으니 새 대화를 시작해 주세요.');
  });
});
