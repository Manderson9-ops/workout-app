# 배포 미리 보기 인수 시험 (e2e-preview)

배포된 미리 보기 판(`https://manderson9-ops.github.io/workout-app-next/`)을 직접 열어, 그 버전의 화면 변화를 확인한다. "메인 배포" 전에 손으로 폰을 눌러 보던 확인을 대신한다. 서버를 띄우지 않고 기본 `npm run test:e2e`(`e2e/`)에는 섞이지 않는다.

## 실행

환경 변수 문법은 Git Bash(이 PC 의 Claude Code 셸) 기준이다. PowerShell 은 아래 대응형을 쓴다.

| 하는 일 | Git Bash | PowerShell |
|---|---|---|
| 전부 | `npm run accept:preview` | `npm run accept:preview` |
| 프로젝트 하나 | `npm run accept:preview -- --project=iphone-chromium` | 같음 |
| 다른 주소 | `PREVIEW_URL=https://…/폴더/ npm run accept:preview` | `$env:PREVIEW_URL='https://…/폴더/'; npm run accept:preview` |
| 스크린샷 폴더 | `PREVIEW_SHOTS=경로 npm run accept:preview` | `$env:PREVIEW_SHOTS='경로'; npm run accept:preview` |

PowerShell 에서 환경 변수를 켠 뒤에는 `Remove-Item Env:PREVIEW_URL, Env:PREVIEW_SHOTS` 로 꺼야 다음 실행이 섞이지 않는다. 주소 끝 `/` 는 없어도 자동으로 붙는다.

실행하면 맨 앞에 출처 두 줄이 찍힌다. 보고서에 같이 남긴다.

- 1줄: `baseURL · repo HEAD=<짧은 해시> dirty=<고친 파일 수> · suite sha256=<이 시험 파일들의 해시> · 시각 · playwright 버전 · project=…`
- 2줄: 배포본의 `index`·`sw.js` 의 상태·ETag·Last-Modified, `sw.js` 안의 빌드 이름(`BUILD=0.9.19-preview+…`). 어느 배포본을 봤는지의 신원이다.

저장소(IndexedDB) 이름은 주소의 마지막 폴더에서 정한다(`workout-app-next` / `workout-app`, `src/ui/appName.ts`).

## 기록 남기기 (버전 `<ver>` 마다)

1. 로그를 파일로 저장 (Git Bash). 이름 규칙은 `reports/accept-preview-<ver>-<프로젝트>.txt` 이다.
   ```
   npm run accept:preview -- --project=iphone-chromium > reports/accept-preview-<ver>-iphone-chromium.txt 2>&1
   npm run accept:preview -- --project=iphone-webkit   > reports/accept-preview-<ver>-iphone-webkit.txt 2>&1
   ```
   PowerShell 은 `npm run accept:preview -- --project=iphone-chromium *> reports/accept-preview-<ver>-iphone-chromium.txt`.
2. 음성 대조 로그는 `reports/accept-preview-<ver>-vs-prod-<이전버전>-<프로젝트>.txt` (아래 "음성 대조").
3. 스크린샷은 `G:/내 드라이브/WORK_OUT_APP/docs/reviews/preview-<ver>-shots/` 에 둔다. 폴더를 먼저 비워서(없으면 새로 만든다. 지울 때는 `py -3.14 ~/.claude/tools/safe_delete.py <파일>`) 옛 파일이 섞이지 않게 한 뒤:
   ```
   PREVIEW_SHOTS="G:/내 드라이브/WORK_OUT_APP/docs/reviews/preview-<ver>-shots" npm run accept:preview
   ```
   스크린샷은 시험마다 1장, `<프로젝트>-<짧은이름>.png` 이고 같은 이름은 덮어쓴다. `PREVIEW_SHOTS` 를 주지 않으면 저장소 루트 `preview-shots/`(git 무시, Playwright 가 `test-results/` 를 비워도 남음)에 쌓인다.
4. G 폴더의 `sync/`·`feedback/`·운동 기록은 이 저장소로 복사하지 않는다(공개 저장소). 위 경로는 G 쪽에 저장하는 것이라 문제없다.

## 배포 직후

Pages 배포 워크플로가 **끝날 때까지** 기다린 뒤 돌린다(끝나기 전에는 이전 파일이 보일 수 있다). 오래된 CDN 사본을 받았는지는 `00-version.spec.ts` 가 가린다 — 맨 먼저 돌고, 화면의 버전·판 칩·바뀐 점 문구가 `CHANGELOG.json` 과 다르면 실패한다. 출처 2줄의 `BUILD=` 도 그 빌드와 맞는지 본다. 실패하면 나머지 결과를 믿지 말고 잠시 뒤 다시 돌린다.

## 구성: 공통 + 버전별

| 파일 | 역할 |
|---|---|
| `00-version.spec.ts` | 모든 버전 공통. `CHANGELOG.json` 의 `versions[0]` 을 읽어 앱 정보 줄의 버전, 판 칩(본판/β 미리 보기), 바뀐 점 문구가 전부 화면에 있는지. 맨 먼저 돈다(파일 이름 순). |
| `accept-0.9.19.spec.ts` | 0.9.19 의 화면 변화(휴식 넘김, 지난번 칸 규칙, 시간 세트 표기, 묶음 점, 루틴 편집 화살표, 버튼 이름). |
| `helpers.ts`, `global-setup.ts` | 저장소에 값 넣기·스크린샷·출처 줄. |

### 다음 버전을 낼 때

1. `CHANGELOG.json` 에 새 버전을 쓰면 `00-version.spec.ts` 는 고치지 않아도 새 문구를 확인한다.
2. `accept-<새버전>.spec.ts` 를 만들어 새 바뀐 점마다 시험을 둔다(`idbPut`·`startFresh`·`shot` 은 `helpers.ts` 를 그대로 쓴다). 바뀐 점 한 줄을 확인하는 시험은 따로 실패해야 하니 한 시험에 여러 줄을 섞지 않는다.
3. 이전 버전의 `accept-*.spec.ts` 는 그 동작이 안 바뀐 동안 회귀 확인으로 남긴다. 나중 버전이 그 동작을 일부러 바꾸면 그 시험을 지운다(지우기 전에 바뀐 점 문구에 그 변경이 적혀 있는지 본다).
4. 음성 대조를 한 번 돌려 새 시험이 직전 버전에서 실패하는지 본다.

## 음성 대조 (이 시험이 정말 새 버전만 통과시키는지)

직전 본판에 `00-version` 과 **새 버전의** `accept-<새버전>.spec.ts` 만 돌린다. 이전 버전들의 accept 시험은 그 동작이 안 바뀌었으면 본판에서도 통과해야 하는 회귀 확인이라 같이 돌리면 결과가 섞인다.

```
PREVIEW_URL=https://manderson9-ops.github.io/workout-app/ PREVIEW_SHOTS=test-results/prod-shots npm run accept:preview -- 00-version accept-<새버전> --project=iphone-chromium
```

(PowerShell: `$env:PREVIEW_URL='https://manderson9-ops.github.io/workout-app/'; $env:PREVIEW_SHOTS='test-results/prod-shots'; npm run accept:preview -- 00-version accept-<새버전> --project=iphone-chromium`.) 두 프로젝트 모두 돌려 로그를 `…-vs-prod-<이전버전>-<프로젝트>.txt` 로 저장한다. 0.9.19 처럼 이 폴더에 accept 파일이 하나뿐일 때는 전부 돌려도 된다.

### "N개 실패"를 독립 증거로 세지 않는다

- 실패는 시험마다 **첫 실패 줄**에서 멈춘다. 같은 시험 안의 뒤쪽 줄은 본판에서 실행되지 않아 구별력이 증명되지 않은 것이다.
- 실패한 시험 수가 곧 구별되는 바뀐 점의 수는 아니다. 앞쪽 줄의 사전 조건(예: `+0:0x` 글자)이 여러 시험을 같이 떨어뜨린다. 바뀐 점마다 따로 실패하는 시험이 있어야 서로 독립이다.

## 0.9.18(직전 본판)을 가려내지 못하는 부분

본판에서도 통과하거나, 첫 실패 줄 뒤에 있어 확인되지 않은 것들이다. 새 버전의 증거로 쓰지 않는다.

- 맨몸 쪽 절반(구별자로 세지 않는다): 기록 상세 `맨몸 × 8회`(I-10-a 의 둘째 줄), 교체 창 풀업 `지난번 맨몸×8`(I-10-c), 루틴 미리보기 `지난 맨몸×8`(I-10 루틴 미리보기의 둘째 줄), 종목 상세 `지난번: 맨몸 × 8`(I-10 종목 상세의 마지막). 0.9.19 의 규칙은 "맨몸 운동은 예전처럼 맨몸"이라 0.9.18 과 같은 글자일 것이다. 0.9.18 실측: I-10-c 의 글자 줄(`지난번 맨몸×8`)은 통과하고 그 시험은 바로 아래 읽기 줄(`aria-label` `지난번 맨몸 8회`)에서 실패한다. 나머지 셋은 같은 시험의 앞 줄이 먼저 실패해 맨몸 줄은 실행되지 않았다(미확인).
- 기구 시간 세트 `20kg · 33초`: 시간 세트 두 시험은 맨몸 `47초` 줄에서 먼저 실패해 이 줄은 0.9.18 에서 실행되지 않았다(미확인). 구별은 `47초` 줄이 한다.
- `I-12 묶음 배지` 는 ace7376 에서 고친 배지 넘침을 지키는 회귀 확인이다. 본판에서 통과하는 줄은 배지 넘침·겹침이고, 0.9.18 에서 실패하는 것은 화살표가 제목 맨 위인지 보는 마지막 줄 하나뿐이다. 그래서 `I-12 화살표` 시험과 이 시험이 같이 떨어져도 **독립된 두 구별자가 아니다**.
- `I-01-2` 안의 "쉬는 중 −15·+15 있음"(전제)과 "끝 알림(진동 3번) 한 번"(0.9.18 은 −15 를 눌러야 다시 울리는데 이 시험은 누르지 않는다). 구별은 "끝난 뒤 −15 없음" 줄이 한다.
- `I-01-3` 의 "끝난 알약 배경이 `--ok`"(1분 전). 구별은 `1분 넘김` 글자 줄부터다.
- `I-01-5`(모든 세트 끝내면 알약 사라짐)는 구별용이 아니라 `e2e/app.spec.ts` D-056 시험 (d) 단계를 옮긴 회귀 확인이다. 0.9.18 에는 over(2분 넘김) 상태가 없어 그 시험은 첫 단계(over 클래스)에서 실패하고, 본문의 클릭·알약 사라짐 줄은 0.9.18 에서 실행되지 않았다.

## 이 시험이 대신하지 못하는 것 (짧은 직접 확인으로 남김)

- 실제 iOS Safari (여기는 iPhone 13 크기·사용자 에이전트로 흉내 낸 WebKit·Chromium)
- 홈 화면에 추가한 앱(PWA) 모드, 설치·업데이트 알림
- **실제 백그라운드 전환·타이머 정지**: 휴식 알약은 `Date.now()` 로 250ms 마다 다시 그릴 뿐 `visibilitychange` 를 듣지 않아, 화면 숨김·보임 신호를 보내는 시험은 아무것도 더 확인하지 못한다(그래서 만들지 않았다). 시계를 앞당기는 시험은 "다시 그릴 때 시각이 맞는가"만 보며, 앱이 정말 멈췄다 깨어나는 동작은 직접 확인한다.
- 소리·진동·알림 배너가 실제로 나오는지 (진동은 호출 기록만 본다)
- 실제 손가락 터치(스크롤 감, 오탭, 누르는 느낌)
