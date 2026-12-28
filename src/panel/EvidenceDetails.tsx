import type { AttachmentEvidence, AttachmentInfo } from '../shared/ai';
import { InlineMarkdown } from './Markdown';
import styles from './SymptomList.module.css';

interface EvidenceDetailsProps {
  evidence: readonly AttachmentEvidence[];
  attachments: readonly AttachmentInfo[];
}

/** Renders nothing unless a note belongs to an attachment of the question. */
export function EvidenceDetails({ evidence, attachments }: EvidenceDetailsProps) {
  const rows = evidence.flatMap(({ attachmentId, note }) => {
    const attachment = attachments.find(({ id }) => id === attachmentId);
    return attachment ? [{ id: attachmentId, name: attachment.name, note }] : [];
  });
  if (rows.length === 0) return null;
  return (
    <details className={styles.evidence}>
      <summary>첨부에서 AI가 읽은 내용</summary>
      <dl>
        {rows.map(({ id, name, note }, index) => (
          <div key={`${id}-${index}`}>
            <dt>{name}</dt>
            <dd><InlineMarkdown text={note || '원본에서 확인되지 않은 숫자가 있어 설명을 숨겼습니다.'} /></dd>
          </div>
        ))}
      </dl>
      <p>숫자는 원본과 비교해 확인해 주세요.</p>
    </details>
  );
}
