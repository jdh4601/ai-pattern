통과

# M0 가로 도면 4회차 검토 (방향 확인 창 막힘 해소 확인)

- **검토 대상**: `src/app/PieceStatusDialog.tsx`, `src/app/PieceStatusDialog.module.css`, `src/app/pieces.test.tsx`
- **실행 확인**: `npx jest src/app/pieces.test.tsx` — 13/13 통과.

## 막힘 해소 확인

| 항목 | 판정 | 확인한 사실 |
|---|---|---|
| 미선택 기본값 및 선택 조각만 확정 | **좋음** | `[사실]` `src/app/PieceStatusDialog.tsx:42-43, 58, 94`에서 `isSuggested` 조각의 기본값이 `'추정: 위쪽이 맞음 (미확정)'`(비활성 옵션)으로 바뀌었고, `answered`는 사용자가 실제로 `keep`/`flip`을 고른 조각만 포함한다. 창을 열었을 때 `적용` 단추가 비활성화되며, `src/app/pieces.test.tsx:111-119`에서 `mixedJacket`의 `Pocket`만 고르고 `적용`할 때 `{ Pocket_M: 'right' }`만 저장되고 거꾸로 놓인 `Body_Front`는 `방향 확인 필요`로 남음을 확인했다. |
| 명시적 일괄 선택 단추(기존 선택 보존) | **좋음** | `[사실]` `src/app/PieceStatusDialog.tsx:61, 72-74`에서 `'추정한 N개 모두 ‘그림의 위쪽이 맞음’으로 선택'` 단추가 `{ ...suggested, ...turns }` 순서로 병합하므로 이미 `'반대'`로 고른 조각은 덮어쓰지 않는다(`src/app/pieces.test.tsx:127-131` 검증). |
| 썸네일 확대 및 `▲ 위`/`▲ 위?` 표시 | **좋음** | `[사실]` `src/app/PieceStatusDialog.module.css:4, 6`에서 `56px → 92px`로 커졌고, `src/app/PieceStatusDialog.tsx:32`에서 카라를 제외한 조각 위에 `▲ 위` / `▲ 위?`를 표시한다. 실제 화면 레이아웃과 가독성은 e2e 및 시각 확인 결과로 최종 점검하면 된다. |

## 참고 (막힘 아님)
- `[사실]` `src/app/PieceStatusDialog.tsx:32`는 `needsDirection` 기준으로 `?`를 붙이므로, `GMH2446F17`처럼 `blocked.kind === 'drawing'`(완성선 때문에 전체 수정 불가)이면서 `upSource === 'guess'`인 조각은 목록 그림 위에 `▲ 위`(물음표 없음)로 표시된다. 이 파일은 수정 자체가 차단되어 오재단 위험은 없지만, 추후 M2에서 완성선 파일 수정을 열 때 `upSource === 'guess' || upSource === 'convention'` 기준으로 통일하면 더 일관적이다.
- M0 3회차의 막힘 1건이 완전히 해소되었으므로 **M0 통과**로 판정한다.
