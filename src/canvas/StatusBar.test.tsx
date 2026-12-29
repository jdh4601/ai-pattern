/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { StatusBar } from './StatusBar';

describe('StatusBar', () => {
  it('shows tool-specific Korean guidance text and unit label', () => {
    const { rerender } = render(
      <StatusBar message={null} tool="select" snapMode="endpoint" onSnapModeChange={jest.fn()} />,
    );
    expect(screen.getByText('선택: 물어볼 부분을 드래그하세요. Shift를 누르면 더 선택합니다')).toBeInTheDocument();
    expect(screen.getByText('cm')).toBeInTheDocument();

    rerender(<StatusBar message={null} tool="length" snapMode="endpoint" onSnapModeChange={jest.fn()} />);
    expect(screen.getByText(/길이:/)).toBeInTheDocument();

    rerender(<StatusBar message={null} tool="tape" snapMode="endpoint" onSnapModeChange={jest.fn()} />);
    expect(screen.getByText(/줄자:/)).toBeInTheDocument();

    rerender(<StatusBar message={null} tool="select" snapMode="endpoint" onSnapModeChange={jest.fn()} />);
    expect(screen.getByText(/선택:/)).toBeInTheDocument();
  });

  it('renders accessible F1~F4 snap buttons with aria-pressed and invokes onSnapModeChange', () => {
    const onSnapModeChange = jest.fn();
    render(<StatusBar message={null} tool="tape" snapMode="intersection" onSnapModeChange={onSnapModeChange} />);

    const f1 = screen.getByRole('button', { name: 'F1 끝점' });
    const f2 = screen.getByRole('button', { name: 'F2 임의점' });
    const f3 = screen.getByRole('button', { name: 'F3 교점' });
    const f4 = screen.getByRole('button', { name: 'F4 중점' });

    expect(f1).toHaveAttribute('aria-pressed', 'false');
    expect(f2).toHaveAttribute('aria-pressed', 'false');
    expect(f3).toHaveAttribute('aria-pressed', 'true');
    expect(f4).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(f1);
    expect(onSnapModeChange).toHaveBeenCalledWith('endpoint');
    fireEvent.click(f4);
    expect(onSnapModeChange).toHaveBeenCalledWith('midpoint');
  });

  it('shows the message of the current step instead of the tool hint', () => {
    render(<StatusBar tool="select" message="적용되었습니다" snapMode="endpoint" onSnapModeChange={jest.fn()} />);
    expect(screen.getByText('적용되었습니다')).toBeInTheDocument();
    expect(screen.queryByText(/^선택/)).toBeNull();
  });
});
