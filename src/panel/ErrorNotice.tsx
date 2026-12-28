import type { AiError, AiErrorCode } from '../shared/ai';
import styles from './Status.module.css';

const TITLES: Record<AiErrorCode, string> = {
  'missing-key': 'AI를 사용할 준비가 되지 않았습니다',
  'invalid-key': '계정 또는 API 키를 확인해 주세요',
  'connection-failed': '연결 실패',
  'rate-limited': '요청이 잠시 제한되었습니다',
  'no-credit': '사용할 수 있는 크레딧이 없습니다',
  refused: 'AI가 요청을 거절했습니다',
  'invalid-response': '응답을 읽지 못했습니다',
  'attachment-unreadable': '첨부를 읽지 못했습니다',
  cancelled: '요청을 취소했습니다',
};

const SETTINGS_CODES: ReadonlySet<AiErrorCode> = new Set([
  'missing-key', 'invalid-key', 'rate-limited', 'no-credit',
]);

function bodyOf(error: AiError): string | null {
  if (error.code !== 'connection-failed') return error.message;
  const stripped = error.message.replace(/^연결 실패(?:[:.]\s*|\s*$)/, '').trim();
  return stripped || null;
}

interface ErrorNoticeProps {
  error: AiError;
  /** null when there is nothing to send again. */
  onRetry: (() => void) | null;
  onOpenSettings(): void;
}

export function ErrorNotice({ error, onRetry, onOpenSettings }: ErrorNoticeProps) {
  const offersSettings = SETTINGS_CODES.has(error.code);
  const body = bodyOf(error);
  return (
    <div className={styles.error} role="alert">
      <strong>{TITLES[error.code]}</strong>
      {body && <p>{body}</p>}
      <div className={styles.actions}>
        {offersSettings && <button type="button" className={styles.button} onClick={onOpenSettings}>API 키 설정</button>}
        {onRetry && <button type="button" className={styles.button} onClick={onRetry}>다시 보내기</button>}
      </div>
    </div>
  );
}
