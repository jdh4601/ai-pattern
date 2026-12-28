# aip-ai 계약 요청

## 1. `reason`이 빈 문자열일 수 있음을 명시

- 대상: `src/shared/ai.ts`의 `SymptomAnalysis.symptoms[].reason`, `SolutionProposal.reason`
- 요청: `/** 숫자가 있는 문장은 제거된다. 모두 제거되면 빈 문자열이다. */`와 같은 주석 추가
- 이유: 설계 6절에 따라 `src/ai/reason.ts`가 숫자나 단위가 있는 문장을 제거한다. `aip-panel`은 빈 문자열일 때 설명 영역을 표시하지 않아야 한다.

## 2. `AiErrorCode`에 `request-rejected` 추가

- 이유: 원인을 알 수 없는 HTTP 400은 응답 형식 오류가 아니지만, 맞는 코드가 없어 현재 `invalid-response`로 반환한다. 사용자가 직접 정한 사용 한도에 도달한 경우와 데이터 보관 설정이 맞지 않는 경우가 여기에 해당한다. 다시 보내도 해결되지 않으므로 화면에서 구분하는 편이 좋다.
- 추가되지 않아도 동작에는 문제가 없으며, 문구로 구분된다.
