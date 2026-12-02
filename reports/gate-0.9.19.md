# 게이트 0.9.19-preview (경쟁 앱 비교 개선 1차 — I-01·I-08·I-10·I-12·I-16), 2026-12-01

가지 `w-compare` (main edbb468 위 2커밋: c43bd64 1차 구현 · 7665fc0 코드 패널 지적 반영). 근거 문서 = `G:/내 드라이브/WORK_OUT_APP/docs/research/경쟁앱_UXUI_비교_20261201.md` 6.3.

| 관문 | 결과 |
|---|---|
| typecheck | 7665fc0 오류 0 (`npm run typecheck`) |
| decisions:check | M 결정 33개 불일치 0 |
| npm test | 7665fc0: 단위 866 통과, src/core 줄 커버리지 99.65%(재판정 Replication 실측, 로그 미보존 — 패널 뒤 수정본 로그는 `reports/unit-0.9.19-wip.txt`). 플랜 72 중 성능 시험 1개("부위 8개 … 120분 200ms 이하")가 한 번 200.57ms 로 실패, 단독 재실행 72/72 통과 — 플래너 코드는 main 과 같음(diff 0줄), 시스템 메모리 부족 중 시간 흔들림으로 봄(INFERRED) |
| E2E 바뀐 시험 | 7665fc0: 새 시험 4개(I-01 휴식 넘김 · I-16 바꾼 것 지우고 다시 추천 · I-08 묶음 색 점 · I-12 펼침 표시 자리) + 관련 기존 회귀 1개(D-056 "휴식: 첫 휴식에 안내…") — iphone-chromium 5/5, iphone-webkit 5/5 (`--workers=1 -g "I-01 휴식 넘김\|I-16\|I-08\|I-12\|휴식: 첫 휴식에 안내"`, 메인 실행, 로그 미보존). 패널 뒤 수정본 로그 = `reports/e2e-0.9.19-wip-*-targeted.txt` |
| E2E 전체 | **미완** — 2026-12-01 전체 실행(c43bd64 + 작업 폴더 차이 = e2e 주석 한 줄)이 시스템 메모리 부족으로 중단(브라우저 "Target crashed"·작업자 비정상 종료 14건, 모두 환경 오류, 로그 미보존). 그 전 구현 에이전트 보고(로그 없음, 검증 불가): chromium 183/184·webkit 181/184 — 이때는 I-01 e2e 를 넣기 전이라 분모가 main 과 같은 184. chromium 실패 1 = 0.9.3 서비스 워커 오프라인 시험(에이전트가 변경을 잠시 빼고 돌려도 실패했다고 보고, 0.9.18 기록 `e2e-0.9.18-673f784-chromium-w1.txt` 에서는 통과 — main 재실행은 안 함, 원인 미확인 UNCERTAIN). **2026-12-01~02 재실행 결과는 아래 「전체 e2e 재실행」 절** |
| UX/UI 감사 게이트 | c43bd64 `npm run test:uxui` 20 통과, 감사 PASS 22 · INFO 4 · JUDGED 11 · N/A 12. 최종(392131b + 아래 2건 수정): `uxui.spec` 두 브라우저 `--workers=1` 20/20 · 감사 PASS 22 · INFO 4 · JUDGED 11 · N/A 12 (`reports/uxui-audit-0.9.19-final.txt`) |
| 최종 단위·타입 | typecheck exit 0 (`reports/typecheck-0.9.19-final.txt`) · vitest 869/869 (`reports/unit-0.9.19-final.txt`). 첫 실행은 00:29~00:30 에 돌아 `tests/gas.test.ts` 2개 실패 — 표본이 "30분·29분 전"이라 자정을 사이에 두고 두 날로 나뉨(시험 쪽 시각 의존, 이번 가지는 gas·sync 무변경). 00:30 재실행 통과 |
| 동기화 서버 | syncMerge·syncStamp·hlc·tools/gas 변경 없음 → Apps Script 재배포 불필요 |
| 저장 구조 | DB·백업·localStorage 변경 없음 |
| role-stacking 패널 (/opanel, 기본 9.0) | 1회 7.38(ML 8.0·Repl 7.0·Skeptic 6.5) → 7665fc0 반영 → 재판정 8.25(ML 8.5·Repl 8.4·Skeptic 7.6) BELOW_GATE, 재판정 1회 상한 — 지적은 패널 뒤 반영(미검토). 기록 = `G:/내 드라이브/WORK_OUT_APP/docs/reviews/v0.9.19.md` |
| 독립 검토 (Opus, 9.5) | 전체 e2e 뒤에 받음 (BLUEPRINT 7.2: 수치 관문 통과 뒤 채점) |
| 사용자 확인 | 미리 보기 판 뒤, 본판은 "메인 배포" 승인 후 |

## 주요 반영
- I-01: 휴식이 끝나면 알약 숫자가 `+m:ss`(저장된 끝 시각 기준이라 다른 탭에 다녀와도 유지), 1분부터 "휴식 끝 · N분 넘김", 2분부터 주의 색(문턱 60·120초 = 앱 판단, `REST_OVER_MIN_SEC`·`REST_OVER_WARN_SEC`). 끝난 뒤 −15 숨김·무시, 할 세트가 없으면 알약 숨김, 넘긴 숫자는 화면 읽기에서 제외
- I-10: 무게 없는 세트 — 맨몸 운동만 "맨몸", 기구는 "—"(지난번 칸·교체 창·루틴 미리보기)·"무게 미기록"(기록 상세·종목 상세)
- I-08: 묶음 A·B 색 점(글자 유지)
- I-12: 루틴 편집 펼침 표시(›)를 줄 오른쪽 위에 고정
- I-16: "다른 추천 조합" → "바꾼 것 지우고 다시 추천"

## 배포 후 확인 (비교 문서 6.1 방법)
- 교란: 0.9.19 는 I-01·I-08·I-10·I-12·I-16 다섯 항목을 함께 낸다. 이 판 전·후 창의 변화는 다섯 항목의 공동 효과로만 적는다. 폰이 실제로 0.9.19 를 쓴 날은 진단 `start` 항목의 앱 버전으로 정한다.
- I-01: 완료 조건 = e2e "I-01 휴식 넘김"(값 연속·1분/2분 문구·−15 없음·보통 클릭·모든 세트 끝). 효과 판단 = 사용자 개선 메모 + 재측정 스크립트의 "휴식 끝 → 돌아옴" 지연(POST 기준 190초)을 공동 효과로 비교. 넘긴 초 진단(새 계측)은 다음 판으로 미룸 — 대가: 넘긴 시간 표시 자체의 효과를 따로 잴 기준값이 없음
- I-10: 완료 조건 = `weightLabel` 단위 표 + e2e I-10(기록 상세·지난번 칸·교체 창). 사용 지표 없음
- I-08 · I-12 · I-16: 완료 조건 = 각 e2e. 효과 판단 = 사용자 개선 메모

## 패널 뒤 조치 ccc007a 확인 (메인 실행)
- typecheck exit 0 · vitest 869/869(+ 플랜 72, 줄 커버리지 99.52% — `reports/unit-0.9.19-wip.txt`) · decisions 0(`reports/typecheck-0.9.19-wip.txt`)
- 바뀐·관련 e2e 6개 `--workers=1`: chromium 6/6(`reports/e2e-0.9.19-wip-chromium-targeted-rerun.txt`), webkit 6/6(`reports/e2e-0.9.19-wip-webkit-targeted-rerun.txt`). 에이전트 묶음 실행에서는 webkit D-056 1개 실패(`...-webkit-targeted.txt`) — 0.9.18 순차 실행에도 있던 기존 흔들림
- 전체 e2e 는 여전히 미완 — 배포 전 두 브라우저 재실행 필요 (→ 아래 절에서 실행)

## 전체 e2e 재실행 — 392131b, `--workers=1` (2026-12-01 밤 ~ 12-02 새벽)
| 브라우저 | 결과 | 로그 |
|---|---|---|
| iphone-chromium | 185/189, 실패 4 | `reports/e2e-0.9.19-392131b-chromium-w1.txt` |
| iphone-webkit | 186/189, 실패 3 | `reports/e2e-0.9.19-392131b-webkit-w1.txt` |

실패 7건 처리:
- **이번 판이 깬 시험 3개 (고침)**: 핵심 흐름 `app.spec.ts:197`·D-055 2단계 `:2421`·D-055 3단계 `:2543` 이 지난번 칸의 화면 읽기 문구를 옛 "40×8" 로 찾음. ccc007a 에서 읽기 문구를 "40킬로그램 8회"(I-10 `prevSpoken`)로 바꾼 것이 원인. 시험을 새 읽기 문구로 찾고 보이는 글자 "40×8" 은 `toHaveText` 로 확인하게 고침 → chromium 3/3 (`reports/e2e-0.9.19-fix-chromium-4.txt`), webkit 은 전체 실행에서 이미 고친 시험으로 통과(로그 10·48·52줄)
- **이번 판이 깬 측정 1개 (고침)**: webkit D-079 줄 끝 문장부호 25 > 상한 24. 늘어난 1건 = 이번 판 CHANGELOG 문구 ", 무게 없는 기구는 —(" (`test-results/uxui-runtime-iphone-webkit.json`). 괄호를 빼고 문장을 나눔 → webkit 통과 (`reports/e2e-0.9.19-fix-webkit-3.txt`)
- **기존 흔들림 1개**: webkit D-035 `beforeEach` 첫 화면 열기 60초 시간 초과 → 단독 재실행 통과 (`reports/e2e-0.9.19-fix-webkit-3.txt`)
- **main 에서도 나는 실패 1개 — webkit D-078 직접 작성**: 이 가지에서 재실행해도 실패, main(edbb468) 임시 작업 폴더에서 2회 중 1회 실패 (`reports/e2e-0.9.19-main-edbb468-d078-webkit-x2.txt`), chromium 은 자정 뒤에도 통과 (`reports/e2e-0.9.19-d078-chromium-after-midnight.txt`). 0.9.18 병렬 실행(`e2e-0.9.18-23bde8d-parallel.txt:73`)에도 같은 webkit 실패 기록 → 기존 webkit 흔들림. 덧붙여 직접 작성 기본 시작 시각이 "지금 − 45분"이라 00:00~00:45 에 쓰면 카드 날짜(전날)와 이름(오늘)이 갈림 — 앱 동작 관찰, 이번 판 범위 밖(INFERRED, 다음 판 후보)
- **main 에서도 나는 실패 1개 — chromium 0.9.3 서비스 워커 오프라인**: main(edbb468)에서 3/3 실패 (`reports/e2e-0.9.19-main-edbb468-sw-x3.txt`), 12-01 02:23 main 실행에서는 통과. 진단 시험(임시, 지움) 결과 저장본에 첫 화면(`/workout-app/`)·manifest·아이콘이 없고 앱이 만들지 않은 `adguard-sw-cache-state` 캐시가 같은 주소에 있음, 오프라인 새로 고침이 `net::ERR_FAILED` (`reports/e2e-0.9.19-sw-probe.txt`). 이 PC 에 AdGuard 데스크톱(`AdguardSvc.exe`·`Adguard.exe`)이 실행 중이고 빌드 결과(`dist/index.html`·`sw.js`)에는 AdGuard 흔적 없음 → AdGuard 가 로컬 시험 서버 통신에 끼어든 환경 문제로 봄(INFERRED — AdGuard 를 끈 대조 실행은 사용자 보안 설정이라 하지 않음). 이 가지는 `src/sw.template.js`·`tools/sw_build.ts` 무변경. 실패 모드는 둘: 전체 실행·main x3 은 오프라인 새로 고침 `net::ERR_FAILED`, 이 가지 단독 재실행(`reports/e2e-0.9.19-fix-chromium-4.txt:18-28`)은 그보다 앞 단계에서 담긴 JS 묶음 17 < 21(15초 안). 두 번째 모드는 main 에서 재현한 적 없음(UNCERTAIN — 같은 환경 원인일 가능성은 INFERRED)
- D-078 시각 근거의 한계: 0.9.19 의 webkit D-078 실패는 모두 00:25~00:35 실행이고, 그 시간대에도 통과가 섞임(이 가지 x3 의 2번째). 과거 순차 실행 9번은 모두 통과. 00:47 뒤 재실행 결과를 아래에 덧붙임
- 결론: 이번 판이 만든 실패 4건은 고쳐 통과, 남은 2건은 main 에서도 재현되는 기존·환경 실패

## 독립 검토 1차(9.30) 뒤 — ace7376 → 최종
- 1차 지적 반영 = ace7376 (S1 묶음 배지·M1 시간 세트 표기·M3/N2 휴식 끝 읽기·N1 색 점·M4 CHANGELOG·M5 이 리포트). M2 는 고치지 않음(근거 `G:/내 드라이브/WORK_OUT_APP/docs/reviews/v0.9.19.md`)
- S1 새 e2e 는 옛 CSS 에서 두 브라우저 모두 실패(`배지 글자가 넘치지 않음` 27 > 1, `reports/e2e-0.9.19-r2-s1-oldcss.txt`), 고친 CSS 에서 통과 — 시험이 결함을 잡음을 확인
- webkit D-078 원인 확정: 00:47 뒤에도 3/3 실패(`reports/e2e-0.9.19-d078-webkit-after0045-x3.txt`) → 시각 가설 기각. 진단(`reports/e2e-0.9.19-d078-probe.txt`)에서 두 브라우저 모두 [기록]으로 돌아간 뒤 화면에 종목 이름이 없음(요약 탭은 종목 줄 없음, D-079 3분할). 시험의 마지막 확인이 화면이 바뀌기 전 글자를 잡을 때만 통과하던 것 → [운동 기록] 탭 카드 종목 줄로 확인하게 고침, 두 브라우저 2회씩 통과(`reports/e2e-0.9.19-r2-d078-i12.txt`)
- 바뀐 화면 관련 e2e 42/42(`reports/e2e-0.9.19-r2-targeted.txt`) · uxui 20/20, 감사 PASS 22(`reports/uxui-audit-0.9.19-r2.txt`) · vitest 870/870(`reports/unit-0.9.19-r2.txt`) · typecheck 0

### 전체 e2e — ace7376, `--workers=1`
| 브라우저 | 결과 | 로그 |
|---|---|---|
| iphone-chromium | 189/190, 실패 1 = 0.9.3 서비스 워커 오프라인(위 AdGuard 환경 문제, main 재현) | `reports/e2e-0.9.19-ace7376-chromium-w1.txt` |
| iphone-webkit | 189/190, 실패 1 = D-055 홈 | `reports/e2e-0.9.19-ace7376-webkit-w1.txt` |

- webkit D-055 홈(`e2e/app.spec.ts:2304`): D-078 과 같은 종류. [기록]을 누른 뒤 `/^등 30분,/` 카드를 찾는데 요약 탭은 이 카드(WorkoutCard)를 그리지 않음 — 같은 카드는 홈 최근 운동(`src/ui/screens/Home.tsx:203`)과 [운동 기록] 탭(`src/ui/screens/Stats.tsx:210`)에만 있음. 통과할 때는 화면이 바뀌기 전 홈 카드를 잡은 것(INFERRED). 0.9.18 webkit 순차 실행(`reports/e2e-0.9.18-2af721a-w1.txt:393`)에도 같은 실패 → 기존 흔들림. [운동 기록] 탭 안의 카드로 확인하게 고침 → 두 브라우저 2회씩 4/4(`reports/e2e-0.9.19-r2-d055home.txt`)
- 남은 실패 = chromium 서비스 워커 오프라인 1건뿐. main(edbb468)에서도 3/3 실패, AdGuard 데스크톱이 로컬 통신에 끼어든 환경 문제로 봄(INFERRED). AdGuard 없이 대조 실행은 사용자 보안 설정이라 하지 않음 → 관문 1 은 글자 그대로는 이 1건 때문에 미충족. 배포 여부는 사용자 판단(예외 수용 또는 AdGuard 예외 뒤 재실행)
- 남은 위험: 다른 시험에도 [기록] 링크를 누른 뒤 바로 확인하는 곳이 여럿 있음(`e2e/*.ts` 41곳). 이번 전체 실행에서는 통과했지만 같은 경쟁 상태가 숨어 있을 수 있음(INFERRED) — 다음 판 후보

## 관문 1 마감 — AdGuard 예외 뒤 (2026-12-02 밤, HEAD 7ba1e7c)
- 사용자 선택 (b): 사용자가 AdGuard 데스크톱 [필터 편집기 → 사용자 규칙]에 `@@||127.0.0.1^$document`, `@@||localhost^$document` 두 줄을 넣음(화면 캡처로 "2개의 규칙" 확인). 자동 조작은 안 됨 — AdGuard 창이 백그라운드 조작 도구에 잡히지 않고 `C:\ProgramData\Adguard\adguard.db` 는 읽기 권한 없음. 되돌리기 = 그 두 줄 삭제
- 근거 보강: AdGuard 서비스 로그(`C:\ProgramData\Adguard\Logs\service\service_2026-12-01-22_00_37.589.log`)에 `Start monitoring path: ...\ms-playwright\chromium_headless_shell-1243\...`·`...\ms-playwright\webkit-2359` — 시험 브라우저 둘 다 AdGuard 감시 대상이었음
- 0.9.3 서비스 워커 오프라인(`e2e/app.spec.ts:2557`) chromium 3회 = **3/3 통과** (`reports/e2e-0.9.19-sw-after-adguard-x3.txt`). 예외 전 main 3/3 실패 → 예외 뒤 3/3 통과. 원인 = AdGuard 의 로컬 통신 개입(전후 비교로 확인, 규칙을 다시 끈 역대조는 안 함)

### 전체 e2e — 7ba1e7c, `--workers=1`, AdGuard 예외 뒤
| 브라우저 | 결과 | 로그 |
|---|---|---|
| iphone-chromium | **190/190** (7.1m) | `reports/e2e-0.9.19-7ba1e7c-chromium-w1.txt` |
| iphone-webkit | 189/190 (23.7m), 실패 1 = D-038 운동 끝내기 `page.reload` 60초 초과(`e2e/app.spec.ts:268`) | `reports/e2e-0.9.19-7ba1e7c-webkit-w1.txt` |

- webkit D-038: 같은 시험 단독 5회 = **5/5 통과** (`reports/e2e-0.9.19-7ba1e7c-d038-webkit-x5.txt`). 앞 전체 실행 392131b·ace7376 에서도 통과. ace7376 → 7ba1e7c 사이 `src/` 변경 0(`e2e/app.spec.ts` 5줄만) → 이번 판 결함이 아니라 webkit 새로 고침이 한 번 멈춘 흔들림(INFERRED)
- 판정: 관문 1 충족 — 남은 실패 0(흔들림 1건은 단독 5/5 로 해소). 미리 보기 판 배포로 진행

## 미리 보기 판 자동 수락 시험 (2026-12-03, /ogf, 배포본 1ab5b1c)
사용자 지시 "사용자가 일일이 확인하는 방법이 아닌, claude 가 수행하고 확인하는 구조". 배포된 미리 보기 판(`https://manderson9-ops.github.io/workout-app-next/`)을 직접 여는 Playwright 묶음 = `playwright.preview.config.ts` + `e2e-preview/`(사용법·다음 버전 절차 = `e2e-preview/README.md`), `npm run accept:preview`. 기본 `e2e/` 190개와 분리, 앱 코드 변경 없음.

| 실행 | 결과 | 로그 |
|---|---|---|
| 미리 보기 판 chromium | **18/18** (BUILD=0.9.19-preview+99b644b5) | `reports/accept-preview-0.9.19-iphone-chromium.txt` |
| 미리 보기 판 webkit | **18/18** | `reports/accept-preview-0.9.19-iphone-webkit.txt` |
| 같은 묶음 3회 반복, 두 브라우저 | **108/108** | `reports/accept-preview-0.9.19-repeat3.txt` |
| 음성 대조: 0.9.18 본판(BUILD=0.9.18-preview+be79c459) | chromium 18 failed · webkit 18 failed, 시험마다 0.9.19 고유 사유 | `reports/accept-preview-0.9.19-vs-prod-0.9.18-iphone-{chromium,webkit}.txt` |
| 기본 e2e 목록 · typecheck | 190 그대로 · 0 | — |

- 변경 기록 10줄 → 시험: 00-version(버전·판 칩·10줄 문구) · I-01-1~4(+m:ss·이동 뒤 유지 / −15 없음·끝 알림 1번 / 1분·2분·노랑 계산 색 / 1시간 상한) · I-01-5 회귀(모든 세트 완료 뒤 알약 사라짐) · I-10-a~c·교체 창·미리보기·종목 상세(무게 미기록/—/맨몸) · 시간 세트 2개 · I-08 · I-12 2개 · I-16. 줄마다 0.9.18 에서 자기 확인 줄로 실패(첫 실패 줄 표 = 로그)
- 0.9.18 과 가르지 못하는 확인(README 「가르지 못하는 확인」): 맨몸 쪽 절반들, 장비 시간 세트 `20kg · 33초`, I-12 배지 넘침(0.9.18 에선 화살표 줄로만 실패), "끝 알림 1번"(옛 결함은 −15 를 눌러야 나서 원리상 못 가름), 각 시험의 첫 실패 줄 뒤 확인들(0.9.18 에서 실행 안 됨)
- 이 묶음이 대신하지 못하는 것(사람 확인 남김): 실제 iOS 사파리, 홈 화면 앱(PWA) 모드, 실제 백그라운드 전환·타이머 멈춤, 소리·진동, 실제 터치
- 캡처 36장 = `G:/내 드라이브/WORK_OUT_APP/docs/reviews/preview-0.9.19-shots/`(공개 저장소 밖)
- 독립 패널(유형 B, ML Engineer·Skeptic·Replication, Opus, 게이트 평균 9.25·최저 8.0): 1차 **7.75**(8·7·8) → 조치(I-01 줄별 분리·webkit 음성 대조·출처 줄·README) → 새 패널 재판정 **7.50**(7·8·8) **BELOW_GATE, 재판정 1회 상한 도달**. CRITICAL·BLOCKER 0(두 번 모두). 재판정 뒤 조치(미검토): 가짜 통과였던 화면 숨김 시험 삭제, 변경 기록 4번째 줄(지난번 칸 —×10) 독립 시험, 출처 줄에 dirty·묶음 해시·배포본 BUILD/ETag, README 기록 절차·PowerShell·음성 대조 범위
- 남은 약점: 각 시험의 첫 실패 줄 뒤 확인은 0.9.18 에서 판별력이 관측되지 않음(코드 차이로만 추정, INFERRED) · 출처 줄의 repo HEAD 는 이 묶음을 커밋하기 전 값(1ab5b1c, dirty) — 묶음 해시 c88c7336db 로 식별

## 본판 배포 뒤 확인 (2026-12-03, 사용자 "메인 배포")
- origin main edbb468→2f9889a 빨리감기, deploy run 46922966804 success
- `PREVIEW_URL=https://manderson9-ops.github.io/workout-app/ npx playwright test -c playwright.preview.config.ts --project=<p>` → chromium **18 passed (27.4s)** · webkit **18 passed (48.5s)**, BUILD=0.9.19-preview+0f7f267e, last-modified Wed, 02 Dec 2026 16:11:08 GMT (`reports/accept-prod-0.9.19-iphone-{chromium,webkit}.txt`)
- 이 기록 커밋은 w-compare 에만 push(문서만 — main 재배포 안 함)
