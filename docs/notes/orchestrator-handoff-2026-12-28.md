# 총괄 인계 (2026-12-28)

새 총괄: Antigravity, Gemini 4 Neon (`aip-lead`). 이전 총괄은 Claude Opus였고 사용량이 부족해 교체했다.
먼저 읽을 문서: `AGENTS.md`, `docs/superpowers/specs/2026-12-28-ai-pattern-design.md`, 이 문서.

## 사용자가 정한 것
- Figma 최신 화면을 그대로 구현한다. 적용 후 화면에는 버튼이 없다. 실행 취소는 ⌘Z, 내보내기는 ⌘E 메뉴로만 한다.
- 조정량 제한은 없다. 이미지, PDF, 텍스트 등 모든 첨부를 동의 창 없이 AI에 보내 판단에 활용한다.
- AI 연결에 실패하면 "연결 실패"를 표시하고 중단한다. 다른 AI로 자동 전환하지 않는다.
- 샘플 DXF는 git에 올리지 않는다. 저장소는 공개 상태다.
- 에이전트의 승인 요청은 총괄이 내용을 본 뒤 승인한다. 총괄 자신의 승인 요청은 사용자가 답한다.
- **새 결정: 앱의 AI를 Claude Sonnet 대신 GPT Sol 6.2(`gpt-6.2-sol`)로 연결한다.**

## 사용자에게 먼저 물어볼 것
- GitHub push. 이전 push 요청은 이미 수행했고, 이후 커밋을 올릴지에는 아직 답이 없다. 강제 push는 하지 않는다.
- 삭제, 외부 전송, 권한 확대. 에이전트의 전체 권한 검사를 끄는 옵션은 쓰지 않는다.

## 현재 상태
- `main`에 canvas, panel, ai의 교차 검토 수정이 병합됐다. 테스트 587개 통과. E2E 3개는 ai 병합 전에 통과했으므로 다시 실행해야 한다.
- `aip-core`(codex)가 `agent/core`에서 작업 중이다. 첫 커밋 13ee3c6은 검토를 마쳤지만 병합 전이다. 남은 일: 좌표 정밀도, 부속 조각 오류, Size 표기 없음, 교차 검사 속도, 한글 이름과 BOM, `unsupported-pattern` 적용, 골선 표시 없는 반쪽 카라 차단, 실제 파일 11개 결과표.
- `release/mac-arm64/AI Pattern.app`은 이번 수정 전에 만든 것이다.

## 할 일
1. `aip-core`가 끝나면 diff를 검토하고 병합한다. `npm run check`, `npm run e2e`를 실행한다.
2. GPT Sol 6.2를 연결한다(아래 참고). 실패하는 테스트를 먼저 작성한다.
3. 실제 파일의 복사본으로 전체 흐름을 실행한다. 원본이 바뀌지 않았는지 확인한다.
4. `npm run package` 후 완성된 앱에서 열기, 질문, 저장을 확인한다. 저장과 열기는 완성된 앱에서 아직 확인하지 않았다.
5. 결과를 사용자에게 보고하고 push 여부를 묻는다.

## GPT Sol 6.2 연결
확인한 것: 이 Mac의 Codex CLI 0.179.0은 ChatGPT 계정으로 로그인되어 있다. 아래 명령이 형식에 맞는 JSON을 약 5초 만에 반환했다. 짧은 문장으로만 시험했고 실제 질문과 첨부는 시험하지 않았다.

    codex exec -m gpt-6.2-sol -s read-only --skip-git-repo-check --ephemeral --ignore-user-config --output-schema schema.json --json "<질문>" </dev/null

- 답은 `item.completed`의 `agent_message` 텍스트, 완료는 `turn.completed`로 온다.
- 기존 Claude CLI 코드: `src/ai/{cli,cli-result,cli-path,advisor}.ts`, `electron/{services,ai-service}.ts`. 프롬프트(`prompt.ts`), 검증(`contract.ts`, `evidence.ts`, `reason.ts`)은 그대로 쓴다. AI는 수정 종류와 양만 제안하고 치수는 앱이 계산한다.
- `codex exec`는 셸 도구를 가진 에이전트다. 첨부 내용의 지시로 파일을 읽지 못하게 도구를 꺼야 한다. `-s read-only`는 쓰기만 막는다. `codex features list`와 `--disable`로 가능한 방법을 확인하고, 끌 수 없으면 사용자에게 알린다. 작업 폴더는 앱 전용 빈 폴더로 한다.
- 이미지는 `-i`로 보낸다. PDF를 보내는 옵션은 `--help`에서 찾지 못했다. 텍스트 추출이나 페이지 이미지 변환이 필요하며, PDF를 조용히 빼면 안 된다.
- 긴 질문은 명령 인자 대신 표준 입력으로 보낸다. `OPENAI_API_KEY` 등 계정을 바꾸는 환경 변수는 CLI 환경에서 뺀다.
- 설정 창의 Claude 안내 문구, 설계 문서 6절, `AGENTS.md`, E2E의 가짜 CLI도 함께 바꾼다. 등록된 Anthropic API 키가 있을 때의 동작은 사용자에게 확인한다.

## 에이전트
- herdr의 `agents` 탭에 있다. `aip-core`는 codex, `aip-canvas`는 agy, `aip-ai`와 `aip-panel`은 Claude다.
- Claude 사용량이 거의 없으므로 `aip-ai`와 `aip-panel`에는 새 일을 주지 않는다. GPT 연결은 `aip-core`에 맡기거나 총괄이 직접 한다. 그때 `AGENTS.md`의 담당 표를 바꾼다.
- 사용법: `herdr agent prompt <이름> "<지시>"`, `herdr agent read <이름> --source visible`, `herdr agent get <이름>`. 사용자의 탭을 나누거나 포커스를 옮기지 않는다.
- 도구: `design-ref/wait_agents.sh`(대기), `design-ref/real.mjs`(실제 실행), `design-ref/packaged.mjs`(완성 앱 확인). git에서 제외된 폴더다. 경로를 확인한 뒤 사용한다.

## 최종 보고에 넣을 것
- 앞어깨선은 14.6으로 표시된다. Figma의 14.7은 반올림을 두 번 한 값이다.
- 재봉선이 따로 있는 파일은 볼 수만 있고 측정과 수정은 지원하지 않는다. 여러 샘플은 조각을 직접 지정해야 한다.
- 내보낸 DXF는 실제 CAD에서 열어 확인해야 한다.
- 앱 아이콘은 기본 아이콘이고, 서명은 이 Mac에서만 쓰는 임시 서명이다. 앱 파일 이름에 한글을 쓰면 실행 직후 종료되므로 `AI Pattern`을 유지한다.
- API 방식은 실제로 호출해 본 적이 없다.
- 이전 총괄이 에이전트의 폴더 신뢰 확인에 답했고, `aip-canvas`의 `grep`, `git log`, `npm test`, `git commit`, `git merge` 등은 해당 대화에서 계속 허용했다. `aip-ai`와 `aip-panel`은 자동 승인 모드로 표시되는데, 켠 경위는 확인하지 못했다.
