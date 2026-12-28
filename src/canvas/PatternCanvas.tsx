import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type WheelEvent } from 'react';
import type { Point, Rect, SnapMode } from '../shared/pattern';
import type { PatternCanvasProps } from '../shared/ui';
import { findNearestEdge } from './geometry';
import {
  EDGE_HIT_PX,
  isMeasureTool,
  resolveSnapPoint,
  snapModeForKey,
  type LengthMeasurement,
  type SnapResolution,
  type TapeMeasurement,
} from './measure-tools';
import { MeasureReadoutBadge, MeasureSvgLayer, SnapMarker } from './MeasureOverlay';
import { PatternLayer } from './PatternLayer';
import { PreviewOverlay } from './PreviewOverlay';
import { HorizontalRuler, VerticalRuler } from './Rulers';
import {
  EMPTY_SELECTION,
  buildSheetDragRect,
  isBoxDrag,
  isDragSelectionTool,
  selectedEdgeSet,
} from './selection';
import {
  DEFAULT_VIEWPORT,
  applyWheelToViewport,
  computeRulerTicks,
  fitPatternViewport,
  panViewport,
  screenToSheet,
  type Viewport,
} from './viewport';
import styles from './PatternCanvas.module.css';

const FALLBACK_WIDTH = 958;
const FALLBACK_HEIGHT = 750;

interface DragBox {
  readonly start: Point;
  readonly current: Point;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
}

function buildGridPaths(width: number, height: number, viewport: Viewport) {
  const xTicks = computeRulerTicks(width, viewport.offsetX, viewport.scale);
  const yTicks = computeRulerTicks(height, viewport.offsetY, viewport.scale);
  const minor: string[] = [];
  const major: string[] = [];

  for (const tick of xTicks) {
    (tick.major ? major : minor).push(`M ${tick.positionPx} 0 V ${height}`);
  }
  for (const tick of yTicks) {
    (tick.major ? major : minor).push(`M 0 ${tick.positionPx} H ${width}`);
  }
  return { minor: minor.join(' '), major: major.join(' ') };
}

function pointerInElement(el: Element, clientX: number, clientY: number): Point {
  const rect = el.getBoundingClientRect();
  return { x: clientX - rect.left, y: clientY - rect.top };
}

function useContainerSize(ref: React.RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState({ width: FALLBACK_WIDTH, height: FALLBACK_HEIGHT });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);

  return size;
}

function useCanvasKeys(
  onReleaseSpace: () => void,
  onEscape: () => void,
  onSnapModeChange: (mode: SnapMode) => void,
): boolean {
  const [pressed, setPressed] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const snap = snapModeForKey(e.key);
      if (snap) {
        e.preventDefault();
        onSnapModeChange(snap);
        return;
      }
      if (e.key === 'Escape') {
        onEscape();
        return;
      }
      if (e.code === 'Space' && !e.repeat && !isEditableTarget(e.target)) {
        setPressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setPressed(false);
        onReleaseSpace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [onReleaseSpace, onEscape, onSnapModeChange]);

  return pressed;
}

function SelectionRect({
  rect,
  className,
  part,
}: {
  rect: Rect;
  className: string | undefined;
  part: string;
}) {
  return (
    <rect
      data-part={part}
      x={rect.x}
      y={rect.y}
      width={rect.width}
      height={rect.height}
      className={className}
      vectorEffect="non-scaling-stroke"
    />
  );
}

export function PatternCanvas({
  session,
  engine,
  tool,
  snapMode,
  selection,
  preview,
  onSelect,
  onSnapModeChange,
}: PatternCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const size = useContainerSize(containerRef);
  const [viewport, setViewport] = useState<Viewport>(DEFAULT_VIEWPORT);
  const [panOrigin, setPanOrigin] = useState<Point | null>(null);
  const [dragBox, setDragBox] = useState<DragBox | null>(null);
  const [hoverSnap, setHoverSnap] = useState<SnapResolution | null>(null);
  const [lengthMeasure, setLengthMeasure] = useState<LengthMeasurement | null>(null);
  const [tapeMeasure, setTapeMeasure] = useState<TapeMeasurement | null>(null);

  const spacePressed = useCanvasKeys(
    () => setPanOrigin(null),
    () => {
      setDragBox(null);
      setLengthMeasure(null);
      setTapeMeasure(null);
      if (selection.edges.length > 0 || selection.area !== null) {
        onSelect(EMPTY_SELECTION);
      }
    },
    onSnapModeChange,
  );

  useEffect(() => {
    setLengthMeasure(null);
    setTapeMeasure(null);
    setHoverSnap(null);
  }, [tool]);

  const prevPreviewRef = useRef(preview);
  const prevSessionRef = useRef(session);

  useEffect(() => {
    const wasPreview = prevPreviewRef.current !== null;
    const sessionChanged = prevSessionRef.current !== session;
    prevPreviewRef.current = preview;
    prevSessionRef.current = session;
    if (wasPreview && preview === null && sessionChanged) {
      setViewport(fitPatternViewport(session.pattern, size.width, size.height));
    }
  }, [preview, session, size.width, size.height]);

  const activeSession = preview ? preview.after : session;

  const handleWheel = (e: WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const pointer = pointerInElement(e.currentTarget, e.clientX, e.clientY);
    setViewport((cur) =>
      applyWheelToViewport(
        cur,
        {
          deltaX: e.deltaX,
          deltaY: e.deltaY,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          shiftKey: e.shiftKey,
        },
        pointer,
      ),
    );
  };

  const handleMeasureClick = (screenPt: Point) => {
    const sheetPt = screenToSheet(screenPt, viewport);
    const resolved = resolveSnapPoint(activeSession, engine, sheetPt, snapMode, viewport.scale);
    setHoverSnap(resolved);

    if (tool === 'length') {
      const tolMm = EDGE_HIT_PX / viewport.scale;
      const hit =
        findNearestEdge(activeSession, resolved.point, tolMm) ??
        findNearestEdge(activeSession, sheetPt, tolMm);
      setLengthMeasure(
        hit
          ? {
              kind: 'length',
              sheetPoints: hit.sheetPoints,
              midpoint: hit.midpoint,
              lengthMm: hit.lengthMm,
            }
          : null,
      );
      return;
    }

    if (tool === 'tape') {
      setTapeMeasure((prev) =>
        !prev || prev.end !== null
          ? { kind: 'tape', start: resolved.point, end: null }
          : { kind: 'tape', start: prev.start, end: resolved.point },
      );
    }
  };

  const handleMouseDown = (e: ReactMouseEvent<SVGSVGElement>) => {
    if (spacePressed || e.button === 1) {
      e.preventDefault();
      setPanOrigin({ x: e.clientX, y: e.clientY });
      return;
    }
    if (e.button !== 0) return;
    const pt = pointerInElement(e.currentTarget, e.clientX, e.clientY);
    if (isMeasureTool(tool)) {
      handleMeasureClick(pt);
      return;
    }
    if (isDragSelectionTool(tool) && !preview) {
      setDragBox({ start: pt, current: pt });
    }
  };

  const handleMouseMove = (e: ReactMouseEvent<SVGSVGElement>) => {
    if (panOrigin) {
      const dx = e.clientX - panOrigin.x;
      const dy = e.clientY - panOrigin.y;
      setPanOrigin({ x: e.clientX, y: e.clientY });
      setViewport((cur) => panViewport(cur, dx, dy));
      return;
    }
    const pt = pointerInElement(e.currentTarget, e.clientX, e.clientY);
    if (dragBox) {
      setDragBox({ start: dragBox.start, current: pt });
      return;
    }
    if (isMeasureTool(tool)) {
      const sheetPt = screenToSheet(pt, viewport);
      setHoverSnap(resolveSnapPoint(activeSession, engine, sheetPt, snapMode, viewport.scale));
    }
  };

  const handleMouseUp = (e: ReactMouseEvent<SVGSVGElement>) => {
    if (panOrigin) {
      setPanOrigin(null);
      return;
    }
    if (!dragBox) return;
    const end = pointerInElement(e.currentTarget, e.clientX, e.clientY);
    const { start } = dragBox;
    setDragBox(null);

    if (!isBoxDrag(start, end)) {
      onSelect(EMPTY_SELECTION);
      return;
    }
    const area = buildSheetDragRect(start, end, viewport);
    const edges = engine.selectEdges(session, area);
    onSelect(edges.length > 0 ? { area, edges } : EMPTY_SELECTION);
  };

  const grid = buildGridPaths(size.width, size.height, viewport);
  const selectedKeys = preview ? undefined : selectedEdgeSet(selection.edges);
  const liveRect =
    dragBox && isBoxDrag(dragBox.start, dragBox.current)
      ? buildSheetDragRect(dragBox.start, dragBox.current, viewport)
      : null;
  const svgClass = [
    styles.svg,
    panOrigin
      ? styles.panning
      : spacePressed
        ? styles.spaceReady
        : tool === 'ask' || isMeasureTool(tool)
          ? styles.crosshair
          : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={styles.root}>
      <div className={styles.corner} aria-hidden="true" />
      <HorizontalRuler length={size.width} viewport={viewport} />
      <VerticalRuler length={size.height} viewport={viewport} />
      <div ref={containerRef} className={styles.viewport}>
        <svg
          role="img"
          aria-label="패턴 도면"
          className={svgClass}
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={() => {
            if (panOrigin) setPanOrigin(null);
            setHoverSnap(null);
          }}
        >
          <g data-part="grid" aria-hidden="true">
            <path d={grid.minor} className={styles.gridMinor} />
            <path d={grid.major} className={styles.gridMajor} />
          </g>
          <g
            data-part="viewport-stage"
            transform={`translate(${viewport.offsetX}, ${viewport.offsetY}) scale(${viewport.scale})`}
          >
            <PatternLayer pattern={activeSession.pattern} selectedKeys={selectedKeys} />
            {preview && <PreviewOverlay preview={preview} />}
            <MeasureSvgLayer
              lengthMeasure={lengthMeasure}
              tapeMeasure={tapeMeasure}
              hoverPoint={hoverSnap?.point ?? null}
            />
            {!preview && selection.area && (
              <SelectionRect
                rect={selection.area}
                className={styles.selectionArea}
                part="selection-area"
              />
            )}
            {liveRect && (
              <SelectionRect
                rect={liveRect}
                className={styles.dragMarquee}
                part="drag-marquee"
              />
            )}
          </g>
          {isMeasureTool(tool) && hoverSnap?.snapped && (
            <SnapMarker point={hoverSnap.point} mode={snapMode} viewport={viewport} />
          )}
        </svg>
        <MeasureReadoutBadge
          lengthMeasure={lengthMeasure}
          tapeMeasure={tapeMeasure}
          hoverPoint={hoverSnap?.point ?? null}
          viewport={viewport}
        />
      </div>
    </div>
  );
}
