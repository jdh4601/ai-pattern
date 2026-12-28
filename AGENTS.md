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
| `src/ai/`, `electron/` | AI 연결(Codex CLI · Claude API)과 메인 프로세스 | 통합 담당 (이전: aip-ai) |

## 규칙

- 자기 폴더만 수정한다. 계약 변경과 의존성 추가는 `docs/contract-requests/<이름>.md`에 요청한다.
- 실패하는 테스트를 먼저 작성한다. 커밋 전에 `npm run check`를 통과시킨다.
- 자기 브랜치에만 커밋한다. push, `main` 병합, 다른 worktree 수정은 하지 않는다.
- Conventional Commits를 사용하고, 마지막 줄에 자기 모델의 `Co-Authored-By`를 적는다.
- `any` 금지, 불변 데이터, 함수 50줄 이하, 파일 400줄 이하를 목표로 한다. 사용자 입력 오류는 `Result`로 반환한다.
- 화면 문구는 한국어다. 색만으로 상태를 표시하지 않는다.
- 실제 패턴은 `/Users/jayden/Developer/ai-pattern/fixtures/private/`에 있다. aip-core와 aip-ai만 읽을 수 있고, 내용이나 좌표를 커밋하지 않는다. 저장소는 공개 상태다.
- 이 파일에 접근하는 테스트는 폴더가 없으면 건너뛴다.
- 같은 오류가 두 번 반복되면 멈추고 보고한다.
- 작업을 마치면 `STATUS <이름> <번호>: done|blocked, <요약>, <커밋>`으로 보고한다.

## 명령

| 명령 | 하는 일 |
|---|---|
| `npm start` | 빌드하고 앱을 연다 |
| `npm run check` | 타입 검사와 단위 테스트 |
| `npm run e2e` | 빌드하고 실제 데스크톱 창에서 전체 흐름을 테스트한다. 가짜 Codex CLI를 사용한다 |
| `npm run package` | `release/mac-arm64/AI Pattern.app`을 만든다. 이 Mac에서만 쓰는 임시 서명이다 |

API 키가 없으면 이 Mac에 로그인된 Codex CLI(GPT Sol 6.2, `gpt-6.2-sol`)를 사용한다. 설정에 Claude API 키를 등록하면 Claude API(Opus)를 사용한다.
