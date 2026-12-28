import Anthropic from '@anthropic-ai/sdk';

import type { AiError, AiErrorCode } from '../shared/ai';

const MESSAGES: Readonly<Record<AiErrorCode, string>> = {
  'missing-key': 'API 키가 없습니다. 설정에서 API 키를 등록해 주세요.',
  'invalid-key': 'API 키를 사용할 수 없습니다. 키가 올바른지, 이 모델을 쓸 권한이 있는지 확인해 주세요.',
  'connection-failed': '연결 실패: Claude에 연결하지 못했거나 응답이 끊어졌습니다. 잠시 후 다시 보내 주세요.',
  'rate-limited': '요청이 많아 제한되었습니다. 잠시 후 다시 보내 주세요.',
  'no-credit': 'API 잔액이 부족하거나 사용 한도에 도달했습니다. Claude Console에서 결제 정보를 확인해 주세요.',
  refused: 'AI가 이 요청에 답하지 않았습니다. 질문이나 첨부를 바꿔 다시 보내 주세요.',
  'invalid-response': 'AI 응답을 사용할 수 없습니다. 다시 보내 주세요.',
  'attachment-unreadable': 'AI가 첨부를 읽지 못했습니다. 손상되었거나 너무 큰 파일이 있는지 확인해 주세요.',
  cancelled: '요청을 취소했습니다.',
};

export const aiError = (code: AiErrorCode, message: string = MESSAGES[code]): AiError => ({ code, message });

const SPEND_LIMIT_CODES: readonly string[] = ['enforced_spend_limit_reached', 'contract_spend_limit_reached'];
const ATTACHMENT_CODES: readonly string[] = [
  'media_processing_failed', 'image_dimensions_too_large', 'document_text_limit_exceeded',
];

/** An error event inside a stream has no HTTP status, so `type` is checked as well. */
const fromApiError = ({ status, type, errorCode }: InstanceType<typeof Anthropic.APIError>): AiError => {
  if (errorCode !== null && SPEND_LIMIT_CODES.includes(errorCode)) return aiError('no-credit');
  if (errorCode !== null && ATTACHMENT_CODES.includes(errorCode)) return aiError('attachment-unreadable');
  if (status === 401 || status === 403 || status === 404) return aiError('invalid-key');
  if (type === 'authentication_error' || type === 'permission_error' || type === 'not_found_error') return aiError('invalid-key');
  if (status === 402 || type === 'billing_error') return aiError('no-credit');
  if (status === 429 || type === 'rate_limit_error') return aiError('rate-limited');
  if (status === 413) return aiError('attachment-unreadable', '첨부 용량이 너무 큽니다. 파일을 줄여 다시 보내 주세요.');
  if ((status !== undefined && status >= 400 && status < 500) || type === 'invalid_request_error') {
    return aiError('invalid-response', 'Claude가 요청을 받지 않았습니다. 첨부의 양과 Claude Console의 사용 한도, 데이터 보관 설정을 확인해 주세요.');
  }
  return aiError('connection-failed');
};

/** Rethrows anything that did not come from the SDK, because that is a defect in this app. */
export const toAiError = (error: unknown): AiError => {
  if (error instanceof Anthropic.APIUserAbortError) return aiError('cancelled');
  if (error instanceof Anthropic.CredentialsError) return aiError('missing-key');
  if (error instanceof Anthropic.APIConnectionError) return aiError('connection-failed');
  if (error instanceof Anthropic.APIError) return fromApiError(error);
  // The SDK reports a connection that drops during a stream as a plain AnthropicError.
  if (error instanceof Anthropic.AnthropicError) return aiError('connection-failed');
  throw error;
};

/** Returns null only for a reply that ended normally. */
export const errorForStopReason = (stopReason: Anthropic.StopReason | null): AiError | null => {
  switch (stopReason) {
    case 'end_turn':
      return null;
    case 'refusal':
      return aiError('refused');
    case 'schema_enforcement_failed':
      return aiError('invalid-response', 'AI가 정해진 형식으로 답하지 못했습니다. 다시 보내 주세요.');
    case 'max_tokens':
      return aiError('invalid-response', 'AI 응답이 길어 중간에 끊겼습니다. 다시 보내 주세요.');
    case 'model_context_window_exceeded':
      return aiError('invalid-response', '질문과 첨부의 양이 너무 많습니다. 첨부를 줄여 다시 보내 주세요.');
    default:
      return aiError('invalid-response');
  }
};
