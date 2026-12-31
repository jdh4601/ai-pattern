/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Rect } from '../shared/pattern';
import type { PatternCanvasProps } from '../shared/ui';
import { PatternCanvas } from './PatternCanvas';
import { createCollarMatchPreview, createNeckRaisePreview, createSampleSession } from './test-fixture';
import { patternEngine } from '../core';

function makeProps(overrides: Partial<PatternCanvasProps> = {}): PatternCanvasProps {
  return {
    session: createSampleSession(),
    engine: {
      selectEdges: jest.fn(() => []),
      snap: jest.fn((_session, point) => point),
    },
    tool: 'select',
    snapMode: 'endpoint',
    selection: { areas: [] },
    fitRequest: 0,
    preview: null,
    onSelect: jest.fn(),
    onSnapModeChange: jest.fn(),
    ...overrides,
  };
}

function dispatchWheel(
  target: Element,
  init: {
    deltaX?: number;
    deltaY?: number;
    wheelDeltaY?: number;
    ctrlKey?: boolean;
    metaKey?: boolean;
    shiftKey?: boolean;
    clientX?: number;
    clientY?: number;
  },
) {
  const event = new WheelEvent('wheel', {
    bubbles: true,
    cancelable: true,
    deltaX: init.deltaX ?? 0,
    deltaY: init.deltaY ?? 0,
    ctrlKey: init.ctrlKey ?? false,
    metaKey: init.metaKey ?? false,
    shiftKey: init.shiftKey ?? false,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
  });
  if (init.wheelDeltaY !== undefined) {
    Object.defineProperty(event, 'wheelDeltaY', { value: init.wheelDeltaY });
  }
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

describe('PatternCanvas (Task 1: drawing, grid, rulers, zoom & pan)', () => {
  it('renders SVG pattern pieces with non-scaling-stroke and synced rulers', () => {
    const props = makeProps();
    const { container } = render(<PatternCanvas {...props} />);

    const svg = screen.getByRole('img', { name: '패턴 도면' });
    expect(svg).toBeInTheDocument();

    const outlines = container.querySelectorAll('[data-part="outline"]');
    expect(outlines).toHaveLength(4);
    for (const outline of outlines) {
      expect(outline).toHaveAttribute('vector-effect', 'non-scaling-stroke');
    }

    const internalLines = container.querySelectorAll('[data-part="internal-line"]');
    expect(internalLines).toHaveLength(1);
    expect(internalLines[0]).toHaveAttribute('vector-effect', 'non-scaling-stroke');

    const grainlines = container.querySelectorAll('[data-part="grainline"]');
    expect(grainlines).toHaveLength(3);

    const hRuler = screen.getByTestId('horizontal-ruler');
    const vRuler = screen.getByTestId('vertical-ruler');
    expect(hRuler).toHaveTextContent('0');
    expect(hRuler).toHaveTextContent('5');
    expect(vRuler).toHaveTextContent('0');
    expect(vRuler).toHaveTextContent('5');
  });

  it('registers non-passive wheel listener, zooms on mouse wheel/pinch/Cmd+scroll, and pans on trackpad scroll and spacebar drag', () => {
    const props = makeProps();
    const { container } = render(<PatternCanvas {...props} />);
    const svg = screen.getByRole('img', { name: '패턴 도면' });
    const stage = container.querySelector('[data-part="viewport-stage"]');
    expect(stage).toHaveAttribute('transform', 'translate(82.8, 36) scale(1.08)');

    // Non-passive listener allows preventDefault on native wheel event
    const wheelEvent = dispatchWheel(svg, {
      deltaY: -120,
      wheelDeltaY: 120,
      clientX: 200,
      clientY: 150,
    });
    expect(wheelEvent.defaultPrevented).toBe(true);
    const afterMouseWheel = stage?.getAttribute('transform') ?? '';
    expect(afterMouseWheel).not.toBe('translate(82.8, 36) scale(1.08)');

    // Trackpad vertical scroll (wheelDeltaY not a multiple of 120) pans instead of zooming
    const scaleBeforeTrackpad = afterMouseWheel.match(/scale\(([^)]+)\)/)?.[1];
    dispatchWheel(svg, { deltaX: 0, deltaY: 20, wheelDeltaY: -60, clientX: 200, clientY: 150 });
    const afterTrackpadPan = stage?.getAttribute('transform') ?? '';
    expect(afterTrackpadPan.match(/scale\(([^)]+)\)/)?.[1]).toBe(scaleBeforeTrackpad);
    expect(afterTrackpadPan).not.toBe(afterMouseWheel);

    // Spacebar + drag pan released outside SVG (on window) still finishes cleanly
    fireEvent.keyDown(window, { code: 'Space', key: ' ' });
    fireEvent.mouseDown(svg, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(window, { clientX: 160, clientY: 140 });
    fireEvent.mouseUp(window, { clientX: 160, clientY: 140 });
    fireEvent.keyUp(window, { code: 'Space', key: ' ' });
    const afterSpacePan = stage?.getAttribute('transform') ?? '';
    expect(afterSpacePan).not.toBe(afterTrackpadPan);
    expect(afterSpacePan).not.toContain('NaN');
  });

  it('preserves viewport when an applied preview remains in view, and refits when it is outside view', () => {
    const before = createSampleSession();
    const preview = createNeckRaisePreview(before);
    const props = makeProps({ session: before, preview });
    const { container, rerender } = render(<PatternCanvas {...props} />);

    const stage = container.querySelector('[data-part="viewport-stage"]');
    const beforeApplyTransform = stage?.getAttribute('transform');

    // Pattern is already visible in viewport -> applying keeps zoom & position unchanged
    rerender(<PatternCanvas {...props} session={preview.after} preview={null} />);
    expect(stage?.getAttribute('transform')).toBe(beforeApplyTransform);

    // Pan far away so pattern is completely off-screen, enter preview, then apply -> refits
    const svg = screen.getByRole('img', { name: '패턴 도면' });
    dispatchWheel(svg, { deltaX: 4000, deltaY: 4000, wheelDeltaY: -60, clientX: 200, clientY: 150 });
    const pannedTransform = stage?.getAttribute('transform');
    expect(pannedTransform).not.toBe(beforeApplyTransform);

    rerender(<PatternCanvas {...props} session={before} preview={preview} />);
    rerender(<PatternCanvas {...props} session={preview.after} preview={null} />);
    expect(stage?.getAttribute('transform')).not.toBe(pannedTransform);
  });
});

describe('PatternCanvas (Task 2: drag selection, outside release, and Esc guards)', () => {
  it('drags a selection rectangle with the select tool and reports engine.selectEdges results', () => {
    const matched = [{ pieceId: 'front', edgeId: 'e-front-neck' }];
    const selectEdges = jest.fn(
      (_session: PatternCanvasProps['session'], _area: Rect) =>
        matched,
    );
    const onSelect = jest.fn();

    for (const tool of ['select'] as const) {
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
      fireEvent.mouseMove(window, { clientX: 82.8 + 108, clientY: 36 + 108 });
      fireEvent.mouseUp(window, { clientX: 82.8 + 108, clientY: 36 + 108 });

      expect(selectEdges).toHaveBeenCalledTimes(1);
      const areaArg = selectEdges.mock.calls[0]?.[1];
      expect(areaArg?.x).toBeCloseTo(0, 4);
      expect(areaArg?.y).toBeCloseTo(0, 4);
      expect(areaArg?.width).toBeCloseTo(100, 4);
      expect(areaArg?.height).toBeCloseTo(100, 4);
      expect(onSelect).toHaveBeenCalledWith({ areas: [{ area: areaArg, edges: matched }] });
      unmount();
    }
  });

  it('ends drag cleanly when mouseup occurs outside the canvas and clamps marquee to canvas bounds', () => {
    const matched = [{ pieceId: 'front', edgeId: 'e-front-neck' }];
    const selectEdges = jest.fn(
      (_session: PatternCanvasProps['session'], _area: Rect) =>
        matched,
    );
    const onSelect = jest.fn();
    const props = makeProps({
      tool: 'select',
      engine: { selectEdges, snap: jest.fn((_s, p) => p) },
      onSelect,
    });
    const { container } = render(<PatternCanvas {...props} />);
    const svg = screen.getByRole('img', { name: '패턴 도면' });

    // Start inside canvas at (82.8, 36), drag far outside right/bottom to (2000, 1500), release on window
    fireEvent.mouseDown(svg, { button: 0, clientX: 82.8, clientY: 36 });
    fireEvent.mouseMove(window, { clientX: 2000, clientY: 1500 });
    expect(container.querySelector('[data-part="drag-marquee"]')).toBeInTheDocument();

    fireEvent.mouseUp(window, { clientX: 2000, clientY: 1500 });
    expect(container.querySelector('[data-part="drag-marquee"]')).not.toBeInTheDocument();
    expect(selectEdges).toHaveBeenCalledTimes(1);

    // Clamped to default canvas 958x750: max sheet x = (958 - 82.8) / 1.08, max sheet y = (750 - 36) / 1.08
    const areaArg = selectEdges.mock.calls[0]?.[1];
    expect(areaArg?.width).toBeCloseTo((958 - 82.8) / 1.08, 3);
    expect(areaArg?.height).toBeCloseTo((750 - 36) / 1.08, 3);
  });

  it('highlights selected edges without leaving the drag rectangle on screen', () => {
    const props = makeProps({
      selection: { areas: [{ area: { x: -5, y: 20, width: 90, height: 70 }, edges: [{ pieceId: 'front', edgeId: 'e-front-neck' }] }] },
    });
    const { container } = render(<PatternCanvas {...props} />);

    const selected = container.querySelector('[data-part="edge"][data-selected="true"]');
    expect(selected).toBeInTheDocument();
    expect(selected).toHaveAttribute('data-edge-id', 'e-front-neck');
    expect(selected).toHaveAttribute('vector-effect', 'non-scaling-stroke');

    expect(container.querySelector('[data-part="selection-area"]')).not.toBeInTheDocument();
  });

  it('clears selection on normal Escape and empty-space click, but ignores Escape in input/textarea, IME composition, open menu/dialog, or defaultPrevented events', () => {
    const onSelect = jest.fn();
    const props = makeProps({
      tool: 'select',
      selection: { areas: [{ area: { x: 0, y: 0, width: 50, height: 50 }, edges: [{ pieceId: 'front', edgeId: 'e-front-neck' }] }] },
      onSelect,
    });
    const { rerender } = render(
      <div>
        <PatternCanvas {...props} />
        <textarea aria-label="질문 입력" />
        <input aria-label="키 입력" />
      </div>,
    );

    // 1. Escape inside textarea or input -> ignored
    fireEvent.keyDown(screen.getByLabelText('질문 입력'), { key: 'Escape' });
    fireEvent.keyDown(screen.getByLabelText('키 입력'), { key: 'Escape' });
    expect(onSelect).not.toHaveBeenCalled();

    // 2. Escape during IME composition (Korean) -> ignored
    const imeEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, isComposing: true });
    window.dispatchEvent(imeEvent);
    expect(onSelect).not.toHaveBeenCalled();

    // 3. Already defaultPrevented Escape -> ignored
    const prevented = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    prevented.preventDefault();
    window.dispatchEvent(prevented);
    expect(onSelect).not.toHaveBeenCalled();

    // 4. Escape inside open menu -> ignored
    rerender(
      <div>
        <PatternCanvas {...props} />
        <div role="menu">
          <button type="button" role="menuitem">파일 업로드</button>
        </div>
      </div>,
    );
    fireEvent.keyDown(screen.getByRole('menuitem'), { key: 'Escape' });
    expect(onSelect).not.toHaveBeenCalled();

    // 5. Escape inside open dialog -> ignored
    rerender(
      <div>
        <PatternCanvas {...props} />
        <div role="dialog">
          <button type="button">닫기</button>
        </div>
      </div>,
    );
    fireEvent.keyDown(screen.getByRole('button', { name: '닫기' }), { key: 'Escape' });
    expect(onSelect).not.toHaveBeenCalled();

    // 6. Normal Escape with no menu/dialog -> clears selection
    rerender(<PatternCanvas {...props} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onSelect).toHaveBeenCalledWith({ areas: [] });

    // 7. Empty-space click -> clears selection
    onSelect.mockClear();
    const svg = screen.getByRole('img', { name: '패턴 도면' });
    fireEvent.mouseDown(svg, { button: 0, clientX: 500, clientY: 500 });
    fireEvent.mouseUp(window, { clientX: 501, clientY: 501 });
    expect(onSelect).toHaveBeenCalledWith({ areas: [] });
  });

  it('appends a new area on Shift+drag based on mousedown shiftKey, and replaces without Shift', () => {
    const existingArea = {
      area: { x: 0, y: 0, width: 40, height: 40 },
      edges: [{ pieceId: 'front', edgeId: 'e-front-neck' }],
    };
    const nextEdges = [{ pieceId: 'front', edgeId: 'e-front-shoulder' }];
    const selectEdges = jest.fn(
      (_session: PatternCanvasProps['session'], _area: Rect) => nextEdges,
    );
    const onSelect = jest.fn();

    const { rerender } = render(
      <PatternCanvas
        {...makeProps({
          selection: { areas: [existingArea] },
          engine: { selectEdges, snap: jest.fn((_s, p) => p) },
          onSelect,
        })}
      />,
    );
    const svg = screen.getByRole('img', { name: '패턴 도면' });

    // Shift pressed on mousedown, released before mouseup -> still appends
    fireEvent.mouseDown(svg, { button: 0, shiftKey: true, clientX: 82.8, clientY: 36 });
    fireEvent.mouseMove(window, { shiftKey: false, clientX: 82.8 + 108, clientY: 36 + 108 });
    fireEvent.mouseUp(window, { shiftKey: false, clientX: 82.8 + 108, clientY: 36 + 108 });

    expect(onSelect).toHaveBeenCalledTimes(1);
    const addedArea = selectEdges.mock.calls[0]?.[1];
    expect(onSelect).toHaveBeenCalledWith({
      areas: [existingArea, { area: addedArea, edges: nextEdges }],
    });

    // Shift NOT pressed on mousedown, pressed on mouseup -> replaces
    onSelect.mockClear();
    selectEdges.mockClear();
    rerender(
      <PatternCanvas
        {...makeProps({
          selection: { areas: [existingArea] },
          engine: { selectEdges, snap: jest.fn((_s, p) => p) },
          onSelect,
        })}
      />,
    );
    fireEvent.mouseDown(svg, { button: 0, shiftKey: false, clientX: 82.8, clientY: 36 });
    fireEvent.mouseMove(window, { shiftKey: true, clientX: 82.8 + 108, clientY: 36 + 108 });
    fireEvent.mouseUp(window, { shiftKey: true, clientX: 82.8 + 108, clientY: 36 + 108 });

    const replacedArea = selectEdges.mock.calls[0]?.[1];
    expect(onSelect).toHaveBeenCalledWith({
      areas: [{ area: replacedArea, edges: nextEdges }],
    });
  });

  it('keeps existing selection without calling onSelect on Shift+click, empty Shift+drag, or already-selected Shift+drag', () => {
    const neck = { pieceId: 'front', edgeId: 'e-front-neck' };
    const collar = { pieceId: 'collar', edgeId: 'e-collar-attach' };
    const existingSelection = {
      areas: [
        { area: { x: 0, y: 0, width: 40, height: 40 }, edges: [neck] },
        { area: { x: 600, y: 50, width: 120, height: 400 }, edges: [collar] },
      ],
    };
    const selectEdges = jest.fn(() => [] as typeof existingSelection.areas[number]['edges']);
    const onSelect = jest.fn();

    render(
      <PatternCanvas
        {...makeProps({
          selection: existingSelection,
          engine: { selectEdges, snap: jest.fn((_s, p) => p) },
          onSelect,
        })}
      />,
    );
    const svg = screen.getByRole('img', { name: '패턴 도면' });

    // 1. Shift + click -> keeps selection, does not call onSelect
    fireEvent.mouseDown(svg, { button: 0, shiftKey: true, clientX: 200, clientY: 200 });
    fireEvent.mouseUp(window, { shiftKey: true, clientX: 201, clientY: 201 });
    expect(onSelect).not.toHaveBeenCalled();

    // 2. Shift + drag with no edges found -> keeps selection, does not call onSelect
    selectEdges.mockReturnValueOnce([]);
    fireEvent.mouseDown(svg, { button: 0, shiftKey: true, clientX: 82.8, clientY: 36 });
    fireEvent.mouseMove(window, { shiftKey: true, clientX: 180, clientY: 140 });
    fireEvent.mouseUp(window, { shiftKey: true, clientX: 180, clientY: 140 });
    expect(onSelect).not.toHaveBeenCalled();

    // 3. Shift + drag where all found edges are already selected across existing areas -> does not call onSelect
    selectEdges.mockReturnValueOnce([neck, collar]);
    fireEvent.mouseDown(svg, { button: 0, shiftKey: true, clientX: 82.8, clientY: 36 });
    fireEvent.mouseMove(window, { shiftKey: true, clientX: 220, clientY: 180 });
    fireEvent.mouseUp(window, { shiftKey: true, clientX: 220, clientY: 180 });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('highlights selected edges across all selected areas and prevents text selection on Shift+drag', () => {
    const selection = {
      areas: [
        { area: { x: 0, y: 0, width: 100, height: 100 }, edges: [{ pieceId: 'front', edgeId: 'e-front-neck' }] },
        { area: { x: 640, y: 40, width: 90, height: 480 }, edges: [{ pieceId: 'collar', edgeId: 'e-collar-attach' }] },
      ],
    };
    const { container } = render(<PatternCanvas {...makeProps({ selection })} />);

    const selected = [...container.querySelectorAll('[data-part="edge"][data-selected="true"]')];
    expect(selected.map((el) => el.getAttribute('data-edge-id'))).toEqual([
      'e-front-neck',
      'e-collar-attach',
    ]);

    const svg = screen.getByRole('img', { name: '패턴 도면' });
    const shiftDown = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      shiftKey: true,
      clientX: 100,
      clientY: 100,
    });
    act(() => {
      svg.dispatchEvent(shiftDown);
    });
    expect(shiftDown.defaultPrevented).toBe(true);
    fireEvent.mouseUp(window, { shiftKey: true, clientX: 100, clientY: 100 });
  });
});

describe('PatternCanvas (Task 3: length, tape and F1~F4 snap)', () => {
  it('switches snap mode on F1~F4 keydown, and ignores F1~F4 when a dialog is open', () => {
    const onSnapModeChange = jest.fn();
    const { rerender } = render(
      <div>
        <PatternCanvas {...makeProps({ onSnapModeChange })} />
        <div role="dialog">대화 창</div>
      </div>,
    );

    fireEvent.keyDown(window, { key: 'F1' });
    fireEvent.keyDown(window, { key: 'F2' });
    expect(onSnapModeChange).not.toHaveBeenCalled();

    rerender(<PatternCanvas {...makeProps({ onSnapModeChange })} />);
    fireEvent.keyDown(window, { key: 'F1' });
    fireEvent.keyDown(window, { key: 'F2' });
    fireEvent.keyDown(window, { key: 'F3' });
    fireEvent.keyDown(window, { key: 'F4' });

    expect(onSnapModeChange.mock.calls).toEqual([
      ['endpoint'],
      ['free'],
      ['intersection'],
      ['midpoint'],
    ]);
  });

  it('measures clicked edge length in cm with one decimal using formatCm', () => {
    const props = makeProps({ tool: 'length', snapMode: 'endpoint' });
    render(<PatternCanvas {...props} />);
    const svg = screen.getByRole('img', { name: '패턴 도면' });

    // Collar attach edge is at sheet x=651.7+60=711.7, y in [58.3, 498.3]
    // screen x = 82.8 + 711.7 * 1.08 = 851.436, y = 36 + 200 * 1.08 = 252
    fireEvent.mouseDown(svg, { button: 0, clientX: 851.436, clientY: 252 });
    fireEvent.mouseUp(window, { clientX: 851.436, clientY: 252 });

    expect(screen.getByTestId('measure-readout')).toHaveTextContent('44.0 cm');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('measure-readout')).not.toBeInTheDocument();
  });

  it('measures distance between two snapped points with the tape tool', () => {
    const snapPoints = [
      { x: 0, y: 0 },
      { x: 30, y: 40 },
    ];
    let idx = 0;
    const snap = jest.fn(() => snapPoints[Math.min(idx, snapPoints.length - 1)]!);
    const props = makeProps({
      tool: 'tape',
      snapMode: 'intersection',
      engine: { selectEdges: jest.fn(() => []), snap },
    });
    render(<PatternCanvas {...props} />);
    const svg = screen.getByRole('img', { name: '패턴 도면' });

    fireEvent.mouseDown(svg, { button: 0, clientX: 82.8, clientY: 36 });
    fireEvent.mouseUp(window, { clientX: 82.8, clientY: 36 });
    expect(snap).toHaveBeenCalledWith(
      props.session,
      expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }),
      'intersection',
      expect.any(Number),
    );

    idx = 1;
    fireEvent.mouseMove(svg, { clientX: 82.8 + 32.4, clientY: 36 + 43.2 });
    fireEvent.mouseDown(svg, { button: 0, clientX: 82.8 + 32.4, clientY: 36 + 43.2 });
    fireEvent.mouseUp(window, { clientX: 82.8 + 32.4, clientY: 36 + 43.2 });

    expect(screen.getByTestId('measure-readout')).toHaveTextContent('5.0 cm');
  });
});

describe('PatternCanvas (Task 4: Cursor-style diff preview overlay)', () => {
  it('keeps the current pattern unchanged in the base layer and overlays only changed parts in orange', () => {
    const before = createSampleSession();
    const preview = createNeckRaisePreview(before);
    const baseProps = makeProps({ session: before, preview: null });
    const { container, rerender } = render(<PatternCanvas {...baseProps} />);

    const frontOutlineBefore = container
      .querySelector('[data-piece-id="front"] [data-part="outline"]')
      ?.getAttribute('d');
    const collarOutlineBefore = container
      .querySelector('[data-piece-id="collar"] [data-part="outline"]')
      ?.getAttribute('d');
    expect(container.querySelector('[data-part="preview-overlay"]')).not.toBeInTheDocument();

    // Enter preview: base pattern outlines stay identical to session, changed original segments are faint dashed, orange overlay shows new parts
    rerender(<PatternCanvas {...baseProps} preview={preview} />);
    expect(
      container.querySelector('[data-piece-id="front"] [data-part="outline"]')?.getAttribute('d'),
    ).toBe(frontOutlineBefore);
    expect(
      container.querySelector('[data-piece-id="collar"] [data-part="outline"]')?.getAttribute('d'),
    ).toBe(collarOutlineBefore);
    const beforeEdges = [...container.querySelectorAll('[data-part="preview-before-edge"]')];
    expect(beforeEdges.length).toBeGreaterThan(0);
    expect(beforeEdges.some((e) => e.getAttribute('data-piece-id') === 'front')).toBe(true);
    expect(beforeEdges.some((e) => e.getAttribute('data-piece-id') === 'collar')).toBe(true);
    expect(beforeEdges.some((e) => e.getAttribute('data-piece-id') === 'back')).toBe(false);

    const afterEdges = [...container.querySelectorAll('[data-part="preview-after-edge"]')];
    expect(afterEdges.length).toBeGreaterThan(0);
    expect(afterEdges.some((e) => e.getAttribute('data-piece-id') === 'front')).toBe(true);
    expect(afterEdges.some((e) => e.getAttribute('data-piece-id') === 'collar')).toBe(true);
    expect(afterEdges.some((e) => e.getAttribute('data-piece-id') === 'back')).toBe(false);
    expect(afterEdges[0]).toHaveAttribute('vector-effect', 'non-scaling-stroke');
    // Includes front CF extension (0, 80) -> (0, 75) and raised neck (40, 69)
    const frontOverlayD = afterEdges
      .filter((e) => e.getAttribute('data-piece-id') === 'front')
      .map((e) => e.getAttribute('d') ?? '')
      .join(' ');
    expect(frontOverlayD).toContain('0 80');
    expect(frontOverlayD).toContain('0 75');
    expect(frontOverlayD).toContain('40 69');
    expect(container.querySelectorAll('[data-part="preview-diff-fill"]')).toHaveLength(2);

    // Switching to another solution changes only the orange overlay while base outlines stay identical
    const collarPreview = createCollarMatchPreview(before);
    rerender(<PatternCanvas {...baseProps} preview={collarPreview} />);
    expect(
      container.querySelector('[data-piece-id="front"] [data-part="outline"]')?.getAttribute('d'),
    ).toBe(frontOutlineBefore);
    const switchedEdges = [...container.querySelectorAll('[data-part="preview-after-edge"]')];
    expect(switchedEdges.every((e) => e.getAttribute('data-piece-id') === 'collar')).toBe(true);

    // Going back (preview -> null, same session) removes orange and keeps base pattern unchanged
    rerender(<PatternCanvas {...baseProps} preview={null} />);
    expect(container.querySelector('[data-part="preview-overlay"]')).not.toBeInTheDocument();
    expect(
      container.querySelector('[data-piece-id="front"] [data-part="outline"]')?.getAttribute('d'),
    ).toBe(frontOutlineBefore);

    // Applying replaces base pattern with preview.after and removes orange overlay
    rerender(<PatternCanvas {...baseProps} preview={preview} />);
    rerender(<PatternCanvas {...baseProps} session={preview.after} preview={null} />);
    expect(container.querySelector('[data-part="preview-overlay"]')).not.toBeInTheDocument();
    expect(
      container.querySelector('[data-piece-id="front"] [data-part="outline"]')?.getAttribute('d'),
    ).not.toBe(frontOutlineBefore);
  });

  it('measures both existing lines and newly overlaid preview lines accurately during preview', () => {
    const before = createSampleSession();
    // Create a preview where collar top shifts noticeably up to y=-11 (sheet y = 58.3 - 11 = 47.3)
    const preview = createCollarMatchPreview(before);
    const props = makeProps({
      session: before,
      preview,
      engine: patternEngine,
      tool: 'length',
      snapMode: 'endpoint',
    });
    render(<PatternCanvas {...props} />);
    const svg = screen.getByRole('img', { name: '패턴 도면' });

    // Click the newly extended orange collar attach edge near y=-5 (sheet x=711.7, y=53.3) -> measures new 46.2 cm
    fireEvent.mouseDown(svg, {
      button: 0,
      clientX: 82.8 + 711.7 * 1.08,
      clientY: 36 + 53.3 * 1.08,
    });
    fireEvent.mouseUp(window, {
      clientX: 82.8 + 711.7 * 1.08,
      clientY: 36 + 53.3 * 1.08,
    });
    expect(screen.getByTestId('measure-readout')).toHaveTextContent('46.2 cm');

    // Click the existing white collar top edge at sheet y=58.3 (x=681.7) -> measures 6.0 cm
    fireEvent.mouseDown(svg, {
      button: 0,
      clientX: 82.8 + 681.7 * 1.08,
      clientY: 36 + 58.3 * 1.08,
    });
    fireEvent.mouseUp(window, {
      clientX: 82.8 + 681.7 * 1.08,
      clientY: 36 + 58.3 * 1.08,
    });
    expect(screen.getByTestId('measure-readout')).toHaveTextContent('6.0 cm');
  });

  it('snaps tape measurements to both base and orange preview endpoints to measure the change amount', () => {
    const before = createSampleSession();
    const preview = createCollarMatchPreview(before);
    const props = makeProps({
      session: before,
      preview,
      engine: patternEngine,
      tool: 'tape',
      snapMode: 'endpoint',
    });
    render(<PatternCanvas {...props} />);
    const svg = screen.getByRole('img', { name: '패턴 도면' });

    // Click 3mm offset from old white collar top-right corner (sheet 711.7, 58.3) -> must snap to (711.7, 58.3)
    fireEvent.mouseDown(svg, {
      button: 0,
      clientX: 82.8 + (711.7 + 3) * 1.08,
      clientY: 36 + (58.3 + 2) * 1.08,
    });
    fireEvent.mouseUp(window, {
      clientX: 82.8 + (711.7 + 3) * 1.08,
      clientY: 36 + (58.3 + 2) * 1.08,
    });

    // Click 3mm offset from new orange collar top-right corner (sheet 711.7, 47.3) -> snaps to (711.7, 47.3) -> exactly 1.1 cm
    fireEvent.mouseDown(svg, {
      button: 0,
      clientX: 82.8 + (711.7 - 2) * 1.08,
      clientY: 36 + (47.3 - 3) * 1.08,
    });
    fireEvent.mouseUp(window, {
      clientX: 82.8 + (711.7 - 2) * 1.08,
      clientY: 36 + (47.3 - 3) * 1.08,
    });

    expect(screen.getByTestId('measure-readout')).toHaveTextContent('1.1 cm');
  });
});

describe('PatternCanvas (cross-review fixes 1-6)', () => {
  it('#1 clears length, tape, and snap overlays when displayed pattern changes (preview switch, apply, undo)', () => {
    const before = createSampleSession();
    const preview = createNeckRaisePreview(before);
    const props = makeProps({ session: before, tool: 'length', preview: null });
    const { rerender } = render(<PatternCanvas {...props} />);
    const svg = screen.getByRole('img', { name: '패턴 도면' });

    // Click collar attach edge -> 44.0 cm
    fireEvent.mouseDown(svg, { button: 0, clientX: 851.436, clientY: 252 });
    fireEvent.mouseUp(window, { clientX: 851.436, clientY: 252 });
    expect(screen.getByTestId('measure-readout')).toHaveTextContent('44.0 cm');

    // Switching to preview clears the measurement
    rerender(<PatternCanvas {...props} preview={preview} />);
    expect(screen.queryByTestId('measure-readout')).not.toBeInTheDocument();

    // Measure tape on preview, then apply (session changes & preview -> null) -> clears tape
    rerender(<PatternCanvas {...props} tool="tape" preview={preview} />);
    fireEvent.mouseDown(svg, { button: 0, clientX: 82.8, clientY: 36 });
    fireEvent.mouseUp(window, { clientX: 82.8, clientY: 36 });
    fireEvent.mouseDown(svg, { button: 0, clientX: 82.8 + 32.4, clientY: 36 + 43.2 });
    fireEvent.mouseUp(window, { clientX: 82.8 + 32.4, clientY: 36 + 43.2 });
    expect(screen.getByTestId('measure-readout')).toBeInTheDocument();

    rerender(<PatternCanvas {...props} tool="tape" session={preview.after} preview={null} />);
    expect(screen.queryByTestId('measure-readout')).not.toBeInTheDocument();
  });

  it('#2 picks the edge nearest the actual clicked point rather than the snapped corner in length tool', () => {
    // Engine snaps near the armhole/side corner (270, 280 in sheet coords) to the exact corner (270, 280)
    // Front piece has placement e=0, f=40:
    // - e-front-armhole ends at sheet (270, 280) (length ~196mm)
    // - e-front-side goes from sheet (270, 280) to (270, 760) (length 480mm = 48.0 cm)
    // Click 5mm below the corner on the side seam: sheet (270, 285) -> screen (82.8 + 270*1.08, 36 + 285*1.08) = (374.4, 343.8)
    const snap = jest.fn(() => ({ x: 270, y: 280 }));
    const props = makeProps({
      tool: 'length',
      snapMode: 'endpoint',
      engine: { selectEdges: jest.fn(() => []), snap },
    });
    render(<PatternCanvas {...props} />);
    const svg = screen.getByRole('img', { name: '패턴 도면' });

    fireEvent.mouseDown(svg, { button: 0, clientX: 374.4, clientY: 343.8 });
    fireEvent.mouseUp(window, { clientX: 374.4, clientY: 343.8 });

    // Must measure e-front-side (48.0 cm), NOT e-front-armhole (~19.6 cm)
    expect(screen.getByTestId('measure-readout')).toHaveTextContent('48.0 cm');
  });

  it('#3 prevents Space keydown/keyup default while panning over canvas, but keeps Space working on focused button outside canvas and inside input/dialog/menu', () => {
    render(
      <div>
        <PatternCanvas {...makeProps()} />
        <button type="button">다음 해결안</button>
        <input aria-label="입력란" />
      </div>,
    );
    const svg = screen.getByRole('img', { name: '패턴 도면' });
    const btn = screen.getByRole('button', { name: '다음 해결안' });
    btn.focus();

    // Pointer NOT over canvas while button is focused -> Space keydown/keyup NOT prevented
    const downOff = new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true });
    const upOff = new KeyboardEvent('keyup', { code: 'Space', key: ' ', bubbles: true, cancelable: true });
    act(() => {
      btn.dispatchEvent(downOff);
      btn.dispatchEvent(upOff);
    });
    expect(downOff.defaultPrevented).toBe(false);
    expect(upOff.defaultPrevented).toBe(false);

    // Pointer IS over canvas while button is focused -> Space keydown AND keyup ARE prevented
    fireEvent.mouseEnter(svg);
    const downOn = new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true });
    const upOn = new KeyboardEvent('keyup', { code: 'Space', key: ' ', bubbles: true, cancelable: true });
    act(() => {
      btn.dispatchEvent(downOn);
      btn.dispatchEvent(upOn);
    });
    expect(downOn.defaultPrevented).toBe(true);
    expect(upOn.defaultPrevented).toBe(true);

    // Focus in input even while pointer is over canvas -> Space NOT prevented
    const input = screen.getByLabelText('입력란');
    input.focus();
    const downInput = new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true });
    act(() => {
      input.dispatchEvent(downInput);
    });
    expect(downInput.defaultPrevented).toBe(false);
  });

  it('#5 clears Space pan state when window loses focus', () => {
    const selectEdges = jest.fn(() => []);
    const props = makeProps({
      tool: 'select',
      engine: { selectEdges, snap: jest.fn((_s, p) => p) },
    });
    const { container } = render(<PatternCanvas {...props} />);
    const svg = screen.getByRole('img', { name: '패턴 도면' });

    fireEvent.keyDown(window, { code: 'Space', key: ' ' });
    expect(svg.getAttribute('class')).toContain('spaceReady');

    fireEvent.blur(window);
    expect(svg.getAttribute('class')).not.toContain('spaceReady');

    // Dragging after returning should perform box selection, not pan
    fireEvent.mouseDown(svg, { button: 0, clientX: 82.8, clientY: 36 });
    fireEvent.mouseMove(window, { clientX: 180, clientY: 140 });
    expect(container.querySelector('[data-part="drag-marquee"]')).toBeInTheDocument();
    fireEvent.mouseUp(window, { clientX: 180, clientY: 140 });
    expect(selectEdges).toHaveBeenCalledTimes(1);
  });

  it('#6 fits all pieces when fitRequest increases, without fitting before container size is measured', () => {
    const props = makeProps({ fitRequest: 3 });
    const { container, rerender } = render(<PatternCanvas {...props} />);
    const stage = container.querySelector('[data-part="viewport-stage"]');

    // Initial render has unknown (0x0) container size in jsdom, so it keeps DEFAULT_VIEWPORT
    expect(stage).toHaveAttribute('transform', 'translate(82.8, 36) scale(1.08)');

    // Increasing fitRequest (e.g. Cmd+0) fits ALL pieces (including distant sleeve) into 958x750
    rerender(<PatternCanvas {...props} fitRequest={4} />);
    const fittedTransform = stage?.getAttribute('transform') ?? '';
    expect(fittedTransform).not.toBe('translate(82.8, 36) scale(1.08)');
    const scale = Number(fittedTransform.match(/scale\(([^)]+)\)/)?.[1]);
    expect(scale).toBeCloseTo(878 / 1250, 3);
  });
});

describe('PatternCanvas (Item 2: auto-fit on measured size and bottom-right zoom controls)', () => {
  it('waits until the viewport container reports a non-zero size, then fits all pieces automatically once', () => {
    let rect = { width: 0, height: 0 } as DOMRect;
    let observerCallback: ResizeObserverCallback | null = null;
    const origRO = globalThis.ResizeObserver;
    const rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => rect);
    globalThis.ResizeObserver = class {
      constructor(cb: ResizeObserverCallback) { observerCallback = cb; }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;

    try {
      const { container } = render(<PatternCanvas {...makeProps()} />);
      const stage = container.querySelector('[data-part="viewport-stage"]');
      // First render has 0x0 size -> must NOT fit yet
      expect(stage).toHaveAttribute('transform', 'translate(82.8, 36) scale(1.08)');

      // Container gets measured at 1000x700 -> fits all pieces (1250x760 -> scale = (1000-80)/1250 = 0.736)
      rect = { width: 1000, height: 700 } as DOMRect;
      act(() => {
        observerCallback?.([] as ResizeObserverEntry[], {} as ResizeObserver);
      });
      const scaleAfterMeasure = Number((stage?.getAttribute('transform') ?? '').match(/scale\(([^)]+)\)/)?.[1]);
      expect(scaleAfterMeasure).toBeCloseTo((1000 - 80) / 1250, 3);

      // Subsequent resize does NOT clobber the user's current zoom
      fireEvent.click(screen.getByRole('button', { name: '확대' }));
      const zoomedTransform = stage?.getAttribute('transform');
      rect = { width: 800, height: 700 } as DOMRect;
      act(() => {
        observerCallback?.([] as ResizeObserverEntry[], {} as ResizeObserver);
      });
      expect(stage?.getAttribute('transform')).toBe(zoomedTransform);
    } finally {
      rectSpy.mockRestore();
      globalThis.ResizeObserver = origRO;
    }
  });

  it('provides [-], zoom %, [+], and [전체 보기] controls centered on screen with min/max disabled states', () => {
    const props = makeProps();
    const { container } = render(<PatternCanvas {...props} />);
    const stage = container.querySelector('[data-part="viewport-stage"]');

    const zoomOut = screen.getByRole('button', { name: '축소' });
    const zoomIn = screen.getByRole('button', { name: '확대' });
    const fitAll = screen.getByRole('button', { name: '전체 보기' });
    const readout = screen.getByTestId('zoom-percent');

    expect(readout).toHaveTextContent('108%');
    expect(zoomOut).toBeEnabled();
    expect(zoomIn).toBeEnabled();

    // Zoom in around center (958/2, 750/2)
    fireEvent.click(zoomIn);
    expect(readout).toHaveTextContent('135%');
    const afterZoomIn = stage?.getAttribute('transform') ?? '';
    expect(Number(afterZoomIn.match(/scale\(([^)]+)\)/)?.[1])).toBeCloseTo(1.08 * 1.25, 4);

    // Zoom out returns to 108%
    fireEvent.click(zoomOut);
    expect(readout).toHaveTextContent('108%');

    // Fit all sets scale to 878/1250 (~70%)
    fireEvent.click(fitAll);
    expect(readout).toHaveTextContent('70%');

    // Repeated zoom out hits MIN_SCALE and disables [-]
    for (let i = 0; i < 20; i += 1) fireEvent.click(zoomOut);
    expect(zoomOut).toBeDisabled();
    expect(zoomIn).toBeEnabled();
    expect(readout).toHaveTextContent('15%');

    // Repeated zoom in hits MAX_SCALE and disables [+]
    for (let i = 0; i < 30; i += 1) fireEvent.click(zoomIn);
    expect(zoomIn).toBeDisabled();
    expect(zoomOut).toBeEnabled();
    expect(readout).toHaveTextContent('2000%');
  });

  it('hides zoom controls when there are no pattern pieces', () => {
    const empty = createSampleSession();
    empty.pattern.pieces = [];
    render(<PatternCanvas {...makeProps({ session: empty })} />);
    expect(screen.queryByRole('button', { name: '전체 보기' })).not.toBeInTheDocument();
  });

  it('fits patterns wider than 6m below 15%, disables [-] at effectiveMinScale, and handles [+] and wheel smoothly', () => {
    const huge = createSampleSession();
    const basePiece = huge.pattern.pieces[0]!;
    huge.pattern.pieces = [
      {
        ...basePiece,
        outline: [
          { x: 0, y: 0 },
          { x: 7000, y: 0 },
          { x: 7000, y: 800 },
          { x: 0, y: 800 },
        ],
      },
    ];
    huge.pattern.placements = [{ pieceId: basePiece.id, matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } }];

    render(<PatternCanvas {...makeProps({ session: huge })} />);
    const svg = screen.getByRole('img', { name: '패턴 도면' });
    const zoomOut = screen.getByRole('button', { name: '축소' });
    const zoomIn = screen.getByRole('button', { name: '확대' });
    const fitAll = screen.getByRole('button', { name: '전체 보기' });
    const readout = screen.getByTestId('zoom-percent');

    fireEvent.click(fitAll);
    // (958 - 80) / 7000 = 0.1254 -> 13% (< 15%)
    expect(readout).toHaveTextContent('13%');
    expect(zoomOut).toBeDisabled();
    expect(zoomIn).toBeEnabled();

    // Wheel zoom out while at effectiveMinScale stays at 13% (never jumps up to 15%)
    dispatchWheel(svg, { deltaY: 120, wheelDeltaY: -120, clientX: 400, clientY: 300 });
    expect(readout).toHaveTextContent('13%');
    expect(zoomOut).toBeDisabled();

    // [+] zooms in cleanly and re-enables [-]
    fireEvent.click(zoomIn);
    expect(readout).toHaveTextContent('16%');
    expect(zoomOut).toBeEnabled();

    // [-] returns cleanly to 13% and disables [-] again
    fireEvent.click(zoomOut);
    expect(readout).toHaveTextContent('13%');
    expect(zoomOut).toBeDisabled();
  });
});

describe('PatternCanvas (Item 1: on-drawing decision box, bottom review bar, and original toggle)', () => {
  it('shows the decision box near changed lines and the bottom review bar, and toggles original shape visibility', () => {
    const before = createSampleSession();
    const preview = createNeckRaisePreview(before);
    const onApply = jest.fn();
    const onCancel = jest.fn();
    const onIndexChange = jest.fn();
    const onSelect = jest.fn();
    const title = '앞목 중심을 5mm 올리고 카라 달림선을 함께 줄이기';

    const { container, rerender } = render(
      <PatternCanvas
        {...makeProps({
          session: before,
          preview,
          onSelect,
          review: {
            title,
            index: 0,
            count: 3,
            cutWarnings: [
              '소매산을 함께 확인해 주세요. 시접 여유도 점검하세요.',
              '노치 위치를 확인해 주세요.',
            ],
            onIndexChange,
            onApply,
            onCancel,
          },
        })}
      />,
    );

    // Decision box shows full title in title attribute, cut warning text + first sentence + '외 1개', and [취소] [적용]
    const decisionBox = screen.getByRole('region', { name: '해결안 결정' });
    expect(decisionBox).toHaveTextContent(title);
    expect(decisionBox.querySelector(`[title="${title}"]`)).toBeInTheDocument();
    expect(decisionBox).toHaveTextContent('확인 필요');
    expect(decisionBox).toHaveTextContent('소매산을 함께 확인해 주세요.');
    expect(decisionBox).not.toHaveTextContent('시접 여유도 점검하세요.');
    expect(decisionBox).toHaveTextContent('외 1개');
    const warningEl = decisionBox.querySelector('[data-part="cut-warning-summary"]');
    expect(warningEl).toHaveAttribute(
      'title',
      '소매산을 함께 확인해 주세요. 시접 여유도 점검하세요.\n노치 위치를 확인해 주세요.',
    );

    fireEvent.click(screen.getByRole('button', { name: '적용' }));
    expect(onApply).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    // Dragging or wheeling over decision box does not trigger canvas drag selection
    fireEvent.mouseDown(decisionBox, { button: 0, clientX: 200, clientY: 200 });
    fireEvent.mouseMove(window, { clientX: 300, clientY: 300 });
    fireEvent.mouseUp(window, { clientX: 300, clientY: 300 });
    expect(onSelect).not.toHaveBeenCalled();

    // Bottom review bar shows changed piece count, pager, and original toggle (no duplicate apply button)
    const reviewBar = screen.getByRole('region', { name: '해결안 탐색' });
    expect(reviewBar).toHaveTextContent('바뀌는 조각 2개');
    expect(reviewBar).toHaveTextContent('1 / 3');
    expect(reviewBar.querySelector('button[aria-label="이전 안"]')).toBeDisabled();
    fireEvent.click(reviewBar.querySelector('button[aria-label="다음 안"]')!);
    expect(onIndexChange).toHaveBeenCalledWith(1);

    const toggleOriginal = screen.getByRole('button', { name: '원래 모양 보기' });
    expect(toggleOriginal).toHaveAttribute('aria-pressed', 'false');
    expect(container.querySelector('[data-part="preview-overlay"]')).toBeInTheDocument();

    // Toggling original shape hides ONLY the orange/dashed preview overlay
    fireEvent.click(toggleOriginal);
    expect(toggleOriginal).toHaveAttribute('aria-pressed', 'true');
    expect(container.querySelector('[data-part="preview-overlay"]')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: '해결안 결정' })).toBeInTheDocument();

    // Switching to another preview automatically shows the new orange preview again
    const otherPreview = createCollarMatchPreview(before);
    rerender(
      <PatternCanvas
        {...makeProps({
          session: before,
          preview: otherPreview,
          onSelect,
          review: {
            title: '카라만 맞추기',
            index: 1,
            count: 3,
            cutWarnings: [],
            onIndexChange,
            onApply,
            onCancel,
          },
        })}
      />,
    );
    expect(screen.getByRole('button', { name: '원래 모양 보기' })).toHaveAttribute('aria-pressed', 'false');
    expect(container.querySelector('[data-part="preview-overlay"]')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '해결안 결정' })).not.toHaveTextContent('확인 필요');
    expect(screen.getByRole('region', { name: '해결안 탐색' })).toHaveTextContent('바뀌는 조각 1개');
  });

  it('auto-focuses [적용] with Enter hint, applies on Enter from button or body, respects guards, and restores focus on pointer nav only', () => {
    const before = createSampleSession();
    const preview = createNeckRaisePreview(before);
    const onApply = jest.fn();
    const onCancel = jest.fn();
    const onIndexChange = jest.fn();

    const makeReview = (overrides = {}) => ({
      title: '앞목 올리기',
      index: 0,
      count: 3,
      cutWarnings: [] as readonly string[],
      onIndexChange,
      onApply,
      onCancel,
      ...overrides,
    });

    // 1. Auto-focuses [적용] when solutions appear (also when empty composer textarea had focus)
    const { rerender, unmount } = render(
      <div>
        <textarea aria-label="질문" defaultValue="" />
        <PatternCanvas {...makeProps({ session: before, preview: null })} />
      </div>,
    );
    const emptyComposer = screen.getByRole('textbox', { name: '질문' });
    emptyComposer.focus();
    expect(emptyComposer).toHaveFocus();

    rerender(
      <div>
        <textarea aria-label="질문" defaultValue="" />
        <PatternCanvas {...makeProps({ session: before, preview, review: makeReview() })} />
      </div>,
    );
    const applyBtn = screen.getByRole('button', { name: '적용' });
    expect(applyBtn).toHaveAttribute('aria-keyshortcuts', 'Enter');
    expect(applyBtn).toHaveTextContent('적용↵');
    expect(applyBtn).toHaveFocus();

    // Mouse click on [다음 안] (detail: 1) returns focus to [적용]; keyboard click (detail: 0) keeps focus
    const nextBtn = screen.getByRole('button', { name: '다음 안' });
    nextBtn.focus();
    fireEvent.click(nextBtn, { detail: 1 });
    expect(applyBtn).toHaveFocus();

    nextBtn.focus();
    fireEvent.click(nextBtn, { detail: 0 });
    expect(nextBtn).toHaveFocus();

    // Mouse click on [원래 모양 보기] returns focus to [적용]
    const toggleBtn = screen.getByRole('button', { name: '원래 모양 보기' });
    toggleBtn.focus();
    fireEvent.click(toggleBtn, { detail: 1 });
    expect(applyBtn).toHaveFocus();

    // Enter when focus is on [취소] does NOT apply
    const cancelBtn = screen.getByRole('button', { name: '취소' });
    cancelBtn.focus();
    fireEvent.keyDown(cancelBtn, { key: 'Enter' });
    expect(onApply).not.toHaveBeenCalled();

    // Repeated Enter (event.repeat) is ignored
    cancelBtn.blur();
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyDown(window, { key: 'Enter', repeat: true });
    expect(onApply).not.toHaveBeenCalled();

    // Enter on document.body applies once (and second immediate Enter does not double-apply)
    fireEvent.keyDown(window, { key: 'Enter', repeat: false });
    fireEvent.keyDown(window, { key: 'Enter', repeat: false });
    expect(onApply).toHaveBeenCalledTimes(1);
    unmount();

    // 2. Non-empty composer, other inputs, open dialog, and IME composition block focus & Enter apply
    onApply.mockClear();
    const second = render(
      <div>
        <textarea aria-label="질문" defaultValue="작성 중인 질문" />
        <input aria-label="다른 입력" defaultValue="" />
        <PatternCanvas {...makeProps({ session: before, preview: null })} />
      </div>,
    );
    const filledComposer = screen.getByRole('textbox', { name: '질문' });
    filledComposer.focus();
    second.rerender(
      <div>
        <textarea aria-label="질문" defaultValue="작성 중인 질문" />
        <input aria-label="다른 입력" defaultValue="" />
        <PatternCanvas {...makeProps({ session: before, preview, review: makeReview() })} />
      </div>,
    );
    expect(filledComposer).toHaveFocus();
    fireEvent.keyDown(filledComposer, { key: 'Enter' });
    expect(onApply).not.toHaveBeenCalled();

    // Another input element also keeps focus
    const otherInput = screen.getByLabelText('다른 입력');
    otherInput.focus();
    second.rerender(
      <div>
        <textarea aria-label="질문" defaultValue="작성 중인 질문" />
        <input aria-label="다른 입력" defaultValue="" />
        <PatternCanvas {...makeProps({ session: before, preview, review: makeReview({ focusApplyRequest: 2 }) })} />
      </div>,
    );
    expect(otherInput).toHaveFocus();

    // Open dialog prevents Enter from applying even when body has focus
    otherInput.blur();
    second.rerender(
      <div>
        <div role="dialog" aria-modal="true">열린 대화 상자</div>
        <PatternCanvas {...makeProps({ session: before, preview, review: makeReview({ focusApplyRequest: 3 }) })} />
      </div>,
    );
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onApply).not.toHaveBeenCalled();
    second.unmount();

    // 3. Held Enter from before decision box mounts is ignored until keyup
    onApply.mockClear();
    fireEvent.keyDown(window, { key: 'Enter' });
    const third = render(
      <PatternCanvas {...makeProps({ session: before, preview, review: makeReview() })} />,
    );
    const thirdApply = screen.getByRole('button', { name: '적용' });
    thirdApply.blur();
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.keyUp(window, { key: 'Enter' });
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onApply).toHaveBeenCalledTimes(1);
    third.unmount();

    // 4. IME composition blocks focus theft
    onApply.mockClear();
    fireEvent.compositionStart(window);
    const fourth = render(
      <PatternCanvas {...makeProps({ session: before, preview, review: makeReview() })} />,
    );
    expect(screen.getByRole('button', { name: '적용' })).not.toHaveFocus();
    fireEvent.keyDown(window, { key: 'Enter', isComposing: true });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.compositionEnd(window);
    fourth.unmount();
  });
});

describe('PatternCanvas while a box that leaves the drawing usable is open', () => {
  const setUp = () => {
    const before = createSampleSession();
    const review = { title: '앞목 올리기', index: 0, count: 1, cutWarnings: [], onIndexChange: jest.fn(), onApply: jest.fn(), onCancel: jest.fn() };
    const box = <div role="dialog" aria-label="봉제선 확인"><button type="button">봉제선 닫기</button></div>;
    const { rerender } = render(<>{box}<PatternCanvas {...makeProps({ session: before, preview: null })} /></>);
    const show = () => rerender(<>{box}<PatternCanvas {...makeProps({ session: before, preview: createNeckRaisePreview(before), review })} /></>);
    return { review, show };
  };

  it('applies when [적용] is pressed', () => {
    const { review, show } = setUp();
    show();
    fireEvent.click(screen.getByRole('button', { name: '적용' }), { detail: 1 });
    expect(review.onApply).toHaveBeenCalledTimes(1);
  });

  it('does not take the focus out of that box', () => {
    const { show } = setUp();
    const close = screen.getByRole('button', { name: '봉제선 닫기' });
    close.focus();
    show();
    expect(close).toHaveFocus();
  });
});

describe('PatternCanvas with the cursor in an input that was not typed in yet', () => {
  const setUp = (isAwaiting: boolean) => {
    const props = makeProps({ selection: { areas: [{ area: null, edges: [{ pieceId: 'front', edgeId: 'e-front-neck' }] }] } });
    const { container } = render(<><PatternCanvas {...props} /><textarea aria-label="질문" data-awaiting-input={isAwaiting || undefined} /></>);
    const input = screen.getByLabelText('질문');
    input.focus();
    const svg = screen.getByRole('img', { name: '패턴 도면' });
    fireEvent.mouseEnter(svg);
    fireEvent.mouseOver(svg);
    return { props, input, container };
  };

  it.each([[true, 1], [false, 0]])('Escape clears the selection only while nothing was typed (%s)', (isAwaiting, calls) => {
    const { props, input } = setUp(isAwaiting);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(props.onSelect).toHaveBeenCalledTimes(calls);
  });

  it.each([true, false])('Space over the drawing moves it only while nothing was typed (%s)', (isAwaiting) => {
    const { input } = setUp(isAwaiting);
    const wasNotPrevented = fireEvent.keyDown(input, { code: 'Space', key: ' ' });
    expect(wasNotPrevented).toBe(!isAwaiting);
  });
});
