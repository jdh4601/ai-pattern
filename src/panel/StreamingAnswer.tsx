import { Markdown } from './Markdown';
import { useTypedText } from './typedText';

/** The answer while it is written. What can be pressed follows once it is complete. */
export function StreamingAnswer({ text }: { text: string }) {
  return (
    <article aria-label="작성 중인 답변" aria-busy="true">
      <Markdown text={useTypedText(text)} />
    </article>
  );
}
