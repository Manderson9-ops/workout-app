# 게이트 0.9.20-preview (모션 목업 v1 적용 — D-085), 2026-12-07

가지 `w-motion` (main 0.9.19 e078985 위). 근거 = 사용자 "확인한 목업(docs/research/motion36/mockup/mockup.html)을 적용 — 별도의 수정없이 제안안 승인"(/ogfw), 결정 D-085.

| 관문 | 결과 |
|---|---|
| typecheck | 오류 0 (`npm run typecheck`) |
| decisions:check | M 결정 33개 불일치 0 |
| npm test | vitest 53파일 876/876, src/core 줄 커버리지 99.52%, 플랜 72/72 (`reports/unit-0.9.20.txt`). 앞선 실행 2번은 시간 재기 시험이 흔들림: diag 1,000번 50ms(77.6ms) 1번, 플랜 "부위 8개 … 200ms 이하" 1번. 두 모듈 모두 이번 가지에서 바뀌지 않음(`git diff --stat e078985 -- src/core` = backup·types·version 만), diag 단독 2번 20/20, 마지막 전체 실행 통과 |
| test:plans | 72/72 |
| E2E 전체 | 두 브라우저 **436/436** (12.2분, `reports/e2e-0.9.20-full.txt`). 0.9.19 의 190+190 에 새 모션 시험(motion-workout 7·settings 10·records 5·nav 6 = 28개, 브라우저마다) 포함 — (190 + 28) × 2 |
| UX/UI 감사 | `npm run test:uxui` 20/20 · 감사 PASS 22 · INFO 4 · JUDGED 11 · N/A 12 (`reports/uxui-audit-0.9.20.txt`) |
| 목업 적용 점검 | `check_applied.py` PASS 26/26 (CSS 표식 · 화면 코드 · e2e 제목) |
| 동기화 서버 | syncMerge·syncStamp·hlc·tools/gas 변경 없음 → Apps Script 재배포 불필요 |
| 저장 구조 | 운동 기록에 선택 필드 `rating`(1~5 정수) 추가. 없는 기록은 예전과 같음. 백업 불러오기 검사(`workoutOk`)가 1~5 정수만 허용(`tests/rating.test.ts`). DB 버전·localStorage 키 구조 변경 없음(새 키 `app.newAboutCount` 는 화면 표시용) |
| 독립 검토 (Opus, 9.5) | `G:/내 드라이브/WORK_OUT_APP/docs/reviews/v0.9.20.md` |

## 적용 중 고친 것 (목업에 없던 결함)
- 새로 바뀐 점 시트가 모든 판(21개)을 보이던 회귀 → 0.9.19 와 같은 처음 8줄 + [모두 보기]
- 내 수준 방향키를 빠르게 두 번 누르면 한 칸만 움직임 → 현재 선택을 화면 상태에서 읽음
- 당겨 다시 읽기 화면 넘침 막기를 인라인 스타일 대신 `html.ptr-on` 클래스로 (WebKit Windows 판은 overscroll-behavior 미지원 — 시험은 클래스 + 지원 엔진에서만 계산 값)

## 기존 시험을 고친 것 (검사 내용은 그대로)
- 소리·휴식 끝 진동·휴식 끝 알림: `aria-pressed` 버튼 → `role=switch`·`aria-checked`. 초보/중급/상급: radio·`aria-checked`. 앱 정보 "새" → 숫자 배지
- D-048 내 루틴 마지막 단계: 기록 탭 기본이 요약이라 [운동 기록] 탭을 누른 뒤 카드 확인. **0.9.19(e078985)에서도 같은 단계가 두 브라우저 4/4 실패**(이 PC, 2026-12-07 01:5x) — 이번 변경과 무관한 시험 쪽 원인
- 개선 메모 D-042~D-045: `test.slow()`. 결정 4개를 한 시험에서 보는 긴 시험으로 혼자 37.6초(0.9.19) / 43.7초(0.9.20), webkit 동시 실행 부하에서 60초를 넘음. 단계별 실행 기록(trace) 합계 차이 약 1초, 특정 단계가 크게 느려지지 않음

## 사람 확인으로 남는 것
실제 아이폰에서 움직임 체감(특히 C21 종이 조각·C05 당겨 다시 읽기), VoiceOver 로 스위치·별점 읽기, 동작 줄이기 켬 상태.
