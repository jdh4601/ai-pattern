/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { renderPanel } from './testFixtures';

describe('ContextGauge in panel composer', () => {
  test('renders nothing when no context usage is available', () => {
    renderPanel({ contextUsage: null });
    expect(screen.queryByRole('button', { name: /컨텍스트/ })).not.toBeInTheDocument();
  });

  test('renders circular gauge with percentage and reveals details on hover and keyboard focus', async () => {
    renderPanel({
      contextUsage: { model: 'gpt-6.2-sol', usedTokens: 12_920, contextWindow: 258_400 },
    });
    const trigger = screen.getByRole('button', { name: /컨텍스트 5%/ });
    expect(trigger).toBeVisible();
    expect(trigger.querySelector('svg')).toBeInTheDocument();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    await userEvent.hover(trigger);
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('마지막 답변에 사용한 양');
    expect(tooltip).toHaveTextContent('gpt-6.2-sol');
    expect(tooltip).toHaveTextContent('12,920 토큰');
    expect(tooltip).toHaveTextContent('258,400 토큰');
    expect(tooltip).not.toHaveTextContent('80% 이상');

    await userEvent.unhover(trigger);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    // Keyboard focus opens the tooltip, Escape closes it, and blur closes it.
    fireEvent.focus(trigger);
    expect(screen.getByRole('tooltip')).toBeVisible();
    expect(fireEvent.keyDown(trigger, { key: 'Escape' })).toBe(false);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    // Subsequent Escape when closed is not consumed.
    expect(fireEvent.keyDown(trigger, { key: 'Escape' })).toBe(true);
    fireEvent.focus(trigger);
    expect(screen.getByRole('tooltip')).toBeVisible();
    fireEvent.blur(trigger);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  test('warns with both color state and text when usage is 80% or above', async () => {
    const { update } = renderPanel({
      contextUsage: { model: 'gpt-6.2-sol', usedTokens: 79, contextWindow: 100 },
    });
    const low = screen.getByRole('button', { name: /컨텍스트 79%/ });
    expect(low).not.toHaveAttribute('data-high', 'true');
    expect(low).not.toHaveTextContent('높음');

    update({ contextUsage: { model: 'gpt-6.2-sol', usedTokens: 80, contextWindow: 100 } });
    const high = screen.getByRole('button', { name: /컨텍스트 80%.*높음/ });
    expect(high).toHaveAttribute('data-high', 'true');
    await userEvent.hover(high);
    expect(screen.getByRole('tooltip')).toHaveTextContent('80% 이상');
  });

  test('shows only used token count without a ratio or progress ring when contextWindow is null', async () => {
    renderPanel({
      contextUsage: { model: 'gemini-4-neon-high', usedTokens: 12_340, contextWindow: null },
    });
    const trigger = screen.getByRole('button', { name: /컨텍스트.*12,340 토큰/ });
    expect(trigger).toHaveTextContent('12,340 토큰');
    expect(trigger).not.toHaveTextContent('%');
    expect(trigger.querySelector('svg')).not.toBeInTheDocument();

    await userEvent.hover(trigger);
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('마지막 답변에 사용한 양');
    expect(tooltip).toHaveTextContent('gemini-4-neon-high');
    expect(tooltip).toHaveTextContent('12,340 토큰');
    expect(tooltip).toHaveTextContent('확인할 수 없음');
  });
});
