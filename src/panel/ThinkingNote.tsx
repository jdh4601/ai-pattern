import styles from './ThinkingNote.module.css';
import { useTypedText } from './typedText';

/** What is being looked at, until the answer begins. */
export function ThinkingNote({ text }: { text: string }) {
  return <p className={styles.note} aria-label="살펴보는 순서">{useTypedText(text)}</p>;
}
