/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { Toolbar } from './Toolbar';

const SUPPORTED = [
  ['선택', 'select'],
  ['길이', 'length'],
  ['줄자', 'tape'],
] as const;

const UNSUPPORTED = ['선', '곡선', '이동', '절개', '노치', '시접'] as const;

const HISTORY = { isVersionHistoryOpen: false, onToggleVersionHistory: jest.fn() };

describe('Toolbar', () => {
  it('displays style name and size without drawing native window buttons', () => {
    const { container } = render(
      <Toolbar styleName="SS17_M_POLO_REG" size="50" tool="select" {...HISTORY} onToolChange={jest.fn()} />,
    );

    expect(screen.getByText('SS17_M_POLO_REG')).toBeInTheDocument();
    expect(screen.getByText('사이즈 50')).toBeInTheDocument();
    expect(container.querySelector('[data-part="window-buttons"]')).not.toBeInTheDocument();

    // All 9 tools have accessible button names
    for (const [label] of SUPPORTED) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }
    for (const label of UNSUPPORTED) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }
  });

  it('activates supported tools via onToolChange and marks active tool with aria-pressed', () => {
    const onToolChange = jest.fn();
    render(<Toolbar styleName="DEMO" size="M" tool="select" {...HISTORY} onToolChange={onToolChange} />);

    expect(screen.getByRole('button', { name: '선택' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '길이' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: '길이' }));
    expect(onToolChange).toHaveBeenCalledWith('length');

    fireEvent.click(screen.getByRole('button', { name: '줄자' }));
    expect(onToolChange).toHaveBeenCalledWith('tape');
  });

  it('marks unsupported tools aria-disabled and shows notice on hover and click without changing tool', () => {
    const onToolChange = jest.fn();
    render(<Toolbar styleName="DEMO" size="M" tool="select" {...HISTORY} onToolChange={onToolChange} />);

    for (const label of UNSUPPORTED) {
      const btn = screen.getByRole('button', { name: label });
      expect(btn).toHaveAttribute('aria-disabled', 'true');
    }

    const lineBtn = screen.getByRole('button', { name: '선' });
    fireEvent.mouseEnter(lineBtn);
    expect(screen.getByText('첫 버전에서는 지원하지 않습니다')).toBeInTheDocument();

    fireEvent.mouseLeave(lineBtn);
    expect(screen.queryByText('첫 버전에서는 지원하지 않습니다')).not.toBeInTheDocument();

    const notchBtn = screen.getByRole('button', { name: '노치' });
    fireEvent.click(notchBtn);
    expect(onToolChange).not.toHaveBeenCalled();
    expect(screen.getByText('첫 버전에서는 지원하지 않습니다')).toBeInTheDocument();
  });

  it('shows an empty-file subtitle when size is blank', () => {
    render(<Toolbar styleName="새 도면" size="" tool="select" {...HISTORY} onToolChange={jest.fn()} />);
    expect(screen.getByText('새 도면')).toBeInTheDocument();
    expect(screen.getByText('열린 파일 없음')).toBeInTheDocument();
    expect(screen.queryByText(/^사이즈/)).not.toBeInTheDocument();
  });
});
