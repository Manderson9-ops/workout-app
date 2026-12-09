# 게이트 0.9.22-preview (플랜 화면 묶기/풀기를 쇠사슬로 — D-088), 2026-12-10

가지 `w-plan-link` (origin/main 0.9.21 724d6ad 위). 근거 = 사용자 /ogf 「플랜 모드에서는 묶음/풀기 기능이 되지 않음을 확인했다. 해당 문제를 확인 후 해결 및 배포까지 진행 승인」 + 1단계 「추천 운동」 아이폰 화면 사진(묶기·풀기 수단 없음).

원인: D-075 로 플랜 화면을 1단계(추천 운동)·2단계(구체적인 플랜)로 나눌 때 D-046 묶기·풀기 글자 버튼이 2단계 카드 안에만 남았다(724d6ad `PlanBuilder.tsx` 의 `mergeWithNextBlock`·`splitPlanBlock` 호출은 detail 블록 안 680-692행뿐). 사용자가 보던 1단계에는 묶거나 풀 수단이 아예 없었다.

커밋: 76b62f1(구현) → 08aff83(검토 1회) → f4b1688(검토 2회) → b58fa11(검토 3회·패널·디자인) → 357a9c7(줄 끝 문장부호) → 223243d(검토 4회) → 33bfeee(검토 5회·패널) → 이 파일·실행 기록 커밋. **최종 코드 = 33bfeee** (`33bfeee77cd909b2a35526eb21b20aedb77c673e`).

로그 파일 첫 줄에 그 실행 때의 HEAD 해시와 작업 트리 변경 여부가 있다(`*-33bfeee.txt`, `*-223243d-*.txt` 일부). 이름에 해시가 없는 `*-0.9.22.txt` 와 223243d·357a9c7 의 일부 로그에는 헤더가 없다 — 실행 시각과 커밋 시각으로 연결한 것이라(b58fa11 커밋 03:43, 그 관문 로그 03:44~04:12) 참고용으로만 쓴다.

## 최종 코드 33bfeee 관문 (다른 작업 없이 혼자 실행)

| 관문 | 결과 |
|---|---|
| typecheck | 오류 0 (`reports/typecheck-0.9.22-33bfeee.txt`) |
| decisions | M 결정 33개 불일치 0 (`reports/decisions-0.9.22-33bfeee.txt`) |
| npm test | vitest 55파일 **914/914**(planEdit 30 포함), 줄 커버리지 99.53%, `tests/planner.test.ts` 단독 **72/72** (`reports/gate-unit-0.9.22-33bfeee.txt`) |
| build | EXIT 0 (`reports/build-0.9.22-33bfeee.txt`) |
| E2E 전체 | 두 브라우저 2 workers **516 통과 · 1 실패 · 1 건너뜀** (`reports/e2e-full-0.9.22-33bfeee.txt`, 20.8분). 실패 1 = webkit `motion-records.spec.ts:304` 기록 탭 무한 스크롤 시험이 시작 단계(`boot` 의 「운동 기록」 탭 찾기)에서 시간 초과 — 이번 가지가 안 건드린 화면. 혼자 3번 다시 돌리면 **3/3 통과** (`reports/e2e-0.9.22-33bfeee-webkit-rerun.txt`) → 부하에 따른 흔들림으로 판정(INFERRED). 건너뜀 1 = webkit 손가락 끌기 시험(CDP 터치는 chromium 만). `e2e/plan-link.spec.ts` 17개 × 두 브라우저 모두 통과 |
| 일부러 고장 내 보기 | 같은 줄 0.35초 두 번 누름 막기를 끈 코드(패치 = `reports/mutation-0.9.22-sameRowGuard.patch`, 한 줄 `if (false && …)`)에서 `plan-link.spec.ts:233` 만 두 브라우저 모두 **실패**, 나머지 32 통과 → 원래 줄로 복원, 복원 뒤 `git status --porcelain src tests e2e` 비어 있음 (`reports/e2e-0.9.22-33bfeee-mutation-sameRowGuard.txt` 끝 줄). 패치가 깨끗한 33bfeee 트리에 그대로 적용·해제되는 것 = `reports/mutation-0.9.22-sameRowGuard-check.txt`. 같은 변이를 357a9c7 작업 트리(시험 12개, chromium 만)에서 처음 돌린 기록 = `reports/e2e-0.9.22-mutation-sameRowGuard.txt`. 값 고르기 규칙·분할 범위 검사는 변이 대신 단위 시험 30개(`tests/planEdit.test.ts`)가 덮음 |
| UX/UI 감사 | uxui e2e **20/20**, 감사 PASS 22 · INFO 4 · JUDGED 11 · N/A 12 (`reports/uxui-0.9.22-33bfeee.txt`). webkit 줄 끝 문장부호 24 = 상한 24(여유 0). 감사의 `code_hash` 는 `src/ui` 와 styles.css 만 보고 CHANGELOG.json 은 안 봄 → CHANGELOG 문구만 바꾼 뒤의 측정이 낡았는지 감사가 알아채지 못하는 사각. 그래서 최종 커밋에서 다시 돌린 이 로그를 근거로 씀 |
| 동기화 서버 | `syncMerge.ts`·`syncStamp.ts`·`hlc.ts`·`tools/gas/` 변경 없음 (`git diff --name-only 724d6ad..HEAD`) → Apps Script 배포 불필요 |
| 공개 저장소 위험 | 바뀐 파일은 src·tests·e2e·CHANGELOG·package.json·reports 뿐. G 의 sync/·feedback/·운동 기록·graphify-out 없음 |

## 그 전 실행 (참고)
- b58fa11: e2e 506 통과 · 1 실패(webkit `uxui.spec.ts:144` 줄 끝 문장부호 25 > 24 — CHANGELOG 4번째 줄 「묶음에는 「」의 여는 괄호가 줄 끝에 옴 → 357a9c7 에서 「3개 이상 묶이면」으로 고침) · 1 건너뜀 (`reports/e2e-full-0.9.22.txt`). 357a9c7 uxui 20/20 (`reports/uxui-0.9.22-357a9c7.txt`)
- 223243d: e2e 512 통과 · 3 실패(webkit 페이지 열기 시간 초과 2·기록 탭 1, 혼자 9/9 — `reports/e2e-0.9.22-223243d-webkit-rerun.txt`), 변이 `reports/e2e-0.9.22-223243d-mutation-sameRowGuard.txt`, webkit 3회 반복 48 통과 `reports/e2e-plan-link-0.9.22-223243d-webkit-x3.txt`, decisions `reports/decisions-0.9.22-223243d.txt`
- 플랜 성능 시험(기준 200ms): b58fa11 관문 214ms, 357a9c7 단독 283ms(`reports/planner-solo-0.9.22-357a9c7.txt`), 연속 3번 416·364·332ms(`reports/planner-solo-0.9.22-357a9c7-rerun.txt` — `npx vitest run tests/planner.test.ts -t 성능` 3번의 결과 줄만 뽑은 것)로 실패, 223243d·33bfeee 에서는 통과(`reports/planner-0.9.22-223243d-solo.txt`, 위 관문). 플래너가 가져오는 파일 중 이번 가지에서 바뀐 것은 `version.ts`(버전 글자 한 줄)뿐 → 검토자 여러 명이 함께 돌던 PC 부하로 봄(INFERRED, 0.9.21 에서도 204ms 1회)

## 다시 돌리는 명령
`npm run typecheck` · `npm run decisions:check` · `npm test` · `npm run build` · `npx playwright test --workers=2` · `npm run test:uxui` · 묶기만 `npx playwright test e2e/plan-link.spec.ts` · 단위만 `npx vitest run tests/planEdit.test.ts tests/session.test.ts` · 변이 = `git apply reports/mutation-0.9.22-sameRowGuard.patch` → `npx playwright test e2e/plan-link.spec.ts` → `git apply -R reports/mutation-0.9.22-sameRowGuard.patch`

## 되돌리기
배포 전 기준 = 724d6ad (0.9.21-preview, `724d6ad0e9db50ab95e76f0e39bed3b38ede6b78`).
- 본판(origin): `py -3.14 ~/.claude/tools/safe_git_push.py origin +724d6ad0e9db50ab95e76f0e39bed3b38ede6b78:main`
- 미리 보기 판(next = https://github.com/Manderson9-ops/workout-app-next.git): `py -3.14 ~/.claude/tools/safe_git_push.py next +724d6ad0e9db50ab95e76f0e39bed3b38ede6b78:main`
- 강제 push 대신: `git revert --no-edit 724d6ad..<배포 커밋>` 뒤 보통 push(기록이 남음, AGENTS 규칙 11·D-019). 어느 쪽이든 Pages 가 다시 배포하고, 기기는 「새 버전이 있어요」 [적용] 뒤 0.9.21-preview 로 돌아감(서비스 워커는 빌드 이름이 바뀌면 새로 설치됨 — `app.spec.ts:2223`)

## 확인하지 못한 것 (실기기 — 배포 뒤 사용자만 할 수 있음)
- 실제 아이폰 손가락으로 1단계 연결줄 묶기 → 이음매 풀기 → [되돌리기] (e2e 는 아이폰 흉내 + 마우스·키보드 입력, `.tap` 없음)
- 기기의 서비스 워커가 새 판(0.9.22-preview)을 받았는지 — 설정 › 앱 정보 버전으로 확인
- VoiceOver 로 누를 때 click.detail 값(키보드 초점 이동 판정에 씀)과 묶은 뒤 초점 위치, 음성 제어로 「묶음에 넣기」 부르기

## 알려진 한계 (범위 밖, D-088 ⑥)
- 「다시 추천」을 누르면 손으로 묶은 묶음이 사라짐(생성기가 새로 짬) — 사용자가 「또 묶기가 안 된다」로 느낄 수 있는 가장 가능성 높은 경로
- 합치면 운동이 4개를 넘는 곳에는 연결줄이 없고, 이유를 화면에서 알려주지 않음
- 낱개 블록이 풀기 전 묶음의 휴식·전환 값을 플랜 화면 안에서 지니고 다님(다른 짝과 묶으면 그 값이 쓰일 수 있음). 루틴 저장 때 낱개는 120·10초로 저장(33bfeee, `session.ts:56-65`)
- 이음매 버튼 이름 「A·B 사이에서 묶음 풀기」가 보이는 글 「여기서 풀기」와 다름 — 운동 화면(D-087)과 같은 방식, 두 화면을 함께 바꿀 일
- 같은 줄을 0.35초 안에 다시 누르면 안내 없이 무시(두 번 누름 막기). 막는 것은 같은 줄뿐이라, 1단계에서 낱개 둘을 묶으면 배지 줄이 생겨 첫 운동의 「삭제」가 방금 누른 쇠사슬 자리 근처로 내려옴 — 빠르게 두 번 누르면 두 번째 손가락이 운동을 지울 수 있음(검토 6회 F1, CSS 계산 INFERRED·실기기 UNCERTAIN, e2e 는 화면 좌표로 누르지 않아 못 봄)
- 묶음+묶음을 「묶음 합치기」로 합쳤다가 같은 이음매에서 풀면 뒤 묶음이 직접 바꾼 휴식 값을 잃고 앞 묶음 값이 됨(예: 105·135 → 합침 105 → 풀기 105·105). 6초 [되돌리기]는 정확히 복원함(검토 6회 F2, CONFIRMED)
- 풀기 뒤 알림을 ×·Esc 로 닫으면 초점이 그 자리 「다시 묶기」 연결줄로 감 — Enter 한 번이면 되돌리기와 같은 결과(패널 4회 ML)
- `src/core/planEdit.ts:84` `mergeWithNextBlock` 주석이 옛 규칙(플랜 휴식값) 그대로 — 실제 규칙은 같은 파일 97-100행·D-088(패널 4회 Skeptic)
- 카드 사이 줄이 늘어 플랜 세로 길이가 길어짐, 되돌리기 알림이 6초 동안 아래 카드를 가림(디자인 심사 3회 남은 지적)
- 플랜 화면 ≡ 끌어 겹쳐 묶기, 루틴 편집 화면 쇠사슬화는 아직 없음
