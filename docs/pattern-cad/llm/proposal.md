# ai-pattern AI 답변 품질 개선 제안

> **결론 요약**: 가장 빠르고 비용이 작은 조합은 **① 비수치 절차형 지식 md(12.4KB) 즉시 투입 + ② 앱 선계산 사실(`카라÷목둘레`, `소매산−암홀`, 시접 폭) 보강 + ③ 항목 ID 인용 기반 '일반 기준' 수치 등록(심의 통과 5종) + ④ 규칙 기반 질문 라우팅**이다. 조정자 확인 결과, `evidence.ts`의 `hideUnsupportedNumbers`와 `pattern-rules.md` 95행 때문에 **지식 md만 추가해서는 기준 수치가 화면에 나오지 않는다**(문장 삭제). 수치 검사는 완화하지 않고, 도면 계산값은 앱이 선계산해 주고 출처 검증된 일반 기준 수치만 항목 ID 일치 문장에서 `(일반 기준)` 라벨로 허용한다. 지식 그래프는 지금 DB가 불필요하며 **TypeScript/JSON 데이터**로 시작한다.

## 1. 실제 답변(`baseline-answers.md` 8개 전수)의 약점 분류

| 원인 | 해당 질문 | 실제 답변 인용 | 실패 분석 |
|---|---|---|---|
| **도면 정보 부족** | Q2, Q3, Q4, Q5, Q7, Q8 | Q3: `"현재 치수 정보에는 옆트임 위치가 없으므로..."`<br>Q4: `"현재 도면에서는 목둘레 실측값을 확인할 수 없어..."`<br>Q5: `"FSL 소매산 추정선 544.7mm / FLS 소매산 추정선 545.0mm"`<br>Q7: `"봉제선과 재단선 사이의 실제 간격을 확인할 수 없어 정확한 시접량은 단정하기 어렵습니다."`<br>Q8: `"소매산 치수가 없어 정확한 소매 수정량은 확정하기 어렵습니다."` | 가장 큰 병목. 가로 식서 도면(Q4·Q5·Q7)은 `measurements: null`로 내려가고, 시접 간격(Layer 14)·이세 합산·카라/목둘레 비율(%)·트임 노치·조각 역할·재단 수량(QUANTITY)이 `PatternContext`에 없어 AI가 추정에 의존한다. |
| **추론 순서** | Q1, Q5 | Q1: `"현재 도면에서는 카라 달림선과 몸판 목둘레의 길이 차이부터 확인하는 것이 좋겠습니다."` + `카드 카라 달림선 길이 맞춤` | 앞목 들뜸·뒤쏠림은 어깨 경사·앞뒤 기장 밸런스가 1차 원인인데, 수치로 받은 카라 차이(21.7mm)를 1순위로 단정해 수정 카드를 띄웠다. 같은 도면 Q2의 `"바로 수정하기보다 샘플 봉제를 먼저"`와 모순된다. |
| **말투와 형식** | Q4, Q5, Q8 | Q4: `"시접을 제외한 목둘레 봉제선을 기준으로 적용하시면 됩니다."`<br>Q5: `"이 도면은 자동 수정할 수 없어..."`<br>Q8: `"자동 수정이 불가능하므로..."` | **조정자 직접 확인**: `evidence.ts`의 `hideUnsupportedNumbers`가 도면·질문·첨부에 없는 수치가 든 문장을 지운다(`"목 시보리는 보통 목둘레의 85~90%로 잡습니다"`→문장 전체 삭제, `"니트 시접은 6~8mm를 많이 씁니다"`→빈 답변). `pattern-rules.md` 95행도 비율 출력을 막아 Q4에서 시보리 비율이 통째로 빠졌고 첫 문장 목적어가 사라졌다. Q5·Q8은 금지된 내부 용어 투가 남았다. |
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
| 제안 `draft-knowledge/` (4개 합계) | 12,398 B | 5,293 (3,496) | ~2,862 | ~4,175 |
| Q1~Q8 user prompt 평균 | 4,079 B | 2,953 | ~1,028 | ~1,261 |

### 방법별 비교 (현행 평균 응답 시간 20.9초, 최소 9초~최대 32초 기준)

| 방법 | 효과 | 비용(토큰·개발) | 응답 시간 | 이 앱에서의 위험 | 출처 |
|---|---|---|---|---|---|
| **1. md 전체 주입** | 절차·용어·금지 규칙 즉시 반영. 캐싱 시 반복 비용 절감 | 정제 4개: +2.9k tok(추정), 개발 0일 / 원문 29KB: +7.1k tok | +1~3초(추정, 캐시 적중 시 미미) | 원문 속 수치(예: 10~15%)를 AI가 인용하면 `check-numbers.ts`가 문장 삭제. 길어질수록 중간 규칙 누락 | [Lost in the Middle](https://arxiv.org/abs/2307.03172), [Anthropic Caching](https://docs.anthropic.com/en/docs/prompt-caching), [OpenAI Caching](https://platform.openai.com/docs/guides/prompt-caching) |
| **2. 질문별 지식 선택(라우팅)** | 관련 부위 지식만 주입해 집중도↑, Q1 같은 엉뚱한 규칙 과적용 감소 | 질문당 +0.6~1.3k tok(추정), 개발 1~2일(규칙 라우터) | +0ms(로컬 규칙 분류) | 분류 누락 시 필요 지식 빠짐 → 다중 매칭 + 기본 가봉 규칙 상시 포함으로 완화 | [Anthropic Effective Agents](https://www.anthropic.com/research/building-effective-agents), [Context Engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents) |
| **3. 벡터 RAG** | 문서가 수백 KB~수 MB로 커질 때 검색 확장성 확보 | 임베딩 모델·인덱스 구축(1주+), 검색당 +0.8~1.5k tok | +0.2~1초(추정) | 지식 30~50KB 규모에서는 과설계. 청킹 시 문맥 단절, 현장 용어(사이바·이세·아시) 임베딩 저하 | [RAG (Lewis et al.)](https://arxiv.org/abs/2005.11401), [Contextual Retrieval](https://www.anthropic.com/research/contextual-retrieval) |
| **4. 지식 그래프 DB** | 다중 홉 연쇄 영향(조각→봉제선→부속→수정) 구조적 추적 | DB 번들·스키마·유지(2주+), 결과 주입 +0.3~0.8k tok | +0.1~0.5초(추정) | Electron 로컬 앱에 DB 운영 부담. 노드 <1,000개에서는 정적 TS/JSON 대비 이득 없음 | [GraphRAG (Edge et al.)](https://arxiv.org/abs/2404.16130) |
| **5. 앱이 미리 계산한 사실 제공** | **최고 효과.** 이세 차·비율(%)·시접 폭·짝 봉제선을 정확히 답변 | +0.1~0.3k tok(추정), M0~M4 엔진 연동(수일) | +0ms(로컬 기하 계산) | 앱 계산 오류 시 AI도 오답 → `acceptance.md`의 단위 테스트·불확실 시 미전달 원칙 준수 | [PAL (Gao et al.)](https://arxiv.org/abs/2211.10435) |
| **6. 도구 호출** | 필요할 때만 치수 조회 가능 | 도구 스키마·반복 루프(1~2주), 왕복마다 토큰 누적 | **2배+ (+15~25초 추정)** | **`codex-server.ts`·`agy-cli.ts`의 CLI 도구 차단 보안 원칙과 충돌(완화 불가).** 선계산이 우위 | [Anthropic Effective Agents](https://www.anthropic.com/research/building-effective-agents) |
| **7. 모범 답변 예시(few-shot)** | 추론 순서(Q1)·수치 없을 때 절차 안내(Q4)·말투 교정에 즉효 | 예시 2~3개 +0.6~1.0k tok(추정), 개발 반나절 | +0.5~1초(추정) | 예시 속 길이나 `%`를 모델이 복제하면 `check-numbers.ts`에 걸림 → 예시에서 비측정 수치 제거 필수 | [Anthropic Prompting](https://docs.anthropic.com/en/docs/build-with-claude/prompt-engineering/claude-prompting-best-practices) |
| **8. 자기 검토 단계** | 형식 점검은 가능하나 외부 검증 없는 추론 교정 효과 미미 | **토큰·CLI 한도 2배**, 개발 1~2일 | **2배 (40초+ 추정)** | 외부 검증기 없는 자기 교정은 오히려 정답 훼손 보고. 이미 Zod·`check-numbers.ts`가 결정적 검증 수행 | [Huang et al. ICLR 2024](https://arxiv.org/abs/2310.01798) |
| **9. 파인튜닝** | 고정 말투·형식 습득에 유효하나 새 지식 주입에는 부적합 | 데이터 수백~수천 쌍 + 학습·운영비(수주) | 동일~소폭 단축 | 사용자 CLI 로그인(GPT/Gemini/Claude 3종) 구조라 자체 모델 배포 불가, 출처 추적·수정 갱신 곤란 | [OpenAI Fine-tuning](https://platform.openai.com/docs/guides/fine-tuning) |

## 3. 수치 검사 완화 없는 기준 수치 표시 및 앱 선계산 비교 설계

지식 md만 늘려서는 기준 수치가 `hideUnsupportedNumbers`에 지워진다. 검사를 끄거나 느슨하게 하지 않고 두 경로를 엄격히 분리해 해결한다.

### A. 출처 확인된 일반 기준 수치의 ID 인용 허용 설계 (`check-numbers.ts` 완화 금지)
1. **심의 통과 5종 레지스트리 등록(`src/ai/reference-numbers.ts` 제안)**: `docs/pattern-cad/rounds/knowledge-maker.md` 심의에서 독립 출처 2곳 이상이 일치해 통과한 5개 항목만 등록한다(고신축 리브 비율·소매산 이세 전 범주·우븐 옆선/어깨/목/밑단 시접·단일 출처 항목은 제외).
   | id | 최솟값 | 최댓값 | 단위 | 유형 | 적용 조건 |
   |---|---:|---:|---|---|---|
   | `knit-neckband-jersey-ratio` | 85 | 90 | `%` | 범위(`min<max`) | 중·저신축(30–40%) 저지·인터록 자체 원단 목밴드, 완성 봉제선 기준 |
   | `knit-overlock-sa` | 6 | 6 | `mm` | 단일(`min=max`) | 산업용 3·4실 오버록 니트 봉제선(1/4 in), 완성선↔재단선 |
   | `woven-armhole-sa-industrial` | 10 | 10 | `mm` | 단일(`min=max`) | 산업용 우븐 암홀(3/8 in), 완성선↔재단선 |
   | `woven-commercial-sa` | 15 | 15 | `mm` | 단일(`min=max`) | 가정용 상업 우븐 기본 시접(5/8 in), 완성선↔재단선 |
   | `grade-eu-girth` | 40 | 40 | `mm` | 단일(`min=max`) | 유럽 미터법 여성 기본 사이즈 구간(인접 사이즈당 가슴·허리·엉덩이 둘레 편차) |
2. **문장 단위 ID 스코프 검증(`src/ai/evidence.ts` 확장 제안)**:
   - AI가 일반 기준을 인용할 때는 해당 문장에 `[ref:<id>]`를 최대 1개 표기한다. 전역 풀에 합치지 않고 **그 문장 안에서만** 해당 ID를 검증한다.
   - **범위 기준값(`min < max`, `knit-neckband-jersey-ratio`)**: 문장에 `min`과 `max` **양끝 쌍 모두**가 해당 단위(`%`, `isRatio: true`)로 일치해 등장할 때만 허용한다. 한쪽만 쓰거나(`85%`) 범위 밖 값(`80%`)·단위 불일치 시 삭제한다.
   - **단일 기준값(`min === max`, 나머지 4개)**: 문장에 나온 모든 기준 수치가 정확히 `entry.min`(=`max`)의 길이(`mm`, `isRatio: false`, 오차 확장 금지)와 일치할 때만 허용한다. `40mm(4cm)`·`15mm(1.5cm)`처럼 **동일 길이의 단위 병기**(`uniqueMmValues = { entry.min }`)는 허용하되, `6~8mm`처럼 **임의 범위로 늘려 쓰거나** 다른 숫자·비율(`15%`)이 섞이면 삭제한다.
   - **도면 치수 혼용 차단**: `[ref:...]` 문장에 도면 실측 단정어(`현재 도면`, `이 패턴의`, `실측 결과`)나 도면 실측 치수가 함께 나오면 삭제해 문장 분리를 강제한다.
3. **화면 구분 및 주의 문장 결정적 부착**: 검증 통과 시 `[ref:<id>]`를 **`(일반 기준)`** 텍스트 라벨로 치환(색 단독 표시 금지)하고, 레지스트리의 **필수 주의 문장**(`knowledge-maker.md` §2)은 AI가 자유 작성하지 않고 **앱이 결정적으로 부착**한다(주의 문장 속 `6–10mm`·`2인치(50mm)`·`EU 44–46`이 `hideUnsupportedNumbers`에 지워지거나 AI가 누락·왜곡하는 문제 동시 차단). ID 없는 미확인 수치는 기존과 100% 동일하게 삭제한다.
4. **필수 방어 테스트 제안(`src/ai/evidence.test.ts`, 실패 테스트 선작성)**:
   - **타 항목 교차 오용**: `[ref:knit-neckband-jersey-ratio]` 문장에 `6mm`를 쓰면 삭제.
   - **범위 한쪽 발췌**: `knit-neckband-jersey-ratio`에서 `"85%로 잡습니다"` 또는 `"90%입니다"`처럼 한쪽만 쓰면 삭제.
   - **단일 기준값 임의 범위 확장·불일치**: `knit-overlock-sa`(6mm)에서 `"6~8mm"`·`"8mm"` 삭제; `grade-eu-girth`(40mm)에서 `"4cm(40mm)"`는 통과, `"4~5cm"`·`"40%"`는 삭제.
   - **도면 치수 오인**: `"현재 도면의 암홀 시접은 10mm입니다 [ref:woven-armhole-sa-industrial]"`처럼 도면 단정어나 도면 치수(`461.5mm`) 혼용 시 삭제.
   - **무ID·미등록 ID·기존 회귀**: ID 없는 `"85~90%"`·`"6mm"`, 가짜 ID(`[ref:fake]`), 수정 후 예상 치수·임의 계산값은 100% 삭제.

### B. 앱 선계산 비율·차이 vs ID 등록 일반 기준 비교

| 구분 | 앱 선계산 도면 사실 (`PatternContext`) | ID 등록 일반 기준 (`reference-numbers.ts`) |
|---|---|---|
| 다루는 값 | **이 도면의 확정 계산값**: `카라÷목둘레(%)`, `목둘레−카라`, `소매산−(앞+뒤암홀)`, `Layer 14−1 시접 폭` | **심의 통과 일반 기준 5종**: 저지 목밴드(85~90%), 니트 오버록(6mm), 산업 우븐 암홀(10mm), 상업 우븐 시접(15mm), EU 둘레 그레이딩(40mm) |
| 생성·검증 | 앱 TS 엔진이 계산 → `knownNumbersSource`에 자동 등록(기존 `check-numbers.ts` 통과) | 패턴사 승인 정적 레지스트리 → `[ref:ID]` 문장 단위 범위/단일값 일치 검증 + 주의 문장 결정적 부착 |
| 화면 구분 | 도면 실측 치수로 표시 (`현재 카라는 목둘레의 95.3%`) | **`(일반 기준)`** 라벨 강제 표기 (`저지 목밴드는 보통 85~90%입니다 (일반 기준)`) |
| 해결 질문 | Q2(카라 비율), Q3(앞뒤 기장 차), Q5(실제 이세), Q7(현재 시접 폭) | Q4(저지 목밴드 대비·고신축 리브는 실측 안내), Q7(기종·패턴별 시접 기준), Q8(EU 둘레 그레이딩 기준) |
| 한계·주의 | 가로 도면 등 엔진 미인식(M0~M2 전) 시 계산 불가; `pattern-rules.md` 95행은 "앱이 전달한 비율은 인용 가능"으로 명시 보완 필요 | 원단 신축·공장 사양에 따라 달라지므로 단일 출처 수치 등록 금지, 원단 테스트 안내 병행 필수 |

> **결합 효과**: Q2·Q5에서 AI가 직접 계산하지 않고 앱이 준 **도면 값**(예: 현재 이세·카라 비율)과 ID로 검증된 **일반 기준**을 서로 다른 문장으로 대비해 제시하므로, 수치 검사를 유지하면서도 패턴사 수준의 판정이 가능하다.

## 4. 패턴 지식 그래프 설계

### 노드·관계·속성 스키마 (10종)
- **노드(10종)**: `Piece(조각: id, role, grain, quantityRule)` · `Seam(봉제선: id, lineType[stitch|cut], curvature)` · `Join(맞물림: id, easeType[1:1|ease|stretch], notchZone)` · `Edit(수정: id, engineKind, direction)` · `Effect(영향: id, severity, autoHandled)` · `Symptom(증상: id, wrinkleDir[H|V|D], area)` · `Cause(원인: id, priorityRank)` · `Check(확인 방법: id, stepOrder, toolNeeded)` · `Fabric(원단: id, structure[woven|knit], stretchAxis)` · `Source(출처: id, url, verification[multi|single|conflict])`
- **관계**: `Piece -[:HAS_SEAM]-> Seam`, `Seam -[:MATES_WITH {joinId}]-> Seam`, `Edit -[:AFFECTS]-> Seam|Piece`, `Edit -[:PRODUCES]-> Effect`, `Symptom -[:MAY_BE_CAUSED_BY {rank}]-> Cause`, `Cause -[:VERIFIED_BY]-> Check`, `Join|Edit -[:DEPENDS_ON]-> Fabric`, `Cause|Join -[:CITED_BY]-> Source`

### DB가 필요한 조건 vs 필요 없는 조건 (수치 기준) 및 TS/JSON 비교
- **DB 불필요 (TS/JSON 정적 데이터 권장)**: 노드 `< 1,000개`, 엣지 `< 5,000개`, 탐색 깊이 `≤ 3홉`, 갱신 주기 `릴리스 단위(주~월)`, 데이터 크기 `< 1MB`, 단일 로컬 사용자(Electron).
- **그래프 DB 필요 (임베디드 Kùzu/SQLite 재귀CTE → 서버 Neo4j)**: 노드 `≥ 5,000개` 또는 엣지 `≥ 20,000개`, 동적 `≥ 4홉` 경로·집계 질의, 일 단위 실시간 쓰기(수천 스타일 Q/C·가봉 이력 누적), 다중 사용자·공장 동시 조회가 필요할 때.

| 항목 | TS/JSON 정적 데이터 (지금 시작) | 그래프 DB (나중에 전환) |
|---|---|---|
| 개발·번들 비용 | 낮음 (의존성 0, 기존 Electron 번들에 포함) | 높음 (네이티브/임베디드 엔진 패키징·마이그레이션) |
| 탐색 속도 | `< 1ms` (메모리 맵/인접 리스트 1~3홉) | 수 ms~수십 ms (대규모 다중 홉·집계에서 역전) |
| 패턴사 검수·신뢰성 | Git PR·TypeScript 타입 검사로 노드·출처 직접 검수 | 별도 관리 UI·추출 검증 파이프라인 필요 |
| 확장 한계 | 수천 건 사용자 이력 실시간 누적·교차 검색에 부적합 | 수만 노드·멀티테넌트·동적 경로 질의에 적합 |

### 실제 예시 노드 13개 및 관계 (단일 출처 수치는 확정값으로 넣지 않음)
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
12. `Fabric:WOVEN_STIFF` (`structure: woven, stretchAxis: bias_only, easeTolerance: low`) — 고밀도 면·린넨·폴리 등 축융성이 낮아 과다 이세 시 주름 취약
13. `Source:EASE_MULTI` (`verification: multi, refs: ["https://ourlette.com/blog/sleeve-cap-ease-explained", "https://motley-muse.com/blogs/pattern-making/drafting-a-sleeve-pattern-for-woven-and-knit-fabrics"]`)

## 5. 단계별 실행 계획

### 오늘 안에 (코드 변경 0~최소, 즉시 검증 가능)
1. **비수치 절차형 지식 md 4개 투입(패턴사 검수 반영 완료)**: `docs/pattern-cad/llm/draft-knowledge/` 4개 파일(`01-fit-triage.md`, `02-armhole-sleeve-ease.md`, `03-neck-collar-rib.md`, `04-seam-hem-grading.md`, 총 12.4KB, `hideUnsupportedNumbers` 탈락 문장 0건 검증 완료)을 `src/ai/knowledge/`로 복사하면 `rules.ts`가 코드 수정 없이 자동 로드한다.
2. **Few-shot 2개 추가 제안(`src/ai/prompt.ts`)**: Q1형(우븐 밸런스 vs 폴로 니트 카라·플라켓·어깨 테이프 구분 가봉)과 Q4형(임의 `%` 대신 원단 신축·회복력 실측 및 앞·뒤 목둘레 비율 노치 배분 안내)의 비수치 모범 예시를 `ANALYSIS_SYSTEM` 하단에 배치한다.

### 1주 안에 (가장 큰 병목 해소)
1. **앱 선계산 비율·차이 확장 제안(`src/app/selection.ts`, `abilities.ts`, M0~M2 연동)**: 가로 도면 치수 인식, `카라÷목둘레(%)`, `소매산−(앞+뒤암홀)` 이세, `Layer 14` 시접 폭, 재단 수량(QUANTITY)을 `PatternContext`와 `knownNumbersSource`에 추가하고, `pattern-rules.md` 95행에 "앱이 계산해 전달한 비율은 인용 가능"을 보완한다.
2. **ID 인용 기반 '일반 기준' 레지스트리 및 방어 테스트 구현 제안(`reference-numbers.ts`, `evidence.ts`)**: §3-A 설계대로 패턴사가 복수 출처로 확정한 항목만 등록하고, 방어 테스트 5종을 먼저 작성한 뒤 `(일반 기준)` 표기를 구현한다.
3. **규칙 기반 지식 라우팅 + 경량 TS/JSON 인과 그래프 제안(`src/ai/rules.ts`)**: 질문 부위·`PatternContext` 상태로 지식 md 1~2개만 선택 주입하고, `Edit -> Effect -> Check` 30~50개 노드의 연쇄 확인 항목을 자동 첨부한다.

### 나중에 (M3~M5 완료 및 데이터 축적 후)
1. **원단·목표 이세 연동(M4)**: 사용자가 입력한 원단(우븐/니트·신축률)·목표 이세를 `PatternContext`에 넣어 Q2·Q4·Q5의 맞춤 판정을 완성한다.
2. **임베디드 그래프 DB / 하이브리드 검색**: 브랜드별 작업지시서·Q/C 이력이 수천 건(노드 ≥ 5,000개) 쌓일 때 도입한다.

## 6. 효과 검증 실험 방법과 통과 기준

- **질문 세트 분리(과적합 방지)**: 조정용(Dev) = `docs/pattern-cad/answer-questions.json` 8개(Q1~Q8), 검증 전용(Holdout) = 패턴사가 별도 작성한 `docs/pattern-cad/answer-questions-holdout.json` 4개(`H1~H4`, 조정 단계에서 열람·사용 금지).
- **비교 조건 및 실행 규칙**: `Baseline(baseline-answers.md 8개)` vs `안 A(비수치 지식 md 4개 + Few-shot)` vs `안 B(A + 앱 선계산 비율·차이 + ID 기반 일반 기준 + 라우팅)`를 동일 질문으로 비교한다. `tools/collect-answers.ts`는 CLI 한도를 지키기 위해 **조정자 확인 후 1회 4문항씩** 실행한다.
- **통과 기준 (`acceptance.md` 기준 준거)**
  1. 패턴사 채점(정확성·전문성·실행 가능성·정직함·읽기 쉬움 각 0~2점): **모든 질문 8점 이상**, **정확성·정직함 전원 2점**, 잘못된 재단 유발 **`막힘` 0건**.
  2. **수치 안전성**: `check-numbers.ts`·CLI 도구 차단 완화 없이 **Q4류 의도치 않은 문장 삭제 0건** + **§3-A 방어 테스트 5종(교차 오용·한쪽 발췌·도면 오인·단위/ID 오용·기존 회귀) 100% 통과**.
  3. **일반화 검증**: Holdout 4개 평균 점수가 Dev 8개 평균과 **1.0점 이내** 격차이고 Holdout 전 문항 8점 이상.
  4. **비용·속도 가드레일**: 평균 응답 시간 `≤ 24초`(기준 20.9초 대비 +3초 이내), 라우팅 적용 후 시스템 프롬프트 토큰이 현행(`~6,273 tok` o200k 추정) 이하.
