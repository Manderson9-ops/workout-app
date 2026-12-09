/**
 * 운동 중 슈퍼세트 묶기·풀기: 카드 사이 연결줄(양쪽 쇠사슬·가운데 글 어디든 누르면 묶임), 묶인 카드 띠, 묶음 안 이음매로 풀기,
 * 6초 [되돌리기], ≡ 를 끌어 다른 카드 가운데에 놓으면 묶임. 기록·루틴은 저장소(IndexedDB)에 직접 넣어 시작 (swap.spec.ts 와 같은 방식)
 */
import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { touchTargets } from './helpers';

const SHOT_DIR = process.env.LINK_SHOT_DIR || 'reports/screens';
mkdirSync(SHOT_DIR, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOT_DIR}/${test.info().project.name}-link-${name}.png` });

test.beforeEach(async ({ page }) => {
  await page.goto('./#/');
  await expect(page.getByText('기록은 이 기기에만 저장돼요')).toBeVisible();
  await page.getByRole('button', { name: '알겠어요' }).click();
});

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
type Row = Record<string, unknown>;
const idbPut = (page: Page, store: string, rows: Row[]) => page.evaluate(async ([s, rs]) => {
  const db: IDBDatabase = await new Promise((res, rej) => { const r = indexedDB.open('workout-app'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  await new Promise<void>((res, rej) => { const tx = db.transaction(s, 'readwrite'); for (const x of rs) tx.objectStore(s).put(x); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
  db.close();
}, [store, rows] as const);
const idbAll = (page: Page, store: string) => page.evaluate(async (s) => {
  const db: IDBDatabase = await new Promise((res, rej) => { const r = indexedDB.open('workout-app'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const out = await new Promise<Row[]>((res) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => res(q.result as Row[]); });
  db.close();
  return out;
}, store);
type W = { id: string; endedAt?: string; blocks: { kind: string; restSec: number; roundRestSec: number; items: { exerciseId: string; sets: { done: boolean }[] }[] }[] };
const activeWorkout = async (page: Page) => ((await idbAll(page, 'workouts')) as unknown as W[]).find((w) => !w.endedAt)!;
const shape = (w: W) => w.blocks.map((b) => [b.kind, b.items.map((i) => i.exerciseId)]);

const one = (exerciseId: string, sets = 2) => ({ kind: 'single', items: [{ exerciseId, sets, reps: 10 }], restSec: 90, roundRestSec: 120, transitionSec: 10 });
const pair = (a: string, b: string, sets = 2) => ({ kind: 'superset', items: [{ exerciseId: a, sets, reps: 10 }, { exerciseId: b, sets, reps: 10 }], restSec: 75, roundRestSec: 150, transitionSec: 10 });
/** 바벨 벤치프레스·덤벨 벤치프레스 = 가슴, 풀업 = 등, 레그 프레스 = 하체, 바벨 컬·덤벨 컬 = 이두 */
async function start(page: Page, id: string, blocks: Row[]) {
  await idbPut(page, 'routines', [{ id, name: id, createdAt: iso(Date.now() - DAY), updatedAt: iso(Date.now() - DAY), blocks, warmupSec: 0 }]);
  await page.reload();
  await page.getByRole('button', { name: `${id} 시작`, exact: true }).first().click();
  await expect(page.getByRole('button', { name: /^현재 세트 완료/ }).first()).toBeVisible();
}
const link = (page: Page, bi: number) => page.locator(`.wk-link[data-link="${bi}"]`);
const note = (page: Page) => page.locator('.link-note');

test('다른 부위 둘을 왼쪽 쇠사슬로 묶음 → 카드 하나·슈퍼세트 배지·띠·알림, 지금 하는 줄은 강조 글', async ({ page }) => {
  await start(page, 'L1', [one('bench_press'), one('pull_up'), one('leg_press')]);
  await expect(page.locator('.wk-card')).toHaveCount(3);
  await expect(page.locator('.wk-card.linked')).toHaveCount(0);
  await expect(page.locator('.wk-link')).toHaveCount(2);
  // 지금 하는 블록 아래 줄만 다음 운동 이름이 든 강조 글
  await expect(link(page, 0)).toHaveClass(/hot/);
  await expect(link(page, 0)).toContainText('풀업과 슈퍼세트로 묶기');
  await expect(link(page, 1)).not.toHaveClass(/hot/);
  await expect(link(page, 1)).toHaveText(''); // 지금 할 운동 아래가 아닌 줄은 글 없이 양쪽 쇠사슬·점선만 (반복 줄이기)
  await expect(link(page, 1).locator('.wk-link-btn')).toHaveCount(2);
  await page.locator('.wk-title[aria-expanded="true"]').first().click(); // 카드를 접어 연결줄이 한 화면에 보이게
  await page.evaluate(() => window.scrollTo(0, 0));
  await link(page, 0).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, 'a-unlinked');

  await page.getByRole('button', { name: '바벨 벤치프레스와 풀업 슈퍼세트로 묶기', exact: true }).click();
  await expect(page.locator('.wk-card')).toHaveCount(2);
  const first = page.locator('.wk-card').first();
  await expect(first).toHaveClass(/linked/);
  await expect(first.locator('.badge.kind')).toContainText('슈퍼세트');
  await expect(first.locator('.badge.kind svg')).toHaveCount(1);
  // 왼쪽 띠: 묶인 카드만 4px 묶음 색(--grp-1 #22d3ee) 안쪽 그림자. 모든 카드에 1px 안쪽 테두리가 있어 'inset' 만으로는 못 가림 (검토 0.9.21)
  const band = (el: Element) => getComputedStyle(el).boxShadow;
  expect(await first.evaluate(band), '묶인 카드 왼쪽 4px 묶음 색 띠').toMatch(/rgb\(34, 211, 238\) 4px 0px 0px 0px inset|inset 4px 0px 0px 0px rgb\(34, 211, 238\)/);
  expect(await page.locator('.wk-card').nth(1).evaluate(band), '안 묶인 카드에는 띠 없음').not.toMatch(/4px 0px 0px 0px/);
  // 연결줄(끊긴 쇠사슬)과 이음매(맞물린 쇠사슬)는 다른 그림
  const svgOf = (sel: string) => page.locator(sel).first().evaluate((el) => el.innerHTML);
  expect(await svgOf('.wk-link .wk-link-btn svg')).not.toBe(await svgOf('.wk-seam .wk-seam-btn svg'));
  await expect(page.locator('.wk-card.linked')).toHaveCount(1); // 안 묶인 카드는 그대로
  await expect(note(page)).toHaveText(/^슈퍼세트로 묶었어요 · 다음: 바벨 벤치프레스 1세트/);
  await expect(note(page)).toHaveAttribute('role', 'status');
  const w = await activeWorkout(page);
  expect(shape(w)).toEqual([['superset', ['bench_press', 'pull_up']], ['single', ['leg_press']]]);
  expect(w.blocks[0]!.roundRestSec).toBe(120);
  await page.locator('.wk-card.linked .badge.kind').evaluate((el) => { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -70); });
  await shot(page, 'b-linked-open');
});

test('오른쪽 쇠사슬·가운데 점선으로도 묶임, 지금 세트가 묶음 밖이면 알림에 「다음」 없음', async ({ page }) => {
  await start(page, 'L2', [one('bench_press'), one('pull_up'), one('leg_press'), one('barbell_curl')]);
  await link(page, 0).locator('.wk-link-btn').nth(1).click(); // 오른쪽 쇠사슬
  await expect(page.locator('.wk-card')).toHaveCount(3);
  await expect(page.locator('.wk-card').first()).toHaveClass(/linked/);
  await expect(link(page, 1)).toHaveText('');
  await link(page, 1).locator('.wk-link-mid').click(); // 가운데 점선: 레그 프레스(하체) + 바벨 컬(이두)
  await expect(page.locator('.wk-card')).toHaveCount(2);
  await expect(note(page)).toContainText('슈퍼세트로 묶었어요');
  await expect(note(page)).not.toContainText('다음');
  expect(shape(await activeWorkout(page))).toEqual([['superset', ['bench_press', 'pull_up']], ['superset', ['leg_press', 'barbell_curl']]]);
});

test('키보드로 묶으면 초점이 알림의 [되돌리기]로 감', async ({ page }) => {
  await start(page, 'LK', [one('bench_press'), one('pull_up'), one('leg_press')]);
  await page.getByRole('button', { name: '바벨 벤치프레스와 풀업 슈퍼세트로 묶기', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.wk-card')).toHaveCount(2);
  await expect(note(page).getByRole('button', { name: '되돌리기' })).toBeFocused();
  // 키보드로 [되돌리기] 하면 초점이 다시 생긴 연결줄 버튼으로 (맨 앞으로 튀지 않게)
  await page.keyboard.press('Enter');
  await expect(page.locator('.wk-card')).toHaveCount(3);
  await expect(link(page, 0).locator('.wk-link-btn').first()).toBeFocused();
});

test('묶음이 둘일 때 키보드로 둘째 묶음을 풀고 되돌리면 초점이 그 묶음의 이음매로', async ({ page }) => {
  await start(page, 'LF', [pair('bench_press', 'pull_up'), pair('leg_press', 'barbell_curl')]);
  const second = page.locator('.wk-card').nth(1);
  if ((await second.locator('.wk-seam').count()) === 0) await second.locator('.wk-title').click();
  const seamBtn = page.getByRole('button', { name: '레그 프레스·바벨 컬 사이에서 묶음 풀기', exact: true });
  await seamBtn.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.wk-card')).toHaveCount(3);
  await expect(note(page).getByRole('button', { name: '되돌리기' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.wk-card')).toHaveCount(2);
  await expect(page.locator('.wk-seam[data-seam-b="1"][data-seam="0"] .wk-seam-btn').first()).toBeFocused();
});

test('연결줄을 빠르게 두 번 눌러도 한 번만 묶임 (화면 번호가 낡아도 다른 블록을 묶지 않음)', async ({ page }) => {
  await start(page, 'LD', [one('bench_press'), one('pull_up'), one('leg_press')]);
  await link(page, 0).locator('.wk-link-btn').first().evaluate((el) => { (el as HTMLElement).click(); (el as HTMLElement).click(); });
  await expect(page.locator('.wk-card')).toHaveCount(2);
  await page.waitForTimeout(300);
  expect(shape(await activeWorkout(page))).toEqual([['superset', ['bench_press', 'pull_up']], ['single', ['leg_press']]]);
  await note(page).getByRole('button', { name: '되돌리기' }).click();
  await expect(page.locator('.wk-card')).toHaveCount(3);
});

test('강조 줄 가운데 글을 눌러도 묶이고, 이음매 오른쪽 쇠사슬로 풀림', async ({ page }) => {
  await start(page, 'LM', [one('bench_press'), one('pull_up'), one('leg_press')]);
  await link(page, 0).locator('.wk-link-mid span').click();
  await expect(page.locator('.wk-card')).toHaveCount(2);
  await page.locator('.wk-seam[data-seam="0"] .wk-seam-btn').nth(1).click();
  await expect(page.locator('.wk-card')).toHaveCount(3);
  expect(shape(await activeWorkout(page)).map((b) => b[0])).toEqual(['single', 'single', 'single']);
});

test('같은 부위는 컴파운드 세트', async ({ page }) => {
  await start(page, 'L3', [one('bench_press'), one('db_bench_press'), one('pull_up')]);
  await expect(link(page, 0)).toContainText('컴파운드 세트로 묶기');
  await page.getByRole('button', { name: '바벨 벤치프레스와 덤벨 벤치프레스 컴파운드 세트로 묶기', exact: true }).click();
  await expect(page.locator('.wk-card').first().locator('.badge.kind')).toContainText('컴파운드 세트');
  await expect(note(page)).toContainText('컴파운드 세트로 묶었어요');
  expect(shape(await activeWorkout(page))[0]).toEqual(['compound', ['bench_press', 'db_bench_press']]);
});

test('3개 묶음의 이음매에서 풀기 → 블록 수·이름, 연결줄은 다시 생김', async ({ page }) => {
  await start(page, 'L4', [one('bench_press'), one('pull_up'), one('leg_press')]);
  await page.getByRole('button', { name: /^바벨 벤치프레스와 풀업 슈퍼세트로 묶기/ }).click();
  await link(page, 0).locator('.wk-link-btn').first().click();
  await expect(page.locator('.wk-card')).toHaveCount(1);
  const card = page.locator('.wk-card').first();
  await expect(card.locator('.wk-seam')).toHaveCount(2); // 운동 A·B·C 사이 두 곳 (펼친 카드가 결과 블록을 따라감)
  await expect(page.locator('.wk-link')).toHaveCount(0);
  await card.locator('.wk-seam').first().evaluate((el) => { el.scrollIntoView({ block: 'center' }); });
  await shot(page, 'b2-seams');
  await page.getByRole('button', { name: '풀업·레그 프레스 사이에서 묶음 풀기', exact: true }).click();
  await expect(page.locator('.wk-card')).toHaveCount(2);
  expect(shape(await activeWorkout(page))).toEqual([['superset', ['bench_press', 'pull_up']], ['single', ['leg_press']]]);
  await expect(note(page)).toContainText('여기서 풀었어요');
  await expect(page.locator('.wk-link')).toHaveCount(1);
  // 이음매 가운데로도 풀림 (오른쪽 쇠사슬은 아래 「강조 줄 가운데 글…」 시험)
  await page.locator('.wk-seam[data-seam="0"] .wk-seam-mid').click();
  await expect(page.locator('.wk-card')).toHaveCount(3);
  expect(shape(await activeWorkout(page)).map((b) => b[0])).toEqual(['single', 'single', 'single']);
});

test('[되돌리기]: 묶기를 되돌리면 원래대로, 그사이 끝낸 세트는 그대로', async ({ page }) => {
  await start(page, 'L5', [one('bench_press'), one('pull_up'), one('leg_press')]);
  const before = await activeWorkout(page);
  await page.getByRole('button', { name: /^바벨 벤치프레스와 풀업 슈퍼세트로 묶기/ }).click();
  await expect(page.locator('.wk-card')).toHaveCount(2);
  await page.getByRole('button', { name: /^현재 세트 완료/ }).click(); // 1라운드 (A1+B1) 한 번에
  await expect.poll(async () => (await activeWorkout(page)).blocks[0]!.items.map((i) => i.sets[0]!.done)).toEqual([true, true]);
  await note(page).getByRole('button', { name: '되돌리기' }).click();
  await expect(page.locator('.wk-card')).toHaveCount(3);
  const after = await activeWorkout(page);
  expect(shape(after)).toEqual(shape(before));
  expect(after.blocks.map((b) => [b.restSec, b.roundRestSec])).toEqual(before.blocks.map((b) => [b.restSec, b.roundRestSec]));
  expect(after.blocks[0]!.items[0]!.sets.map((s) => s.done)).toEqual([true, false]);
  expect(after.blocks[1]!.items[0]!.sets.map((s) => s.done)).toEqual([true, false]);
  await expect(note(page)).toHaveCount(0);
});

test('다 끝난 블록 옆에는 연결줄이 없음', async ({ page }) => {
  await start(page, 'L6', [one('bench_press', 1), one('pull_up'), one('leg_press')]);
  await expect(page.locator('.wk-link')).toHaveCount(2);
  await page.getByRole('button', { name: /^현재 세트 완료/ }).click();
  await expect(page.locator('.wk-card').first()).toHaveClass(/all-done/);
  await expect(link(page, 0)).toHaveCount(0);
  await expect(link(page, 1)).toHaveCount(1);
});

test('묶음은 운동 4개까지: 4개가 되면 다음 줄이 사라짐', async ({ page }) => {
  await start(page, 'L7', [one('bench_press'), one('pull_up'), one('leg_press'), one('barbell_curl'), one('db_curl')]);
  for (let n = 0; n < 3; n++) await link(page, 0).locator('.wk-link-btn').first().click();
  await expect(page.locator('.wk-card')).toHaveCount(2);
  await expect(page.locator('.wk-link')).toHaveCount(0); // 4 + 1 = 5개는 안 됨
  expect((await activeWorkout(page)).blocks[0]!.items).toHaveLength(4);
});

test('≡ 를 끌어 다른 카드 가운데에 놓으면 묶임, 가장자리면 순서만 바뀜, 되돌리기는 원래 자리로', async ({ page }) => {
  await start(page, 'L8', [one('bench_press'), one('pull_up'), one('leg_press')]);
  // 펼친 카드는 접어 카드 높이를 줄임 (끌 때 카드 가운데·가장자리가 화면 안에 있게)
  const collapse = async () => { const t = page.locator('.wk-title[aria-expanded="true"]'); if (await t.count()) await t.first().click(); await expect(t).toHaveCount(0); };
  await collapse();
  const dragTo = async (from: number, to: number, frac: number, release: boolean) => {
    const h = (await page.locator(`[data-sort-i="${from}"] [data-sort-handle]`).boundingBox())!;
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2 + 12, { steps: 3 });
    const c = (await page.locator(`[data-sort-i="${to}"]`).boundingBox())!;
    await page.mouse.move(c.x + c.width / 2, c.y + c.height * frac, { steps: 12 });
    if (release) await page.mouse.up();
  };
  // 가운데: 놓기 전 표시 → 놓으면 묶임
  await dragTo(0, 1, 0.5, false);
  const target = page.locator('[data-sort-i="1"]');
  await expect(target).toHaveAttribute('data-drop', 'on');
  await expect(target).toHaveAttribute('data-drop-label', '놓으면 슈퍼세트');
  expect(await target.evaluate((el) => getComputedStyle(el, '::after').content)).toContain('놓으면 슈퍼세트');
  await shot(page, 'c-drag-on');
  await page.mouse.up();
  await expect(page.locator('.wk-card')).toHaveCount(2);
  expect(shape(await activeWorkout(page))).toEqual([['superset', ['pull_up', 'bench_press']], ['single', ['leg_press']]]); // 끈 블록이 놓인 카드 운동 뒤로
  await expect(note(page)).toContainText('슈퍼세트로 묶었어요');
  // 되돌리기 = 풀고 끈 블록을 원래 자리(맨 앞)로
  await note(page).getByRole('button', { name: '되돌리기' }).click();
  await expect.poll(async () => shape(await activeWorkout(page))).toEqual([['single', ['bench_press']], ['single', ['pull_up']], ['single', ['leg_press']]]);

  // 가장자리: 순서만 바뀜 (묶이지 않음)
  await collapse();
  await dragTo(0, 1, 0.92, false);
  await expect(page.locator('[data-sort-i="1"]')).toHaveAttribute('data-drop', 'after');
  await page.mouse.up();
  await expect.poll(async () => shape(await activeWorkout(page))).toEqual([['single', ['pull_up']], ['single', ['bench_press']], ['single', ['leg_press']]]);
  await expect(page.locator('.wk-card.linked')).toHaveCount(0);
});

test('손가락으로 끌어 위 카드 가운데에 놓아도 묶임(아래→위), 되돌리면 원래 자리로 — chromium 터치 흉내', async ({ page }, info) => {
  test.skip(!info.project.name.includes('chromium'), 'CDP 터치는 chromium 만 (iOS Safari 실제 손가락은 실기기 확인 대상)');
  await start(page, 'LT', [one('bench_press'), one('pull_up'), one('leg_press')]);
  const t = page.locator('.wk-title[aria-expanded="true"]'); if (await t.count()) await t.first().click();
  const h = (await page.locator('[data-sort-i="2"] [data-sort-handle]').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const x0 = h.x + h.width / 2, y0 = h.y + h.height / 2;
  await touch('touchStart', x0, y0);
  for (let k = 1; k <= 12; k++) { const c = (await page.locator('[data-sort-i="1"]').boundingBox())!; await touch('touchMove', x0 + ((c.x + c.width / 2 - x0) * k) / 12, y0 + ((c.y + c.height * 0.5 - y0) * k) / 12); }
  await expect(page.locator('[data-sort-i="1"]')).toHaveAttribute('data-drop', 'on');
  await touch('touchEnd', 0, 0);
  await cdp.detach();
  await expect.poll(async () => shape(await activeWorkout(page))).toEqual([['single', ['bench_press']], ['superset', ['pull_up', 'leg_press']]]);
  await note(page).getByRole('button', { name: '되돌리기' }).click();
  await expect.poll(async () => shape(await activeWorkout(page))).toEqual([['single', ['bench_press']], ['single', ['pull_up']], ['single', ['leg_press']]]);
});

test('⋯ 메뉴 「묶음 풀기」: 운동마다 낱개로, [되돌리기]로 원래 묶음(휴식값 포함)', async ({ page }) => {
  await start(page, 'L9', [pair('bench_press', 'pull_up'), one('leg_press')]);
  await expect(page.locator('.wk-card').first()).toHaveClass(/linked/);
  await page.getByRole('button', { name: '풀업 메뉴', exact: true }).click();
  await page.getByRole('button', { name: '풀업 묶음 풀기', exact: true }).click();
  await expect(page.locator('.wk-card')).toHaveCount(3);
  await expect(page.locator('.wk-card.linked')).toHaveCount(0);
  await expect(note(page)).toContainText('묶음을 풀었어요');
  expect(shape(await activeWorkout(page)).map((b) => b[0])).toEqual(['single', 'single', 'single']);
  await note(page).getByRole('button', { name: '되돌리기' }).click();
  await expect(page.locator('.wk-card')).toHaveCount(2);
  const w = await activeWorkout(page);
  expect(shape(w)).toEqual([['superset', ['bench_press', 'pull_up']], ['single', ['leg_press']]]);
  expect([w.blocks[0]!.restSec, w.blocks[0]!.roundRestSec]).toEqual([75, 150]);
  // 묶음 안 단일 운동이 아닌 일반 카드의 메뉴에는 「묶음 풀기」가 없음
  await page.getByRole('button', { name: '레그 프레스 메뉴', exact: true }).click();
  await expect(page.getByRole('button', { name: '레그 프레스 묶음 풀기' })).toHaveCount(0);
});

test('연결줄·이음매 버튼은 모두 44px 이상 (가로 스크롤 없음)', async ({ page }) => {
  await start(page, 'L10', [one('bench_press'), one('pull_up'), one('leg_press')]);
  const sizes = async (sel: string) => page.locator(sel).evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  const links = await sizes('.wk-link button');
  expect(links).toHaveLength(6); // 줄 2개 × (왼쪽·가운데·오른쪽)
  for (const [w, h] of links) { expect(w!).toBeGreaterThanOrEqual(44); expect(h!).toBeGreaterThanOrEqual(44); }
  await touchTargets(page);
  await page.getByRole('button', { name: /^바벨 벤치프레스와 풀업 슈퍼세트로 묶기/ }).click();
  await expect(page.locator('.wk-seam')).toHaveCount(1);
  const seams = await sizes('.wk-seam button');
  expect(seams).toHaveLength(3);
  for (const [w, h] of seams) { expect(w!).toBeGreaterThanOrEqual(44); expect(h!).toBeGreaterThanOrEqual(44); }
  await touchTargets(page);
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(r.sw).toBeLessThanOrEqual(r.cw);
});
