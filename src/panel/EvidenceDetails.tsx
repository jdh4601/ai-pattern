import type { AttachmentEvidence, AttachmentInfo } from '../shared/ai';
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
      <summary>첨부에서 확인한 내용</summary>
      <dl>
        {rows.map(({ id, name, note }) => (
          <div key={id}>
            <dt>{name}</dt>
            <dd>{note}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
