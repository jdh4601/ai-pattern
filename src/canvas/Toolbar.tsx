import { useId, useState, type KeyboardEvent } from 'react';
import historyIcon from '../shared/icons/history.svg';
import templateIcon from '../shared/icons/template.svg';
import toolCurveIcon from '../shared/icons/tool-curve.svg';
import toolCutIcon from '../shared/icons/tool-cut.svg';
import toolLengthIcon from '../shared/icons/tool-length.svg';
import toolLineIcon from '../shared/icons/tool-line.svg';
import toolMoveIcon from '../shared/icons/tool-move.svg';
import toolNotchIcon from '../shared/icons/tool-notch.svg';
import toolSeamIcon from '../shared/icons/tool-seam.svg';
import toolSelectIcon from '../shared/icons/tool-select.svg';
import toolTapeIcon from '../shared/icons/tool-tape.svg';
import type { Tool, ToolbarProps } from '../shared/ui';
import styles from './Toolbar.module.css';

const UNSUPPORTED_MESSAGE = '첫 버전에서는 지원하지 않습니다';

type ToolItem =
  | { readonly kind: 'supported'; readonly id: Tool; readonly label: string; readonly icon: string }
  | { readonly kind: 'unsupported'; readonly id: string; readonly label: string; readonly icon: string };

const LEFT_TOOLS: readonly ToolItem[] = [
  { kind: 'supported', id: 'select', label: '선택', icon: toolSelectIcon },
  { kind: 'unsupported', id: 'line', label: '선', icon: toolLineIcon },
  { kind: 'unsupported', id: 'curve', label: '곡선', icon: toolCurveIcon },
  { kind: 'unsupported', id: 'move', label: '이동', icon: toolMoveIcon },
  { kind: 'supported', id: 'length', label: '길이', icon: toolLengthIcon },
  { kind: 'unsupported', id: 'cut', label: '절개', icon: toolCutIcon },
  { kind: 'unsupported', id: 'notch', label: '노치', icon: toolNotchIcon },
  { kind: 'unsupported', id: 'seam', label: '시접', icon: toolSeamIcon },
  { kind: 'supported', id: 'tape', label: '줄자', icon: toolTapeIcon },
];

interface ToolButtonProps {
  readonly item: ToolItem;
  readonly activeTool: Tool;
  readonly noticeId: string;
  readonly showNotice: boolean;
  readonly onSelect: (tool: Tool) => void;
  readonly onHoverUnsupported: (id: string | null) => void;
  readonly onClickUnsupported: (id: string) => void;
}

function ToolButton({
  item,
  activeTool,
  noticeId,
  showNotice,
  onSelect,
  onHoverUnsupported,
  onClickUnsupported,
}: ToolButtonProps) {
  if (item.kind === 'supported') {
    const isActive = activeTool === item.id;
    const className = [styles.button, isActive ? styles.active : ''].filter(Boolean).join(' ');
    return (
      <button
        type="button"
        className={className}
        aria-pressed={isActive}
        onClick={() => onSelect(item.id)}
      >
        <span className={styles.iconSlot} aria-hidden="true">
          <img src={item.icon} alt="" className={styles.icon} />
        </span>
        <span className={styles.label}>{item.label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`${styles.button} ${styles.disabled}`}
      aria-disabled="true"
      aria-describedby={showNotice ? noticeId : undefined}
      onMouseEnter={() => onHoverUnsupported(item.id)}
      onMouseLeave={() => onHoverUnsupported(null)}
      onFocus={() => onHoverUnsupported(item.id)}
      onBlur={() => onHoverUnsupported(null)}
      onClick={() => onClickUnsupported(item.id)}
    >
      <span className={styles.iconSlot} aria-hidden="true">
        <img src={item.icon} alt="" className={styles.icon} />
      </span>
      <span className={styles.label}>{item.label}</span>
    </button>
  );
}

/** Space presses the button also when the pointer is over the drawing, where it would start a pan. */
function stopCanvasSpace(event: KeyboardEvent) {
  if (event.code === 'Space') event.stopPropagation();
}

export function Toolbar({
  styleName, size, tool, onToolChange, isVersionHistoryOpen, versionHistoryButtonRef, onToggleVersionHistory, onOpenTemplates,
}: ToolbarProps) {
  const noticeId = useId();
  const [hoveredUnsupported, setHoveredUnsupported] = useState<string | null>(null);
  const [clickedUnsupported, setClickedUnsupported] = useState<string | null>(null);

  const activeUnsupported = hoveredUnsupported ?? clickedUnsupported;

  const handleSelect = (next: Tool) => {
    setClickedUnsupported(null);
    onToolChange(next);
  };

  return (
    <header className={styles.toolbar} aria-label="도구 막대">
      <div className={styles.titleGroup}>
        <p className={styles.styleName}>{styleName}</p>
        <p className={styles.size}>{size ? `사이즈 ${size}` : '열린 파일 없음'}</p>
      </div>
      <div className={styles.actions}>
        <div className={styles.tools} role="toolbar" aria-label="도면 도구">
          {LEFT_TOOLS.map((item) => (
            <ToolButton
              key={item.id}
              item={item}
              activeTool={tool}
              noticeId={noticeId}
              showNotice={activeUnsupported === item.id}
              onSelect={handleSelect}
              onHoverUnsupported={(id) => {
                setHoveredUnsupported(id);
                if (id === null) setClickedUnsupported(null);
              }}
              onClickUnsupported={(id) => setClickedUnsupported(id)}
            />
          ))}
        </div>
        <span data-part="toolbar-divider" className={styles.divider} aria-hidden="true" />
        <button type="button" className={styles.button} aria-haspopup="dialog" title="원형으로 시작"
          onKeyDown={stopCanvasSpace} onKeyUp={stopCanvasSpace} onClick={onOpenTemplates}>
          <span className={styles.iconSlot} aria-hidden="true">
            <img src={templateIcon} alt="" className={styles.icon} />
          </span>
          <span className={styles.label}>원형</span>
        </button>
        <button
          ref={versionHistoryButtonRef}
          type="button"
          className={[styles.panelToggle, isVersionHistoryOpen ? styles.panelOpen : ''].filter(Boolean).join(' ')}
          aria-expanded={isVersionHistoryOpen}
          title={isVersionHistoryOpen ? '수정 이력 닫기' : '수정 이력 열기'}
          onKeyDown={stopCanvasSpace}
          onKeyUp={stopCanvasSpace}
          onClick={onToggleVersionHistory}
        >
          <span className={styles.iconSlot} aria-hidden="true">
            <img src={historyIcon} alt="" className={styles.icon} />
          </span>
          <span className={styles.label}>수정 이력</span>
          {isVersionHistoryOpen && (
            <span data-part="open-indicator" className={styles.openIndicator} aria-hidden="true" />
          )}
        </button>
      </div>
      {activeUnsupported && (
        <div id={noticeId} role="status" className={styles.notice}>
          {UNSUPPORTED_MESSAGE}
        </div>
      )}
    </header>
  );
}
