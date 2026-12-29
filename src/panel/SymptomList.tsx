import { useId } from 'react';

import type { AttachmentInfo, Clarification, DiagnosedSymptom, SymptomAnalysis, SymptomId } from '../shared/ai';
import { EvidenceDetails } from './EvidenceDetails';
import { InlineMarkdown, Markdown } from './Markdown';
import styles from './SymptomList.module.css';

interface ActionProps { symptom: DiagnosedSymptom; onChoose(id: SymptomId): void; onAnswer(id: SymptomId, answer: string): void }

const canPress = ({ canModify, clarification }: DiagnosedSymptom): boolean => canModify || clarification !== undefined;

/** Only conversations saved by older versions hold these. New answers explain them in `intro`. */
function Note({ symptom }: { symptom: DiagnosedSymptom }) {
  return (
    <p className={styles.note}>
      <strong><InlineMarkdown text={symptom.title} /></strong>
      <span><InlineMarkdown text={`${symptom.summary} ${symptom.checkPoint}`} /></span>
    </p>
  );
}

/** The text of the answer, shown as conversation and never as something to press. */
function AnswerText({ analysis }: { analysis: SymptomAnalysis }) {
  return (
    <>
      <Markdown text={analysis.intro} />
      {analysis.symptoms.filter((symptom) => !canPress(symptom)).map((symptom) => <Note key={symptom.id} symptom={symptom} />)}
    </>
  );
}

/** The answers are visible at once, so that one click settles the question. */
function Question({ symptom, clarification, onAnswer }: Pick<ActionProps, 'symptom' | 'onAnswer'> & { clarification: Clarification }) {
  const questionId = useId();
  const hintId = useId();
  const next = symptom.canModify ? '답을 고르면 그 조건으로 다시 진단합니다.' : '답을 고르면 도면을 직접 고치는 방법을 안내합니다.';
  return (
    <>
      <p id={questionId} className={styles.question}><InlineMarkdown text={clarification.question} /></p>
      <div className={styles.options} role="group" aria-labelledby={questionId} aria-describedby={hintId}>
        {clarification.options.map((option) => (
          <button key={option} type="button" className={styles.option} onClick={() => onAnswer(symptom.id, option)}>{option}</button>
        ))}
      </div>
      <p id={hintId} className={styles.hint}>{next} 다른 조건은 아래 입력창에 적어 주세요.</p>
    </>
  );
}

function SymptomDetails({ symptom }: { symptom: DiagnosedSymptom }) {
  return (
    <>
      <strong className={styles.name}><InlineMarkdown text={symptom.title} /></strong>
      <span className={styles.summary}><InlineMarkdown text={symptom.summary} /></span>
      <span className={styles.check}>확인할 점: <InlineMarkdown text={symptom.checkPoint} /></span>
    </>
  );
}

function Action({ symptom, onChoose, onAnswer }: ActionProps) {
  if (symptom.clarification) return <li><Question symptom={symptom} clarification={symptom.clarification} onAnswer={onAnswer} /></li>;
  return (
    <li>
      <button type="button" className={styles.action} onClick={() => onChoose(symptom.id)}>
        <SymptomDetails symptom={symptom} />
        <span className={styles.next}>수정안 보기 <span aria-hidden="true">›</span></span>
      </button>
    </li>
  );
}

function PastDiagnosisItem({ symptom }: { symptom: DiagnosedSymptom }) {
  if (symptom.clarification) {
    const { question, options } = symptom.clarification;
    return (
      <li className={styles.pastItem}>
        <p className={styles.question}><InlineMarkdown text={question} /></p>
        {options.length > 0 && (
          <ul className={styles.pastOptions} aria-label="선택지">
            {options.map((option) => <li key={option}>{option}</li>)}
          </ul>
        )}
      </li>
    );
  }
  return (
    <li className={styles.pastItem}>
      <SymptomDetails symptom={symptom} />
    </li>
  );
}

/** A diagnosis further up in the conversation. It can be read but not chosen again. */
export function PastDiagnosis({ analysis, attachments = [] }: { analysis: SymptomAnalysis; attachments?: readonly AttachmentInfo[] }) {
  const offered = analysis.symptoms.filter(canPress);
  return (
    <article className={styles.diagnosis} aria-label="이전 답변">
      <AnswerText analysis={analysis} />
      {offered.length > 0 && (
        <>
          <h3 className={styles.heading}>{analysis.heading}</h3>
          <ul className={styles.offered} aria-label="이전 진단 항목">
            {offered.map((symptom) => <PastDiagnosisItem key={symptom.id} symptom={symptom} />)}
          </ul>
        </>
      )}
      <EvidenceDetails evidence={analysis.evidence} attachments={attachments} />
    </article>
  );
}

interface SymptomListProps extends Pick<ActionProps, 'onChoose' | 'onAnswer'> {
  analysis: SymptomAnalysis;
  attachments: readonly AttachmentInfo[];
}

export function SymptomList({ analysis, attachments, onChoose, onAnswer }: SymptomListProps) {
  const offered = analysis.symptoms.filter(canPress);
  return (
    <article className={styles.diagnosis} aria-label="답변">
      <AnswerText analysis={analysis} />
      {offered.length > 0 && (
        <>
          <h3 className={styles.heading}>{analysis.heading}</h3>
          <ul className={styles.list} aria-label="진단 항목">
            {offered.map((symptom) => <Action key={symptom.id} symptom={symptom} onChoose={onChoose} onAnswer={onAnswer} />)}
          </ul>
        </>
      )}
      <EvidenceDetails evidence={analysis.evidence} attachments={attachments} />
    </article>
  );
}
