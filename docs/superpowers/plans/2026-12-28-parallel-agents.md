# herdr 병렬 구현 계획

> **For agentic workers:** 자기 역할의 작업만 수행한다. 각 작업은 실패하는 테스트, 구현, 통과 확인, 커밋 순서로 진행한다.

**Goal:** ai-pattern macOS 앱을 네 모델이 나누어 구현하고, 다른 모델이 교차 검토한다.

**Architecture:** 통합 담당이 공통 타입과 폴더 사이의 함수 형식을 먼저 고정한다. 이후 네 에이전트가 각자의 git worktree와 폴더에서 동시에 작업한다. 통합 담당만 `main`에 병합한다.

**Tech Stack:** Electron, React, TypeScript strict, Jest, Playwright, `@anthropic-ai/sdk`

**Spec:** `docs/superpowers/specs/2026-12-28-ai-pattern-design.md`

DXF와 AI 시험의 세부 작업은 `2026-12-28-risk-trial.md`를 따른다.

## 역할

| 이름 | 모델 | 브랜치 | 수정하는 폴더 | 검토 대상 |
|---|---|---|---|---|
| 통합 담당 | Opus 5.6 (현재 세션) | `main` | `src/shared/`, `src/app/`, `e2e/`, 설정, 문서 | 전체 병합 |
| `aip-core` | GPT-6.3 Astra, high | `agent/core` | `src/core/` | `electron/`, `src/ai/` |
| `aip-canvas` | Gemini 4 Neon, high | `agent/canvas` | `src/canvas/` | `src/panel/` |
| `aip-panel` | Sonnet 5.6, high | `agent/panel` | `src/panel/` | `src/canvas/` |
| `aip-ai` | Opus 5.6, high | `agent/ai` | `electron/`, `src/ai/` | `src/core/` |

## 작업

### 통합 담당
1. Electron, React, Jest, Playwright 설정과 의존성 설치
2. `src/shared/`에 공통 타입, 상태 전이, 디자인 값, 메인 프로세스 호출 형식 정의
3. Figma 11개 화면, 아이콘, 색상, 글꼴, 간격을 `design-ref/`에 추출 (git 제외)
4. 병합, 전체 흐름 테스트, Figma 비교, `.app` 생성

### aip-core
1. 원본 줄을 보존하는 DXF 읽기·쓰기
2. 단위, 사이즈, 조각 판독과 11개 파일 비교
3. 목둘레, 어깨선, 암홀, 카라 치수
4. 해결안 3개, 도형 검사, 저장 후 재확인
5. 드래그한 영역 안의 선 찾기, 끝점·교점·중점 계산

### aip-canvas
1. 도면, 격자, 눈금자, 확대와 이동
2. 사각형 드래그 선택과 강조 표시
3. 길이, 줄자, F1~F4 맞춤
4. 해결안의 원래 선과 바뀐 선, 확대 그림
5. 도구 막대, 상태 표시줄, 비활성 도구 안내

### aip-panel
1. 대화 머리, 질문 입력, 선택 표시, 첨부 메뉴
2. 증상 4개와 확인할 점
3. 해결안 비교와 돌아가기, 적용 완료(버튼 없음)
4. 내보내기 창 2개, 조각 지정, API 키 설정
5. 불러오는 중, `연결 실패`, 다시 보내기

### aip-ai
1. Claude API 응답 형식과 오류 구분
2. 이미지, PDF, 텍스트 첨부를 모두 판단 근거로 전달
3. API 키 암호화 보관, 파일 열기와 새 이름 저장
4. 실제 macOS 메뉴, 창, 대화 기록 저장
5. 화면 코드에 필요한 함수만 공개하는 연결부

## 순서

| 단계 | 동시에 진행하는 작업 | 다음 단계로 가는 조건 |
|---|---|---|
| 1. 시험과 기반 | `aip-core` 1~4, `aip-ai` 1~2, 통합 담당 1~3 | 폴로 수치 일치, DXF 재확인 통과, 공통 타입 확정, 실제 AI 응답 확인 |
| 2. 구현 | 네 에이전트의 남은 작업 | 각 브랜치의 테스트와 타입 검사 통과 |
| 3. 교차 검토 | 역할 표의 검토 대상 | 심각한 문제 수정 |
| 4. 통합 | 통합 담당 | 설계 8절의 완료 기준 통과 |

1단계에서 DXF나 AI 시험이 실패하면 2단계를 시작하지 않고 사용자에게 알린다. API 로그인이 준비되지 않으면 실제 AI 확인만 미완료로 남기고, 나머지 작업은 저장된 응답으로 계속한다.

## 규칙

- 다른 담당의 파일을 수정하지 않는다. 공통 타입 변경은 `docs/contract-requests/<이름>.md`에 이유와 함께 적는다.
- 의존성은 통합 담당만 추가한다.
- 에이전트는 자기 브랜치에만 커밋하고 push하지 않는다.
- 승인 창이 뜨면 통합 담당이 내용을 확인한다. 삭제, 외부 전송, 권한 확대는 사용자에게 묻는다. 권한 검사를 모두 끄는 옵션은 사용하지 않는다.
- 실제 패턴 DXF는 `aip-core`, `aip-ai`, 통합 담당만 읽는다. 나머지는 직접 만든 샘플을 사용한다.
- 같은 오류가 두 번 반복되면 멈추고 원인을 보고한다.
- 작업이 끝나면 `STATUS <이름> <번호>: done|blocked, <요약>, <커밋>` 형식으로 보고한다.

## 실행 구성

herdr에 `ai-pattern` 작업 공간과 `agents` 탭을 만들고 네 창을 배치한다. worktree는 `/Users/jayden/Developer/ai-pattern-worktrees/{core,canvas,panel,ai}`에 둔다.

| 이름 | 실행 인자 |
|---|---|
| `aip-core` | `codex -m gpt-6.3-astra -s workspace-write -a on-request` |
| `aip-canvas` | `agy --model gemini-4-neon-high --mode accept-edits` |
| `aip-panel` | `claude --model claude-sonnet-5-6 --effort high --permission-mode acceptEdits` |
| `aip-ai` | `claude --model claude-opus-5-6 --effort high --permission-mode acceptEdits` |
