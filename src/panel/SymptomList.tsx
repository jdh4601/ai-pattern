import { useId, useState } from 'react';

import type { AttachmentInfo, DiagnosedSymptom, SymptomAnalysis, SymptomId } from '../shared/ai';
import { EvidenceDetails } from './EvidenceDetails';
import styles from './SymptomList.module.css';

interface SymptomCardProps { symptom: DiagnosedSymptom; onChoose(id: SymptomId): void }

function SymptomCard({ symptom, onChoose }: SymptomCardProps) {
  const [isOpen, setOpen] = useState(false);
  const detailsId = useId();
  const { id, title, summary, checkPoint, canModify } = symptom;

  if (canModify) {
    return (
      <li className={styles.card}>
        <button type="button" className={styles.choice} onClick={() => onChoose(id)}>
          <span className={styles.body}>
            <strong className={styles.name}>{title}</strong>
            <span className={styles.summary}>{summary}</span>
            <span className={styles.check}>확인할 점: {checkPoint}</span>
          </span>
          <span className={styles.arrow} aria-hidden="true">›</span>
        </button>
      </li>
    );
  }

  return (
    <li className={styles.card}>
      <button
        type="button"
        className={styles.choice}
        aria-expanded={isOpen}
        aria-controls={isOpen ? detailsId : undefined}
        onClick={() => setOpen(!isOpen)}
      >
        <span className={styles.body}>
          <span className={styles.titleRow}>
            <strong className={styles.name}>{title}</strong>
            <span className={styles.tag}>자동 수정 미지원</span>
          </span>
          <span className={styles.summary}>{summary}</span>
        </span>
        <span className={styles.toggle} aria-hidden="true">{isOpen ? '▴' : '▾'}</span>
      </button>
      {isOpen && (
        <div id={detailsId} className={styles.details}>
          <p>{checkPoint}</p>
          <p className={styles.notice}>현재 버전에서는 이 항목의 도면 자동 수정을 지원하지 않습니다.</p>
        </div>
      )}
    </li>
  );
}

interface SymptomListProps {
  analysis: SymptomAnalysis;
  attachments: readonly AttachmentInfo[];
  onChoose(id: SymptomId): void;
}

export function SymptomList({ analysis, attachments, onChoose }: SymptomListProps) {
  return (
    <div className={styles.diagnosis}>
      <div className={styles.intro}>
        <h3>{analysis.heading}</h3>
        <p>{analysis.intro}</p>
      </div>
      <ul className={styles.list} aria-label="진단 항목">
        {analysis.symptoms.map((symptom) => <SymptomCard key={symptom.id} symptom={symptom} onChoose={onChoose} />)}
      </ul>
      <EvidenceDetails evidence={analysis.evidence} attachments={attachments} />
    </div>
  );
}
