import type { AttachmentInfo } from '../shared/ai';
import type { PastBlock } from '../shared/ui';
import { AppliedView } from './AppliedView';
import styles from './Panel.module.css';
import { QuestionBubble } from './QuestionBubble';
import { PastSolutions } from './SolutionView';
import { PastDiagnosis } from './SymptomList';

function attachmentsBefore(blocks: readonly PastBlock[], index: number): readonly AttachmentInfo[] {
  const previous = blocks[index - 1];
  return previous?.kind === 'question' ? previous.question.attachments : [];
}

function Block({ block, attachments }: { block: PastBlock; attachments: readonly AttachmentInfo[] }) {
  switch (block.kind) {
    case 'question': return <QuestionBubble question={block.question} />;
    case 'diagnosis': return <PastDiagnosis analysis={block.analysis} attachments={attachments} />;
    case 'applied': return <AppliedView card={block.card} />;
    case 'solutions': return <PastSolutions summary={block.summary} cards={block.cards} />;
  }
}

/** The blocks only grow at the end, so their position identifies them. */
export function PastConversation({ blocks }: { blocks: readonly PastBlock[] }) {
  if (blocks.length === 0) return null;
  return (
    <section className={styles.past} aria-label="이전 대화">
      {blocks.map((block, i) => (
        <Block key={`${i}-${block.kind}`} block={block} attachments={attachmentsBefore(blocks, i)} />
      ))}
    </section>
  );
}
