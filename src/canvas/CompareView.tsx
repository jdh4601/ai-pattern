import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Rect } from '../shared/pattern';
import type { SolutionCard } from '../shared/ui';
import { PieceDiffLayer } from './CanvasPreviewOverlay';
import { compareDrawings, compareGroupRows, compareGroups, type ComparedRow, type ComparePiece, type PieceSize } from './compare-layout';
import { grainlinePaths, pointsToPath } from './geometry';
import { IDENTITY_MATRIX } from './viewport';
import styles from './CompareView.module.css';

interface Props {
  cards: readonly SolutionCard[];
  index: number;
  onSelect(index: number): void;
  onClose(): void;
}

interface Frame { window: Rect; outline: Rect | undefined; size: PieceSize }

/** The whole piece beside its name, with the enlarged area marked. Left out when the drawing already shows most of it. */
function Locator({ piece, window, outline }: { piece: ComparePiece; window: Rect; outline: Rect }) {
  if (window.width >= outline.width * 0.8 && window.height >= outline.height * 0.8) return null;
  // The window may reach past the piece, so both have to fit.
  const x = Math.min(outline.x, window.x), y = Math.min(outline.y, window.y);
  const width = Math.max(outline.x + outline.width, window.x + window.width) - x;
  const height = Math.max(outline.y + outline.height, window.y + window.height) - y;
  return (
    <svg aria-hidden="true" data-part="locator" data-locator-piece={piece.after.id} className={styles.locator}
      viewBox={`${x} ${y} ${width} ${height}`}>
      <path d={pointsToPath((piece.before ?? piece.after).outline, true)} vectorEffect="non-scaling-stroke" />
      <rect data-part="locator-window" className={styles.locatorWindow} {...window} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function CompareDrawing({ piece, frame }: { piece: ComparePiece; frame: Frame }) {
  const before = piece.before;
  const { x, y, width, height } = frame.window;
  return (
    <div className={`${styles.piece} ${styles[frame.size]}`}>
      <svg aria-hidden="true" viewBox={`${x} ${y} ${width} ${height}`} style={{ aspectRatio: width / height }}
        className={styles.drawing} data-piece-id={piece.after.id}>
        {before && <g className={styles.original}>
          <path d={pointsToPath(before.outline, true)} vectorEffect="non-scaling-stroke" />
          {before.internalLines.map((line, i) => <path key={i} d={pointsToPath(line, false)} vectorEffect="non-scaling-stroke" />)}
          {before.grainline && <path d={grainlinePaths(...before.grainline)} vectorEffect="non-scaling-stroke" />}
        </g>}
        <PieceDiffLayer diff={piece.diff} matrix={IDENTITY_MATRIX} />
      </svg>
      <div className={styles.caption}>
        {frame.outline && <Locator piece={piece} window={frame.window} outline={frame.outline} />}
        <span>{piece.after.name}</span>
      </div>
    </div>
  );
}

/** Only mount SVG paths near the scroll viewport. Keep a fixed-size placeholder so scrolling does not jump. */
function Drawings({ pieces, frames }: { pieces: readonly ComparePiece[]; frames: ReadonlyMap<string, Frame> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setVisible(Boolean(entry?.isIntersecting)), { rootMargin: '180px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  if (!pieces.length) return <div className={styles.noDrawing}>변경된 조각 없음</div>;
  return <div ref={ref} className={styles.drawings}>
    {pieces.map(piece => {
      const frame = frames.get(piece.after.id)!;
      return visible ? <CompareDrawing key={piece.after.id} piece={piece} frame={frame} />
        : <div key={piece.after.id} className={`${styles.piece} ${styles[frame.size]}`} aria-hidden="true">
          <div className={styles.drawing} style={{ aspectRatio: frame.window.width / frame.window.height }} />
          <span>{piece.after.name}</span>
        </div>;
    })}
  </div>;
}

function Changes({ card, rows }: { card: SolutionCard; rows: readonly ComparedRow[] }) {
  return <>
    {rows.length ? <div className={styles.measures}>
      {rows.slice(0, 3).map(row => <div className={styles.row} key={row.label}>
        <span>{row.label}</span><span>{row.before} → <strong>{row.after}</strong> cm{row.change && ` (${row.change})`}</span>
      </div>)}
      {rows.length > 3 && <span className={styles.more}>외 {rows.length - 3}개</span>}
    </div> : <span className={styles.more}>계산된 변경 치수 없음</span>}
    <span className={styles.warning}>경고 {card.preview.warnings.length}개</span>
  </>;
}

function moveFocus(buttons: readonly HTMLButtonElement[], current: HTMLButtonElement, key: string): HTMLButtonElement | undefined {
  const index = buttons.indexOf(current);
  if (key === 'ArrowLeft') return buttons[index - 1];
  if (key === 'ArrowRight') return buttons[index + 1];
  const direction = key === 'ArrowUp' ? -1 : 1;
  const rect = current.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const candidates = buttons.filter(button => direction * (button.getBoundingClientRect().top - rect.top) > 1);
  return candidates.sort((a, b) => {
    const ar = a.getBoundingClientRect(), br = b.getBoundingClientRect();
    return Math.abs(ar.top - rect.top) - Math.abs(br.top - rect.top) ||
      Math.abs(ar.left + ar.width / 2 - x) - Math.abs(br.left + br.width / 2 - x);
  })[0];
}

export function CompareView({ cards, index, onSelect, onClose }: Props) {
  const root = useRef<HTMLElement>(null);
  const { drawings, frames } = useMemo(() => {
    const { drawings, sizes, windows, outlines } = compareDrawings(cards);
    const frames = new Map([...windows].map(([id, window]) => [id, { window, outline: outlines.get(id), size: sizes.get(id)! }]));
    return { drawings, frames };
  }, [cards]);
  const groups = useMemo(() => compareGroups(cards).map(group =>
    ({ ...group, rows: compareGroupRows(group.entries.map(entry => entry.card)) })), [cards]);
  useEffect(() => {
    const previous = document.activeElement;
    root.current?.querySelector<HTMLButtonElement>(`[data-option-index="${index}"]`)?.focus();
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, [index]);

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); return; }
    if (!(event.target instanceof HTMLButtonElement) || !event.target.hasAttribute('data-option-index')) return;
    if (event.key === 'Enter') { event.preventDefault(); onSelect(Number(event.target.dataset.optionIndex)); return; }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...(root.current?.querySelectorAll<HTMLButtonElement>('[data-option-index]') ?? [])];
    moveFocus(buttons, event.target, event.key)?.focus();
  }

  return <section ref={root} className={styles.compare} role="dialog" aria-label="해결안 비교" onKeyDown={onKeyDown}>
    <header className={styles.header}>
      <div><h2>해결안 비교</h2><span>{cards.length}개 안 · 선택하면 해결안으로 돌아갑니다</span></div>
      <button type="button" className={styles.close} onClick={onClose} aria-label="비교 닫기">닫기 (Esc)</button>
    </header>
    <div className={styles.scroll}>
      {groups.map(group => <section key={group.entries[0]!.index} className={styles.group}>
        {group.entries.length > 1 && <h3>{group.title}</h3>}
        <div className={styles.grid}>
          {group.entries.map(({ card, index: cardIndex }, order) => <button type="button" key={cardIndex}
            data-option-index={cardIndex} aria-label={`해결안 ${cardIndex + 1} ${card.title}`}
            aria-pressed={index === cardIndex} aria-describedby={`comparison-values-${cardIndex}`} className={styles.card} onClick={() => onSelect(cardIndex)}>
            <span className={styles.number}>해결안 {cardIndex + 1}{index === cardIndex && <span> · 현재 선택</span>}</span>
            <strong className={styles.title}>{card.title}</strong>
            <Drawings pieces={drawings[cardIndex] ?? []} frames={frames} />
            <div className={styles.details} id={`comparison-values-${cardIndex}`}><Changes card={card} rows={group.rows[order] ?? []} /></div>
          </button>)}
        </div>
      </section>)}
    </div>
  </section>;
}
