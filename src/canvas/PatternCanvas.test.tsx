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

    // Spacebar + mouse drag pan
    fireEvent.keyDown(window, { code: 'Space', key: ' ' });
    fireEvent.mouseDown(svg, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(svg, { clientX: 160, clientY: 140 });
    fireEvent.mouseUp(svg, { clientX: 160, clientY: 140 });
    fireEvent.keyUp(window, { code: 'Space', key: ' ' });
    const afterSpacePan = stage?.getAttribute('transform') ?? '';
    expect(afterSpacePan).not.toBe(afterTrackpadPan);
    expect(afterSpacePan).not.toContain('NaN');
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

describe('PatternCanvas (Task 2: drag selection and highlighting)', () => {
  it('drags a selection rectangle in ask and select tools and reports engine.selectEdges results', () => {
    const matched = [{ pieceId: 'front', edgeId: 'e-front-neck' }];
    const selectEdges = jest.fn(
      (_session: PatternCanvasProps['session'], _area: NonNullable<PatternCanvasProps['selection']['area']>) =>
        matched,
    );
    const onSelect = jest.fn();

    for (const tool of ['ask', 'select'] as const) {
      selectEdges.mockClear();
      onSelect.mockClear();
      const props = makeProps({
        tool,
        engine: { selectEdges, snap: jest.fn((_s, p) => p) },
        onSelect,
      });
      const { unmount } = render(<PatternCanvas {...props} />);
      const svg = screen.getByRole('img', { name: '패턴 도면' });

      fireEvent.mouseDown(svg, { button: 0, clientX: 82.8, clientY: 36 });
      fireEvent.mouseMove(svg, { clientX: 82.8 + 108, clientY: 36 + 108 });
      fireEvent.mouseUp(svg, { clientX: 82.8 + 108, clientY: 36 + 108 });

      expect(selectEdges).toHaveBeenCalledTimes(1);
      const areaArg = selectEdges.mock.calls[0]?.[1];
      expect(areaArg?.x).toBeCloseTo(0, 4);
      expect(areaArg?.y).toBeCloseTo(0, 4);
      expect(areaArg?.width).toBeCloseTo(100, 4);
      expect(areaArg?.height).toBeCloseTo(100, 4);
      expect(onSelect).toHaveBeenCalledWith({ area: areaArg, edges: matched });
      unmount();
    }
  });

  it('highlights selected edges and renders the selection box', () => {
    const props = makeProps({
      selection: {
        area: { x: -5, y: 20, width: 90, height: 70 },
        edges: [{ pieceId: 'front', edgeId: 'e-front-neck' }],
      },
    });
    const { container } = render(<PatternCanvas {...props} />);

    const selected = container.querySelector('[data-part="edge"][data-selected="true"]');
    expect(selected).toBeInTheDocument();
    expect(selected).toHaveAttribute('data-edge-id', 'e-front-neck');
    expect(selected).toHaveAttribute('vector-effect', 'non-scaling-stroke');

    const box = container.querySelector('[data-part="selection-area"]');
    expect(box).toBeInTheDocument();
    expect(box).toHaveAttribute('vector-effect', 'non-scaling-stroke');
  });

  it('clears selection on Escape key and on empty-space click', () => {
    const onSelect = jest.fn();
    const props = makeProps({
      tool: 'ask',
      selection: {
        area: { x: 0, y: 0, width: 50, height: 50 },
        edges: [{ pieceId: 'front', edgeId: 'e-front-neck' }],
      },
      onSelect,
    });
    render(<PatternCanvas {...props} />);
    const svg = screen.getByRole('img', { name: '패턴 도면' });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onSelect).toHaveBeenCalledWith({ area: null, edges: [] });

    onSelect.mockClear();
    fireEvent.mouseDown(svg, { button: 0, clientX: 500, clientY: 500 });
    fireEvent.mouseUp(svg, { clientX: 501, clientY: 501 });
    expect(onSelect).toHaveBeenCalledWith({ area: null, edges: [] });
  });
});
