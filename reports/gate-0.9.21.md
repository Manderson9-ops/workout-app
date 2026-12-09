# 게이트 0.9.21-preview (운동 중 슈퍼세트 묶기/풀기 + 아이폰 키보드 겹침 — D-087), 2026-12-09

가지 `w-kb-superset` (origin/main 0.9.20 b207657 위). 근거 = 사용자 /ogf 「3-4가 가장 좋다… 묶는 모양을 쇠사슬 양쪽으로 두고 양쪽 중 아무 곳이나 누르면 묶는 기능… 묶이면 안 묶였을 때와 구분… 디자인 품질 8.0/10 이상 준수 / 키보드가 안 보이는 것까지 함께 배포까지 진행」. 커밋: c753dc8(키보드) → 9766c01(묶기) → 6d66cdc(디자인 심사) → ea9ea69(검토 1회) → 64b1840(검토 2회) → ed512f3(usage2 시험 문구) → 이 파일·실행 기록 커밋.

| 관문 | 결과 |
|---|---|
| typecheck · decisions | 오류 0 · M 결정 33개 불일치 0 (`reports/typecheck-0.9.21.txt`, ed512f3) |
| npm test | vitest 55파일 **905/905**, 줄 커버리지 99.53%(3210/3225), 플랜 72/72 (`reports/gate-unit-0.9.21.txt`, 64b1840 — ed512f3 는 e2e 파일만 바꿈). 참고: 그 전 실행(ea9ea69, 검토자 4명·그래프 재생성과 동시)에서 플랜 성능 시험이 204ms(기준 200ms)로 1번 흔들림 — 플래너 코드는 이 가지에서 안 바뀜, 부하로 봄(INFERRED) |
| build | EXIT 0 (`reports/build-0.9.21.txt`) |
| E2E 전체 | 64b1840 두 브라우저 2 workers: **477 통과 · 6 실패 · 1 건너뜀** (`reports/e2e-0.9.21-full.txt`, 22.0분). 실패 6 = `e2e/usage2.spec.ts:194` 루틴 반영 확인 창 문구(이번에 「목록·순서·묶음」으로 바꾼 문구를 시험이 옛 문구로 기대) 3경우 × 2브라우저 → 시험 문구 고침(ed512f3) → usage2 **24/24** (`reports/e2e-0.9.21-usage2-ed512f3.txt`). 건너뜀 1 = webkit 의 손가락 끌기 시험(CDP 터치는 chromium 만) |
| E2E 전체 (최종 코드 단일 실행) | e0e1199 두 브라우저 2 workers: **482 통과 · 1 실패 · 1 건너뜀** (`reports/e2e-0.9.21-full-final.txt`, 19.8분). 실패 1 = webkit `app.spec.ts:2559` 서비스 워커 오프라인 시험이 시험 시작 전 `page.goto` 60초 시간 초과(단언 실패 아님). 이번 가지는 서비스 워커를 안 바꿈, 64b1840 전체 실행에서는 통과, 혼자 다시 돌리면 **3/3 통과**(`reports/e2e-0.9.21-sw-rerun.txt`) → 부하에 따른 흔들림으로 판정(INFERRED). usage2 6건은 이번 실행에서 모두 통과 |
| 묶기·키보드 e2e | 64b1840 workout-link + keyboard **33 통과 · 1 건너뜀** (`reports/e2e-0.9.21-link-64b1840.txt`) |
| 일부러 고장 내 보기 | 두 번 누름 방지(`sameAt`)를 뺀 코드에서 두 번 누름 시험 **실패**(벤치+풀업+레그프레스 3개 묶임) → 복원 (`reports/e2e-0.9.21-mutation-doubletap.txt`) |
| UX/UI 감사 | 64b1840 uxui e2e **20/20**, 감사 PASS 22 · INFO 4 · JUDGED 11 · N/A 12, 44pt 미만 0 · 가로 스크롤 0 (`reports/uxui-0.9.21.txt`) |
| 디자인 심사 (사용자 기준 8.0) | 1회 8.31(시각 위계 7.75) → 2회 **8.75**(모든 축 8.0 이상). 채점표 `G docs/reviews/v0.9.21.md` |
| 독립 검토 (9.5) | 1회 8.9 → 2회 **9.5 조건부 통과**(조건 = 전체 자동 시험 통과) → 3회 결과는 `G docs/reviews/v0.9.21.md` |
| 역할 패널 (9.25 · 최저 8.0) | 1회 8.35 → 2회 9.05 → 3회 결과는 같은 파일 |
| 동기화 서버 | `syncMerge.ts`·`syncStamp.ts`·`hlc.ts`·`tools/gas/` 변경 없음(`git diff --name-only origin/main`) → Apps Script 배포 불필요 |
| 공개 저장소 위험 | 바뀐 파일은 src·tests·e2e·CHANGELOG·package.json·reports 뿐. G 의 sync/·feedback/·운동 기록·graphify-out 없음 |

## 확인하지 못한 것 (실기기)
- 실제 아이폰 키보드(visualViewport 실제 값·offsetTop 밀림): e2e 는 가짜 viewport 높이로만 확인(스크린샷 `reports/screens/*-kb-picker-open.png`, 저장소 무시 파일)
- 아이폰 손가락 끌기: chromium CDP 터치 흉내만, iOS Safari 실제 터치는 미확인
- VoiceOver 로 누를 때 click.detail 값(키보드 초점 이동 판정에 씀)
- 손가락으로 확대한 동안은 키보드 판정을 끔(알려진 한계, 검토 기록 2회 뒤 조치)
