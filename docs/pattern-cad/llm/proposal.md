# ai-pattern AI 답변 품질 개선 제안

> **결론 요약**: 가장 빠르고 비용이 작은 조합은 **① 절차형 지식 md(11.2KB) 즉시 투입 + ② 앱 선계산 사실 보강 + ③ 규칙 기반 질문 라우팅**이다. 29KB `pattern-making.md`를 그대로 넣으면 토큰이 2.1배 늘고, 앱의 `check-numbers.ts`가 도면에 없는 기준 수치(예: `10~15%`)가 든 문장을 **통째로 삭제**해 답변이 깨진다. 지식 그래프는 지금 DB가 불필요하며 **TypeScript/JSON 데이터**로 시작한다. 모델 "학습"은 파인튜닝이 아니라 **정확한 도면 사실 + 질문 맞춤 절차 지식 + 소수 모범 예시**로 해결한다.

## 1. 실제 답변(`baseline-answers.md`)의 약점 분류

| 원인 | 해당 질문 | 실제 답변 인용 | 실패 분석 |
|---|---|---|---|
| **도면 정보 부족** | Q2, Q3, Q4, Q5, Q7, Q8 | Q4: `"현재 도면에서는 목둘레 실측값을 확인할 수 없어..."`<br>Q7: `"봉제선과 재단선 사이의 실제 간격을 확인할 수 없어 정확한 시접량은 단정하기 어렵습니다."`<br>Q8: `"소매산 치수가 없어 정확한 소매 수정량은 확정하기 어렵습니다."` | 가장 큰 병목. 가로 식서 도면(Q4·Q5·Q7)은 `measurements: null`로 내려가고, 시접 간격(Layer 14)·이세 합산·카라/목둘레 비율(%)·트임 노치·재단 수량(QUANTITY)이 `PatternContext`에 없어 AI가 추정에 의존한다. |
| **추론 순서** | Q1, Q5 | Q1: `"현재 도면에서는 카라 달림선과 몸판 목둘레의 길이 차이부터 확인하는 것이 좋겠습니다."` + `카드 카라 달림선 길이 맞춤` | 앞목 들뜸·뒤쏠림은 어깨 경사·앞뒤 기장 밸런스가 1차 원인인데, 수치로 받은 카라 차이(21.7mm)를 1순위로 단정해 수정 카드를 띄웠다. 같은 도면 Q2의 `"바로 수정하기보다 샘플 봉제를 먼저"`와 모순된다. |
| **말투와 형식** | Q4, Q5, Q8 | Q4: `"시접을 제외한 목둘레 봉제선을 기준으로 적용하시면 됩니다."`<br>Q5: `"이 도면은 자동 수정할 수 없어..."`<br>Q8: `"자동 수정이 불가능하므로..."` | Q4는 "몇 퍼센트?" 질문인데 퍼센트 답이 증발해 첫 문장의 목적어가 없다. `check-numbers.ts`가 `knownNumbers`에 없는 `%` 문장을 삭제한 결과로 추정된다. Q5·Q8은 `prompt.ts`가 금지한 내부 용어 투가 남았다. |
| **지식 부족** | Q4, Q5, Q6, Q7, Q8 | Q6: `"부속 조각의 길이를 맞춥니다."`<br>Q7: `"옆선의 양 끝 모서리와 노치를 정리합니다."` | 실무 체크가 추상적이다: 리브 신축·회복 실측(Q4), 봉제선 vs 재단선·노치 1:1 구간(Q5), 어깨 직각·어깨 여유·안단 연동(Q6), 코너 트루잉·노치 새 재단선 이동(Q7), 품 배분·그레이딩 원리(Q8)가 누락됐다. |
| **기능 부족** | Q4~Q8 | Q6: `"현재 도면에서는 기장 조정만 가능하므로..."` | 가로 도면 미계산(M0), 시접 편집(M2), 다사이즈 연동(M3), 앞목 파기·목너비 넓히기(M5)는 CAD 엔진 과제다. AI는 한계를 숨기지 않고 직접 수정 절차를 안내해야 한다. |

## 2. 개선 방법 9종 비교

### 직접 측정한 현재 프롬프트·지식 크기
토크나이저 미설치(설치 금지 규칙)로 UTF-8 바이트·글자 수를 직접 측정하고, 토큰 수는 추정 공식(`o200k`: 한글 0.68·비한글 0.27, `Claude`: 한글 1.05·비한글 0.28 tok/자, **추정**)으로 계산했다.

| 대상 | 크기(UTF-8) | 글자 수(한글) | o200k 토큰(추정) | Claude 토큰(추정) |
|---|---:|---:|---:|---:|
| `src/ai/pattern-rules.md` | 12,674 B | 6,222 (3,211) | ~2,996 | ~4,215 |
| `src/ai/knowledge/` (2개 파일) | 7,798 B | 3,800 (1,997) | ~1,845 | ~2,601 |
| 현행 `ANALYSIS_SYSTEM` 전체 | 26,588 B | 12,789 (6,877) | ~6,273 | ~8,876 |
| `pattern-making.md` (미투입 원문) | 29,423 B | 18,069 (5,446) | ~7,111 | ~9,253 |
| 제안 `draft-knowledge/` (4개 합계) | 11,156 B | 4,783 (2,574) | ~2,574 | ~3,747 |
| Q1~Q8 user prompt 평균 | 4,079 B | 2,953 | ~1,028 | ~1,261 |

### 방법별 비교 (현행 평균 응답 시간 20.9초, 최소 9초~최대 32초 기준)

| 방법 | 효과 | 비용(토큰·개발) | 응답 시간 | 이 앱에서의 위험 | 출처 |
|---|---|---|---|---|---|
| **1. md 전체 주입** | 절차·용어·금지 규칙 즉시 반영. 캐싱 시 반복 비용 절감 | 정제 4개: +2.6k tok(추정), 개발 0일 / 원문 29KB: +7.1k tok | +1~3초(추정, 캐시 적중 시 미미) | 원문 속 수치(예: 10~15%)를 AI가 인용하면 `check-numbers.ts`가 문장 삭제. 길어질수록 중간 규칙 누락 | [Lost in the Middle](https://arxiv.org/abs/2307.03172), [Anthropic Caching](https://docs.anthropic.com/en/docs/prompt-caching), [OpenAI Caching](https://platform.openai.com/docs/guides/prompt-caching) |
| **2. 질문별 지식 선택(라우팅)** | 관련 부위 지식만 주입해 집중도↑, Q1 같은 엉뚱한 규칙 과적용 감소 | 질문당 +0.6~1.3k tok(추정), 개발 1~2일(규칙 라우터) | +0ms(로컬 규칙 분류) | 분류 누락 시 필요 지식 빠짐 → 다중 매칭 + 기본 가봉 규칙 상시 포함으로 완화 | [Anthropic Effective Agents](https://www.anthropic.com/research/building-effective-agents), [Context Engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents) |
| **3. 벡터 RAG** | 문서가 수백 KB~수 MB로 커질 때 검색 확장성 확보 | 임베딩 모델·인덱스 구축(1주+), 검색당 +0.8~1.5k tok | +0.2~1초(추정) | 지식 30~50KB 규모에서는 과설계. 청킹 시 문맥 단절, 현장 용어(사이바·이세·아시) 임베딩 저하 | [RAG (Lewis et al.)](https://arxiv.org/abs/2005.11401), [Contextual Retrieval](https://www.anthropic.com/research/contextual-retrieval) |
| **4. 지식 그래프 DB** | 다중 홉 연쇄 영향(조각→봉제선→부속→수정) 구조적 추적 | DB 번들·스키마·유지(2주+), 결과 주입 +0.3~0.8k tok | +0.1~0.5초(추정) | Electron 로컬 앱에 DB 운영 부담. 노드 <1,000개에서는 정적 TS/JSON 대비 이득 없음 | [GraphRAG (Edge et al.)](https://arxiv.org/abs/2404.16130) |
| **5. 앱이 미리 계산한 사실 제공** | **최고 효과.** 이세 차·비율(%)·시접 폭·짝 봉제선을 정확히 답변 | +0.1~0.3k tok(추정), M0~M4 엔진 연동(수일) | +0ms(로컬 기하 계산) | 앱 계산 오류 시 AI도 오답 → `acceptance.md`의 단위 테스트·불확실 시 미전달 원칙 준수 | [PAL (Gao et al.)](https://arxiv.org/abs/2211.10435) |
| **6. 도구 호출** | 필요할 때만 치수 조회 가능 | 도구 스키마·반복 루프(1~2주), 왕복마다 토큰 누적 | **2배+ (+15~25초 추정)** | **`codex-server.ts`·`agy-cli.ts`의 CLI 도구 차단 보안 원칙과 충돌(완화 불가).** 선계산이 우위 | [Anthropic Effective Agents](https://www.anthropic.com/research/building-effective-agents) |
| **7. 모범 답변 예시(few-shot)** | 추론 순서(Q1)·수치 없을 때 절차 안내(Q4)·말투 교정에 즉효 | 예시 2~3개 +0.6~1.0k tok(추정), 개발 반나절 | +0.5~1초(추정) | 예시 속 길이나 `%`를 모델이 복제하면 `check-numbers.ts`에 걸림 → 예시에서 비측정 수치 제거 필수 | [Anthropic Prompting](https://docs.anthropic.com/en/docs/build-with-claude/prompt-engineering/claude-prompting-best-practices) |
| **8. 자기 검토 단계** | 형식 점검은 가능하나 외부 검증 없는 추론 교정 효과 미미 | **토큰·CLI 한도 2배**, 개발 1~2일 | **2배 (40초+ 추정)** | 외부 검증기 없는 자기 교정은 오히려 정답 훼손 보고. 이미 Zod·`check-numbers.ts`가 결정적 검증 수행 | [Huang et al. ICLR 2024](https://arxiv.org/abs/2310.01798) |
| **9. 파인튜닝** | 고정 말투·형식 습득에 유효하나 새 지식 주입에는 부적합 | 데이터 수백~수천 쌍 + 학습·운영비(수주) | 동일~소폭 단축 | 사용자 CLI 로그인(GPT/Gemini/Claude 3종) 구조라 자체 모델 배포 불가, 출처 추적·수정 갱신 곤란 | [OpenAI Fine-tuning](https://platform.openai.com/docs/guides/fine-tuning) |

## 3. 패턴 지식 그래프 설계

### 노드·관계·속성 스키마 (10종)
- **노드(10종)**: `Piece(조각: id, role, grain, quantityRule)` · `Seam(봉제선: id, lineType[stitch|cut], curvature)` · `Join(맞물림: id, easeType[1:1|ease|stretch], notchZone)` · `Edit(수정: id, engineKind, direction)` · `Effect(영향: id, severity, autoHandled)` · `Symptom(증상: id, wrinkleDir[H|V|D], area)` · `Cause(원인: id, priorityRank)` · `Check(확인 방법: id, stepOrder, toolNeeded)` · `Fabric(원단: id, structure[woven|knit], stretchAxis)` · `Source(출처: id, url, verification[multi|single|conflict])`
- **관계**: `Piece -[:HAS_SEAM]-> Seam`, `Seam -[:MATES_WITH {joinId}]-> Seam`, `Edit -[:AFFECTS]-> Seam|Piece`, `Edit -[:PRODUCES]-> Effect`, `Symptom -[:MAY_BE_CAUSED_BY {rank}]-> Cause`, `Cause -[:VERIFIED_BY]-> Check`, `Join|Edit -[:DEPENDS_ON]-> Fabric`, `Cause|Join -[:CITED_BY]-> Source`

### DB가 필요한 조건 vs 필요 없는 조건 (수치 기준)
- **DB 불필요 (TS/JSON 정적 데이터 권장)**: 노드 `< 1,000개`, 엣지 `< 5,000개`, 탐색 깊이 `≤ 3홉`, 갱신 주기 `릴리스 단위(주~월)`, 데이터 크기 `< 1MB`, 단일 로컬 사용자(Electron). 인메모리 탐색 `< 1ms`, 번들·설치 비용 0, TypeScript 타입 검사 및 Git diff로 패턴사 검수가 가능하다.
- **그래프 DB 필요 (임베디드 Kùzu/SQLite 재귀CTE → 서버 Neo4j)**: 노드 `≥ 5,000개` 또는 엣지 `≥ 20,000개`, 동적 `≥ 4홉` 경로·집계 질의, 일 단위 실시간 쓰기(수천 스타일 Q/C·가봉 이력 누적), 다중 사용자/공장 동시 조회가 필요할 때.

### 실제 예시 노드 12개 및 관계 (단일 출처 수치는 확정값으로 넣지 않음)
1. `Piece:FR_BODICE` (`role: front_body, grain: vertical`) — `HAS_SEAM -> Seam:FR_ARMHOLE_STITCH`
2. `Piece:SLEEVE_SETIN` (`role: sleeve, grain: vertical`) — `HAS_SEAM -> Seam:SLEEVE_CAP_STITCH`
3. `Seam:FR_ARMHOLE_STITCH` (`lineType: stitch, curvature: concave`) — `MATES_WITH(Join:ARMHOLE_SLEEVE) -> Seam:SLEEVE_CAP_STITCH`
4. `Seam:SLEEVE_CAP_STITCH` (`lineType: stitch, curvature: convex`) — 소매산 완성 봉제선
5. `Join:ARMHOLE_SLEEVE` (`easeType: ease, notchZone: between_front_back_notches, underarm: 1:1`) — `DEPENDS_ON -> Fabric:WOVEN_STIFF`, `CITED_BY -> Source:EASE_MULTI`
6. `Edit:CHANGE_WIDTH_BODY` (`engineKind: change-width, part: body`) — `PRODUCES -> Effect:ARMHOLE_GIRTH_SHIFT`
7. `Effect:ARMHOLE_GIRTH_SHIFT` (`severity: high, autoHandled: false`) — 몸판 품 변경 시 암홀 둘레 변화 → 소매산·이세 재확인 필요
8. `Symptom:FRONT_NECK_GAPE_BACK_PULL` (`wrinkleDir: D, area: neck_shoulder`) — `MAY_BE_CAUSED_BY(rank:1) -> Cause:BALANCE_SHOULDER`, `MAY_BE_CAUSED_BY(rank:2) -> Cause:COLLAR_TENSION`
9. `Cause:BALANCE_SHOULDER` (`priorityRank: 1`) — 앞뒤 기장 밸런스·어깨 경사 불일치 → `VERIFIED_BY -> Check:UNPICK_COLLAR_FIT`
10. `Check:UNPICK_COLLAR_FIT` (`stepOrder: 1`) — 카라를 풀고 재가봉해 뒤쏠림이 유지되는지 구분
11. `Fabric:KNIT_2X2_RIB` (`structure: knit, stretchAxis: course, ribRatioNote: "원단 실측·출처 간 상이"`) — 목 시보리 신축·회복력 실측 필수
12. `Source:EASE_MULTI` (`verification: multi, refs: ["ourlette.com/blog/sleeve-cap-ease-explained", "motley-muse.com/.../drafting-a-sleeve-pattern..."]`)

## 4. 단계별 실행 계획

### 오늘 안에 (코드 변경 0~최소, 즉시 검증 가능)
1. **절차형 지식 md 4개 투입(초안 작성 완료)**: `docs/pattern-cad/llm/draft-knowledge/`에 바로 넣을 수 있는 4개 파일(`01-fit-triage.md`, `02-armhole-sleeve-ease.md`, `03-neck-collar-rib.md`, `04-seam-hem-grading.md`, 총 11.2KB, 비측정 수치 0건)을 작성했다. 패턴사 검수 후 `src/ai/knowledge/`로 복사하면 `rules.ts`가 코드 수정 없이 자동 로드한다.
2. **Few-shot 2개 추가 제안(`src/ai/prompt.ts`)**: Q1형(카라 차이보다 밸런스 우선 확인)과 Q4형(임의 `%` 대신 원단 테스트·4등분 노치 절차 안내)의 비수치 모범 예시를 `ANALYSIS_SYSTEM` 하단에 배치한다.

### 1주 안에 (가장 큰 병목 해소)
1. **앱 선계산 사실 확장 제안(`src/app/selection.ts`, `abilities.ts`, M0~M2 연동)**: 가로 도면 치수 인식, 앞+뒤 암홀 합계와 소매산 차이(이세), 목둘레 대비 카라 차이 비율(%), Layer 14 시접 간격, 재단 수량(QUANTITY)을 `PatternContext`에 추가한다. 이 값은 `knownNumbersSource`에 자동 포함되어 **`check-numbers.ts`를 완화하지 않고도** 정확한 수치 답변을 가능하게 한다.
2. **규칙 기반 지식 라우팅 제안(`src/ai/rules.ts`, `prompt.ts`)**: 질문 키워드 + `PatternContext`의 가용 수정/조각 정보로 4~6개 지식 md 중 관련 1~2개만 선택 주입한다(토큰 절감 + 무관 규칙 간섭 방지).
3. **경량 인과 그래프(TS/JSON) 1차 구축**: `Edit -> Effect -> Check` 30~50개 노드를 TS 객체로 두고, 도면에서 가능한 수정·질문 부위에 해당하는 연쇄 영향과 확인 항목을 `PatternContext`에 구조화 사실로 자동 첨부한다.

### 나중에 (M3~M5 완료 및 데이터 축적 후)
1. **원단·목표 이세 연동(M4)**: 사용자가 입력한 원단(우븐/니트·신축률)·목표 이세를 `PatternContext`에 넣어 Q2·Q4·Q5의 맞춤 판정을 완성한다.
2. **검증된 기준표 UI 분리 검토**: 복수 출처로 패턴사가 확정한 실무 기준 범위(리브 비율, 이세 범위 등)는 AI 자유 문장의 `check-numbers.ts`를 완화하지 않고, 별도 참고 카드나 검증된 컨텍스트 행으로 노출하는 구조를 검토한다.
3. **임베디드 그래프 DB / 하이브리드 검색**: 브랜드별 작업지시서·Q/C 이력이 수천 건(노드 ≥ 5,000개) 쌓일 때 도입한다.

## 5. 효과 검증 실험 방법과 통과 기준

- **질문 세트 분리(과적합 방지)**: 조정용(Dev) = `docs/pattern-cad/answer-questions.json` 8개(Q1~Q8), 검증 전용(Holdout) = 패턴사가 새로 추가하는 4개 이상(어깨선, 바이어스/원단 신축, 안단/안감 연동, 그레이딩/단위 혼동 — 조정에 절대 미사용).
- **비교 조건 및 실행 규칙**: `Baseline(baseline-answers.md)` vs `안 A(지식 md 4개 + Few-shot)` vs `안 B(A + 선계산 사실 + 라우팅)`를 동일 질문으로 비교한다. `tools/collect-answers.ts`는 CLI 한도를 지키기 위해 **조정자 확인 후 1회 4문항씩** 실행한다.
- **통과 기준 (`acceptance.md` 기준 준거)**
  1. 패턴사 채점(정확성·전문성·실행 가능성·정직함·읽기 쉬움 각 0~2점): **모든 질문 8점 이상**, **정확성·정직함 전원 2점**, 잘못된 재단 유발 **`막힘` 0건**.
  2. **수치 필터 문장 삭제(Q4류 목적어 누락) 0건** — `check-numbers.ts`와 CLI 도구 차단 완화 없이 달성.
  3. **일반화 검증**: Holdout 4개 평균 점수가 Dev 8개 평균과 **1.0점 이내** 격차이고 Holdout 전 문항 8점 이상.
  4. **비용·속도 가드레일**: 평균 응답 시간 `≤ 24초`(기준 20.9초 대비 +3초 이내), 라우팅 적용 후 시스템 프롬프트 토큰이 현행(`~6,273 tok` o200k 추정) 이하.
