import { useId, useState } from 'react';

import type { AttachmentInfo, Clarification, DiagnosedSymptom, SymptomAnalysis, SymptomId } from '../shared/ai';
import { EvidenceDetails } from './EvidenceDetails';
import styles from './SymptomList.module.css';

interface SymptomCardProps { symptom: DiagnosedSymptom; onChoose(id: SymptomId): void; onAnswer(id: SymptomId, answer: string): void }

/** Only in conversations saved by older versions. The answer itself explains this now. */
const UNSUPPORTED = '자동 수정 미지원';

function Texts({ symptom, tag, showsCheck }: { symptom: DiagnosedSymptom; tag: string | null; showsCheck: boolean }) {
  return (
    <span className={styles.body}>
      <span className={styles.titleRow}>
        <strong className={styles.name}>{symptom.title}</strong>
        {tag && <span className={styles.tag}>{tag}</span>}
      </span>
      <span className={styles.summary}>{symptom.summary}</span>
      {showsCheck && <span className={styles.check}>확인할 점: {symptom.checkPoint}</span>}
    </span>
  );
}

function Question({ symptom, clarification, onAnswer }: Pick<SymptomCardProps, 'symptom' | 'onAnswer'> & { clarification: Clarification }) {
  const { id, canModify } = symptom;
  return (
    <div role="group" aria-label={clarification.question}>
      <p>{clarification.question}</p>
      <div className={styles.options}>
        {clarification.options.map((option) => (
          <button key={option} type="button" className={styles.option} onClick={() => onAnswer(id, option)}>{option}</button>
        ))}
      </div>
      <p className={styles.notice}>
        {canModify ? '답을 고르면 그 조건으로 다시 진단합니다.' : '답을 고르면 도면을 직접 고치는 방법을 안내합니다.'}
        {' '}다른 조건은 아래 입력창에 적어 주세요.
      </p>
    </div>
  );
}

function OpenableCard({ symptom, onAnswer }: Pick<SymptomCardProps, 'symptom' | 'onAnswer'>) {
  const [isOpen, setOpen] = useState(false);
  const detailsId = useId();
  const { checkPoint, clarification } = symptom;
  return (
    <li className={styles.card}>
      <button
        type="button"
        className={styles.choice}
        aria-expanded={isOpen}
        aria-controls={isOpen ? detailsId : undefined}
        onClick={() => setOpen(!isOpen)}
      >
        <Texts symptom={symptom} tag={clarification ? '확인 필요' : UNSUPPORTED} showsCheck={false} />
        <span className={styles.toggle} aria-hidden="true">{isOpen ? '▴' : '▾'}</span>
      </button>
      {isOpen && (
        <div id={detailsId} className={styles.details}>
          {clarification ? <Question symptom={symptom} clarification={clarification} onAnswer={onAnswer} /> : (
            <>
              <p>{checkPoint}</p>
              <p className={styles.notice}>현재 버전에서는 이 항목의 도면 자동 수정을 지원하지 않습니다.</p>
            </>
          )}
        </div>
      )}
    </li>
  );
}

function SymptomCard({ symptom, onChoose, onAnswer }: SymptomCardProps) {
  if (!symptom.canModify || symptom.clarification) return <OpenableCard symptom={symptom} onAnswer={onAnswer} />;
  return (
    <li className={styles.card}>
      <button type="button" className={styles.choice} onClick={() => onChoose(symptom.id)}>
        <Texts symptom={symptom} tag={null} showsCheck />
        <span className={styles.arrow} aria-hidden="true">›</span>
      </button>
    </li>
  );
}

function Intro({ heading, intro }: Pick<SymptomAnalysis, 'heading' | 'intro'>) {
  return (
    <div className={styles.intro}>
      <h3>{heading}</h3>
      <p>{intro}</p>
    </div>
  );
}

/** A question that only needed an answer has no diagnoses, so it is shown as plain text. */
const PlainAnswer = ({ text }: { text: string }) => <p className={styles.answer}>{text}</p>;

/** A diagnosis further up in the conversation. It can be read but not chosen again. */
export function PastDiagnosis({ analysis }: { analysis: SymptomAnalysis }) {
  if (analysis.symptoms.length === 0) return <PlainAnswer text={analysis.intro} />;
  return (
    <div className={styles.diagnosis}>
      <Intro heading={analysis.heading} intro={analysis.intro} />
      <ul className={styles.list} aria-label="이전 진단 항목">
        {analysis.symptoms.map((symptom) => (
          <li key={symptom.id} className={`${styles.card} ${styles.choice}`}>
            <Texts symptom={symptom} tag={symptom.canModify || symptom.clarification ? null : UNSUPPORTED} showsCheck />
          </li>
        ))}
      </ul>
    </div>
  );
}

interface SymptomListProps extends Pick<SymptomCardProps, 'onChoose' | 'onAnswer'> {
  analysis: SymptomAnalysis;
  attachments: readonly AttachmentInfo[];
}

export function SymptomList({ analysis, attachments, onChoose, onAnswer }: SymptomListProps) {
  return (
    <div className={styles.diagnosis}>
      {analysis.symptoms.length === 0 ? <PlainAnswer text={analysis.intro} /> : (
        <>
          <Intro heading={analysis.heading} intro={analysis.intro} />
          <ul className={styles.list} aria-label="진단 항목">
            {analysis.symptoms.map((symptom) => <SymptomCard key={symptom.id} symptom={symptom} onChoose={onChoose} onAnswer={onAnswer} />)}
          </ul>
        </>
      )}
      <EvidenceDetails evidence={analysis.evidence} attachments={attachments} />
    </div>
  );
}
