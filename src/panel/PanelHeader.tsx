import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';

import collapseIcon from '../shared/icons/collapse-panel.svg';
import historyIcon from '../shared/icons/history.svg';
import newIcon from '../shared/icons/new-conversation.svg';
import type { PanelProps } from '../shared/ui';
import { HistoryList } from './HistoryList';
import styles from './Panel.module.css';
import { useOutsideClose } from './useOutsideClose';

type PanelHeaderProps = Pick<PanelProps, 'title' | 'history' | 'onNewConversation' | 'onOpenConversation' | 'onCollapse'> & {
  isPending: boolean;
};

interface IconButtonProps { label: string; icon: string; onClick(): void; disabled?: boolean; expanded?: boolean }

function IconButton({ label, icon, onClick, disabled, expanded }: IconButtonProps) {
  return (
    <button type="button" className={styles.iconButton} aria-label={label} title={label} disabled={disabled}
      aria-expanded={expanded} onClick={onClick}>
      <span className={styles.iconSlot}><img src={icon} alt="" /></span>
    </button>
  );
}

export function PanelHeader(props: PanelHeaderProps) {
  const [isOpen, setOpen] = useState(false);
  const historyRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const showHistory = isOpen && !props.isPending;
  useOutsideClose(historyRef, showHistory, close);

  useEffect(() => {
    if (props.isPending) setOpen(false);
  }, [props.isPending]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Escape' || !showHistory) return;
    // Tells the drawing that this Escape is used up, so it keeps the selection.
    event.preventDefault();
    close();
    event.currentTarget.querySelector<HTMLElement>('button')?.focus();
  }

  return (
    <header className={styles.header}>
      <h2 className={styles.title}>{props.title}</h2>
      <div className={styles.actions}>
        <IconButton label="새 대화" icon={newIcon} disabled={props.isPending} onClick={props.onNewConversation} />
        <div ref={historyRef} onKeyDown={handleKeyDown}>
          <IconButton label="대화 기록" icon={historyIcon} expanded={showHistory} disabled={props.isPending}
            onClick={() => setOpen(!isOpen)} />
          {showHistory && <HistoryList history={props.history} onOpen={(id) => { close(); props.onOpenConversation(id); }} />}
        </div>
        <IconButton label="창 접기" icon={collapseIcon} onClick={props.onCollapse} />
      </div>
    </header>
  );
}
