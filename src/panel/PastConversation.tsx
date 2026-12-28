import type { PastBlock } from '../shared/ui';
import { AppliedView } from './AppliedView';
import { InlineMarkdown, Markdown } from './Markdown';
import styles from './Panel.module.css';
import { QuestionBubble } from './QuestionBubble';
import { PastDiagnosis } from './SymptomList';

function Block({ block }: { block: PastBlock }) {
  switch (block.kind) {
    case 'question': return <QuestionBubble question={block.question} />;
    case 'diagnosis': return <PastDiagnosis analysis={block.analysis} />;
    case 'applied': return <AppliedView card={block.card} />;
    case 'solutions': return (
      <div className={styles.pastSolutions}>
        {block.summary.trim() !== '' && <Markdown text={block.summary} />}
        <ul>
          {block.cards.map(({ title, guide }, i) => <li key={`${i}-${title}`}><strong><InlineMarkdown text={title} /></strong><span><InlineMarkdown text={guide} /></span></li>)}
        </ul>
      </div>
    );
  }
}

/** The blocks only grow at the end, so their position identifies them. */
export function PastConversation({ blocks }: { blocks: readonly PastBlock[] }) {
  if (blocks.length === 0) return null;
  return (
    <section className={styles.past} aria-label="이전 대화">
      {blocks.map((block, i) => <Block key={`${i}-${block.kind}`} block={block} />)}
    </section>
  );
}
