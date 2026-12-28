# aip-ai 계약 요청

## 1. `reason`이 빈 문자열일 수 있음을 명시

- 대상: `src/shared/ai.ts`의 `SymptomAnalysis.symptoms[].reason`, `SolutionProposal.reason`
- 요청: `/** 숫자가 있는 문장은 제거된다. 모두 제거되면 빈 문자열이다. */`와 같은 주석 추가
- 이유: 설계 6절에 따라 `src/ai/reason.ts`가 숫자나 단위가 있는 문장을 제거한다. `aip-panel`은 빈 문자열일 때 설명 영역을 표시하지 않아야 한다.

## 2. `AiErrorCode`에 `request-rejected` 추가

- 이유: 원인을 알 수 없는 HTTP 400은 응답 형식 오류가 아니지만, 맞는 코드가 없어 현재 `invalid-response`로 반환한다. 사용자가 직접 정한 사용 한도에 도달한 경우와 데이터 보관 설정이 맞지 않는 경우가 여기에 해당한다. 다시 보내도 해결되지 않으므로 화면에서 구분하는 편이 좋다.
- 추가되지 않아도 동작에는 문제가 없으며, 문구로 구분된다.

## 3. `evidence[].note`가 빈 문자열일 수 있음을 명시

- 대상: `src/shared/ai.ts`의 `AttachmentEvidence.note`, `src/panel/EvidenceDetails.tsx`
- 요청: `note`에 `reason`과 같은 주석을 추가하고, 패널은 `note`가 빈 첨부의 설명을 비워 두지 않고 "표시할 설명이 없습니다."와 같이 안내한다.
- 이유: `src/ai/evidence.ts`가 텍스트와 DXF 요약 첨부의 원문에 없는 숫자가 있는 문장을 숨긴다. 모두 숨기면 빈 문자열이 된다. 현재 패널은 파일 이름만 표시한다.
