# 1차 검수 반영 정리 (`knowledge-maker.md` 기준)

패턴사의 검수 결과(`docs/pattern-cad/rounds/knowledge-maker.md`)를 `docs/pattern-cad/llm/draft-knowledge/` 4개 파일과 `docs/pattern-cad/llm/proposal.md`에 반영했다. 앱 코드는 수정하지 않았고, `answer-questions-holdout.json`은 열람하지 않았다.

## 1. `draft-knowledge/` 4개 파일 수정 내역 (도메인 지적 9건 전원 수용)
- **`01-fit-triage.md`**: 우븐(밸런스 우선)과 폴로 니트(무거운 카라·짧은 카라 장력·플라켓 벌어짐·어깨 테이프 누락) 구분 가봉 절차 반영(9행). 팽팽한 가로 주름(장력)과 힘없이 고이는 가로 처짐 주름(세로 길이 잉여) 구분 반영(10행).
- **`02-armhole-sleeve-ease.md`**: 노치~겨드랑이 일치 및 상단 이세 규칙을 셋인 우븐으로 한정하고 니트·드롭 숄더·래글런·두 장 소매 예외 추가(9행). 품 변경 시 소매통 위주 연동·소매부리 유지 확인 추가(14행). 이세 과다 시 소매산 높이·곡선 폭/소매통·암홀 보정의 3갈래 판단 추가(15행).
- **`03-neck-collar-rib.md`**: 목선 수정 후 니트 시보리·카라는 완성 목둘레와 같은 길이가 아니라 원단 신축에 맞는 단축 비율로 재산출하도록 치명적 오류 수정(14행). 단순 4등분 대신 앞·뒤 목둘레 길이 차이를 고려한 노치 배분으로 수정(9행·17행 일관 반영).
- **`04-seam-hem-grading.md`**: 기장 수정 시 경사진 옆선·테이퍼드 소매의 실제 봉제선 길이·꺾임·안감 턴업 여유 확인(11행) 및 옆트임과 주머니·허리선·단추 간격 비율 변화 확인(16행) 추가.

### `evidence.ts` 검증에 따른 표기 조정 (도메인 의미 동일, 수치 검사 완화 없음)
`src/ai/evidence.ts`의 `hideUnsupportedNumbers`로 수정안을 직접 시험한 결과 아래 2가지 표기가 문장 전체 삭제를 유발해 비숫자 표현으로만 다듬었다.
- `"1:1로 맞추고"` (`02-armhole-sleeve-ease.md` 9행) → `quantitiesIn`이 `1`, `1`을 미확인 숫자로 추출해 문장이 삭제됨 → `"이세 없이 같은 길이로 맞추고"`로 표기.
- 문장 안의 원문자 `"① ② ③"` (`02-armhole-sleeve-ease.md` 15행, `04-seam-hem-grading.md` 10–11행) → NFKC 정규화 시 `1`, `2`, `3`으로 바뀌어 문장이 삭제됨 → 문장 연결어·쉼표 나열로 표기.
- 반영 후 4개 파일 합계 **12,398 B (5,293자, o200k ~2,862 tok 추정)**, 빈 `knownNumbers` 기준 **`hideUnsupportedNumbers` 탈락 문장 0건**을 확인했다.

## 2. `proposal.md` 수정 내역
- **심의 통과 5종으로 일반 기준 목록 확정** (§3-A): `knit-neckband-jersey-ratio`(85~90%), `knit-overlock-sa`(6mm), `woven-armhole-sa-industrial`(10mm), `woven-commercial-sa`(15mm), `grade-eu-girth`(40mm). 출처 불일치·단일 출처 항목 제외 사유를 명시했다.
- **단일 기준값(`min === max`) 검증 규칙 확정** (§3-A, 수치 검사 완화 없음):
  - 범위값(`min < max`)은 양끝 쌍 모두와 단위가 일치할 때만 허용.
  - 단일값(`min === max`)은 문장 내 추출 수치가 정확히 `entry.min` 단일 길이와 일치할 때만 허용(`4cm(40mm)` 같은 동일 길이 단위 병기는 허용, `6~8mm` 같은 임의 범위 확장·근사치·비율 오용은 삭제).
  - 각 항목의 **필수 주의 문장**은 `6–10 mm`·`2인치(50 mm)`·`EU 44–46` 등 참고 숫자가 AI 문장 필터에 걸리거나 누락되는 문제를 막기 위해 AI 자유 작성 대신 **앱이 `[ref:<id>]` 통과 시 레지스트리에서 결정적으로 부착**하도록 설계했다.
- **방어 테스트·토큰표·Holdout 갱신**: 단일값 임의 범위 확장/단위 병기 테스트를 추가하고, 갱신된 `draft-knowledge/` 크기(12.4KB)와 `answer-questions-holdout.json`(`H1~H4`, 미열람)을 반영했다.
