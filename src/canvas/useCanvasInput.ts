import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { isAwaitingInput } from '../shared/awaiting-input';
import type { PatternEngine, PatternSession, Point, SnapMode } from '../shared/pattern';
import { NO_SELECTION } from '../shared/selection';
import type { PatternSelection } from '../shared/ui';
import { snapModeForKey } from './measure-tools';
import {
  buildSheetDragRect,
  clampPointToBounds,
  isBoxDrag,
  resolveDragSelection,
} from './selection';
import { applyWheelToViewport, panViewport, type Viewport } from './viewport';

export const FALLBACK_WIDTH = 958;
export const FALLBACK_HEIGHT = 750;

export interface DragBox {
  readonly start: Point;
  readonly current: Point;
  readonly additive: boolean;
}

type WheelWithDelta = WheelEvent & { readonly wheelDeltaY?: number };

export function pointerInElement(el: Element, clientX: number, clientY: number): Point {
  const rect = el.getBoundingClientRect();
  return { x: clientX - rect.left, y: clientY - rect.top };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement) || isAwaitingInput(target)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
}

function isButtonElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.tagName === 'BUTTON' || target.getAttribute('role') === 'button';
}

function isComposingEvent(e: KeyboardEvent): boolean {
  return e.isComposing || e.keyCode === 229;
}

function hasOpenDialog(): boolean {
  return document.querySelector('[role="dialog"]') !== null;
}

function isInsideMenuOrDialog(target: EventTarget | null): boolean {
  if (target instanceof Element && target.closest('[role="dialog"], [role="menu"]')) {
    return true;
  }
  return document.querySelector('[role="dialog"], [role="menu"]') !== null;
}

function isBlockedEscapeContext(e: KeyboardEvent): boolean {
  if (
    e.defaultPrevented ||
    isComposingEvent(e) ||
    isEditableTarget(e.target) ||
    isEditableTarget(document.activeElement)
  ) {
    return true;
  }
  return isInsideMenuOrDialog(e.target);
}

function isBlockedSpaceContext(e: KeyboardEvent, pointerOverCanvas: boolean): boolean {
  if (
    e.defaultPrevented ||
    isComposingEvent(e) ||
    isEditableTarget(e.target) ||
    isEditableTarget(document.activeElement) ||
    isInsideMenuOrDialog(e.target)
  ) {
    return true;
  }
  const usesSpace = [e.target, document.activeElement].some((el) => isButtonElement(el) || (el instanceof Element && isAwaitingInput(el)));
  return usesSpace && !pointerOverCanvas;
}

export function useContainerSize(ref: RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState({ width: FALLBACK_WIDTH, height: FALLBACK_HEIGHT, measured: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize((prev) =>
          prev.measured && prev.width === rect.width && prev.height === rect.height
            ? prev
            : { width: rect.width, height: rect.height, measured: true },
        );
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

export function useCanvasKeys(
  pointerOverCanvasRef: RefObject<boolean>,
  onReleaseSpace: () => void,
  onEscape: () => void,
  onSnapModeChange: (mode: SnapMode) => void,
): boolean {
  const [pressed, setPressed] = useState(false);
  const spaceActiveRef = useRef(false);

  useEffect(() => {
    const resetSpace = () => {
      if (!spaceActiveRef.current) return;
      spaceActiveRef.current = false;
      setPressed(false);
      onReleaseSpace();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const snap = snapModeForKey(e.key);
      if (snap) {
        if (e.defaultPrevented || isComposingEvent(e) || hasOpenDialog()) return;
        e.preventDefault();
        onSnapModeChange(snap);
        return;
      }
      if (e.key === 'Escape') {
        if (isBlockedEscapeContext(e)) return;
        onEscape();
        return;
      }
      if (e.code === 'Space') {
        if (isBlockedSpaceContext(e, pointerOverCanvasRef.current)) return;
        e.preventDefault();
        if (!spaceActiveRef.current) {
          spaceActiveRef.current = true;
          setPressed(true);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      if (spaceActiveRef.current) {
        e.preventDefault();
        resetSpace();
      }
    };

    const onBlur = () => {
      pointerOverCanvasRef.current = false;
      resetSpace();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [pointerOverCanvasRef, onReleaseSpace, onEscape, onSnapModeChange]);

  return pressed;
}

export function useNonPassiveWheel(
  svgRef: RefObject<SVGSVGElement | null>,
  setViewport: Dispatch<SetStateAction<Viewport>>,
  minScale?: number,
) {
  const minScaleRef = useRef(minScale);
  minScaleRef.current = minScale;
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelWithDelta) => {
      e.preventDefault();
      const pointer = pointerInElement(svg, e.clientX, e.clientY);
      setViewport((cur) =>
        applyWheelToViewport(
          cur,
          {
            deltaX: e.deltaX,
            deltaY: e.deltaY,
            wheelDeltaY: e.wheelDeltaY,
            ctrlKey: e.ctrlKey,
            metaKey: e.metaKey,
            shiftKey: e.shiftKey,
          },
          pointer,
          minScaleRef.current,
        ),
      );
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [svgRef, setViewport]);
}

interface WindowDragOptions {
  readonly svgRef: RefObject<SVGSVGElement | null>;
  readonly size: { readonly width: number; readonly height: number };
  readonly viewport: Viewport;
  readonly session: PatternSession;
  readonly engine: Pick<PatternEngine, 'selectEdges'>;
  readonly selection: PatternSelection;
  readonly panOrigin: Point | null;
  readonly dragBox: DragBox | null;
  readonly setPanOrigin: Dispatch<SetStateAction<Point | null>>;
  readonly setDragBox: Dispatch<SetStateAction<DragBox | null>>;
  readonly setViewport: Dispatch<SetStateAction<Viewport>>;
  readonly onSelect: (selection: PatternSelection) => void;
}

export function useWindowDrag({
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
}: WindowDragOptions) {
  useEffect(() => {
    if (!panOrigin && !dragBox) return;

    const onWindowMove = (e: MouseEvent) => {
      if (panOrigin) {
        const dx = e.clientX - panOrigin.x;
        const dy = e.clientY - panOrigin.y;
        setPanOrigin({ x: e.clientX, y: e.clientY });
        setViewport((cur) => panViewport(cur, dx, dy));
        return;
      }
      if (dragBox && svgRef.current) {
        if (dragBox.additive) {
          e.preventDefault();
        }
        const raw = pointerInElement(svgRef.current, e.clientX, e.clientY);
        const clamped = clampPointToBounds(raw, size.width, size.height);
        setDragBox({ start: dragBox.start, current: clamped, additive: dragBox.additive });
      }
    };

    const onWindowUp = (e: MouseEvent) => {
      if (panOrigin) {
        setPanOrigin(null);
        return;
      }
      if (!dragBox || !svgRef.current) return;
      const rawEnd = pointerInElement(svgRef.current, e.clientX, e.clientY);
      const end = clampPointToBounds(rawEnd, size.width, size.height);
      const { start, additive } = dragBox;
      setDragBox(null);

      if (!isBoxDrag(start, end)) {
        if (!additive) {
          onSelect(NO_SELECTION);
        }
        return;
      }
      const area = buildSheetDragRect(start, end, viewport);
      const edges = engine.selectEdges(session, area);
      const next = resolveDragSelection(selection, area, edges, additive);
      if (next) {
        onSelect(next);
      }
    };

    const onBlur = () => {
      setPanOrigin(null);
      setDragBox(null);
    };

    window.addEventListener('mousemove', onWindowMove);
    window.addEventListener('mouseup', onWindowUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('mousemove', onWindowMove);
      window.removeEventListener('mouseup', onWindowUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    svgRef,
    size.width,
    size.height,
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
  ]);
}
