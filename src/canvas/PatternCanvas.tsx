import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import type { Point, Rect } from '../shared/pattern';
import { NO_SELECTION, selectedEdges } from '../shared/selection';
import type { PatternCanvasProps } from '../shared/ui';
import { findNearestEdgeInSessions } from './geometry';
import {
  EDGE_HIT_PX,
  isMeasureTool,
  resolveSnapPointInSessions,
  type LengthMeasurement,
  type SnapResolution,
  type TapeMeasurement,
} from './measure-tools';
import { MeasureReadoutBadge, MeasureSvgLayer, SnapMarker } from './MeasureOverlay';
import { PatternLayer } from './PatternLayer';
import { CanvasPreviewOverlay } from './CanvasPreviewOverlay';
import { alignSessionToBase } from './preview-diff';
import { computePatternDiffBounds, revealChangedBounds } from './review-layout';
import { ReviewBottomBar, ReviewDecisionBox } from './ReviewOverlay';
import { computeSolutionView } from './solution-view';
import { UpMarks } from './UpMarks';
import { ZoomControls } from './ZoomControls';
import { HorizontalRuler, VerticalRuler, buildGridPaths } from './Rulers';
import {
  buildSheetDragRect,
  clampPointToBounds,
  isBoxDrag,
  isDragSelectionTool,
  selectedEdgeSet,
} from './selection';
import {
  pointerInElement,
  useCanvasKeys,
  useContainerSize,
  useNonPassiveWheel,
  useWindowDrag,
  type DragBox,
} from './useCanvasInput';
import {
  BOTTOM_BAR_INSET,
  DEFAULT_VIEWPORT,
  ZOOM_STEP_FACTOR,
  effectiveMinScale,
  fitPatternViewport,
  screenToSheet,
  shouldFitAfterApply,
  zoomViewportAtCenter,
  type Viewport,
} from './viewport';
import styles from './PatternCanvas.module.css';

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
  review = null,
  fitRequest,
  onSelect,
  onSnapModeChange,
  onShowOriginalChange,
}: PatternCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointerOverCanvasRef = useRef(false);
  const size = useContainerSize(containerRef);
  const [viewport, setViewport] = useState<Viewport>(DEFAULT_VIEWPORT);
  const [panOrigin, setPanOrigin] = useState<Point | null>(null);
  const [dragBox, setDragBox] = useState<DragBox | null>(null);
  const [hoverSnap, setHoverSnap] = useState<SnapResolution | null>(null);
  const [lengthMeasure, setLengthMeasure] = useState<LengthMeasurement | null>(null);
  const [tapeMeasure, setTapeMeasure] = useState<TapeMeasurement | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [localFocusTick, setLocalFocusTick] = useState(0);

  const alignedAfter = useMemo(
    () => (preview ? alignSessionToBase(session.pattern, preview.after) : null),
    [preview, session.pattern],
  );
  const fitTargetPattern = useMemo(
    () =>
      alignedAfter
        ? {
            ...session.pattern,
            pieces: [...session.pattern.pieces, ...alignedAfter.pattern.pieces],
            placements: [...alignedAfter.pattern.placements, ...session.pattern.placements],
          }
        : session.pattern,
    [alignedAfter, session.pattern],
  );
  const bottomFitExtra = preview && review && size.width <= 600 ? 92 : BOTTOM_BAR_INSET;
  const minScale = useMemo(
    () => effectiveMinScale(fitTargetPattern, size.width, size.height, 40, bottomFitExtra),
    [fitTargetPattern, size.width, size.height, bottomFitExtra],
  );

  useNonPassiveWheel(svgRef, setViewport, minScale);
  useWindowDrag({
    svgRef,
    size,
    viewport,
    session,
    engine,
    selection,
    panOrigin,
    dragBox,
    setPanOrigin,
    setDragBox,
    setViewport,
    onSelect,
  });

  const spacePressed = useCanvasKeys(
    pointerOverCanvasRef,
    () => setPanOrigin(null),
    () => {
      setDragBox(null);
      setLengthMeasure(null);
      setTapeMeasure(null);
      if (selection.areas.length > 0) {
        onSelect(NO_SELECTION);
      }
    },
    onSnapModeChange,
  );

  const diffBounds = useMemo(
    () => (preview ? computePatternDiffBounds(session.pattern, preview.after.pattern) : null),
    [preview, session.pattern],
  );
  const focusPieceIds = useMemo(
    () => (preview ? computeSolutionView(preview).focusPieceIds : []),
    [preview],
  );
  const measureSessions = useMemo(
    () => (alignedAfter && !showOriginal ? [session, alignedAfter] : [session]),
    [session, alignedAfter, showOriginal],
  );

  useEffect(() => {
    setLengthMeasure(null);
    setTapeMeasure(null);
    setHoverSnap(null);
  }, [tool, session, preview]);

  const prevPreviewRef = useRef(preview);
  const prevRevealPreviewRef = useRef<typeof preview>(null);
  const prevSessionRef = useRef(session);
  const prevFitRequestRef = useRef(fitRequest);
  const hasFittedInitialRef = useRef(false);

  useEffect(() => setShowOriginal(false), [preview]);
  useEffect(() => onShowOriginalChange?.(showOriginal), [showOriginal, onShowOriginalChange]);

  useEffect(() => {
    if (!preview || !diffBounds?.unionSheetBounds) {
      prevRevealPreviewRef.current = preview;
      return;
    }
    if (prevRevealPreviewRef.current === preview) return;
    prevRevealPreviewRef.current = preview;
    const unionBounds = diffBounds.unionSheetBounds;
    setViewport((current) => revealChangedBounds(current, unionBounds, size.width, size.height, minScale));
  }, [preview, diffBounds, size.width, size.height, minScale]);

  useEffect(() => {
    if (!size.measured || hasFittedInitialRef.current || session.pattern.pieces.length === 0) return;
    hasFittedInitialRef.current = true;
    setViewport(fitPatternViewport(session.pattern, size.width, size.height, 40, bottomFitExtra));
  }, [size.measured, size.width, size.height, session.pattern, bottomFitExtra]);

  useEffect(() => {
    const prevPreview = prevPreviewRef.current;
    const prevSession = prevSessionRef.current;
    prevPreviewRef.current = preview;
    prevSessionRef.current = session;
    if (prevPreview !== null && preview === null && prevSession !== session) {
      setViewport((current) =>
        shouldFitAfterApply(prevSession.pattern, session.pattern, current, size.width, size.height)
          ? fitPatternViewport(session.pattern, size.width, size.height, 40, bottomFitExtra)
          : current,
      );
    }
  }, [preview, session, size.width, size.height, bottomFitExtra]);

  useEffect(() => {
    if (fitRequest > prevFitRequestRef.current) {
      hasFittedInitialRef.current = true;
      setViewport(fitPatternViewport(fitTargetPattern, size.width, size.height, 40, bottomFitExtra));
    }
    prevFitRequestRef.current = fitRequest;
  }, [fitRequest, fitTargetPattern, size.width, size.height, bottomFitExtra]);

  const handleZoomOut = () => {
    hasFittedInitialRef.current = true;
    setViewport((current) => zoomViewportAtCenter(current, size.width, size.height, 1 / ZOOM_STEP_FACTOR, minScale));
  };
  const handleZoomIn = () => {
    hasFittedInitialRef.current = true;
    setViewport((current) => zoomViewportAtCenter(current, size.width, size.height, ZOOM_STEP_FACTOR, minScale));
  };
  const handleFitAll = () => {
    hasFittedInitialRef.current = true;
    setViewport(fitPatternViewport(fitTargetPattern, size.width, size.height, 40, bottomFitExtra));
  };

  const handleMeasureClick = (screenPt: Point) => {
    const sheetPt = screenToSheet(screenPt, viewport);

    if (tool === 'length') {
      const tolMm = EDGE_HIT_PX / viewport.scale;
      const hit = findNearestEdgeInSessions(measureSessions, sheetPt, tolMm);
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
      const resolved = resolveSnapPointInSessions(measureSessions, engine, sheetPt, snapMode, viewport.scale);
      setHoverSnap(resolved);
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
    const raw = pointerInElement(e.currentTarget, e.clientX, e.clientY);
    const pt = clampPointToBounds(raw, size.width, size.height);
    if (isMeasureTool(tool)) {
      handleMeasureClick(pt);
      return;
    }
    if (isDragSelectionTool(tool) && !preview) {
      if (e.shiftKey) {
        e.preventDefault();
      }
      setDragBox({ start: pt, current: pt, additive: e.shiftKey });
    }
  };

  const handleMouseMove = (e: ReactMouseEvent<SVGSVGElement>) => {
    if (panOrigin || dragBox || !isMeasureTool(tool)) return;
    const pt = pointerInElement(e.currentTarget, e.clientX, e.clientY);
    const sheetPt = screenToSheet(pt, viewport);
    setHoverSnap(resolveSnapPointInSessions(measureSessions, engine, sheetPt, snapMode, viewport.scale));
  };

  const grid = buildGridPaths(size.width, size.height, viewport);
  const selectedKeys = preview ? undefined : selectedEdgeSet(selectedEdges(selection));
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
        : tool === 'select' || isMeasureTool(tool)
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
          ref={svgRef}
          role="img"
          aria-label="패턴 도면"
          className={svgClass}
          onMouseEnter={() => {
            pointerOverCanvasRef.current = true;
          }}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => {
            pointerOverCanvasRef.current = false;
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
            <PatternLayer pattern={session.pattern} selectedKeys={selectedKeys} />
            {preview && !showOriginal && <CanvasPreviewOverlay basePattern={session.pattern} preview={preview} />}
            <MeasureSvgLayer
              lengthMeasure={lengthMeasure}
              tapeMeasure={tapeMeasure}
              hoverPoint={hoverSnap?.point ?? null}
            />
            {liveRect && (
              <SelectionRect
                rect={liveRect}
                className={styles.dragMarquee}
                part="drag-marquee"
              />
            )}
          </g>
          <UpMarks pattern={session.pattern} viewport={viewport} />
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
        {preview && review && (
          <ReviewDecisionBox
            review={review}
            basePattern={session.pattern}
            afterPattern={preview.after.pattern}
            pieces={diffBounds?.pieces ?? []}
            focusPieceIds={focusPieceIds}
            viewport={viewport}
            canvasSize={size}
            localFocusTick={localFocusTick}
          />
        )}
        {session.pattern.pieces.length > 0 && (
          <div className={styles.bottomDock}>
            {preview && review && (
              <div className={styles.bottomCenter}>
                <ReviewBottomBar
                  review={review}
                  changedPieceCount={diffBounds?.pieces.length ?? 0}
                  showOriginal={showOriginal}
                  onToggleOriginal={() => setShowOriginal((v) => !v)}
                  onPointerNav={() => setLocalFocusTick((n) => n + 1)}
                />
              </div>
            )}
            <div className={styles.bottomRight}>
              <ZoomControls
                scale={viewport.scale}
                minScale={minScale}
                onZoomOut={handleZoomOut}
                onZoomIn={handleZoomIn}
                onFitAll={handleFitAll}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
