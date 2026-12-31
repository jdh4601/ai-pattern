# ai-pattern

패턴사가 DXF를 열고 AI에 묻고 수정안을 골라 새 DXF로 저장하는 macOS 앱이다.

먼저 읽을 문서: `docs/superpowers/specs/2026-12-28-ai-pattern-design.md`, `docs/superpowers/plans/2026-12-28-parallel-agents.md`

## 폴더와 담당

| 폴더 | 책임 | 담당 |
|---|---|---|
| `src/shared/` | 공통 타입과 표시 규칙. 폴더 사이의 계약 | 통합 담당 |
| `src/app/`, `e2e/` | 화면 연결, 상태, 전체 흐름 테스트 | 통합 담당 |
| `src/core/` | DXF와 치수 계산. React, DOM, Node API 금지 | aip-core |
| `src/canvas/` | 도면과 도구 | aip-canvas |
| `src/panel/` | 대화 패널과 창 | aip-panel |
| `src/history/` | 도면 왼쪽의 수정 이력 창과 표시 형식 | 통합 담당 |
| `src/ai/`, `electron/` | AI 연결(Codex CLI · Gemini CLI · Claude API)과 메인 프로세스 | 통합 담당 (이전: aip-ai) |

## 규칙

- 자기 폴더만 수정한다. 계약 변경과 의존성 추가는 `docs/contract-requests/<이름>.md`에 요청한다.
- 실패하는 테스트를 먼저 작성한다. 커밋 전에 `npm run check`를 통과시킨다.
- 자기 브랜치에만 커밋한다. push, `main` 병합, 다른 worktree 수정은 하지 않는다.
- Conventional Commits를 사용하고, 마지막 줄에 자기 모델의 `Co-Authored-By`를 적는다.
- `any` 금지, 불변 데이터, 함수 50줄 이하, 파일 400줄 이하를 목표로 한다. 사용자 입력 오류는 `Result`로 반환한다.
- `README.md`(영어)와 `README.ko.md`(한국어)는 내용이 같다. 하나를 고치면 다른 하나도 고친다.
- 화면 문구는 한국어다. 색만으로 상태를 표시하지 않는다.
- 실제 패턴은 `/Users/jayden/Developer/ai-pattern/fixtures/private/`에 있다. aip-core와 aip-ai만 읽을 수 있고, 내용이나 좌표를 커밋하지 않는다. 저장소가 공개되어 있으므로 반드시 지킨다. 사용자가 공개를 승인한 패턴은 `templates/`에 있는 11개뿐이다(2026-12-30). 여기에 새 패턴을 넣을 때도 사용자의 승인을 받는다.
- 이 파일에 접근하는 테스트는 폴더가 없으면 건너뛴다.
- 같은 오류가 두 번 반복되면 멈추고 보고한다.
- 작업을 마치면 `STATUS <이름> <번호>: done|blocked, <요약>, <커밋>`으로 보고한다.

## 명령

| 명령 | 하는 일 |
|---|---|
| `npm start` | 빌드하고 앱을 연다 |
| `npm run check` | 타입 검사와 단위 테스트 |
| `npm run e2e` | 빌드하고 실제 데스크톱 창에서 전체 흐름을 테스트한다. 가짜 Codex CLI를 사용한다 |
| `npm run package` | `release/mac-arm64/AI Pattern.app`을 만든다. 이 Mac에서만 쓰는 임시 서명이다. Dock 아이콘이 이 앱을 열기 때문에, `main`에 병합한 뒤 다시 실행해야 새 기능이 보인다. 앱을 종료한 상태에서 실행한다 |

API 키가 없으면 이 Mac에 로그인된 Antigravity CLI(`agy`, `gemini-helium-medium`)를 사용한다. `agy`를 쓸 수 없으면(미설치, 로그아웃, 한도 초과, 모델 사용 불가) Codex CLI(GPT Sol 6.2, `gpt-6.2-sol`)로 자동 전환한다. 모델은 `src/ai/agy-cli.ts`의 `AGY_MODEL`에서 바꾼다. 설정에 Claude API 키를 등록하면 Claude API(Opus)를 사용한다.

## 주요 파일

| 하려는 일 | 볼 파일 |
|---|---|
| 화면 동작 수정(파일, 질문, 첨부, 내보내기, 설정, 대화 기록) | `src/app/hooks/use*.ts`. 공유 상태와 늦은 응답 처리는 `useScreen.ts` |
| 원형으로 시작 | `src/app/TemplateDialog.tsx`, `src/app/hooks/useTemplates.ts`. 앱에 포함된 `templates/`와 앱 데이터 폴더의 `templates`(사용자가 추가한 원형)에서 DXF를 읽는다(`electron/dxf-files.ts`). 카드의 조각 배치는 `src/canvas/preview-layout.ts` |
| 치수를 계산할 수 없는 패턴의 질문 | `src/app/lines.ts`가 선의 위치, 모양, 길이를 AI에 전달한다. 이런 패턴에서는 목과 카라를 수정할 수 없다 |
| 도면마다 AI가 제안할 수 있는 수정 | `src/app/abilities.ts`가 작은 조정을 시험해 되는 것만 알리고, `src/ai/prompt.ts`의 `possibleChanges`가 목록을 만든다. 수정 종류를 추가하면 `src/shared/pattern.ts`의 `Adjustment`, `contract.ts`, `electron/ipc-schemas.ts`, `src/app/snapshot.ts`도 함께 고친다 |
| 암홀, 품, 소매통 수정 | `src/core/armhole*.ts`, `src/core/width*.ts`. 소매통에 맞춰 소매산 높이를 정하는 코드는 `src/core/fit/sleeve-width.ts`, 몸판 품에 맞추는 코드는 `src/core/fit/body-width.ts` |
| 기장 수정 | `src/core/hem.ts`. 다트와 노치를 피한 높이에서 도면을 늘리거나 줄인다. 바꿀 수 없는 이유는 `lengthProblem`이 정한다. 소매는 옆선이나 부리 끝이 3° 넘게 꺾이면 `cuff.ts`가 옆선을 따라 부리를 옮기고 새 부리 폭을 알린다 |
| 조각의 위아래 방향 | `src/core/orientation.ts`. 가로로 그린 도면도 좌표를 돌리지 않고 위쪽 방향(`up`)만 정한다. 이름이나 `CATEGORY`로 종류를 아는 조각만 모양으로 확정한다. 그 밖에는 사용자가 `src/app/PieceStatusDialog.tsx`에서 확인하기 전까지 수정하지 않는다. 식서선의 시작과 끝만 보고 위를 정하지 않는다. 다른 조각을 근거로 추정한 방향(`convention`)도 화면에서 한 번에 확인받은 뒤에만 수정을 허용한다. 근거가 자기 모양이나 식서선뿐이면 `upHint`에 적는다. 같은 조각의 다른 사이즈에서 받은 답과 `CATEGORY`는 `other-sizes.ts`가 이어 쓴다 |
| 파일마다 사용자가 확인한 내용 저장 | `electron/file-notes.ts`. DXF에는 쓰지 않고, 파일 내용의 해시로 앱 데이터에 저장한다. 내보낸 파일의 해시에도 복사한다. 버전 번호가 있으며 모르는 항목은 지우지 않는다 |
| 조각 종류 판별(앞판, 소매, 바지, 부속) | `src/core/piece-kind.ts`. 이름과 `CATEGORY`가 다르면 정하지 않는다 |
| 봉제선의 짝과 길이 비교 | `src/core/seams/`. 짝 찾기와 질문은 `pairs.ts`, 길이가 맞는 짝 제안은 `options.ts`, 사용자가 확인한 짝은 `confirmed.ts`, 확정하기 전에 확인할 내용과 짝 삭제는 `caution.ts`, 수정 전후 비교는 `check.ts`, 원본 도면과의 비교는 `since.ts`, 옆선 꺾임의 거절은 `sharp.ts`, 검사하지 않는 후드·커프스·허리단은 `unchecked.ts`. 이음각은 `PatternSession.baseline`의 원본 도면과 비교한다. 확신할 수 없으면 짝짓지 않고 후보를 돌려준다. 화면은 `src/core/index.ts`의 `seamEngine`을 쓴다. 확인한 짝은 조각의 점 순서로 기록해 `OpenOptions.seamPairs`에 넣고 `file-notes.ts`에 저장한다 |
| 파일 단위(mm, cm, inch) | `src/core/pattern.ts`의 `unitsInDoubt`. METRIC인데 가장 큰 조각이 150mm보다 작으면 묻는다 |
| 수정 이력과 실행 취소·다시 실행 | `src/app/versions.ts`, `src/app/state.ts`, `src/app/hooks/useVersionHistory.ts`. 화면은 `src/history/VersionHistoryPanel.tsx`, 파일 저장은 `electron/version-history.ts` |
| 배포한 뒤 계산 결과 바꾸기 | 같은 수정의 도면이나 거절 기준이 달라지면 `src/shared/version-history.ts`의 `CALCULATION_VERSION`을 올리고, 배포한 버전의 규칙을 `src/core/rules.ts`에 남긴다. 저장된 이력은 기록된 버전의 규칙으로 다시 계산한다. 배포한 커밋에서 `src/qa/history-compat.ts`로 만든 이력을 새 코드로 재생해 DXF가 같은지 확인한다. 버전이 없는 이력은 `src/core/legacy-v1/`이 계산하며, 이 폴더가 import하는 공용 파일(`geometry.ts`, `outline.ts`, `transform.ts` 등)의 동작은 바꾸지 않는다 |
| 저장된 대화의 형식 변경 | `src/app/snapshot.ts`. 버전을 올리고 이전 버전을 변환한다. 모든 답변을 `log`에 저장하며, DXF가 없거나 다른 파일이 열려 있으면 `conversation.ts`가 읽기 전용으로 연다 |
| 답변 방식 수정 | `src/ai/prompt.ts`의 `ANALYSIS_SYSTEM`. 답변은 자유로운 글로 쓰고, 카드는 누를 수 있는 항목(도면 수정, 되묻기)에만 쓴다. `advisor.ts`의 `withoutDeadEnds`가 나머지를 본문으로 옮긴다 |
| 답변의 마크다운 표시(굵게, 목록, 표) | `src/panel/Markdown.tsx`. 링크, 이미지, HTML은 일부러 표시하지 않는다. 수치 검사에서 마크다운 구조를 지키는 코드는 `src/ai/reason.ts`의 `keepSentences` |
| 도면에서 여러 영역 선택(Shift + 드래그) | `src/canvas/selection.ts`의 `resolveDragSelection`, 공통 함수는 `src/shared/selection.ts`. 입력창의 표시와 줄바꿈은 `src/panel/selectionLayout.ts`, 보낸 말풍선은 `src/panel/QuestionBubble.tsx` |
| 여러 해결안 비교 | `src/canvas/CompareView.tsx`, `compare-layout.ts`. 조각별 같은 배율과 위치에서 수정 전후를 비교하고 선택한 안으로 돌아간다 |
| 도면 위 해결안 검토와 배율 조절 | `src/canvas/ReviewOverlay.tsx`, `src/canvas/review-layout.ts`, `src/canvas/review-obstacles.ts`, `src/canvas/review-focus.ts`, `src/canvas/ZoomControls.tsx`. 바뀐 선 옆 결정 상자(Enter로 적용 및 포커스 가드), 아래쪽 탐색 막대, 오른쪽 아래 배율·전체 보기 조절을 담당한다 |
| 조각 지정 창 | `src/panel/PieceDialog.tsx`. 앱(`src/app/Dialogs.tsx`)이 넘긴 `renderPieceDrawing`으로 조각별 그림을 보여 주고, 목록만 스크롤하며 선을 조각별로 묶어 표시한다 |
| 이전 대화 표시 | `src/app/view.ts`의 `toPastBlocks`, `src/panel/PastConversation.tsx` |
| 프롬프트와 패턴 규칙 수정 | `src/ai/prompt.ts`, `src/ai/pattern-rules.md` |
| AI에게 지식 추가(용어, 현장 관행) | `src/ai/knowledge/`에 `# 제목`으로 시작하는 md 파일을 넣는다. 매 질문에 모두 전달되므로 짧게 쓴다. 반드시 지켜야 하는 규칙은 `pattern-rules.md`에 쓴다 |
| AI 응답 형식 검사 | `src/ai/contract.ts` |
| AI가 쓴 수치 검사 | `src/ai/check-numbers.ts`, `evidence.ts`, `quantities.ts`. 앱의 치수, 질문, 첨부에 없는 수치는 화면에 표시하지 않는다 |
| 답변을 쓰는 동안 화면에 표시(스트리밍) | `src/ai/draft.ts`가 완성되지 않은 JSON에서 본문을 읽고, `advisor.ts`의 `createDraftReader`가 수치 검사를 통과한 문장만 내보낸다. 화면은 `src/panel/StreamingAnswer.tsx`, 타자 효과는 `typedText.ts` |
| 답변이 시작되기 전에 보이는 "살펴보는 순서" | `src/ai/thinking.ts`. `agy`는 모델의 생각을 내보내지 않으므로 빠른 모델(`gemini-helium-low`)에 짧은 메모를 따로 받는다. 원인이나 수정 방법은 쓰지 않게 하고, 답변의 첫 문장이 나오면 멈춘다. 화면은 `src/panel/ThinkingNote.tsx` |
| 모델 컨텍스트 사용량 표시 | `src/ai/usage.ts`가 Codex·Gemini·Claude 응답의 보고된 토큰 사용량을 읽고, `electron/ipc-schemas.ts`의 `contextUsage`로 검사해 화면에 넘긴다. `agy`는 전체 크기를 알려 주지 않아 공식 문서의 값을 쓴다. 화면은 `src/panel/ContextGauge.tsx` |
| CLI 실행, 시간 제한, 취소 | `src/ai/cli-process.ts`. Codex는 `cli.ts`(스트리밍은 `codex-server.ts`), Gemini는 `agy-cli.ts`, 전환 조건은 `fallback.ts` |
| CLI 오류 문구 | `src/ai/cli-result.ts`와 `agy-cli.ts`의 오류 표 |

`codex app-server`에는 사용자 설정을 무시하는 옵션이 없다. 따라서 `codex-server.ts`가 사용자의 도구 서버를 모두 끄고, 남은 도구가 없는지 확인한 뒤에만 질문을 보낸다. 확인에 실패하거나 도구가 쓰이면 `codex exec`로 다시 묻는다. 이 검사를 완화하지 않는다.

Gemini CLI에는 도구를 끄는 옵션이 없다. 따라서 `agy-cli.ts`가 명령 실행, 파일 읽기와 쓰기, 웹 접근을 권한 설정으로 거부하고, 이미지를 첨부했을 때만 임시 이미지 폴더를 읽게 한다. 이 설정을 완화하지 않는다.
