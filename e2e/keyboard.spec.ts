/**
 * 아이폰 키보드가 열리면 창이 키보드 바로 위에 앉음 (Q1). 진짜 키보드 대신 window.visualViewport 를 가짜로 바꿔 높이를 줄임.
 * 운동 중 ⇄ 고르기 창과 메모 창을 검사 (swap.spec.ts 와 같은 방식으로 저장소에 루틴을 넣고 시작)
 */
import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

const KB = 340;
type FakeVV = EventTarget & { height: number };
type W = Window & { __vv: FakeVV };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const t = new EventTarget() as unknown as Record<string, unknown>;
    Object.assign(t, { width: window.innerWidth, height: window.innerHeight, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1 });
    (window as unknown as W).__vv = t as unknown as FakeVV;
    Object.defineProperty(window, 'visualViewport', { get: () => t, configurable: true });
  });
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

/** 운동을 시작해 두기 */
async function startWorkout(page: Page) {
  const one = (exerciseId: string, sets: number) => ({ kind: 'single', items: [{ exerciseId, sets, reps: 10 }], restSec: 90, roundRestSec: 120, transitionSec: 10 });
  await idbPut(page, 'routines', [{ id: 'k1', name: '키보드 테스트', createdAt: iso(Date.now() - DAY), updatedAt: iso(Date.now() - DAY), blocks: [one('bench_press', 4), one('pull_up', 3)], warmupSec: 0 }]);
  await page.reload();
  await page.getByRole('button', { name: '키보드 테스트 시작', exact: true }).first().click();
}

/** 가짜 보이는 영역 높이를 바꾸고 resize 를 알림 */
const setVV = (page: Page, height: number) => page.evaluate((h) => {
  const vv = (window as unknown as W).__vv as unknown as { height: number } & EventTarget;
  vv.height = h;
  vv.dispatchEvent(new Event('resize'));
}, height);

test('운동 고르기 창: 키보드가 열리면 키보드 바로 위, 칩은 한 줄, 결과가 키보드 위에 보임 · 닫으면 원래대로', async ({ page }) => {
  await startWorkout(page);
  await page.getByRole('button', { name: '바벨 벤치프레스 바로 교체', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: '운동 교체' });
  await expect(dlg).toBeVisible();
  const full = page.viewportSize()!.height;
  const bottomBefore = (await dlg.boundingBox())!.y + (await dlg.boundingBox())!.height;
  expect(Math.abs(bottomBefore - full)).toBeLessThanOrEqual(2);

  const h = full - KB;
  await setVV(page, h);
  await expect(dlg).toHaveClass(/kb-open/);
  const box = (await dlg.boundingBox())!;
  expect(Math.abs(box.y + box.height - h), '창 아래 끝 = 키보드 윗선').toBeLessThanOrEqual(2);
  expect(box.y).toBeGreaterThanOrEqual(0);
  const input = (await dlg.getByLabel('운동 검색').boundingBox())!;
  expect(input.y).toBeGreaterThanOrEqual(0);
  expect(input.y + input.height).toBeLessThanOrEqual(h);
  const first = (await dlg.locator('.list-item:visible').first().boundingBox())!;
  expect(first.y + first.height, '첫 결과 줄이 키보드 위').toBeLessThanOrEqual(h);
  await page.screenshot({ path: `${process.env.LINK_SHOT_DIR || 'reports/screens'}/${test.info().project.name}-kb-picker-open.png` }); // 화면 증거 (가짜 키보드 높이)
  const rows = dlg.locator('.pick-head .row.wrap');
  for (let i = 0; i < await rows.count(); i++) expect((await rows.nth(i).boundingBox())!.height, `칩 줄 ${i} 높이`).toBeLessThan(60);

  await dlg.getByLabel('운동 검색').fill('벤치');
  const hit = dlg.locator('.list-item:visible').first();
  await expect(hit).toBeVisible();
  const hb = (await hit.boundingBox())!;
  expect(hb.y + hb.height, '검색 결과 첫 줄이 키보드 위').toBeLessThanOrEqual(h);
  expect(hb.y).toBeGreaterThanOrEqual(0);

  await setVV(page, full);
  await expect(dlg).not.toHaveClass(/kb-open/);
  const after = (await dlg.boundingBox())!;
  expect(Math.abs(after.y + after.height - full), '키보드 닫으면 화면 맨 아래').toBeLessThanOrEqual(2);
});

test('메모 창: 키보드가 열려도 [저장] 이 키보드 위', async ({ page }) => {
  await startWorkout(page);
  await page.getByRole('button', { name: '운동 메모' }).click();
  const dlg = page.getByRole('dialog', { name: '오늘 운동 메모' });
  await expect(dlg).toBeVisible();
  const full = page.viewportSize()!.height;
  const h = full - KB;
  await setVV(page, h);
  await expect(dlg).toHaveClass(/kb-open/);
  const save = (await dlg.getByRole('button', { name: '저장', exact: true }).boundingBox())!;
  expect(save.y + save.height, '[저장] 아래 끝').toBeLessThanOrEqual(h);
  expect(save.y).toBeGreaterThanOrEqual(0);
  await setVV(page, full);
  await expect(dlg).not.toHaveClass(/kb-open/);
});
