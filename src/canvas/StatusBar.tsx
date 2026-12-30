import type { SnapMode } from '../shared/pattern';
import type { StatusBarProps, Tool } from '../shared/ui';
import styles from './StatusBar.module.css';

const TOOL_HINTS: Readonly<Record<Tool, string>> = {
  select: '선택: 물어볼 부분을 드래그하세요. Shift를 누르면 더 선택합니다',
  length: '길이: 길이를 잴 선을 클릭하세요',
  tape: '줄자: 거리를 잴 두 점을 클릭하세요',
};

const SNAP_ITEMS: readonly { readonly mode: SnapMode; readonly keyLabel: string; readonly label: string }[] = [
  { mode: 'endpoint', keyLabel: 'F1', label: '끝점' },
  { mode: 'free', keyLabel: 'F2', label: '임의점' },
  { mode: 'intersection', keyLabel: 'F3', label: '교점' },
  { mode: 'midpoint', keyLabel: 'F4', label: '중점' },
];

export function StatusBar({ tool, message, snapMode, onSnapModeChange, children }: StatusBarProps) {
  return (
    <footer className={styles.bar} aria-label="상태 표시줄">
      <p className={styles.hint}>{message ?? TOOL_HINTS[tool]}</p>
      {children}
      <div className={styles.controls} role="group" aria-label="점 맞춤 방식">
        {SNAP_ITEMS.map((item) => {
          const isActive = snapMode === item.mode;
          const className = [styles.snapButton, isActive ? styles.snapActive : '']
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={item.mode}
              type="button"
              className={className}
              aria-pressed={isActive}
              onClick={() => onSnapModeChange(item.mode)}
            >
              <span className={styles.snapKey}>{item.keyLabel}</span>
              <span>{item.label}</span>
            </button>
          );
        })}
        <span className={styles.unit}>cm</span>
      </div>
    </footer>
  );
}
