import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';

import folderIcon from '../shared/icons/folder.svg';
import plusIcon from '../shared/icons/plus.svg';
import uploadIcon from '../shared/icons/upload.svg';
import styles from './Composer.module.css';
import { useOutsideClose } from './useOutsideClose';

const ITEMS = [
  { source: 'files', label: '파일 업로드', hint: '이미지, DXF, 문서', icon: uploadIcon },
  { source: 'folder', label: '폴더 첨부', hint: '폴더 전체', icon: folderIcon },
] as const;

interface AttachMenuProps { onAttach(source: 'files' | 'folder'): void }

function moveFocus(event: KeyboardEvent<HTMLDivElement>): void {
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  if (!step) return;
  event.preventDefault();
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const current = items.indexOf(document.activeElement as HTMLElement);
  items.at((current + step) % items.length)?.focus();
}

export function AttachMenu({ onAttach }: AttachMenuProps) {
  const [isOpen, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useOutsideClose(rootRef, isOpen, close);

  useEffect(() => {
    if (isOpen) menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [isOpen]);

  function closeAndReturn() {
    close();
    triggerRef.current?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') closeAndReturn();
    if (event.key === 'Tab') close();
    moveFocus(event);
  }

  return (
    <div ref={rootRef} className={styles.attach}>
      <button ref={triggerRef} type="button" className={styles.attachButton} aria-label="첨부" aria-haspopup="menu"
        aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
        <img src={plusIcon} alt="" />
      </button>
      {isOpen && (
        <div ref={menuRef} className={styles.menu} role="menu" aria-label="첨부" onKeyDown={handleKeyDown}>
          {ITEMS.map(({ source, label, hint, icon }) => (
            <button key={source} type="button" role="menuitem" tabIndex={-1} className={styles.menuItem}
              onClick={() => { closeAndReturn(); onAttach(source); }}>
              <span className={styles.menuIcon}><img src={icon} alt="" /></span>
              <span className={styles.menuLabel}>{label}</span>
              <span className={styles.menuHint}>{hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
