/**
 * 모션 목업 v1 묶음 R (기록 화면): C27 별점 · C05 끌어서 다시 읽기 · C06 끝에 닿으면 더 나타남 · C03 빛줄기 불러오기 틀.
 * 시각을 2026-11-16(월) 낮 12시로 고정하고 기록은 저장소(IndexedDB)에 직접 넣는다 (records.spec.ts 와 같은 방식).
 * C03 뼈대는 화면 묶음을 받는 동안만 보여서, 서비스 워커를 끄고(page.route 가 요청을 잡게) 화면 묶음 요청을 잠시 붙잡는다.
 */
import { test, expect } from '@playwright/test';
import type { Page, Route } from '@playwright/test';
import { touchTargets } from './helpers';

test.use({ timezoneId: 'Asia/Seoul', locale: 'ko-KR', serviceWorkers: 'block' });
const TODAY = new Date('2026-11-16T12:00:00+09:00');
const MIN = 60_000;
type Row = Record<string, unknown>;
const idbPut = (page: Page, store: string, rows: Row[]) => page.evaluate(async ([s, rs]) => {
  const db: IDBDatabase = await new Promise((res, rej) => { const r = indexedDB.open('workout-app'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  await new Promise<void>((res, rej) => { const tx = db.transaction(s, 'readwrite'); for (const x of rs) tx.objectStore(s).put(x); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
  db.close();
}, [store, rows] as const);
const idbGet = (page: Page, id: string) => page.evaluate(async (k) => {
  const db: IDBDatabase = await new Promise((res, rej) => { const r = indexedDB.open('workout-app'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const v = await new Promise<Row | undefined>((res, rej) => { const q = db.transaction('workouts').objectStore('workouts').get(k); q.onsuccess = () => res(q.result as Row | undefined); q.onerror = () => rej(q.error); });
  db.close();
  return v;
}, id);
/** 끝낸 운동 (한국 시각 y-m-d 10시, 40분, 벤치 3세트) */
const done = (id: string, name: string, y: number, m: number, d: number) => {
  const start = Date.UTC(y, m - 1, d, 1);
  return { id, name, startedAt: new Date(start).toISOString(), endedAt: new Date(start + 40 * MIN).toISOString(), timer: null,
    blocks: [{ kind: 'single', restSec: 90, roundRestSec: 120, transitionSec: 10, items: [{ exerciseId: 'bench_press', target: { sets: 3, reps: 10 }, sets: Array.from({ length: 3 }, () => ({ warmup: false, done: true, weight: 50, reps: 10, doneAt: new Date(start + 5 * MIN).toISOString() })) }] }] };
};
/** 오늘 1개 + 지난 44일 하루 1개 = 45개 (C06: 20 → 40 → 45) */
const seed = () => [done('today1', '오늘 등 운동', 2026, 11, 16), ...Array.from({ length: 44 }, (_, i) => done(`p${i + 1}`, `지난 운동 ${i + 1}`, 2026, 11, 15 - i))];

async function boot(page: Page) {
  await page.clock.setFixedTime(TODAY);
  await page.goto('./#/');
  await expect(page.getByText('기록은 이 기기에만 저장돼요')).toBeVisible();
  await page.getByRole('button', { name: '알겠어요' }).click();
  await idbPut(page, 'workouts', seed());
  await page.evaluate(() => localStorage.setItem('stats.tab.v1', 'log')); // 기록 탭을 열면 바로 '운동 기록'
  await page.reload();
  await page.getByRole('link', { name: '기록', exact: true }).click();
  await expect(page.getByRole('tab', { name: '운동 기록' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('log-list').locator('button.wcard').first()).toBeVisible();
}

const rateCard = (page: Page) => page.getByTestId('rate-today');
const star = (scope: ReturnType<Page['getByTestId']>, n: number) => scope.getByRole('radio', { name: `별 ${n}개`, exact: true });
/** 별 버튼마다: 채워짐, 아이콘 애니메이션 이름·지연, 버튼 전환 시간, 별 그림(svg) 채움 전환 지연·채움색·글자색 */
const starStyles = (scope: ReturnType<Page['getByTestId']>) => scope.locator('[data-motion="C27"] button.rate-star').evaluateAll((els) => els.map((b) => {
  const ico = getComputedStyle(b.querySelector('.rate-ico')!);
  const svg = getComputedStyle(b.querySelector('svg')!);
  return { on: b.classList.contains('on'), anim: ico.animationName, delay: ico.animationDelay, tdur: getComputedStyle(b).transitionDuration,
    fillDelay: svg.transitionDelay, fillProp: svg.transitionProperty, fill: svg.fill, color: getComputedStyle(b).color };
}));
/** 별 그림 svg 요소 자체 (누른 뒤에도 같은 요소여야 채움 전환이 돎) */
const svgOf = (scope: ReturnType<Page['getByTestId']>, n: number) => star(scope, n).locator('svg').elementHandle();
const cards = (page: Page) => page.getByTestId('log-list').locator('button.wcard');
/** 끝 표시를 화면으로 끌어오지 않고 [더 보기] 누르기 (끝 표시가 보이면 관찰자도 20장을 더해 개수가 섞임) */
const pressMore = (page: Page) => page.getByTestId('log-more').getByRole('button', { name: '더 보기' }).evaluate((b) => (b as HTMLButtonElement).click());
/** 기록 패널에 손가락 이벤트 (touches 만 흉내: WebKit 은 Touch 생성자가 없을 수 있음) */
const touch = (page: Page, type: 'touchstart' | 'touchmove' | 'touchend', y: number | null) => page.evaluate(([t, yy]) => {
  const el = document.getElementById('stats-panel-log')!;
  const ev = new Event(t, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'touches', { value: yy === null ? [] : [{ identifier: 1, clientX: 120, clientY: yy, target: el }] });
  el.dispatchEvent(ev);
}, [type, y] as const);
/** 안내 줄(C05): 높이, 고리 회전각(deg)·인라인 --rot·--pull, 고리 크기·테두리, 애니메이션, 글자 */
const ptrStyle = (page: Page) => page.getByTestId('ptr').evaluate((el) => {
  const ringEl = el.querySelector('.ptr-ring') as HTMLElement;
  const ring = getComputedStyle(ringEl);
  const m = new DOMMatrix(ring.transform === 'none' ? undefined : ring.transform);
  return { h: el.getBoundingClientRect().height, transform: ring.transform, angle: Math.round((Math.atan2(m.b, m.a) * 180) / Math.PI), rot: (el as HTMLElement).style.getPropertyValue('--rot'), pull: (el as HTMLElement).style.getPropertyValue('--pull'),
    ring: { w: ring.width, h: ring.height, bw: ring.borderTopWidth, bc: ring.borderTopColor, rc: ring.borderRightColor }, anim: ring.animationName, tdur: getComputedStyle(el).transitionDuration,
    txt: el.querySelector('.ptr-txt')?.textContent ?? '', fs: getComputedStyle(el).fontSize };
});
const URL_ = 'https://script.google.com/macros/s/AKfycbzTEST' + 'a'.repeat(30) + '/exec';
const KEY = 'K'.repeat(36) + 'Z9x8';
const PTR_IDLE = '아래로 끌면 다시 읽어요';
/** C03: 화면 묶음(js) 요청을 붙잡은 채 기록 화면으로 → 뼈대 막대 스타일. 놓으면 화면이 열림 */
async function skeletonStyles(page: Page) {
  const held: Route[] = [];
  let hold = false;
  await page.route(/\.js(\?.*)?$/, (r) => { if (hold) held.push(r); else void r.continue(); });
  await page.clock.setFixedTime(TODAY);
  await page.goto('./#/');
  // 앱이 준비돼 홈이 그려진 뒤에 주소를 바꿈: 준비 전(불러오는 중…)에 바꾸면 WebKit 에서 hashchange 를 듣기 전이라 홈에 머묾
  await expect(page.getByRole('heading', { name: '오늘', level: 1 })).toBeVisible();
  hold = true; // 첫 화면 뒤 2초 미리 받기(preloadScreens) 전에 붙잡기 시작
  await page.evaluate(() => { location.hash = '#/stats'; });
  const bars = page.locator('main.skel .skel-bar[data-motion="C03"]');
  await expect(bars.first()).toBeVisible();
  const st = await bars.evaluateAll((els) => els.map((b) => ({ bar: getComputedStyle(b).animationName, after: getComputedStyle(b, '::after').animationName, dur: getComputedStyle(b, '::after').animationDuration, overflow: getComputedStyle(b).overflow, img: getComputedStyle(b, '::after').backgroundImage })));
  hold = false;
  for (const r of held.splice(0)) await r.continue();
  await expect(page.locator('main.skel')).toHaveCount(0); // 받으면 뼈대 대신 기록 화면
  await expect(page.getByRole('tablist', { name: '기록 보기' })).toBeVisible();
  return st;
}

test('C27 별점: 고른 별까지 80ms 간격으로 차례로 채워지며 톡 튀고, 고침 없이 저장된다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await boot(page);
  const card = rateCard(page);
  await expect(card.getByRole('radiogroup', { name: '별점' })).toBeVisible(); // 하나만 고르기: 라디오 5개
  await expect(card.getByRole('radio')).toHaveCount(5);
  await expect(card).toContainText('오늘 운동 어땠나요');
  await expect(card).toContainText('오늘 등 운동');
  expect(await starStyles(card)).toEqual(Array.from({ length: 5 }, () => expect.objectContaining({ on: false, anim: 'none' }))); // 처음엔 튐 없음
  const svg4 = await svgOf(card, 4);
  await star(card, 4).click();
  await expect(star(card, 4)).toHaveAttribute('aria-checked', 'true');
  await expect(star(card, 3)).toHaveAttribute('aria-checked', 'false');
  const m = await starStyles(card);
  expect(m.map((x) => x.on)).toEqual([true, true, true, true, false]);
  expect(m.slice(0, 4).map((x) => x.anim)).toEqual(['rate-pop-a', 'rate-pop-a', 'rate-pop-a', 'rate-pop-a']);
  expect(m[4]!.anim).toBe('none');
  expect(m.slice(0, 4).map((x) => parseFloat(x.delay))).toEqual([0, 0.08, 0.16, 0.24]);
  expect(parseFloat(m[0]!.tdur)).toBeGreaterThan(0);
  // 채움도 80ms 간격 전환: 별 그림은 새로 만들지 않은 같은 요소, fill 전환 지연이 별 순서대로
  expect(await svg4!.evaluate((el) => el.isConnected)).toBe(true);
  expect(m[0]!.fillProp).toContain('fill');
  expect(m.slice(0, 4).map((x) => parseFloat(x.fillDelay))).toEqual([0, 0.08, 0.16, 0.24]);
  await expect.poll(async () => { const s = (await starStyles(card))[3]!; return s.fill === s.color; }).toBe(true); // 끝나면 4번째 별까지 채워짐
  // 저장: 별점만, 고친 시각 없음, 보낼 것 표시(_s.y = 1) → 동기화로 감
  await expect.poll(async () => (await idbGet(page, 'today1'))?.rating).toBe(4);
  const row = (await idbGet(page, 'today1'))!;
  expect(row.editedAt).toBeUndefined();
  expect((row._s as { y: number }).y).toBe(1);
  await expect(page.getByRole('button', { name: /^오늘 등 운동,.*, 고침/ })).toHaveCount(0);
  await touchTargets(page);
  // 상세 화면에도 같은 별 줄
  await page.evaluate(() => { location.hash = '#/stats/w/today1'; });
  const d = page.getByTestId('rate-detail');
  await expect(star(d, 4)).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText(/에 고침$/)).toHaveCount(0);
  await star(d, 2).click();
  await expect.poll(async () => (await idbGet(page, 'today1'))?.rating).toBe(2);
  expect((await starStyles(d)).slice(0, 2).map((x) => x.anim)).toEqual(['rate-pop-a', 'rate-pop-a']);
  await star(d, 3).click(); // 다시 누르면 같은 모양 키프레임 b 로 바뀌어 튐이 다시 시작
  await expect.poll(async () => (await idbGet(page, 'today1'))?.rating).toBe(3);
  expect((await starStyles(d)).slice(0, 3).map((x) => x.anim)).toEqual(['rate-pop-b', 'rate-pop-b', 'rate-pop-b']);
  // 방향키 한 번: 오른쪽 = 한 칸 더 (3 → 4), 초점도 따라감
  await star(d, 3).focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await idbGet(page, 'today1'))?.rating).toBe(4);
  await expect(star(d, 4)).toHaveAttribute('aria-checked', 'true');
  await expect(star(d, 3)).toHaveAttribute('aria-checked', 'false');
  await expect(star(d, 4)).toBeFocused();
  // 하나만 고르기 표준 (내 수준과 같음): ↓ = 다음(4 → 5), ↑ = 이전(5 → 4), ← = 이전(4 → 3)
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await idbGet(page, 'today1'))?.rating).toBe(5);
  await expect(star(d, 5)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await idbGet(page, 'today1'))?.rating).toBe(4);
  await expect(star(d, 4)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await idbGet(page, 'today1'))?.rating).toBe(3);
});

test('C05 끌어서 다시 읽기: 평소 30px 안내 줄, 당긴 만큼 고리가 돌고(px × 5deg), 놓으면 돌며 다시 읽고 끝난 시각을 보인다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await boot(page);
  // 평소에도 맨 위에 30px 안내 줄 (목업 227줄): 글자·고리(18px·선 2px·강조색·오른쪽만 투명, 목업 229줄)
  const tok = await page.evaluate(() => { const d = document.createElement('i'); d.style.color = 'var(--acc)'; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; });
  const rest = await ptrStyle(page);
  expect(rest.h).toBe(30);
  expect(rest.txt).toBe(PTR_IDLE);
  expect(rest.fs).toBe('12px');
  expect(rest.ring).toEqual({ w: '18px', h: '18px', bw: '2px', bc: tok, rc: 'rgba(0, 0, 0, 0)' });
  await expect(page.getByTestId('ptr-txt')).toBeVisible();
  await expect(page.getByTestId('ptr')).toHaveAttribute('aria-hidden', 'true'); // 화면 읽기는 아래 aria-live 줄이 맡음
  await expect(page.getByTestId('ptr-stamp')).toHaveText('방금 갱신'); // 머리 줄 오른쪽 (목업 423줄)
  // 화면이 모르는 새 기록을 저장소에 직접 넣음 → 다시 읽어야 보임
  await idbPut(page, 'workouts', [done('late1', '나중에 넣은 운동', 2026, 11, 16)]);
  await expect(page.getByRole('button', { name: /^나중에 넣은 운동,/ })).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await touch(page, 'touchstart', 100);
  await touch(page, 'touchmove', 160); // 30px 당김 (손가락 이동의 절반)
  const mid = await ptrStyle(page);
  expect(Math.round(mid.h)).toBe(60); // 안내 줄 30px + 당긴 30px
  expect(mid.pull).toBe('30px');
  expect(mid.rot).toBe('150deg'); // 당긴 1px 당 5deg (목업 645줄)
  expect(mid.angle).toBe(150);
  expect(mid.txt).toBe(PTR_IDLE); // 당기는 동안에도 글자는 그대로 (목업 650줄)
  expect(parseFloat(mid.tdur)).toBe(0); // 당기는 동안은 손가락을 바로 따라옴
  // 브라우저 기본 새로 고침과 겹치지 않게: 기록 보기 동안 html.ptr-on → overscroll-behavior-y: contain.
  // Windows 용 Playwright WebKit 은 이 속성 자체를 모름(CSS.supports false, 실제 iOS 사파리 16+ 는 앎) → 그 엔진에선 클래스만 확인
  const ob = await page.evaluate(() => ({ on: document.documentElement.classList.contains('ptr-on'), sup: CSS.supports('overscroll-behavior-y', 'contain'), v: getComputedStyle(document.documentElement).getPropertyValue('overscroll-behavior-y') }));
  expect(ob.on).toBe(true);
  if (ob.sup) expect(ob.v).toBe('contain');
  await touch(page, 'touchmove', 260); // 손가락 160px → 80px 이지만 최대 70px 에서 멈춤 (목업 651줄)
  const max = await ptrStyle(page);
  expect(Math.round(max.h)).toBe(100); // 30 + 70
  expect(max.rot).toBe('350deg');
  const t0 = Date.now();
  await touch(page, 'touchend', null);
  await expect(page.getByTestId('ptr')).toHaveClass(/busy/);
  const spin = await ptrStyle(page);
  expect(spin.anim).toBe('ptr-spin');
  expect(spin.txt).toBe('다시 읽는 중…'); // 목업 647줄
  expect(parseFloat(spin.tdur)).toBeGreaterThan(0); // 놓은 뒤 높이는 부드럽게
  await expect.poll(async () => Math.round((await ptrStyle(page)).h)).toBe(64); // 다시 읽는 동안 안내 줄 30px + 34px (목업 227·647줄 calc(30px + setPull(34)))
  await expect(page.getByTestId('ptr-live')).toHaveText('새로 읽었어요');
  await expect(page.getByTestId('ptr')).not.toHaveClass(/busy/);
  expect(Date.now() - t0).toBeGreaterThanOrEqual(850); // 최소 900ms 돎 (측정 여유 50ms, 목업 648줄)
  await expect(page.getByTestId('ptr-stamp')).toHaveText('12:00:00 갱신'); // 머리 줄 끝난 시각 (시각을 12시로 고정함, 목업 648줄)
  await expect(page.getByTestId('ptr-txt')).toHaveText(PTR_IDLE); // 안내 줄은 평소 글자로 (목업 648줄)
  await expect.poll(async () => Math.round((await ptrStyle(page)).h)).toBe(30); // 놓은 뒤 높이가 .25초 걸려 안내 줄 30px 로 돌아옴
  await expect(page.getByRole('button', { name: /^나중에 넣은 운동,/ })).toBeVisible();
  await page.waitForTimeout(3200);
  await expect(page.getByTestId('ptr-stamp')).toHaveText('12:00:00 갱신'); // 끝난 시각은 남음
  // 문턱 못 넘기면 다시 읽지 않음, 글자는 평소로
  await touch(page, 'touchstart', 100); await touch(page, 'touchmove', 190);
  await expect(page.getByTestId('ptr-txt')).toHaveText(PTR_IDLE);
  await touch(page, 'touchend', null); // 45px < 문턱 50px
  await expect(page.getByTestId('ptr')).not.toHaveClass(/busy/);
  await expect(page.getByTestId('ptr-txt')).toHaveText(PTR_IDLE);
});

test('C05 동기화가 켜져 있는데 실패하면 실패 문구가 보이는 글자로 나오고 기록은 다시 읽는다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await boot(page);
  await page.route(URL_, (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: false, error: 'bad_key' }) }));
  await page.evaluate(([u, k]) => { localStorage.setItem('send.cfg', `${u}#${k}`); localStorage.setItem('sync.on', '1'); }, [URL_, KEY]);
  await idbPut(page, 'workouts', [done('late1', '나중에 넣은 운동', 2026, 11, 16)]);
  await page.evaluate(() => window.scrollTo(0, 0));
  await touch(page, 'touchstart', 100); await touch(page, 'touchmove', 260); await touch(page, 'touchend', null);
  const fail = '동기화하지 못했어요. 이 기기 기록을 다시 읽었어요';
  await expect(page.getByTestId('ptr-txt')).toHaveText(fail);
  await expect(page.getByTestId('ptr-live')).toHaveText(fail);
  await expect(page.getByRole('button', { name: /^나중에 넣은 운동,/ })).toBeVisible(); // 실패해도 이 기기 기록은 다시 읽음
  // 그 사이 문턱 못 넘는 당김이 있어도 실패 문구는 3초 뒤 평소 글자로
  await touch(page, 'touchstart', 100); await touch(page, 'touchmove', 140); await touch(page, 'touchend', null);
  await page.waitForTimeout(3300);
  await expect(page.getByTestId('ptr-txt')).toHaveText(PTR_IDLE);
});

test('C05 마우스로 끌어 내려도 다시 읽는다 (목업 656~658줄)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await boot(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  const box = (await page.getByTestId('ptr').boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + 10;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 60, { steps: 4 });
  expect(Math.round((await ptrStyle(page)).h)).toBe(60); // 30 + 손가락 60px 의 절반
  await page.mouse.move(x, y + 160, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByTestId('ptr')).toHaveClass(/busy/);
  await expect(page.getByTestId('ptr-live')).toHaveText('새로 읽었어요');
  await expect(page.getByTestId('ptr-stamp')).toHaveText('12:00:00 갱신');
});

test('C05 마우스로 카드 위에서 끌어 내려도 카드는 열리지 않고 다시 읽는다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await boot(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  const hash0 = await page.evaluate(() => location.hash);
  const card = cards(page).first();
  const cb = (await card.boundingBox())!;
  const x = cb.x + cb.width / 2, y = cb.y + 8;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 140, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId('ptr-live')).toHaveText('새로 읽었어요');
  expect(await page.evaluate(() => location.hash)).toBe(hash0); // 카드 상세로 가지 않음
  // 누르는 사이 2px 흔들린 보통 누름은 그대로 카드를 엶 (삼키는 건 손 이동 10px 넘게 당겼을 때만)
  await page.evaluate(() => window.scrollTo(0, 0));
  const cb2 = (await card.boundingBox())!;
  await page.mouse.move(cb2.x + cb2.width / 2, cb2.y + 20);
  await page.mouse.down();
  await page.mouse.move(cb2.x + cb2.width / 2, cb2.y + 22, { steps: 2 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => location.hash)).not.toBe(hash0);
});

test('C05 당김·다시 읽는 중에 다른 탭으로 갔다 와도 도는 표시가 남지 않는다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await boot(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  // 당기다가(놓지 않고) 탭 이동 → 복귀: 당김 흔적·도는 표시 없음
  await touch(page, 'touchstart', 100); await touch(page, 'touchmove', 200);
  await page.getByRole('tab', { name: '요약' }).click();
  await page.getByRole('tab', { name: '운동 기록' }).click();
  let s = await ptrStyle(page);
  expect([s.h, s.rot, s.pull, s.anim, s.txt]).toEqual([30, '', '', 'none', PTR_IDLE]);
  await expect(page.getByTestId('ptr')).not.toHaveClass(/busy|pulling/);
  // 놓아서 다시 읽는 중에 탭 이동 → 바로 복귀: 도는 표시 없음, 글자는 평소
  await touch(page, 'touchstart', 100); await touch(page, 'touchmove', 260); await touch(page, 'touchend', null);
  await expect(page.getByTestId('ptr')).toHaveClass(/busy/);
  await page.getByRole('tab', { name: '요약' }).click();
  await page.getByRole('tab', { name: '운동 기록' }).click();
  await expect(page.getByTestId('ptr')).not.toHaveClass(/busy/);
  s = await ptrStyle(page);
  expect([s.h, s.anim, s.txt]).toEqual([30, 'none', PTR_IDLE]);
  await page.waitForTimeout(1300); // 떠난 사이 끝난 다시 읽기가 돌아온 화면을 다시 돌리거나 글자를 바꾸지 않음
  await expect(page.getByTestId('ptr')).not.toHaveClass(/busy/);
  expect((await ptrStyle(page)).txt).toBe(PTR_IDLE);
});

test('C06 끝에 닿으면 더 나타남: 20장씩, 새로 붙은 카드는 0.35초 떠오름', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await boot(page);
  await expect(cards(page)).toHaveCount(20);
  const more = page.getByTestId('log-more');
  await expect(more).toContainText('아래로 내리면 더 나와요');
  await pressMore(page); // 키보드·화면 읽기용 [더 보기]
  await expect(cards(page)).toHaveCount(40);
  const fresh = cards(page).nth(20);
  await expect(fresh).toHaveAttribute('data-motion', 'C06');
  expect(await fresh.evaluate((el) => [getComputedStyle(el).animationName, getComputedStyle(el).animationDuration])).toEqual(['wc-fade-up', '0.35s']);
  expect(await cards(page).first().evaluate((el) => getComputedStyle(el).animationName)).toBe('none'); // 처음 20장은 다시 떠오르지 않음
  await pressMore(page); // 40장부터는 저절로 더하지 않음 → [더 보기]로 남은 5장
  await expect(cards(page)).toHaveCount(45);
  await expect(more).toHaveCount(0);
  await expect(fresh).toHaveCSS('opacity', '1');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // 저절로 더하기는 40장까지: 그 뒤는 [더 보기]로만 (아래 달력에 닿을 수 있게)
  await idbPut(page, 'workouts', Array.from({ length: 40 }, (_, i) => done(`q${i + 1}`, `예전 운동 ${i + 1}`, 2026, 9, 30 - i)));
  await page.reload();
  await expect(cards(page)).toHaveCount(20);
  await expect(async () => { await more.scrollIntoViewIfNeeded(); expect(await cards(page).count()).toBe(40); }).toPass(); // 20 → 40 (여기서 멈춤)
  await expect(more).toContainText('[더 보기]를 누르면');
  await more.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await expect(cards(page)).toHaveCount(40);
  await pressMore(page);
  await expect(cards(page)).toHaveCount(60);
  expect(await cards(page).nth(20).evaluate((el) => getComputedStyle(el).animationName)).toBe('none'); // 앞서 붙은 카드는 다시 떠오르지 않음
  expect(await cards(page).nth(40).evaluate((el) => getComputedStyle(el).animationName)).toBe('wc-fade-up');
});

test('C03 빛줄기 불러오기 틀: 뼈대 막대 위로 빛 띠가 1.3초마다 지나간다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const st = await skeletonStyles(page);
  expect(st.length).toBeGreaterThan(0);
  for (const x of st) expect(x).toEqual({ bar: 'none', after: 'skel-sweep', dur: '1.3s', overflow: 'hidden', img: expect.stringContaining('rgba(255, 255, 255, 0.14)') }); // 깜빡임 대신 빛줄기 (목업 224줄 색 rgba(255,255,255,.14))
});

test('C27·C05·C06·C03 줄이기 설정: 움직임 없이 끝 상태가 바로, 기능은 그대로', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const st = await skeletonStyles(page);
  for (const x of st) { expect(x.bar).toBe('none'); expect(x.after).toBe('none'); }
  await boot(page);
  // C27
  const card = rateCard(page);
  await star(card, 5).click();
  await expect(star(card, 5)).toHaveAttribute('aria-checked', 'true');
  const m = await starStyles(card);
  expect(m.map((x) => x.on)).toEqual([true, true, true, true, true]);
  expect(m.map((x) => x.anim)).toEqual(['none', 'none', 'none', 'none', 'none']);
  expect(m.map((x) => parseFloat(x.tdur))).toEqual([0, 0, 0, 0, 0]);
  await expect.poll(async () => (await idbGet(page, 'today1'))?.rating).toBe(5);
  // C05
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByTestId('ptr-txt')).toHaveText(PTR_IDLE); // 글자는 줄이기에서도 보임 (움직임만 끔)
  await touch(page, 'touchstart', 100); await touch(page, 'touchmove', 260);
  expect((await ptrStyle(page)).transform).toBe('none');
  await expect(page.getByTestId('ptr-txt')).toHaveText(PTR_IDLE);
  await touch(page, 'touchend', null);
  await expect(page.getByTestId('ptr')).toHaveClass(/busy/);
  expect((await ptrStyle(page)).anim).toBe('none');
  await expect(page.getByTestId('ptr-txt')).toHaveText('다시 읽는 중…');
  await expect(page.getByTestId('ptr-live')).toHaveText('새로 읽었어요');
  await expect(page.getByTestId('ptr-stamp')).toHaveText('12:00:00 갱신');
  // C06
  await expect(cards(page)).toHaveCount(20);
  await pressMore(page);
  await expect(cards(page)).toHaveCount(40);
  expect(await cards(page).nth(20).evaluate((el) => [getComputedStyle(el).animationName, getComputedStyle(el).opacity])).toEqual(['none', '1']);
});