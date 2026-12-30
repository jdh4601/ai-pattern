/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { Toolbar } from './Toolbar';

const SUPPORTED = [
  ['선택', 'select'],
  ['길이', 'length'],
  ['줄자', 'tape'],
] as const;

const UNSUPPORTED = ['선', '곡선', '이동', '절개', '노치', '시접'] as const;

const HISTORY = { isVersionHistoryOpen: false, onToggleVersionHistory: jest.fn(), onOpenTemplates: jest.fn() };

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

  it('keeps Space on the history button away from the drawing', () => {
    const onWindowKey = jest.fn();
    window.addEventListener('keydown', onWindowKey);
    render(<Toolbar styleName="" size="" tool="select" onToolChange={jest.fn()} {...HISTORY} />);
    fireEvent.keyDown(screen.getByRole('button', { name: '수정 이력' }), { code: 'Space', key: ' ' });
    window.removeEventListener('keydown', onWindowKey);
    expect(onWindowKey).not.toHaveBeenCalled();
  });

  it('opens the templates from a button outside the drawing tools', () => {
    const onOpenTemplates = jest.fn();
    render(<Toolbar styleName="" size="" tool="select" onToolChange={jest.fn()} {...HISTORY} onOpenTemplates={onOpenTemplates} />);
    const button = screen.getByRole('button', { name: '원형' });
    expect(screen.getByRole('toolbar', { name: '도면 도구' })).not.toContainElement(button);
    expect(button).toHaveAttribute('aria-haspopup', 'dialog');
    fireEvent.click(button);
    expect(onOpenTemplates).toHaveBeenCalledTimes(1);
  });

  it('shows an empty-file subtitle when size is blank', () => {
    render(<Toolbar styleName="새 도면" size="" tool="select" {...HISTORY} onToolChange={jest.fn()} />);
    expect(screen.getByText('새 도면')).toBeInTheDocument();
    expect(screen.getByText('열린 파일 없음')).toBeInTheDocument();
    expect(screen.queryByText(/^사이즈/)).not.toBeInTheDocument();
  });

  it('renders the version history button as a distinct panel toggle with non-color open state and ref forwarding', () => {
    const onToggleVersionHistory = jest.fn();
    const ref = createRef<HTMLButtonElement>();
    const { rerender } = render(
      <Toolbar
        styleName="DEMO"
        size="M"
        tool="select"
        isVersionHistoryOpen={false}
        versionHistoryButtonRef={ref}
        onToggleVersionHistory={onToggleVersionHistory}
        onOpenTemplates={jest.fn()}
        onToolChange={jest.fn()}
      />,
    );

    const banner = screen.getByRole('banner', { name: '도구 막대' });
    const drawingTools = screen.getByRole('toolbar', { name: '도면 도구' });
    const historyBtn = within(banner).getByRole('button', { name: '수정 이력' });
    const selectBtn = within(drawingTools).getByRole('button', { name: '선택' });

    // Separated from drawing tools toolbar and uses aria-expanded, not aria-pressed
    expect(drawingTools).not.toContainElement(historyBtn);
    expect(banner.querySelector('[data-part="toolbar-divider"]')).toBeInTheDocument();
    expect(historyBtn).toHaveAttribute('aria-expanded', 'false');
    expect(historyBtn).not.toHaveAttribute('aria-pressed');
    expect(ref.current).toBe(historyBtn);

    // Distinct styling from fixed-width tool buttons and no open indicator while closed
    expect(historyBtn).toHaveClass('panelToggle');
    expect(historyBtn).not.toHaveClass('button');
    expect(historyBtn).not.toHaveClass('active');
    expect(historyBtn.querySelector('[data-part="open-indicator"]')).not.toBeInTheDocument();

    fireEvent.click(historyBtn);
    expect(onToggleVersionHistory).toHaveBeenCalledTimes(1);

    // When open, uses panelOpen (not tool active class) and shows a non-color geometric indicator
    rerender(
      <Toolbar
        styleName="DEMO"
        size="M"
        tool="select"
        isVersionHistoryOpen={true}
        versionHistoryButtonRef={ref}
        onToggleVersionHistory={onToggleVersionHistory}
        onOpenTemplates={jest.fn()}
        onToolChange={jest.fn()}
      />,
    );
    expect(historyBtn).toHaveAttribute('aria-expanded', 'true');
    expect(selectBtn).toHaveClass('active');
    expect(historyBtn).not.toHaveClass('active');
    expect(historyBtn).toHaveClass('panelOpen');
    expect(historyBtn.querySelector('[data-part="open-indicator"]')).toBeInTheDocument();
  });
});
