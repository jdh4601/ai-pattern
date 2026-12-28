import { useId, useState } from 'react';

import type { AttachmentInfo, SymptomAnalysis, SymptomId } from '../shared/ai';
import { EvidenceDetails } from './EvidenceDetails';
import { SYMPTOM_COPY } from './symptomCopy';
import styles from './SymptomList.module.css';

interface SymptomCardProps { id: SymptomId; reason: string; onChoose(id: SymptomId): void }

function SymptomCard({ id, reason, onChoose }: SymptomCardProps) {
  const [isOpen, setOpen] = useState(false);
  const detailsId = useId();
  const { title, check } = SYMPTOM_COPY[id];
  // Only the seam symptom has drawing changes in the first version.
  const leadsToSolutions = id === 'seam-wavy';
  return (
    <li className={styles.card}>
      <button type="button" className={styles.choice} title={leadsToSolutions && reason ? reason : undefined}
        aria-expanded={leadsToSolutions ? undefined : isOpen} aria-controls={isOpen ? detailsId : undefined}
        onClick={() => (leadsToSolutions ? onChoose(id) : setOpen(!isOpen))}>
        <span className={styles.body}>
          <strong className={styles.name}>{title}</strong>
          <span className={styles.check}>{check}</span>
        </span>
        {leadsToSolutions && <span className={styles.arrow} aria-hidden="true">›</span>}
      </button>
      {isOpen && (
        <div id={detailsId} className={styles.details}>
          {reason && <p>{reason}</p>}
          <p className={styles.notice}>첫 버전에서는 이 증상의 도면을 수정하지 않습니다.</p>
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
        <h3>카라 처짐 증상 확인</h3>
        <p>증상별로 먼저 확인할 점을 살펴보세요.</p>
      </div>
      <ul className={styles.list} aria-label="증상 선택">
        {analysis.symptoms.map(({ id, reason }) => <SymptomCard key={id} id={id} reason={reason} onChoose={onChoose} />)}
      </ul>
      <EvidenceDetails evidence={analysis.evidence} attachments={attachments} />
    </div>
  );
}
