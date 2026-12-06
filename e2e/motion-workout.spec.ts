/**
 * 모션 목업 v1 그룹 W: C13 진행 막대 · C19/C20/C25 세트 완료 · C21 색종이 · C22 알림 · C24 흔들기 · C28 볼륨 굴러감
 * 기록·루틴은 저장소(IndexedDB)에 직접 넣어 시작 (swap.spec.ts 와 같은 방식)
 */
import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('./#/');
  await expect(page.getByText('기록은 이 기기에만 저장돼요')).toBeVisible();
  await page.getByRole('button', { name: '알겠어요' }).click();
});

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const idbPut = (page: Page, store: string, rows: Record<string, unknown>[]) => page.evaluate(async ([s, rs]) => {
  const db: IDBDatabase = await new Promise((res, rej) => { const r = indexedDB.open('workout-app'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  await new Promise<void>((res, rej) => { const tx = db.transaction(s, 'readwrite'); for (const x of rs) tx.objectStore(s).put(x); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
  db.close();
}, [store, rows] as const);
const routine = { id: 'mw1', name: '모션W 루틴', createdAt: iso(Date.now() - DAY), updatedAt: iso(Date.now() - DAY), warmupSec: 0,
  blocks: [{ kind: 'single', items: [{ exerciseId: 'bench_press', sets: 3, reps: 10 }], restSec: 90, roundRestSec: 120, transitionSec: 10 }] };

/** 운동 시작 → 운동 화면 */
async function startWorkout(page: Page) {
  await idbPut(page, 'routines', [routine]);
  await page.reload();
  await page.getByRole('button', { name: '모션W 루틴 시작', exact: true }).first().click();
  await expect(page.getByRole('button', { name: '현재 세트 완료', exact: true })).toBeVisible();
}
const anim = (page: Page, sel: string, pseudo?: string) => page.evaluate(([s, p]) => { const el = document.querySelector(s!); return el ? getComputedStyle(el, p || null).animationName : 'missing'; }, [sel, pseudo ?? ''] as const);

test('C13 진행 막대가 차오른다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await startWorkout(page);
  const bar = page.locator('.progress > div[data-motion="C13"]');
  const dur = await bar.evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(parseFloat(dur)).toBeGreaterThan(0);
  expect(await bar.evaluate((el) => (el as HTMLElement).style.width)).toBe('0%');
  await page.getByRole('button', { name: '현재 세트 완료', exact: true }).click();
  await expect.poll(() => bar.evaluate((el) => (el as HTMLElement).style.width)).not.toBe('0%');
});

test('C19 C20 C25 세트 완료 때만 체크가 그려지고 초록이 퍼지고 튄다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await startWorkout(page);
  await page.getByRole('button', { name: '현재 세트 완료', exact: true }).click();
  const done = page.locator('.check.done.just-done');
  await expect(done).toHaveCount(1);
  await expect(done).toHaveAttribute('data-motion', /C19/);
  await expect(done).toHaveAttribute('data-motion', /C20/);
  await expect(done).toHaveAttribute('data-motion', /C25/);
  const r = await done.evaluate((el) => ({
    pop: getComputedStyle(el).animationName, popDur: getComputedStyle(el).animationDuration,
    fill: getComputedStyle(el, '::before').animationName, draw: getComputedStyle(el.querySelector('path')!).animationName,
    dash: getComputedStyle(el.querySelector('path')!).strokeDasharray,
  }));
  expect(r.pop).not.toBe('none');
  expect(r.fill).not.toBe('none');
  expect(r.draw).not.toBe('none');
  expect(r.dash).not.toBe('none');
  // 잠깐 뒤 just-done 이 떨어지고 완료 상태는 그대로
  await expect(done).toHaveCount(0, { timeout: 3000 });
  await expect(page.locator('.check.done')).toHaveCount(1);
  // 이미 완료인 세트는 다시 그릴 때 움직이지 않음
  await page.reload();
  await expect(page.locator('.check.done')).toHaveCount(1);
  await expect(page.locator('.check.done.just-done')).toHaveCount(0);
});

test('C21 운동을 끝내면 색종이가 떨어졌다 사라진다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await startWorkout(page);
  await page.getByRole('button', { name: '현재 세트 완료', exact: true }).click();
  await page.locator('.wk-finish-bottom').click();
  const dlg = page.getByRole('dialog');
  if (await dlg.count()) await dlg.getByRole('button', { name: /^(끝내기|지금)/ }).first().click();
  const burst = page.locator('[data-motion="C21"]');
  await expect(burst).toHaveCount(1);
  expect(await burst.locator('i').count()).toBe(24);
  expect(await burst.getAttribute('aria-hidden')).toBe('true');
  const r = await burst.evaluate((el) => ({ pe: getComputedStyle(el).pointerEvents, pos: getComputedStyle(el).position, an: getComputedStyle(el.querySelector('i')!).animationName }));
  expect(r.pe).toBe('none');
  expect(r.pos).toBe('fixed');
  expect(r.an).not.toBe('none');
  await expect(burst).toHaveCount(0, { timeout: 3000 });
  await expect(page).toHaveURL(/#\/$/);
});

test('C22 알림이 아래에서 올라오며 나타난다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await startWorkout(page);
  // 완료한 세트가 없을 때 끝내기 → 기록하지 않고 버리기 → 앱 알림(ToastHost)이 뜸
  await page.getByRole('button', { name: '끝내기', exact: true }).click();
  await page.getByRole('dialog', { name: '운동을 끝낼까요?' }).getByRole('button', { name: '기록하지 않고 버리기' }).click();
  const toast = page.locator('.app-toast', { hasText: '기록하지 않고 버렸어요' });
  await expect(toast).toBeVisible();
  await expect(toast).toHaveAttribute('data-motion', 'C22');
  expect(await toast.evaluate((el) => getComputedStyle(el).animationName)).not.toBe('none');
  expect(await toast.evaluate((el) => getComputedStyle(el).animationDuration)).toBe('0.25s');
});

test('C24 잘못된 값이면 칸이 흔들리고 빨간 테두리·이유 줄은 그대로', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.getByRole('button', { name: '개선 메모 쓰기' }).first().click();
  const box = page.getByLabel('개선 메모 내용');
  await page.getByRole('dialog').getByRole('button', { name: '메모 저장하기' }).click();
  await expect(box).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('alert').filter({ hasText: '내용을 적어 주세요' })).toBeVisible();
  await expect(box).toHaveAttribute('data-motion', 'C24');
  await expect(box).toHaveClass(/shake/);
  expect(await box.evaluate((el) => getComputedStyle(el).animationName)).not.toBe('none');
  await expect(box).not.toHaveClass(/shake/, { timeout: 2000 });
  await expect(box).toBeFocused();
});

test('C28 볼륨 숫자가 위로 굴러가고 화면 읽기는 전체 값을 한 번', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await startWorkout(page);
  const vol = page.locator('[data-motion="C28"]');
  await expect(vol).toHaveCount(1);
  await expect(vol.locator('.sr-only')).toHaveText('0'); // 화면 읽기는 전체 값 한 번 (숫자 칸은 aria-hidden)
  await expect(vol).not.toHaveAttribute('aria-label', /.+/);
  const dur = await vol.locator('.roll-strip').first().evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(parseFloat(dur)).toBeCloseTo(0.6, 1);
  expect(await vol.evaluate((el) => getComputedStyle(el).fontVariantNumeric)).toContain('tabular-nums');
  expect(await vol.locator('[aria-hidden="true"]').count()).toBeGreaterThan(0);
  await page.getByLabel('바벨 벤치프레스 1세트 무게', { exact: true }).fill('50');
  await page.getByLabel('바벨 벤치프레스 1세트 횟수', { exact: true }).fill('10');
  await page.evaluate(() => { (window as unknown as { __tr: number }).__tr = 0; document.addEventListener('transitionrun', () => { (window as unknown as { __tr: number }).__tr++; }, true); });
  await page.getByRole('button', { name: '현재 세트 완료', exact: true }).click();
  await expect(vol.locator('.sr-only')).toHaveText('500');
  await expect.poll(() => vol.locator('.roll-strip').first().evaluate((el) => (el as HTMLElement).style.transform)).toContain('-5em');
  // 자리가 늘어난 새 칸(0 → 500 의 100 자리)도 실제로 굴러감 (transition 이 돌았음)
  expect(await page.evaluate(() => (window as unknown as { __tr: number }).__tr)).toBeGreaterThan(0);
  // 겉 글자(textContent)는 화면 읽기 값 한 번만
  expect((await vol.textContent())?.trim()).toBe('500');
});

test('W 모션 줄이기: 같은 요소는 animation-name none, 기능은 그대로', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startWorkout(page);
  await page.getByRole('button', { name: '현재 세트 완료', exact: true }).click();
  const done = page.locator('.check.done');
  await expect(done).toHaveCount(1); // 기능: 완료는 됨
  expect(await anim(page, '.check.done')).toBe('none');
  expect(await anim(page, '.check.done', '::before')).toBe('none');
  expect(await anim(page, '.check.done path')).toBe('none');
  expect(await page.locator('.progress > div[data-motion="C13"]').evaluate((el) => getComputedStyle(el).transitionDuration)).toBe('0s');
  expect(await page.locator('[data-motion="C28"] .roll-strip').first().evaluate((el) => getComputedStyle(el).transitionDuration)).toBe('0s');
  // 색종이는 만들지 않음
  await page.locator('.wk-finish-bottom').click();
  const dlg = page.getByRole('dialog');
  if (await dlg.count()) await dlg.getByRole('button', { name: /^(끝내기|지금)/ }).first().click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator('[data-motion="C21"]')).toHaveCount(0);
});
