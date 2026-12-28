# 총괄 인계: Claude Opus 오케스트레이터 전환 (2026-12-28)

- **새 총괄(Orchestrator)**: Claude Opus (`aip-opus`, `agents` 탭)
- **이전 총괄**: Antigravity Gemini 4 Neon (`aip-lead`, `wF:p6`)
- **사용자 지시 원문 요약**:
  1. 유닛 테스트와 코드 리뷰를 강도 높게 수행한다.
  2. 오케스트레이션을 다시 Claude Opus로 넘긴다.
  3. 테스트·리뷰·LLM 품질 검증 전용 에이전트들을 띄워 남아 있는 하드코딩, 코드 정합성(integrity), LLM 출력 품질을 다각도로 개선한다.
  4. 테스트 케이스, 엣지 케이스, 예외 처리 등 다양한 방식으로 철저히 검증한다.
  5. **자동 승인 지시**: 사용자가 별도로 allow/accept를 누르지 않아도 멈추지 말고 끝까지 자율적으로 진행한다 (`--dangerously-skip-permissions` 적용됨).

> **절대 유지할 안전 규칙**: `fixtures/private/` 원본은 절대 수정·커밋하지 않으며 좌표/원문도 공개 저장소에 남기지 않는다. 강제 push(`--force`)는 금지한다.

---

## 1. 현재 저장소 상태 (`main` = `origin/main` = `2584bda`)

- **PR #1 ~ #9 전원 `main` 병합 완료**, 열린 PR 0개, 임시 브랜치 정리 완료.
- **검증 상태**:
  - `npm run check`: 54개 테스트 스위트, 644개 단위 테스트 통과 (`tsc --noEmit` 통과)
  - `npm run e2e`: Playwright Electron E2E 3/3 통과
  - `npm run package`: `release/mac-arm64/AI Pattern.app` 최신 빌드 완료
- **최근 핵심 변경사항 (PR #8, #9)**:
  - **필수 패턴 전문 지식·정합성 규칙서**: `src/ai/pattern-rules.md` + `src/ai/rules.ts` (모든 LLM 호출의 시스템 프롬프트 최상단 주입, `scripts/build-electron.mjs`에서 `dist-electron/pattern-rules.md`로 복사).
  - **GPT → Gemini 4 Neon 자동 폴백**: `src/ai/agy-cli.ts`, `src/ai/fallback.ts`, `src/ai/cli-path.ts`, `electron/services.ts` (`codex` CLI가 `rate-limited` / `no-credit` / `missing-key`일 때 `agy --model gemini-4-neon-high`로 자동 전환).
  - **Figma 하드코딩 전면 제거 & 동적 진단/해결안**: `src/panel/symptomCopy.ts`, `src/panel/solutionCopy.ts` 삭제. `SymptomAnalysis`, `SolutionProposal`, `SolutionAdvice`, `SolutionCard`를 동적 구조로 개편하고 멀티턴 `history` 추가.
- **참고 (외부 쿼터)**: 현재 Mac의 Codex CLI (`gpt-6.2-sol`) 5시간 사용량이 소진된 상태이므로, 실측 LLM 검증 시 자동으로 `agy` (`gemini-4-neon-high`) 폴백 경로를 사용한다.

---

## 2. 이미 포착된 고가치 코드 리뷰·정합성 점검 포인트

Opus와 리뷰/테스트 에이전트가 최우선으로 파고들어야 할 구체적 이슈들이다.

1. **`knownNumbersSource`에 첨부 텍스트/PDF 추출 텍스트가 누락됨 (`src/ai/advisor.ts`, `src/ai/prompt.ts`, `src/ai/contract.ts`)**
   - 실측 `U4`(프롬프트 인젝션 첨부)에서 `500mm`가 첨부 파일 `work-order.txt`에만 있고 `context.question`에는 없자, `parseAnalysis`의 `filterNumbers`가 `intro` 첫 문장을 삭제해 `"또한 문서에 포함된..."`으로 어색하게 시작하는 결함이 확인됐다.
   - `advisor.ts`에서 `attachments.value.texts`와 PDF 추출 텍스트(`onExtractedText`)까지 `knownSource`에 합산해야 하며, `21.55mm` vs `21.5mm` vs `21.6mm` vs `2.2cm` 반올림 오차 허용도 검증해야 한다.
2. **`agy-cli.ts`의 오류 메시지 오염 및 예외 처리 (`src/ai/agy-cli.ts`, `src/ai/cli-result.ts`)**
   - `agy-cli.ts`가 `cli-result.ts`의 `mapErrorMessage`를 재사용해, Gemini(`agy`) 한도 초과·오류인데도 `"GPT 사용 한도에 도달..."` / `"Codex CLI..."` 메시지가 노출된다.
   - `agy` 프로세스의 비정상 JSON, stderr 혼합, 빈 `structured_output`, `E2BIG`(매우 큰 프롬프트로 인한 argv 한계), 이미지 첨부 시 `--add-dir` 동작, 타임아웃·취소 경합 등 엣지 케이스를 점검·보강해야 한다.
3. **LLM 출력의 코드 레벨 정합성 강제(Deterministic Guardrails) 강화 (`src/ai/contract.ts`, `src/app/solutions.ts`, `src/core/solutions.ts`)**
   - 프롬프트 규칙서(`pattern-rules.md`)에만 의존하지 말고, 코드 차원의 결정론적 검증을 강화한다:
     - `filterNumbers`로 `description`의 모든 줄이 지워져 빈 배열이 되는 엣지 케이스 방어.
     - `narrow-neck`이 역방향 패턴(`neckTotal < collarLength`)에서 `|neckTotal - collarLength|`를 악화시키는 경우의 검증/경고 처리.
     - `src/core/solutions.ts`의 `"앞트임의 길이와 위치를 확인해 주세요."` 등 남은 하드코딩 문구/가정 점검.
     - `src/app/conversation.ts`의 v1 → v2 스냅샷 호환성 또는 손상된 저장 파일 처리 점검.
     - `src/panel/ErrorNotice.tsx`, `src/panel/ApiKeyDialog.tsx` 등의 남아 있는 문구·하드코딩 점검(Codex + Gemini 폴백 안내 반영).
4. **LLM 출력 품질·다양성·정합성 정량 평가 체계 구축**
   - 다양한 DXF(`fixtures/private/` 복사본 + 합성 정상/역방향/동일길이/극소치수 DXF), 다양한 질문(카라/어깨/암홀/반대방향/멀티턴 후속 질문/cm·inch 단위 혼용/이미지·PDF·텍스트 첨부), 무리한·모순·인젝션 요청을 체계적으로 평가해 프롬프트·규칙서·후처리 품질을 끌어올린다.

---

## 3. 에이전트 편성 (`agents` 탭 `wF:t2`)

모든 에이전트는 사용자의 현재 탭(`wF:t3`)을 건드리지 않고 `agents` 탭(`wF:t2`)에 배치되며, `--dangerously-skip-permissions`로 무중단 실행된다.

| 이름 | 패널 ID | 종류 / 모델 | 역할 |
|---|---|---|---|
| `aip-opus` | `wF:p9` | `claude` (`opus`, `high`) | **총괄 오케스트레이터**. 3개 전문 에이전트를 지휘·취합하고, TDD로 수정·커밋·PR·최종 검증을 총괄한다. |
| `aip-reviewer` | `wF:pA` | `agy` (`gemini-4-neon-high`) | **엄격한 코드 리뷰 & 하드코딩/정합성 감사**. `src/`·`electron/` 전수 리뷰 후 구체적 결함·하드코딩·정합성 리스크 목록 작성. |
| `aip-tester` | `wF:pB` | `agy` (`gemini-4-neon-high`) | **유닛 테스트·엣지 케이스·예외 처리 전문**. 누락된 경계 조건, 예외 경로, 상태 전이, 파서/기하/IPC/AI 계약 테스트 보강안 및 테스트 코드 작성. |
| `aip-llm-qa` | `wF:pC` | `agy` (`gemini-4-neon-high`) | **LLM 품질·다양성·적대적 정합성 평가**. 규칙서·프롬프트·후처리 검증 및 다양한 입력/엣지 케이스 실측(순차 호출로 rate-limit 방지), 품질 개선안 도출. |

## 4. Opus 오케스트레이터 실행 절차

1. 3명의 전문 에이전트(`aip-reviewer`, `aip-tester`, `aip-llm-qa`)의 진행 상태를 `herdr agent get` / `herdr agent read`로 모니터링하고 결과를 수합한다.
2. 발견된 결함·하드코딩·정합성 허점을 우선순위별로 정리해 **실패하는 테스트를 먼저 작성(TDD)**하고 수정한다. (충돌 방지를 위해 파일 수정은 Opus가 조율하거나 영역을 명확히 분리해 진행한다.)
3. `aip-tester`를 통해 `src/ai/`, `src/core/`, `src/panel/`, `src/app/`, `electron/` 전반의 유닛 테스트·엣지 케이스·예외 처리 커버리지를 대폭 강화한다.
4. `aip-llm-qa`로 개선 전·후 LLM 출력 품질과 정합성을 비교 검증한다.
5. 모든 작업 단위를 Conventional Commits(`Co-Authored-By` 포함)로 커밋하고 `npm run check`, `npm run e2e`, `npm run package`를 통과시킨 뒤 작업 완료 에이전트 패널을 정리하고 사용자에게 최종 보고한다.
