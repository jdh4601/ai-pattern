# 위험 요소 시험 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 폴로 DXF의 수정·저장과 Claude API 응답이 실제로 가능한지 화면 구현 전에 확인한다.

**Architecture:** DXF를 줄 단위로 보존하고 필요한 좌표 줄만 교체한다. 계산은 DOM과 Node에 의존하지 않는 순수 함수로 작성한다. AI는 수정 종류와 조정량만 제안하고 치수는 계산 코드가 만든다.

**Tech Stack:** TypeScript strict, Jest, `@anthropic-ai/sdk`

**Spec:** `docs/superpowers/specs/2026-12-28-ai-pattern-design.md`

## Global Constraints

- 원본 파일을 덮어쓰지 않는다. 다른 14개 사이즈의 줄은 바이트 단위로 같아야 한다.
- 내부 단위는 mm, 표시는 cm 소수 첫째 자리다.
- 목둘레와 카라의 차이는 표시된 두 값의 차이로 계산한다.
- 조정량 상한은 없다. 도형으로 성립하지 않는 경우만 막는다.
- 연결 실패 시 중단하며 AI 없는 해결안으로 대체하지 않는다.
- 실제 패턴 파일은 `fixtures/private/`에만 두고 커밋하지 않는다. 저장소는 공개 상태다.

## Review Focus

- 앞판·뒤판·카라를 찾지 못한 파일: 추측하지 않고 이유를 반환한다. (Task 2)
- 목너비보다 큰 조정량: 뒤집힌 곡선을 만들지 않고 이유를 반환한다. (Task 3)
- 숫자가 아닌 조정량: 이유를 반환한다. (Task 3)
- 선택한 사이즈가 없는 파일: 이유를 반환한다. (Task 2)
- 저장 파일에 연결되지 않은 선: 저장 후 다시 읽을 때 실패로 처리한다. (Task 3)

## Task 1: DXF 줄 보존

**Files:** `src/core/dxf/document.ts`, `src/core/dxf/document.test.ts`, 프로젝트 설정

**Produces:** `parseDxf(text): Result<DxfDocument>`, `serializeDxf(doc): string`, `movePoints(doc, block, move): DxfDocument`

- [ ] 변경이 없으면 저장 결과가 원본과 같은지 11개 파일로 시험한다.
- [ ] 한 블록의 좌표를 옮기면 다른 줄은 그대로인지 시험한다.
- [ ] 구현, 통과 확인, 커밋

## Task 2: 조각과 치수

**Files:** `src/core/pattern.ts`, `src/core/neck.ts`와 테스트

**Produces:** `readPattern(doc, size?): Result<Pattern>`, `measureGarment(pattern): Result<Measurements>`

- [ ] 폴로가 사이즈 50, 조각 8개이고 설계 5절의 원본 수치와 같은지 시험한다.
- [ ] 11개 파일의 조각 수를 Python 판독 결과와 비교한다.
- [ ] 구현, 통과 확인, 커밋

앞중심·뒤중심은 레이어 6의 골선으로 찾고, 45도를 넘게 꺾이는 모서리에서 목둘레, 어깨선, 암홀을 나눈다.

## Task 3: 해결안과 저장

**Files:** `src/core/solutions.ts`와 테스트

**Produces:** `applyAdjustment(doc, size, adjustment): Result<{ doc; before; after }>`

`Adjustment`는 `raise-front-neck { mm }`, `narrow-neck { mm }`, `match-collar` 중 하나다.

- [ ] 해결안 3개가 설계 5절의 모든 수치와 같은지 시험한다.
- [ ] 저장하고 다시 읽은 치수가 0.1mm 이내인지, 다른 사이즈가 그대로인지 시험한다.
- [ ] 구현, 통과 확인, 커밋

목점 이동량 `d`는 곡선 길이 비율 `t`에 대해 `d * (3t^2 - 2t^3)`로 나눈다. Figma에 그려진 곡선과 같은 규칙이다. 목너비를 줄일 때 옆목점은 어깨선의 연장선을 따라 움직인다. 이때 `mm`은 목너비(골선에 수직인 폭)의 감소량이며, 어깨선을 따라 움직이는 거리는 `mm / cos(어깨 기울기)`다. 폴로에서 5mm는 약 5.16mm 이동이다. 카라는 중심을 기준으로 길이 방향으로만 늘리거나 줄인다.

## Task 4: AI 응답 시험

**Files:** `src/ai/contract.ts`, `src/ai/advisor.ts`와 테스트, `scripts/try-ai.ts`

- [ ] 형식 오류, 거절, 연결 실패가 각각 다른 오류로 반환되는지 가짜 클라이언트로 시험한다.
- [ ] 텍스트·이미지·PDF 첨부가 모두 요청에 포함되는지 시험한다.
- [ ] 사용자의 Claude Console 로그인 후 실제 호출을 확인한다.
- [ ] 결과를 `docs/notes/risk-trial.md`에 기록하고 커밋한다.

이 시험이 통과하면 앱 기반과 에이전트 4개의 병렬 작업 계획을 별도 문서로 작성한다.
