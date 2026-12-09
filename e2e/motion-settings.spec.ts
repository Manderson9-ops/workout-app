/**
 * 모션 목업 v1 — 설정 묶음 (S): C01 C08 C09 C10 C14 C17 C18 C31 C33
 * 움직임 시험은 reducedMotion 'no-preference' 에서 계산된 스타일로, 줄이기('reduce')에서는 animation-name 이 none 인지 확인
 */
import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const URL_ = 'https://script.google.com/macros/s/AKfycbzTEST' + 'a'.repeat(30) + '/exec';
const KEY = 'K'.repeat(36) + 'Z9x8';

// 서비스 워커가 가로채면 WebKit 에서 page.route 가 요청을 못 붙들어 실제 네트워크로 나가 버림
test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => { void d.dismiss().catch(() => undefined); });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
});

/** 처음 안내를 닫고 홈까지 */
async function start(page: Page) {
  await page.goto('./#/');
  await expect(page.getByRole('note', { name: '저장 안내' })).toBeVisible(); // 동기화를 켠 채면 문구가 '기기와 내 구글 드라이브'로 달라짐
  await page.getByRole('button', { name: '알겠어요' }).click();
}
async function openSet(p: Page, name: string) {
  const g = p.locator('details.set-group').filter({ has: p.locator(':scope > summary', { hasText: name }) });
  if (!(await g.evaluate((e) => (e as HTMLDetailsElement).open))) await g.locator(':scope > summary').click();
}
/** 선택한 것의 계산된 animation-name / transition-duration (첫 번째 초 값) */
const anim = (p: Page, sel: string) => p.locator(sel).first().evaluate((e) => getComputedStyle(e).animationName);
const trans = (p: Page, sel: string) => p.locator(sel).first().evaluate((e) => parseFloat(getComputedStyle(e).transitionDuration.split(',')[0] ?? '0'));
/** 응답을 붙들어 두는 자동 보내기 주소 (보내는 중·동기화 중 상태를 유지) */
async function holdServer(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  await page.route(URL_, async (route) => { await gate; await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: false, error: 'bad_key' }) }); });
  return release;
}
/** 다음 문서 로드 때 마지막 본 버전·새 기능 점을 바꿈 (app.spec.ts seedNextLoad 와 같은 방식) */
async function seedNextLoad(page: Page, seed: Record<string, string | null>) {
  const once = `s-seed-${Date.now()}-${Math.random()}`;
  await page.addInitScript(([key, s]) => {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    for (const [k, v] of Object.entries(s)) { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); }
  }, [once, seed] as const);
}

test('C01 버튼 안 회전 원: 지금 보내기·지금 동기화', async ({ page }) => {
  await start(page);
  const release = await holdServer(page);
  await page.evaluate(([u, k]) => localStorage.setItem('send.cfg', `${u}#${k}`), [URL_, KEY]);
  await page.getByRole('link', { name: '설정' }).click();
  await openSet(page, '동기화·백업');
  const btn = page.getByRole('button', { name: '지금 보내기' });
  await btn.click();
  await expect(btn).toBeDisabled();
  await expect(btn.locator('[data-motion="C01"]')).toBeVisible();
  expect(await anim(page, '[data-motion="C01"]')).not.toBe('none');
  expect(await btn.textContent()).toContain('지금 보내기');
  release();
});

test('C01 지금 동기화 버튼에도 회전 원 + C08 점 3개 + C14 흐르는 막대', async ({ page }) => {
  await page.addInitScript(([u, k]) => { localStorage.setItem('send.cfg', `${u}#${k}`); localStorage.setItem('sync.on', '1'); }, [URL_, KEY]);
  const release = await holdServer(page);
  await start(page);
  await page.getByRole('link', { name: '설정' }).click();
  await openSet(page, '동기화·백업');
  const btn = page.getByRole('button', { name: '지금 동기화' });
  await expect(btn).toBeDisabled();
  await expect(btn.locator('[data-motion="C01"]')).toBeVisible();
  expect(await anim(page, 'button[aria-busy="true"] [data-motion="C01"]')).not.toBe('none');
  // C08 점 3개: 글은 그대로, 점은 화면 읽기에서 빠지고 차례로 튐
  const line = page.locator('div[aria-label="PC와 폰 동기화"] p.small', { hasText: '동기화 중' });
  await expect(line).toBeVisible();
  const dots = line.locator('[data-motion="C08"]');
  await expect(dots).toHaveAttribute('aria-hidden', 'true');
  await expect(dots.locator('i')).toHaveCount(3);
  expect(await dots.locator('i').nth(0).evaluate((e) => getComputedStyle(e).animationName)).not.toBe('none');
  expect(await dots.locator('i').nth(2).evaluate((e) => parseFloat(getComputedStyle(e).animationDelay))).toBeCloseTo(0.4, 1);
  expect(await dots.locator('i').nth(0).evaluate((e) => { const c = getComputedStyle(e); return [c.width, c.height]; })).toEqual(['5px', '5px']); // 목업 109줄
  expect(await dots.locator('i').nth(0).evaluate((e) => parseFloat(getComputedStyle(e).animationDuration))).toBeCloseTo(1.2, 1);
  // C14 흐르는 막대
  const bar = page.getByRole('progressbar', { name: '동기화 중' });
  await expect(bar).toBeVisible();
  await expect(bar).not.toHaveAttribute('aria-valuenow', /.*/);
  // 목업 110·111줄: 높이 6px, 바탕 var(--card2), 흐르는 조각 var(--acc)
  const tk = await page.evaluate(() => { const r = (v: string) => { const d = document.createElement('i'); d.style.color = `var(--${v})`; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; }; return { card2: r('card2'), acc: r('acc') }; });
  expect(await bar.evaluate((e) => [getComputedStyle(e).height, getComputedStyle(e).backgroundColor])).toEqual(['6px', tk.card2]);
  expect(await bar.locator('i').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(tk.acc);
  expect(await bar.locator('i').evaluate((e) => getComputedStyle(e).animationName)).not.toBe('none');
  release();
});

test('C08 PC로 보내는 중 글 뒤 점 3개', async ({ page }) => {
  await start(page);
  const release = await holdServer(page);
  await page.evaluate(([u, k]) => localStorage.setItem('send.cfg', `${u}#${k}`), [URL_, KEY]);
  await page.getByRole('link', { name: '설정' }).click();
  await openSet(page, '동기화·백업');
  await page.getByRole('button', { name: '지금 보내기' }).click();
  await page.getByRole('link', { name: '홈', exact: true }).click();
  const st = page.getByLabel('PC로 보내기 상태');
  await expect(st).toContainText('PC로 보내는 중');
  await expect(st).toContainText('잠시 앱을 닫지 마세요');
  const dots = st.locator('[data-motion="C08"]');
  await expect(dots).toHaveAttribute('aria-hidden', 'true');
  expect(await dots.locator('i').nth(1).evaluate((e) => getComputedStyle(e).animationName)).not.toBe('none');
  release();
});

test('C09 새로 바뀐 점: 카드를 옆으로 넘기고 점이 따라간다', async ({ page }) => {
  await start(page);
  await seedNextLoad(page, { 'app.lastSeenVersion': '0.8.13-preview', 'app.newDots': null });
  await page.reload();
  const sheet = page.getByRole('dialog', { name: '새로 바뀐 점' });
  await expect(sheet).toBeVisible();
  // 처음엔 8줄 안에 드는 버전만(모션 이전과 같음): 카드가 하나면 점이 숨음. 모두 보기를 누르면 모든 버전이 카드로
  // 카드 수는 CHANGELOG.json 에서 계산 (app.spec 의 새로 바뀐 점 시험과 같은 방식 — 최신 버전 줄이 늘면 카드가 둘 이상이 됨)
  const cl = (JSON.parse(readFileSync('CHANGELOG.json', 'utf8')) as { versions: { version: string; changes: string[] }[] }).versions;
  const since = cl.slice(0, cl.findIndex((v) => v.version === '0.8.13-preview'));
  let left = 8; let cards = 0;
  for (const v of since) { if (left <= 0) break; left -= Math.min(left, v.changes.length); cards++; }
  await expect(sheet.locator('.wn-entry')).toHaveCount(cards);
  if (cards > 1) await expect(sheet.locator('.wn-dots > button')).toHaveCount(cards);
  else await expect(sheet.locator('.wn-dots')).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: '모두 보기', exact: false }).or(sheet.getByRole('button', { name: '자세히 보기' }))).toBeVisible();
  await sheet.getByRole('button', { name: '모두 보기', exact: false }).or(sheet.getByRole('button', { name: '자세히 보기' })).click();
  const n = await sheet.locator('.wn-entry').count();
  expect(n).toBeGreaterThan(1);
  const dots = sheet.locator('.wn-dots > button');
  await expect(dots).toHaveCount(n);
  await expect(dots.nth(0)).toHaveAttribute('aria-current', 'true');
  await expect(dots.nth(1)).toHaveAttribute('aria-label', '2번째 바뀐 점');
  const w0 = await dots.nth(0).locator('i').evaluate((e) => e.getBoundingClientRect().width);
  expect(Math.round(w0)).toBe(22);
  // 점 크기·색 (목업 128·129줄): 8px, 꺼진 var(--card3), 켜진 var(--acc)
  const tk = await page.evaluate(() => { const r = (v: string) => { const d = document.createElement('i'); d.style.color = `var(--${v})`; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; }; return { card3: r('card3'), acc: r('acc') }; });
  expect(await dots.nth(0).locator('i').evaluate((e) => [getComputedStyle(e).height, getComputedStyle(e).backgroundColor])).toEqual(['8px', tk.acc]);
  expect(await dots.nth(1).locator('i').evaluate((e) => { const c = getComputedStyle(e); return [c.width, c.height, c.backgroundColor]; })).toEqual(['8px', '8px', tk.card3]);
  expect(await trans(page, '.wn-dots > button > i')).toBeGreaterThan(0);
  expect(await sheet.locator('.wn-list').evaluate((e) => getComputedStyle(e).scrollSnapType)).toContain('x');
  await dots.nth(1).click();
  await expect(dots.nth(1)).toHaveAttribute('aria-current', 'true');
  await expect.poll(() => sheet.locator('.wn-list').evaluate((e) => e.scrollLeft)).toBeGreaterThan(50);
  await expect(dots.nth(0)).not.toHaveAttribute('aria-current', 'true');
  await sheet.getByRole('button', { name: '확인' }).click();
  await expect(sheet).toHaveCount(0);
});

test('C10 숫자 배지: 설정의 앱 정보 줄', async ({ page }) => {
  await start(page);
  await seedNextLoad(page, { 'app.lastSeenVersion': '0.8.13-preview', 'app.newDots': null, 'app.newAboutCount': null });
  await page.reload();
  const sheet = page.getByRole('dialog', { name: '새로 바뀐 점' });
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: '설정', exact: true }).click();
  const row = page.getByRole('link', { name: /앱 정보·업데이트 내역/ });
  const badge = row.locator('[data-motion="C10"]');
  await expect(badge).toBeVisible();
  const n = Number(await badge.textContent());
  expect(n).toBeGreaterThanOrEqual(1);
  await expect(row).toHaveAttribute('aria-label', new RegExp(`새 소식 ${n}개`));
  expect(await anim(page, '[data-motion="C10"]')).not.toBe('none');
  expect(await badge.evaluate((e) => getComputedStyle(e).animationTimingFunction)).toContain('cubic-bezier(0.2, 1.6, 0.4, 1)');
  expect(await badge.evaluate((e) => parseFloat(getComputedStyle(e).animationDuration))).toBeCloseTo(0.45, 2);
  // 색: 목업 254줄 배경 var(--bad), 글자 #fff, 굵기 800
  const bad = await page.evaluate(() => { const d = document.createElement('i'); d.style.color = 'var(--bad)'; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; });
  expect(await badge.evaluate((e) => { const c = getComputedStyle(e); return [c.backgroundColor, c.color, c.fontWeight]; })).toEqual([bad, 'rgb(255, 255, 255)', '800']);
});

test('C17 읽은 만큼 차는 막대: 앱 정보 화면', async ({ page }) => {
  await start(page);
  await page.goto('./#/settings/about');
  await expect(page.getByRole('heading', { name: '앱 정보' })).toBeVisible();
  const bar = page.locator('[data-motion="C17"]');
  await expect(bar).toHaveAttribute('aria-hidden', 'true');
  const scale = () => bar.locator('i').evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a);
  expect(await trans(page, '[data-motion="C17"] i')).toBe(0); // 목업 133줄에는 전환이 없음 (스크롤을 그대로 따라감)
  // 목업 132·133줄: 3px 회색 바탕 var(--card2), 채움 var(--acc). 앱 정보 화면은 화면 맨 위 top: var(--safe-t, 0px)
  const tk = await page.evaluate(() => { const r = (v: string) => { const d = document.createElement('i'); d.style.color = `var(--${v})`; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; }; return { card2: r('card2'), acc: r('acc') }; });
  expect(await bar.evaluate((e) => { const c = getComputedStyle(e); return [c.position, c.top, c.height, c.backgroundColor]; })).toEqual(['fixed', '0px', '3px', tk.card2]);
  expect(await bar.locator('i').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(tk.acc);
  await expect.poll(scale).toBeLessThan(0.05);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(scale).toBeGreaterThan(0.95);
});

test('C17 새 기능 안내의 긴 글(모두 보기)에도 읽기 막대', async ({ page }) => {
  await start(page);
  await seedNextLoad(page, { 'app.lastSeenVersion': '0.8.13-preview', 'app.newDots': null });
  await page.reload();
  const sheet = page.getByRole('dialog', { name: '새로 바뀐 점' });
  await expect(sheet).toBeVisible();
  await expect(page.locator('.wn-read')).toHaveCount(0); // 짧게 보는 동안은 없음
  await sheet.getByRole('button', { name: '모두 보기', exact: false }).or(sheet.getByRole('button', { name: '자세히 보기' })).click();
  const bar = page.locator('.wn-read[data-motion="C17"]');
  await expect(bar).toHaveCount(1);
  await expect(bar).toHaveAttribute('aria-hidden', 'true');
  // 막대는 시트 안 맨 위: 시트 머리 바로 아래에 있고 position: sticky; top: 0 이라 글이 스크롤돼도 시트 윗변에 붙어 있음 (3px, 시트 좌우 끝까지)
  expect(await bar.evaluate((e) => { const c = getComputedStyle(e); return [c.position, c.top, c.height]; })).toEqual(['sticky', '0px', '3px']);
  expect(await bar.evaluate((e) => [e.parentElement?.classList.contains('sheet'), e.previousElementSibling?.classList.contains('sheet-head')])).toEqual([true, true]);
  const scale = () => bar.locator('i').evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a);
  await sheet.evaluate((e) => { e.scrollTop = 0; }); // [모두 보기] 를 누르면 시트가 버튼 쪽으로 스크롤돼 있을 수 있음
  await expect.poll(scale).toBeLessThan(0.05);
  const gap = () => page.evaluate(() => { const b = document.querySelector('.wn-read')!.getBoundingClientRect(), s = document.querySelector('.sheet')!.getBoundingClientRect(), h = document.querySelector('.sheet-head')!.getBoundingClientRect(); return { fromTop: Math.round((b.top - s.top) * 10) / 10, belowHead: b.top - h.bottom, w: Math.round(b.width), sw: Math.round(s.width) }; });
  const g0 = await gap();
  expect(g0.belowHead).toBeGreaterThanOrEqual(-0.5); // 처음엔 머리 바로 아래
  expect(g0.w).toBe(g0.sw);
  await sheet.evaluate((e) => { e.scrollTop = (e.scrollHeight - e.clientHeight) / 2; });
  await expect.poll(scale).toBeGreaterThan(0.3); // 도중: 처음도 끝도 아님
  expect(await scale()).toBeLessThan(0.7);
  expect((await gap()).fromTop).toBe(0); // 글이 움직여도 막대는 시트 윗변에 붙어 있음 (top: 0)
  await sheet.evaluate((e) => { e.scrollTop = e.scrollHeight; });
  await expect.poll(scale).toBeGreaterThan(0.95);
});

test('C18 새 버전 확인 회전 원', async ({ page }) => {
  await start(page);
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  await page.route('**/version.json*', async (route) => { await gate; await route.abort(); });
  await page.goto('./#/settings/about');
  const btn = page.getByRole('button', { name: '새 버전 확인' });
  await btn.click();
  await expect(btn).toBeDisabled();
  await expect(btn.locator('[data-motion="C18"]')).toBeVisible();
  expect(await anim(page, '[data-motion="C18"]')).not.toBe('none');
  expect(await btn.textContent()).toContain('새 버전 확인');
  release();
  await expect(btn).toBeEnabled();
  await expect(btn.locator('[data-motion="C18"]')).toHaveCount(0);
});

test('C31 스위치: 칩과 체크 상자가 스위치로', async ({ page }) => {
  await start(page);
  await page.getByRole('link', { name: '설정' }).click();
  await openSet(page, '소리·화면');
  const grp = page.getByRole('region', { name: '소리·화면' });
  const sound = grp.getByRole('switch', { name: '소리', exact: true });
  const before = await sound.getAttribute('aria-checked');
  await expect(sound.locator('[data-motion="C31"]')).toBeVisible();
  expect(await trans(page, '.sw-track > i')).toBeCloseTo(0.2, 2);
  await sound.click();
  await expect(sound).toHaveAttribute('aria-checked', before === 'true' ? 'false' : 'true');
  for (const name of ['휴식 끝 진동', '운동 중 화면 켜 두기']) await expect(grp.getByRole('switch', { name: new RegExp(`^${name}`) })).toBeVisible();
  const tx = (i: number) => grp.locator('button.sw .sw-track > i').nth(i).evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).e);
  const on0 = (await grp.locator('button.sw').nth(0).getAttribute('aria-checked')) === 'true';
  await expect.poll(() => tx(0)).toBeCloseTo(on0 ? 20 : 0, 0); // 목업 320줄 translateX(20px)
  // 켠 색 = 목업 var(--ok), 크기 50×30 / 알 24 (목업 115·116줄)
  const sz = await grp.locator('button.sw .sw-track').nth(0).evaluate((e) => { const c = getComputedStyle(e), k = getComputedStyle(e.querySelector('i')!); return { w: c.width, h: c.height, kw: k.width, bg: c.backgroundColor }; });
  expect([sz.w, sz.h, sz.kw]).toEqual(['50px', '30px', '24px']);
  const okRgb = await page.evaluate(() => { const d = document.createElement('i'); d.style.color = 'var(--ok)'; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; });
  if (on0) expect(sz.bg).toBe(okRgb);
  // 체크 상자 스위치: 폰 화면으로 보기
  const pv = grp.getByRole('switch', { name: '폰 화면으로 보기' });
  await expect(pv).not.toBeChecked(); // 진짜 체크 상자라 aria-checked 대신 checked 상태로 읽힘
  await pv.check();
  await expect(pv).toBeChecked();
  await pv.uncheck();
  await expect(pv).not.toBeChecked();
  // 진단 기록 남기기
  await openSet(page, '데이터');
  const dg = page.getByRole('switch', { name: '진단 기록 남기기' });
  await expect(dg).toBeVisible();
  const was = await dg.isChecked();
  await dg.setChecked(!was);
  if (was) await expect(dg).not.toBeChecked(); else await expect(dg).toBeChecked();
  await dg.setChecked(was);
});

test('C33 라디오: 운동 수준을 화살표로 옮긴다', async ({ page }) => {
  await start(page);
  await page.getByRole('link', { name: '설정' }).click();
  await openSet(page, '운동');
  const grp = page.getByRole('radiogroup', { name: '내 수준' });
  await expect(grp.getByRole('radio')).toHaveCount(3);
  await expect(grp.locator('[data-motion="C33"]').first()).toBeVisible();
  expect(await trans(page, '.rd-circle > i')).toBeCloseTo(0.25, 2);
  expect(await grp.locator('.rd-circle > i').first().evaluate((e) => getComputedStyle(e).transitionTimingFunction)).toContain('cubic-bezier(0.2, 1.4, 0.4, 1)');
  const picked = grp.getByRole('radio', { checked: true });
  const pk = await picked.evaluate((e) => { const c = getComputedStyle(e); const dot = getComputedStyle(e.querySelector('.rd-circle')!); return { bg: c.backgroundColor, color: c.color, border: dot.borderTopColor }; });
  const tok = await page.evaluate(() => { const r = (v: string) => { const d = document.createElement('i'); d.style.color = `var(--${v})`; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; }; return { card2: r('card2'), text: r('text'), acc: r('acc') }; });
  expect(pk).toEqual({ bg: tok.card2, color: tok.text, border: tok.acc }); // 목업 330·331줄: 고른 칸 배경 card2, 글자 text, 동그라미 테두리 acc
  await grp.getByRole('radio', { name: '중급' }).click();
  await expect(grp.getByRole('radio', { name: '중급' })).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => grp.getByRole('radio', { name: '중급' }).locator('.rd-circle > i').evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a)).toBeCloseTo(1, 1);
  await expect.poll(() => grp.getByRole('radio', { name: '초보' }).locator('.rd-circle > i').evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a)).toBeCloseTo(0, 1);
  await grp.getByRole('radio', { name: '중급' }).focus(); // WebKit 은 클릭으로 버튼에 초점이 안 감
  await page.keyboard.press('ArrowRight');
  await expect(grp.getByRole('radio', { name: '상급' })).toHaveAttribute('aria-checked', 'true');
  await expect(grp.getByRole('radio', { name: '상급' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(grp.getByRole('radio', { name: '초보' })).toHaveAttribute('aria-checked', 'true');
});

test('S군 줄이기 설정이면 같은 요소의 animation-name 이 none', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(([u, k]) => { localStorage.setItem('send.cfg', `${u}#${k}`); localStorage.setItem('sync.on', '1'); }, [URL_, KEY]);
  const release = await holdServer(page);
  await start(page);
  await seedNextLoad(page, { 'app.lastSeenVersion': '0.8.13-preview', 'app.newDots': null, 'app.newAboutCount': null });
  await page.reload();
  await expect(page.getByRole('dialog', { name: '새로 바뀐 점' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: '설정', exact: true }).click();
  await openSet(page, '동기화·백업');
  await expect(page.getByRole('progressbar', { name: '동기화 중' })).toBeVisible();
  for (const sel of ['[data-motion="C01"]', '[data-motion="C08"] i', '[data-motion="C10"]', '[data-motion="C14"] i']) {
    expect(await anim(page, sel), sel).toBe('none');
  }
  expect(await trans(page, '[data-motion="C31"] i')).toBe(0);
  release();
});
