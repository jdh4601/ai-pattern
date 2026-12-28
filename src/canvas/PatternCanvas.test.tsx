/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import type { PatternCanvasProps } from '../shared/ui';
import { PatternCanvas } from './PatternCanvas';
import { createNeckRaisePreview, createSampleSession } from './test-fixture';

function makeProps(overrides: Partial<PatternCanvasProps> = {}): PatternCanvasProps {
  return {
    session: createSampleSession(),
    engine: {
      selectEdges: jest.fn(() => []),
      snap: jest.fn((_session, point) => point),
    },
    tool: 'ask',
    snapMode: 'endpoint',
    selection: { area: null, edges: [] },
    preview: null,
    onSelect: jest.fn(),
    onSnapModeChange: jest.fn(),
    ...overrides,
  };
}

describe('PatternCanvas (Task 1: drawing, grid, rulers, zoom & pan)', () => {
  it('renders SVG pattern pieces with non-scaling-stroke and synced rulers', () => {
    const props = makeProps();
    const { container } = render(<PatternCanvas {...props} />);

    const svg = screen.getByRole('img', { name: '패턴 도면' });
    expect(svg).toBeInTheDocument();

    const outlines = container.querySelectorAll('[data-part="outline"]');
    expect(outlines).toHaveLength(2);
    for (const outline of outlines) {
      expect(outline).toHaveAttribute('vector-effect', 'non-scaling-stroke');
    }

    const internalLines = container.querySelectorAll('[data-part="internal-line"]');
    expect(internalLines).toHaveLength(1);
    expect(internalLines[0]).toHaveAttribute('vector-effect', 'non-scaling-stroke');

    const grainlines = container.querySelectorAll('[data-part="grainline"]');
    expect(grainlines).toHaveLength(2);

    // Rulers render 5cm numbers including 0 and 5
    const hRuler = screen.getByTestId('horizontal-ruler');
    const vRuler = screen.getByTestId('vertical-ruler');
    expect(hRuler).toHaveTextContent('0');
    expect(hRuler).toHaveTextContent('5');
    expect(vRuler).toHaveTextContent('0');
    expect(vRuler).toHaveTextContent('5');
  });

  it('zooms on wheel/pinch and pans on spacebar-drag and trackpad scroll, updating rulers', () => {
    const props = makeProps();
    const { container } = render(<PatternCanvas {...props} />);
    const svg = screen.getByRole('img', { name: '패턴 도면' });
    const stage = container.querySelector('[data-part="viewport-stage"]');
    expect(stage).toHaveAttribute('transform', 'translate(82.8, 36) scale(1.08)');

    // Wheel zoom in
    fireEvent.wheel(svg, { deltaY: -120, clientX: 200, clientY: 150 });
    const afterWheel = stage?.getAttribute('transform') ?? '';
    expect(afterWheel).not.toBe('translate(82.8, 36) scale(1.08)');

    // Trackpad two-finger pan (deltaX !== 0)
    fireEvent.wheel(svg, { deltaX: 30, deltaY: 20, clientX: 200, clientY: 150 });
    const afterTrackpadPan = stage?.getAttribute('transform') ?? '';
    expect(afterTrackpadPan).not.toBe(afterWheel);

    // Spacebar + pointer drag pan
    fireEvent.keyDown(window, { code: 'Space', key: ' ' });
    fireEvent.pointerDown(svg, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 160, clientY: 140, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 160, clientY: 140, pointerId: 1 });
    fireEvent.keyUp(window, { code: 'Space', key: ' ' });
    const afterSpacePan = stage?.getAttribute('transform') ?? '';
    expect(afterSpacePan).not.toBe(afterTrackpadPan);
  });

  it('fits all pieces into view when a preview is applied', () => {
    const before = createSampleSession();
    const preview = createNeckRaisePreview(before);
    const props = makeProps({ session: before, preview });
    const { container, rerender } = render(<PatternCanvas {...props} />);

    const stage = container.querySelector('[data-part="viewport-stage"]');
    const beforeApplyTransform = stage?.getAttribute('transform');

    // Simulate clicking "적용하기": session becomes preview.after and preview becomes null
    rerender(<PatternCanvas {...props} session={preview.after} preview={null} />);
    const afterApplyTransform = stage?.getAttribute('transform');
    expect(afterApplyTransform).not.toBe(beforeApplyTransform);
  });
});
