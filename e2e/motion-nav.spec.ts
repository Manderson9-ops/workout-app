import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * 모션 목업 v1 그룹 N: C35 아래 메뉴 미끄러짐 · C11 점 한 번 맥박 · C15 플랜 단계 선 · C30 즐겨찾기 별 튐 · C32 앞/뒤 미끄러짐.
 * 움직임은 getComputedStyle (animation-name / transition-duration) 과 기능 결과로 확인. 줄이기면 animation-name none, transition 0s.
 */
test.beforeEach(async ({ page }) => {
  await page.goto('./#/');
  await expect(page.getByText('기록은 이 기기에만 저장돼요')).toBeVisible();
  await page.getByRole('button', { name: '알겠어요' }).click();
});

const style = (page: Page, sel: string, pseudo?: string) => page.locator(sel).first().evaluate((el, ps) => {
  const cs = getComputedStyle(el, ps ?? null);
  return { anim: cs.animationName, dur: cs.animationDuration, tdur: cs.transitionDuration, transform: cs.transform };
}, pseudo);
const durSec = (t: string) => Math.max(...t.split(',').map((x) => parseFloat(x)));

async function pickPart(p: Page, part: string) {
  await p.getByRole('button', { name: `${part} 선택 안 함` }).click();
  await p.getByRole('dialog', { name: `${part} 우선순위` }).getByRole('button', { name: '완료' }).click();
}
/** 새 기능 점을 기록 탭에 붙이고 새로 열기 (저장 키 앞 꼬리표는 본 버전 키에서 알아냄) */
async function withStatsDot(page: Page) {
  await page.evaluate(() => {
    const seen = Object.keys(localStorage).find((k) => k.endsWith('app.lastSeenVersion'));
    const prefix = seen ? seen.slice(0, -'app.lastSeenVersion'.length) : '';
    localStorage.setItem(prefix + 'app.newDots', JSON.stringify(['#/stats']));
  });
  await page.reload();
}

test('C35 아래 메뉴 선택 표시가 미끄러진다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const ind = page.locator('[data-motion="C35"]');
  await expect(ind).toHaveCount(1);
  expect(durSec((await style(page, '[data-motion="C35"]')).tdur)).toBeCloseTo(0.3, 2); // 목업 transform .3s, opacity .2s
  expect(parseFloat((await style(page, '[data-motion="C35"]')).tdur.split(',').pop()!)).toBeCloseTo(0.2, 2);
  const nav = page.getByRole('navigation', { name: '주 메뉴' });
  // 누르는 중 표시: 배경(알약)은 없고 옅은 투명도만 (선택 표시와 겹쳐 두 탭이 켜져 보이지 않음). 누른 채 밖으로 옮겨 놓으면 눌림 취소
  const recBox = (await nav.getByRole('link', { name: '기록' }).boundingBox())!;
  await page.mouse.move(recBox.x + recBox.width / 2, recBox.y + recBox.height / 2);
  await page.mouse.down();
  const pressed = await nav.getByRole('link', { name: '기록' }).evaluate((a) => ({ active: a.matches(':active'), bg: getComputedStyle(a).backgroundColor, op: parseFloat(getComputedStyle(a).opacity) }));
  await page.mouse.move(5, 5);
  await page.mouse.up();
  expect(pressed.active).toBe(true);
  expect(pressed.bg === 'rgba(0, 0, 0, 0)' || pressed.bg === 'transparent').toBe(true);
  expect(pressed.op).toBeLessThan(1);
  expect(pressed.op).toBeGreaterThan(0.3);
  // 움직이는 도중(프레임마다 잼): 처음·끝 사이 값이 실제로 지나감
  const startX = (await ind.boundingBox())!.x;
  await page.evaluate(() => {
    const el = document.querySelector('[data-motion="C35"]')!;
    const w = window as unknown as { __xs: number[] };
    w.__xs = [];
    const t0 = performance.now();
    const tick = () => { w.__xs.push(el.getBoundingClientRect().x); if (performance.now() - t0 < 700) requestAnimationFrame(tick); };
    tick();
  });
  await nav.getByRole('link', { name: '기록' }).click();
  // 움직이는 동안에도 탭 자체의 배경은 없음 (켜진 칸이 둘로 보이지 않음)
  const bgs = await nav.locator('a').evaluateAll((as) => as.map((a) => getComputedStyle(a).backgroundColor));
  expect(bgs.every((b) => b === 'rgba(0, 0, 0, 0)' || b === 'transparent')).toBe(true);
  await page.waitForTimeout(750);
  const [ib, lb] = await Promise.all([ind.boundingBox(), nav.getByRole('link', { name: '기록' }).boundingBox()]);
  expect(Math.abs((ib!.x + ib!.width / 2) - (lb!.x + lb!.width / 2))).toBeLessThan(2);
  const xs = await page.evaluate(() => (window as unknown as { __xs: number[] }).__xs);
  expect(xs.some((x) => x > startX + 4 && x < ib!.x - 4)).toBe(true); // 도중 값 (시작도 끝도 아님)
  await expect(nav.getByRole('link', { name: '기록' })).toHaveAttribute('aria-current', 'page');
});

test('C11 새 기능 파란 점이 한 번 맥박친다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await withStatsDot(page);
  const dot = page.getByRole('navigation', { name: '주 메뉴' }).locator('.ndot[data-motion="C11"]');
  await expect(dot).toHaveCount(1);
  const s = await style(page, '.ndot[data-motion="C11"]');
  expect(s.anim).not.toBe('none');
  expect(durSec(s.dur)).toBeCloseTo(0.9, 2);
  const it = await dot.evaluate((el) => getComputedStyle(el).animationIterationCount);
  expect(it).toBe('1');
  // 맥박 색 (목업 344줄): 시작 rgba(59,130,246,.7) 에서 끝 투명(rgba(59,130,246,0))까지 12px 퍼짐
  const kf = await page.evaluate(() => {
    for (const sh of Array.from(document.styleSheets)) for (const r of Array.from(sh.cssRules)) if (r instanceof CSSKeyframesRule && r.name === 'ndot-once') return Array.from(r.cssRules).map((x) => x.cssText);
    return [];
  });
  expect(kf.length).toBe(2);
  expect(kf[0]).toMatch(/rgba\(59, 130, 246, 0\.7\)|#3b82f6b3/); // 크로미움은 알파 있는 색을 8자리 16진수로 적어 줌 (b3 = .7)
  expect(kf[1]).toMatch(/rgba\(59, 130, 246, 0\)|#3b82f600/);
  expect(kf[1]).toContain('12px');
  // 점 자체: 9px, 강조색 (목업 49줄)
  const acc = await page.evaluate(() => { const d = document.createElement('i'); d.style.color = 'var(--acc)'; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; });
  expect(await dot.evaluate((el) => { const c = getComputedStyle(el); return [c.width, c.height, c.backgroundColor]; })).toEqual(['9px', '9px', acc]);
});

test('C15 플랜 단계 선이 1-2-3 으로 차오른다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.getByRole('link', { name: '플랜' }).click();
  const steps = page.locator('[data-motion="C15"]');
  await expect(steps).toHaveAttribute('data-step', '1');
  await expect(steps).toContainText('3단계 중 1단계');
  expect(durSec((await style(page, '.pstep-seg', '::after')).tdur)).toBeCloseTo(0.45, 2);
  // 선은 너비로 차오름 (목업 269줄 width .45s), 점은 색 전환 없음 (목업에 없음), 크기 28px (목업 82줄), 채움 var(--acc) (목업 85줄)
  const pseudo = await page.locator('.pstep-seg').first().evaluate((el) => { const c = getComputedStyle(el, '::after'); return { prop: c.transitionProperty, bg: c.backgroundColor }; });
  expect(pseudo.prop).toBe('width');
  const accRgb = await page.evaluate(() => { const d = document.createElement('i'); d.style.color = 'var(--acc)'; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; });
  expect(pseudo.bg).toBe(accRgb);
  expect(await page.locator('.pstep-dot').first().evaluate((el) => { const c = getComputedStyle(el); return [c.width, c.height, parseFloat(c.transitionDuration)]; })).toEqual(['28px', '28px', 0]);
  const fillRatio = (i: number) => page.locator('.pstep-seg').nth(i).evaluate((el) => parseFloat(getComputedStyle(el, '::after').width) / el.getBoundingClientRect().width);
  expect(await fillRatio(0)).toBe(0);
  await pickPart(page, '등');
  await expect(steps).toHaveAttribute('data-step', '2');
  await expect(steps).toContainText('3단계 중 2단계');
  await page.waitForTimeout(700);
  await expect.poll(() => fillRatio(0)).toBeCloseTo(1, 1); // 1 → 2 단계: 첫 선이 가득
  expect(await fillRatio(1)).toBe(0);
  await page.getByRole('button', { name: '플랜 만들기', exact: true }).click();
  await expect(page.getByRole('region', { name: '생성된 플랜' })).toBeVisible();
  await expect(steps).toHaveAttribute('data-step', '3');
  await expect(steps).toContainText('3단계 중 3단계');
  await page.waitForTimeout(700);
  expect(await page.locator('.pstep-seg.fill').count()).toBe(2);
});

test('C30 즐겨찾기를 켜면 별이 튄다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.getByRole('link', { name: '종목' }).click();
  await page.getByLabel('운동 검색').fill('ㄹㅍㄷ');
  await page.getByRole('button', { name: '랫풀다운', exact: true }).click();
  const chip = page.locator('[data-motion="C30"]');
  expect((await style(page, '[data-motion="C30"] .icon')).anim).toBe('none');
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  const s = await style(page, '[data-motion="C30"] .icon');
  expect(s.anim).toBe('fav-pop');
  expect(durSec(s.dur)).toBeCloseTo(0.4, 2);
  // 끄면 튀지 않고, 저장은 유지 (다시 열어도 처음부터 켜진 별은 튀지 않음)
  await page.reload();
  await expect(page.locator('[data-motion="C30"]')).toHaveAttribute('aria-pressed', 'true');
  expect((await style(page, '[data-motion="C30"] .icon')).anim).toBe('none');
});

test('C32 앞/뒤 선택 배경이 미끄러진다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.getByRole('link', { name: '플랜' }).click();
  const map = page.getByTestId('bodymap');
  const ind = map.locator('[data-motion="C32"]');
  expect(durSec((await ind.evaluate((el) => getComputedStyle(el).transitionDuration)))).toBeCloseTo(0.25, 2);
  const front = await ind.boundingBox();
  await map.getByRole('button', { name: '뒤' }).click();
  await expect(map.getByRole('button', { name: '뒤' })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(450);
  const back = await ind.boundingBox();
  const target = await map.getByRole('button', { name: '뒤' }).boundingBox();
  expect(back!.x).toBeGreaterThan(front!.x + 20);
  expect(Math.abs((back!.x + back!.width / 2) - (target!.x + target!.width / 2))).toBeLessThan(2);
  await expect(map.getByText('어깨·등·삼두·전완·하체')).toBeVisible();
});

test('N군 움직임 줄이기: 같은 요소에서 animation-name none, 전환 0s', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await withStatsDot(page);
  const nav = page.getByRole('navigation', { name: '주 메뉴' });
  expect((await style(page, '.ndot[data-motion="C11"]')).anim).toBe('none');
  expect(durSec((await style(page, '[data-motion="C35"]')).tdur)).toBe(0);
  await nav.getByRole('link', { name: '플랜' }).click();
  expect(durSec((await style(page, '[data-motion="C32"]')).tdur)).toBe(0);
  expect(durSec((await style(page, '.pstep-seg', '::after')).tdur)).toBe(0);
  // 기능은 그대로: 뒤로 바꾸면 바로 끝 자리
  await page.getByTestId('bodymap').getByRole('button', { name: '뒤' }).click();
  await expect(page.getByTestId('bodymap').getByRole('button', { name: '뒤' })).toHaveAttribute('aria-pressed', 'true');
  await pickPart(page, '등');
  await expect(page.locator('[data-motion="C15"]')).toHaveAttribute('data-step', '2');
  await nav.getByRole('link', { name: '종목' }).click();
  await page.getByLabel('운동 검색').fill('ㄹㅍㄷ');
  await page.getByRole('button', { name: '랫풀다운', exact: true }).click();
  await page.locator('[data-motion="C30"]').click();
  await expect(page.locator('[data-motion="C30"]')).toHaveAttribute('aria-pressed', 'true');
  expect((await style(page, '[data-motion="C30"] .icon')).anim).toBe('none');
});
