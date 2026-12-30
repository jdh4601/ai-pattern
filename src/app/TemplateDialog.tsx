import { useEffect, useRef, useState } from 'react';

import { PatternPreview } from '../canvas';
import type { Template } from './dialog';

import dialogStyles from './App.module.css';
import styles from './TemplateDialog.module.css';

interface TemplateDialogProps {
  templates: readonly Template[];
  skipped: readonly string[];
  onCancel(): void;
  onOpenFolder(): void;
  onStart(template: Template, size: string): void;
}

const nameOf = ({ file, pattern }: Template) => pattern.styleName || file.fileName;

function TemplateCard({ template, isChosen, onChoose }: { template: Template; isChosen: boolean; onChoose(): void }) {
  const { file, pattern, needsUnits } = template;
  return (
    <label className={styles.card} title={file.fileName}>
      <input type="radio" name="template" className={styles.radio} checked={isChosen} onChange={onChoose} />
      <span className={styles.drawing}><PatternPreview pattern={pattern} /></span>
      <span className={styles.name}>{nameOf(template)}</span>
      <span className={styles.detail}>사이즈 {pattern.sizes.length}개 · 조각 {pattern.pieces.length}개{needsUnits && ' · 단위 확인 필요'}</span>
    </label>
  );
}

export function TemplateDialog({ templates, skipped, onCancel, onOpenFolder, onStart }: TemplateDialogProps) {
  const [index, setIndex] = useState(0);
  const [size, setSize] = useState(templates[0]?.pattern.size ?? '');
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const chosen = templates[index];
  const choose = (next: number) => { setIndex(next); setSize(templates[next]?.pattern.size ?? ''); };
  return (
    <dialog ref={ref} className={`${dialogStyles.dialog} ${styles.dialog}`} aria-labelledby="template-title" onCancel={onCancel}>
      <form onSubmit={(event) => { event.preventDefault(); if (chosen) onStart(chosen, size); }}>
        <h2 id="template-title">원형으로 시작</h2>
        <p>{chosen ? '원형과 사이즈를 고르면 바로 작업할 수 있습니다. 원형 파일은 바뀌지 않습니다.' : '아직 원형이 없습니다. 원형 폴더에 DXF 파일을 넣으면 여기에서 고를 수 있습니다.'}</p>
        {chosen && (
          <div className={styles.cards} role="radiogroup" aria-label="원형">
            {templates.map((template, i) => (
              <TemplateCard key={template.file.documentId} template={template} isChosen={i === index} onChoose={() => choose(i)} />
            ))}
          </div>
        )}
        {skipped.length > 0 && <p className={styles.skipped}>바로 시작할 수 없어 표시하지 않은 파일: {skipped.join(', ')}</p>}
        <div className={styles.footer}>
          <button type="button" className={styles.folder} onClick={onOpenFolder}>원형 폴더 열기</button>
          {chosen && (
            <label className={styles.size}>사이즈
              <select value={size} onChange={(event) => setSize(event.target.value)}>
                {chosen.pattern.sizes.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
          )}
          <div className={dialogStyles.actions}>
            <button type="button" onClick={onCancel}>취소</button>
            <button type="submit" disabled={!chosen}>시작하기</button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
