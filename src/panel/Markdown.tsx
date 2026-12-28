import { memo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkCjkFriendly from 'remark-cjk-friendly';
import remarkGfm from 'remark-gfm';

import styles from './Markdown.module.css';

type Plugins = NonNullable<Parameters<typeof ReactMarkdown>[0]['remarkPlugins']>;

/** A single tilde is a range such as 3~5mm here, and never a strikethrough. */
const PLUGINS: Plugins = [[remarkGfm, { singleTilde: false }], remarkCjkFriendly, remarkBreaks];

const INLINE = ['strong', 'em', 'del', 'code'] as const;
/** Links and images are left out on purpose: an answer must not open or load anything. */
const BLOCK = [
  ...INLINE, 'p', 'br', 'hr', 'ul', 'ol', 'li', 'blockquote', 'pre', 'h4',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'h1', 'h2', 'h3', 'h5', 'h6',
] as const;

const COMPONENTS: Components = {
  h1: 'h4', h2: 'h4', h3: 'h4', h5: 'h4', h6: 'h4',
  table: ({ children }) => (
    <div className={styles.table} role="region" aria-label="표" tabIndex={0}><table>{children}</table></div>
  ),
};

interface MarkdownProps { text: string }

/** The text of an answer. Memoised because the whole conversation is drawn again on each step. */
export const Markdown = memo(function Markdown({ text }: MarkdownProps) {
  return (
    <div className={styles.markdown}>
      <ReactMarkdown remarkPlugins={PLUGINS} allowedElements={BLOCK} unwrapDisallowed components={COMPONENTS}>{text}</ReactMarkdown>
    </div>
  );
});

/** For short texts inside buttons, headings and paragraphs, where only emphasis makes sense. */
export const InlineMarkdown = memo(function InlineMarkdown({ text }: MarkdownProps) {
  return <ReactMarkdown remarkPlugins={PLUGINS} allowedElements={INLINE} unwrapDisallowed>{text}</ReactMarkdown>;
});
