# 4계층 지식 주입 구조 비판적 평가 및 설계

## 1. 의견 A~F 평가 및 반박 (코드·실험·출처 근거)

| 항목 | 판단 | 실제 코드·실험·출처 근거 |
|---|---|---|
| **A. 성격 분리·주입 재설계** | **동의+보완** | 4계층 개념 분리는 타당하나, 현 아키텍처(`src/ai/advisor.ts:117-138`, `evidence.ts:19-33`)는 모든 입력을 단일 프롬프트+`knownNumbersSource`로 처리한다. 런타임 엔진 4개를 두기보다 **앱 선계산 컨텍스트(1·2·4계층) + 프롬프트/레지스트리(3계층)** 2경로로 수렴해야 지연(평균 20.9초)과 복잡도를 막는다. |
| **B. 1계층 선계산** | **결론 동의 / 근거 반박 #1** | **틀린 점**: "CLI 도구 차단 때문에 도구 호출 불가"는 Codex(`src/ai/codex-options.ts:5-11`, `codex-server.ts:52-56`)·Gemini(`agy-cli.ts:48-74`)에만 맞고, **Claude API(`src/ai/api.ts:17-25`)는 기술적으로 읽기 전용 도구 호출이 가능**하다. 그럼에도 선계산이 정답인 진짜 이유는 ① 3개 백엔드 공통 `SendRequest` 유지, ② 왕복 시 응답 2배 지연(40초+), ③ 스트리밍 수치 검증(`advisor.ts:60-73`)이 요청 전 확정된 `knownNumbersSource`를 전제하기 때문이다([PAL](https://arxiv.org/abs/2211.10435), [Anthropic Agents](https://www.anthropic.com/research/building-effective-agents)). |
| **C. 2계층 앱 우선·공유** | **방향 동의 / 함정 보완** | `src/core/piece-kind.ts:5-44`에 이미 `SL\d*`/`FR`/`BK`/`CO$` 판별과 `CATEGORY` 불일치 시 `null`(42행) 로직이 있다. **문제는 `toPatternContext`(`src/app/selection.ts:86`)가 `piece.name`만 보내고 판별한 `kind`/`role`을 AI에 안 넘겨 이미 해석이 끊겨 있다.** 또한 실험 결과 `kindOf("POLO CO1")=null`, `REGULAR TEESFCO=null`이다. 약어 정규식 표를 프롬프트에 복사하지 말고 **`src/core`가 SSOT로 판별한 `{name, kind, role, status, candidates}`만 전달**해야 한다. **`CO` 다의성 해법**: ① 이름+`CATEGORY`+형상(종횡비·대칭·길이) 일치 시만 확정, ② 복수·충돌(`src/core/pattern.ts:15-16`) 시 `ambiguous`로 넘겨 AI가 `clarification`·확인 요청, ③ 4계층 로컬 별칭 우선. |
| **D. 3계층 RAG 불필요·앱 계산** | **결론 동의 / 근거 반박 #2** | **틀린 점 2가지**: ① 전체 지식은 12KB가 아니라 **32.9KB**(현행 20.5KB + 초안 12.4KB)다(단, 이 규모도 벡터 RAG는 과설계이고 규칙 라우팅이 낫다, [Context Engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents)). ② "원단 신축률 입력처가 없다"는 전용 UI(M4) 기준으로는 맞으나 **질문·첨부 텍스트로 이미 입력 가능**하며 `knownNumbersSource`(`prompt.ts:120-126`, `advisor.ts:52-57`)가 그 수치를 허용한다. 공식 결과의 앱 계산 필수는 동의(`pattern-rules.md:95`, `evidence.ts:32-33`). |
| **E. 4계층 로컬·전송 동의** | **보안 동의 / 근거 반박 #3** | **틀린 점 2가지**: ① **"자료가 없다"는 틀림** — `electron/conversations.ts:42-93`과 `electron/version-history.ts:31-90`이 이미 파일 지문(`sha256`)·`{size, units}` 단위로 수정 이력을 `0o600` 로컬 저장 중(AI 미연결). ② 전송 대상은 GPT·Gemini뿐 아니라 **Claude API(`api.ts:15`, `electron/ai-service.ts:15-18`) 포함 3종**이다. 또한 `baseline-answers.md` Q1~Q8 실패 6/8건은 1·3계층 부족 탓이라 현 시점 최우선 가치는 4계층이 아니다. |
| **F. 빠진 요소 4개** | **3개 동의 / 근거 반박 #4** | **틀린 점**: **"앱이 지금 할 수 있는 일의 목록"은 이미 구현됨**(`src/app/abilities.ts:35-46`, `prompt.ts:138-151` `possibleChanges`). 진짜 빠진 것은 **왜 못 하는지(`piece.blocked`, `pattern.ts:119-120` 계산 후 미전달)**와 진단 절차·계층 충돌 우선순위·출처/확신도다. |

## 2. 1~4계층 상세 설계

| 계층 | 저장 위치·형식 | 사용 주체·시점 | 프롬프트 주입 예시 | 최소 시작 범위 | 주요 실패 사례 |
|---|---|---|---|---|---|
| **1. 기하·위상** | `src/core/` 계산 → `src/app/selection.ts` JSON | 앱이 질문 전 선계산, AI는 인용만 | `{"목둘레":461.5,"카라":439.8,"차이":-21.7,"카라_비율":"95.3%","시접_mm":10,"blocked":{"FR":"가로 식서"}}` | M0~M2 치수·차이·비율·시접·`blocked` 사유 | 가로 도면, 열린 외곽선, Layer 14 없는 파일 |
| **2. 용어·명명** | `src/core/piece-kind.ts`(TS SSOT) + `src/ai/knowledge/sewing-terms.md` | 앱이 파일 열 때 태깅, AI는 확인·구어 이해 | `{"name":"POLO CO1","kind":null,"status":"ambiguous","candidates":["collar","neckband"],"evidence":"CATEGORY 없음"}` | `kind/role/candidates` 전달 + `CO\d*`/`SFCO` 규칙 보강 | 숫자 조각명(`11`,`37`), 공장 독자 약어 오태깅 |
| **3. 도메인 룰·절차** | `src/ai/knowledge/*.md`(절차) + `src/ai/reference-numbers.ts`(심의 5종) + 라우터(`rules.ts`) | 앱이 질문 전 라우팅·응답 후 `[ref:ID]` 검증 | `03-neck-collar-rib.md` + `[일반기준] knit-neckband-jersey-ratio: 85~90%` | 검수 완료 md 4개 + 5종 ID 검증 + 키워드 라우팅 | 원단 신축·특수 봉제 예외, 과도한 규칙 동시 주입 |
| **4. 범위별 메모리** | 앱 데이터 폴더 `profiles/<scope>.json`(`0o600`, Git 금지) + 기존 `version-history` | 사용자 토글 허용 시 앱이 요약 주입(보기·삭제 UI) | `{"scope":"brand+file","approved":true,"sideSeamMm":10,"recentEdits":["앞뒤 총장 -30mm"]}` | 현 파일 `version-history` 최근 3건 + 선택적 브랜드 메모 | 타 스타일 오염, 낡은 규칙 잔존, 미인지 외부 전송 |

## 3. 계층 충돌 시 우선순위

**핵심 원칙: 현재 사실(What is)과 수정 목표(What should be)를 섞지 않고 분리해 모두 출처와 함께 밝힌다.**
- **현재 사실 우선순위**: `도면 실측(1계층)` > `파일 수정 이력(4계층)` > `일반 기준(3계층)`. 물리적 도면 치수는 어떤 기준도 덮어쓸 수 없다.
- **목표 기준 우선순위**: `① 이번 질문·첨부 작업지시서 명시 지시` > `② 사용자 승인된 파일·브랜드 기준(4계층)` > `③ 심의 통과 일반 기준(3계층, (일반 기준) 표기)`.
- **충돌 예시 적용 (브랜드 기준 10mm, 일반 기준 6mm, 도면 실측 8mm)**:
  > "현재 도면의 실측 시접은 **8mm**입니다(도면 실측). 등록된 브랜드 기준은 **10mm**(브랜드 프로필)이고, 산업용 오버록 기준은 **6mm**입니다(일반 기준). 브랜드 기준 10mm로 맞출지, 현재 도면의 8mm를 유지할지 선택해 주세요." — 세 값을 덮어쓰지 않고 충돌 자체를 드러내 오재단을 막는다.

## 4. 질문 처리 흐름: `"이 도면의 CO1은 무엇이고 목둘레와 길이가 맞나요?"`

1. **2계층(앱·열기/질문 전)**: `piece-kind.ts`가 `CO1`을 `CATEGORY`·형상과 대조한다. 일치하면 `kind:"collar", status:"confirmed"`, 불일치·복수 후보면 `status:"ambiguous", candidates:["collar","neckband"]`로 태깅한다(4계층에 `CO1` 로컬 별칭이 있으면 병기).
2. **1계층(앱·질문 전)**: `CO1`의 달림선 추정/확정 길이, 앞+뒤 목둘레 합계, 차이(`mm`), 비율(`%`), `blocked` 사유를 선계산해 `PatternContext`와 `knownNumbersSource`에 넣는다(미확정이면 `추정` 표시, 계산 불가 시 `null`).
3. **4계층(앱·토글 ON일 때만)**: 이 파일의 과거 카라 수정 이력(`version-history`)과 승인된 브랜드 카라/시보리 기준을 요약 첨부한다.
4. **3계층(앱→AI→검증기)**: 라우터가 `03-neck-collar-rib.md`와 `knit-neckband-jersey-ratio` ID를 주입한다. AI는 ① `CO1` 판별 결과(확정/후보 근거), ② 앱 선계산 목둘레·`CO1` 길이·차이/비율, ③ 우븐/니트별 적합성(해당 시 `[ref:ID]` 인용), ④ 미확정 시 `clarification` 또는 샘플 확인 순서를 답한다. `evidence.ts`가 도면 수치·`[ref:ID]` 일치와 도면/일반기준 문장 분리를 검증한 뒤 `(일반 기준)` 라벨과 주의 문장을 결정적으로 붙여 출력한다.

## 5. 구축 순서, 측정 방법, 최소 고효율 추천 조합

- **최소 고효율 추천 조합 (4계층 없이 효과 대부분 확보)**: **① 1계층 선계산(비율·이세·시접·`blocked`) + ② 2계층 `kind/role/candidates` 전달(`CO\d*`/`SFCO` 보강) + ③ 3계층 검수 완료 md 4개 + 5종 `[ref:ID]` 검증·라우팅**. `baseline-answers.md` Q1~Q8 실패의 대부분(도면 정보·추론 순서·수치 삭제·조각 추측)이 여기서 해소된다.

| 단계 | 작업 | 효과 측정 방법 및 통과 기준 |
|---|---|---|
| **1단계 (즉시)** | 3계층 비수치 md 4개 투입 | Dev(Q1~Q8) 4문항씩 수집(조정자 승인 후) → 패턴사 채점. Q1 모순·Q4 문장 삭제 0건 확인 |
| **2단계 (1주)** | 1계층 선계산(비율·이세·시접·`blocked`) + 2계층 `kind/role` 전달(`CO\d*`/`SFCO`) | `piece-kind` 단위 테스트 선작성 + Dev·Holdout(`H1~H4`) 비교 → 전 문항 8점+, 정확성·정직함 전원 2점, `막힘` 0건 |
| **3단계 (1~2주)** | 3계층 `[ref:ID]` 검증기 + `(일반 기준)`/주의 부착 + 규칙 라우팅 | 방어 테스트 5종 100% 통과 + 시스템 토큰 현행(`~6.3k` o200k 추정) 이하 + 평균 응답 ≤24초 |
| **4단계 (나중)** | 4계층 로컬 메모리(`version-history` 요약 + 브랜드 프로필 토글/삭제 UI) | 동일 브랜드/스타일 반복 질문에서 사용자 재설명·수정 횟수 감소율 및 전송 동의 UX 검증 |
