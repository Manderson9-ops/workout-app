/**
 * 플랜 화면 묶기·풀기: 1단계(추천 운동)와 2단계(구체적인 플랜) 모두 카드 사이 연결줄(쇠사슬·가운데 글 어디든)로 묶고,
 * 묶음 안 이음매로 그 자리에서 풀기. 운동 화면(workout-link.spec.ts)과 같은 쇠사슬 방식
 */
import { test, expect } from '@playwright/test';
import type { Page, Locator } from '@playwright/test';
import { touchTargets } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('./#/');
  await expect(page.getByText('기록은 이 기기에만 저장돼요')).toBeVisible();
  await page.getByRole('button', { name: '알겠어요' }).click();
});

/** 이두 60분 플랜 + 코어 운동(플랭크) 하나 더: 이두끼리는 컴파운드 세트, 이두+플랭크는 슈퍼세트로 묶임 */
async function makePlan(page: Page) {
  await page.getByRole('link', { name: '플랜' }).click();
  await page.getByRole('button', { name: '이두 선택 안 함' }).click();
  await page.getByRole('dialog', { name: '이두 우선순위' }).getByRole('button', { name: '완료' }).click();
  await page.getByRole('button', { name: '60분' }).click();
  await page.getByRole('button', { name: '플랜 만들기', exact: true }).click();
  const planSec = page.getByRole('region', { name: '생성된 플랜' });
  await expect(planSec).toBeVisible();
  await planSec.getByRole('button', { name: '+ 운동 추가' }).click();
  const dlg = page.getByRole('dialog', { name: '운동 추가' });
  await dlg.getByLabel('운동 검색').fill('플랭크');
  await dlg.getByRole('button', { name: /^플랭크 · / }).click();
  await expect(planSec.getByText('플랭크', { exact: true }).first()).toBeVisible();
  return planSec;
}
const order = (planSec: Locator) => planSec.locator('.plan-item strong').allTextContents();
const link = (planSec: Locator, bi: number) => planSec.locator(`.wk-link[data-link="${bi}"]`);
const seam = (planSec: Locator, bi: number, k: number) => planSec.locator(`.wk-seam[data-seam-b="${bi}"][data-seam="${k}"]`);

test('1단계: 카드 사이 연결줄 → 오른쪽 쇠사슬로 묶기(배지·색 띠), 이음매 가운데로 풀면 원래 순서', async ({ page }) => {
  const planSec = await makePlan(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  const names0 = await order(planSec);
  expect(n0).toBeGreaterThanOrEqual(2);
  // 연결줄은 카드 사이마다 하나, 카드(.card)가 아님
  await expect(planSec.locator('.wk-link')).toHaveCount(n0 - 1);
  await expect(planSec.locator('.wk-link.card')).toHaveCount(0);
  // 글은 첫 연결줄에만 (운동 화면처럼 반복 줄이기), 나머지는 쇠사슬·점선만. 읽기용 이름표는 모든 줄에 그대로
  await expect(link(planSec, 0)).toContainText('로 묶기');
  await expect(planSec.locator('.wk-link-mid span')).toHaveCount(1);
  if (n0 > 2) {
    await expect(link(planSec, 1)).toHaveText('');
    await expect(link(planSec, 1).locator('.wk-link-btn').first()).toHaveAttribute('aria-label', /로 묶기$/);
  }
  await expect(planSec.locator('.plan-card.linked')).toHaveCount(0);

  // 오른쪽 쇠사슬(화면 읽기용이 아닌 보조 버튼)도 묶임
  await link(planSec, 0).locator('.wk-link-btn').nth(1).click();
  await expect(cards).toHaveCount(n0 - 1);
  const first = cards.first();
  await expect(first).toHaveClass(/linked/);
  await expect(first.locator('.badge.kind')).toHaveText('컴파운드 세트');
  await expect(first.locator('.badge.kind svg')).toHaveCount(1);
  // 왼쪽 띠: 묶인 카드만 4px 묶음 색(#22d3ee) 안쪽 그림자. 모든 카드에 1px 안쪽 테두리가 있어 'inset' 만으로는 못 가림 (workout-link.spec 와 같은 식)
  const band = /rgb\(34, 211, 238\) 4px 0px 0px 0px inset|inset 4px 0px 0px 0px rgb\(34, 211, 238\)/;
  expect(await first.evaluate((el) => getComputedStyle(el).boxShadow), '묶인 카드 왼쪽 4px 묶음 색 띠').toMatch(band);
  expect(await cards.nth(1).evaluate((el) => getComputedStyle(el).boxShadow), '안 묶인 카드에는 띠 없음').not.toMatch(band);
  await expect(planSec.locator('p.sr-only[aria-live="polite"]')).toContainText('컴파운드 세트로 묶었어요');
  await touchTargets(page);

  // 이음매 가운데를 누르면 그 자리에서 풀림 (묶자마자 풀리지 않게 막는 350ms가 지난 뒤)
  await page.waitForTimeout(400);
  await expect(seam(planSec, 0, 0)).toBeVisible();
  await seam(planSec, 0, 0).locator('.wk-seam-mid').click();
  await expect(cards).toHaveCount(n0);
  await expect(planSec.locator('.plan-card.linked')).toHaveCount(0);
  expect(await order(planSec)).toEqual(names0);
});

/** 묶기·풀기 뒤 6초 되돌리기 알림 (화면 아래 고정, 플랜 영역 밖) */
const toastOf = (page: Page) => page.locator('.toast.link-toast');
const undoBtn = (page: Page) => toastOf(page).getByRole('button', { name: '되돌리기' });

test('1단계 키보드: 연결줄에서 Enter → 알림의 되돌리기로 초점, 거기서 Enter → 눌렀던 연결줄로 초점·처음 카드', async ({ page }) => {
  const planSec = await makePlan(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  const names0 = await order(planSec);
  const linkBtn = link(planSec, 0).locator('.wk-link-btn').first();
  await linkBtn.focus();
  await expect(linkBtn).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(cards).toHaveCount(n0 - 1);
  await expect(toastOf(page)).toContainText('컴파운드 세트로 묶었어요');
  await expect(undoBtn(page)).toBeFocused();
  await page.waitForTimeout(400); // 키보드 두 번 누름으로 바로 되돌려지지 않게 막는 350ms가 지난 뒤
  await page.keyboard.press('Enter');
  await expect(cards).toHaveCount(n0);
  expect(await order(planSec)).toEqual(names0);
  await expect(toastOf(page)).toHaveCount(0);
  await expect(linkBtn).toBeFocused();
  await expect(planSec.locator('p.sr-only[aria-live="polite"]')).toContainText('되돌렸어요');
});

test('1단계 키보드: 이음매에서 Enter로 풀면 알림의 되돌리기로 초점, 되돌리면 그 이음매로 초점', async ({ page }) => {
  const planSec = await makePlan(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  await link(planSec, 0).locator('.wk-link-mid').click();
  await expect(cards).toHaveCount(n0 - 1);
  await page.waitForTimeout(400); // 묶자마자 풀리지 않게 막는 350ms가 지난 뒤
  const seamBtn = seam(planSec, 0, 0).locator('.wk-seam-btn').first();
  await expect(seamBtn).toHaveAttribute('aria-label', /사이에서 묶음 풀기$/);
  await seamBtn.focus();
  await page.keyboard.press('Enter');
  await expect(cards).toHaveCount(n0);
  await expect(toastOf(page)).toContainText('여기서 풀었어요');
  await expect(undoBtn(page)).toBeFocused();
  await expect(planSec.locator('p.sr-only[aria-live="polite"]')).toContainText('사이에서 풀었어요');
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await expect(cards).toHaveCount(n0 - 1);
  await expect(seamBtn).toBeFocused();
});

test('되돌리기 알림: 마우스로 되돌리면 초점은 그대로, 그사이 다른 고치기가 있으면 알림이 사라지고 되돌리지 않음, 6초 뒤 사라짐', async ({ page }) => {
  const planSec = await makePlan(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  const names0 = await order(planSec);
  await link(planSec, 0).locator('.wk-link-mid').click();
  await expect(cards).toHaveCount(n0 - 1);
  await expect(toastOf(page).locator('svg').first()).toBeVisible();
  await expect(toastOf(page).getByRole('button', { name: '알림 닫기' })).toBeVisible();
  await touchTargets(page);
  await undoBtn(page).click();
  await expect(cards).toHaveCount(n0);
  expect(await order(planSec)).toEqual(names0);
  await expect(toastOf(page)).toHaveCount(0);
  await expect(link(planSec, 0).locator('.wk-link-btn').first()).not.toBeFocused();

  // 새 동작이 알림을 갈아 끼움 → 되돌리면 마지막 동작만 되돌림
  await page.waitForTimeout(400);
  await link(planSec, 0).locator('.wk-link-mid').click();
  await expect(cards).toHaveCount(n0 - 1);
  await page.waitForTimeout(400);
  await seam(planSec, 0, 0).locator('.wk-seam-mid').click();
  await expect(cards).toHaveCount(n0);
  await expect(toastOf(page)).toHaveCount(1);
  await expect(toastOf(page)).toContainText('여기서 풀었어요');
  await undoBtn(page).click();
  await expect(cards).toHaveCount(n0 - 1);

  // 다른 고치기(블록 순서 바꾸기)가 끼면 알림이 사라짐 (더는 처음 모습이 아니므로)
  await planSec.getByRole('button', { name: /아래로/ }).first().click();
  await expect(toastOf(page)).toHaveCount(0);
  expect(await order(planSec)).not.toEqual(names0);

  // 6초 뒤 저절로 사라짐 (포인터가 알림 위에 머물면 멈추므로 치워 둠). 묶음은 한 칸 아래로 내려가 있음
  await page.waitForTimeout(400);
  await seam(planSec, 1, 0).locator('.wk-seam-mid').click();
  await page.mouse.move(0, 0);
  await expect(toastOf(page)).toHaveCount(1);
  await expect(toastOf(page)).toHaveCount(0, { timeout: 9000 });
});

test('2단계: 가운데 글로 묶기, 「다음과 … 묶기」 글자 버튼은 없고 「모두 풀기」는 운동 3개 이상 묶음에만, 1단계에서 묶은 것도 묶음', async ({ page }) => {
  const planSec = await makePlan(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  const names0 = await order(planSec);
  expect(n0).toBeGreaterThanOrEqual(3);

  // 1단계에서 첫 둘을 묶고 2단계로 가도 묶음 그대로
  await link(planSec, 0).locator('.wk-link-btn').first().click();
  await expect(cards).toHaveCount(n0 - 1);
  await planSec.getByRole('tab', { name: /구체적인 플랜/ }).click();
  await expect(cards.first()).toHaveClass(/linked/);
  await expect(cards.first().locator('.badge.kind')).toHaveText('컴파운드 세트');
  await expect(cards.first().locator('.badge.kind svg')).toHaveCount(1);
  // 운동 2개 묶음은 이음매로만 풂: 「모두 풀기」 없음
  await expect(planSec.getByRole('button', { name: /^모두 풀기/ })).toHaveCount(0);

  // 2단계: 묶음 뒤 연결줄 가운데로 한 번 더 묶기. 글자 버튼 「다음과 … 묶기」는 없음
  await page.waitForTimeout(400); // 연달아 묶기·풀기를 막는 350ms가 지난 뒤
  await expect(planSec.getByRole('button', { name: /^다음과 / })).toHaveCount(0);
  // 2단계는 모든 연결줄에 글: 묶음 + 낱개 = 「묶음에 넣기」 (읽기용 이름표는 그대로 「…로 묶기」)
  await expect(link(planSec, 0)).toHaveText('묶음에 넣기');
  await expect(link(planSec, 0).locator('.wk-link-btn').first()).toHaveAttribute('aria-label', /묶음에 넣기$/);
  await expect(planSec.locator('.wk-link-mid span')).toHaveCount(await planSec.locator('.wk-link').count());
  await link(planSec, 0).locator('.wk-link-mid').click();
  await expect(cards).toHaveCount(n0 - 2);
  await expect(cards.first().locator('.badge.kind')).toBeVisible();
  await expect(cards.first().locator('.plan-item')).toHaveCount(3);

  // 운동 3개 묶음에는 「모두 풀기」: 운동마다 단일 블록 셋으로, 초점은 새 연결줄로
  const all = cards.first().getByRole('button', { name: /^모두 풀기: / });
  await expect(all).toHaveCount(1);
  await expect(all).toHaveText('모두 풀기');
  // 「+ 묶음에 운동 추가」 옆, 조용한 보조 버튼(ghost)이어도 터치 영역은 44px 이상
  await expect(all).toHaveClass(/ghost/);
  await expect(cards.first().getByRole('button', { name: /^\+ 묶음에 운동 추가/ })).toBeVisible();
  const box = (await all.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(43.5);
  expect(box.width).toBeGreaterThanOrEqual(43.5);
  await page.waitForTimeout(400); // 같은 자리(0번 연결줄)의 연달아 누르기를 막는 350ms가 지난 뒤
  await all.focus(); // 초점은 키보드로 누를 때만 옮겨 감 (마우스로 누르면 그대로)
  await page.keyboard.press('Enter');
  await expect(cards).toHaveCount(n0);
  await expect(planSec.locator('.plan-card.linked')).toHaveCount(0);
  await expect(planSec.locator('.plan-card').locator('.plan-item')).toHaveCount(n0);
  await expect(planSec.getByRole('button', { name: /^모두 풀기/ })).toHaveCount(0);
  expect(await order(planSec)).toEqual(names0);
  await expect(toastOf(page)).toContainText('묶음을 풀었어요');
  await expect(undoBtn(page)).toBeFocused();
  await expect(planSec.locator('p.sr-only[aria-live="polite"]')).toContainText('묶음을 풀었어요');
  // 키보드로 되돌리면 눌렀던 「모두 풀기」로 초점이 돌아오고 3개 묶음이 그대로
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await expect(cards).toHaveCount(n0 - 2);
  await expect(cards.first().locator('.plan-item')).toHaveCount(3);
  await expect(all).toBeFocused();
  await page.waitForTimeout(400);
  await all.click();
  await expect(cards).toHaveCount(n0);

  // 2단계에서도 이음매로 풀기
  await page.waitForTimeout(400);
  await link(planSec, 0).locator('.wk-link-mid').click();
  await expect(cards).toHaveCount(n0 - 1);
  await page.waitForTimeout(400);
  await seam(planSec, 0, 0).locator('.wk-seam-mid').click();
  await expect(cards).toHaveCount(n0);
  expect(await order(planSec)).toEqual(names0);
});

test('빠른 연속 누르기: 묶자마자 같은 자리의 이음매를 눌러도 묶인 채로', async ({ page }) => {
  const planSec = await makePlan(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  expect(n0).toBeGreaterThanOrEqual(3);
  // 0번 연결줄 가운데 → 바로 새로 생긴 이음매 가운데(50ms 뒤): 같은 자리라 무시. 도구 호출 지연이 350ms를 넘기지 않게 화면 안에서 연달아 누름
  await link(planSec, 0).locator('.wk-link-mid').waitFor();
  await page.evaluate(async () => {
    document.querySelector<HTMLElement>('.wk-link[data-link="0"] .wk-link-mid')!.click();
    await new Promise((r) => setTimeout(r, 50));
    document.querySelector<HTMLElement>('.wk-seam[data-seam-b="0"] .wk-seam-mid')!.click();
  });
  await expect(cards).toHaveCount(n0 - 1);
  await page.waitForTimeout(600); // 막는 시간(350ms)보다 길게 기다려도 그대로
  await expect(cards).toHaveCount(n0 - 1);
  await expect(cards.first()).toHaveClass(/linked/);
  await expect(cards.first().locator('.plan-item')).toHaveCount(2);
});

test('빠른 연속 누르기: 다른 자리 연결줄은 350ms 안에도 묶임', async ({ page }) => {
  const planSec = await makePlan(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  expect(n0).toBeGreaterThanOrEqual(3);
  await link(planSec, 1).locator('.wk-link-mid').waitFor();
  // 두 번 누름 사이 50ms: 도구 호출 지연 없이 화면 안에서 연달아 눌러 350ms 조건이 실제로 걸리게 함
  const gap = await page.evaluate(async () => {
    const t0 = performance.now();
    document.querySelector<HTMLElement>('.wk-link[data-link="1"] .wk-link-mid')!.click();
    await new Promise((r) => setTimeout(r, 50));
    document.querySelector<HTMLElement>('.wk-link[data-link="0"] .wk-link-mid')!.click();
    return performance.now() - t0;
  });
  expect(gap).toBeLessThan(350);
  await expect(cards).toHaveCount(n0 - 2);
  await expect(cards.first()).toHaveClass(/linked/);
  await expect(cards.first().locator('.plan-item')).toHaveCount(3);
});

test('빠른 연속 누르기 키보드: 연결줄에서 Enter를 연달아 두 번 눌러도 한 번만 묶임', async ({ page }) => {
  const planSec = await makePlan(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  const linkBtn = link(planSec, 0).locator('.wk-link-btn').first();
  await linkBtn.focus();
  await expect(linkBtn).toBeFocused();
  // 첫 Enter 가 묶고 초점이 알림의 되돌리기로 옮겨 가면 두 번째 Enter 는 거기(또는 사라진 버튼)에 닿음: 350ms 안의 키보드 되돌리기는 무시
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(cards).toHaveCount(n0 - 1);
  await page.waitForTimeout(600);
  await expect(cards).toHaveCount(n0 - 1);
  await expect(cards.first()).toHaveClass(/linked/);
  await expect(cards.first().locator('.plan-item')).toHaveCount(2);
});

test('꾹 누른 키(반복): Enter 를 누른 채 반복돼도 한 번만 묶임', async ({ page }) => {
  const planSec = await makePlan(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  const linkBtn = link(planSec, 0).locator('.wk-link-btn').first();
  await linkBtn.focus();
  await expect(linkBtn).toBeFocused();
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter'); // 이미 눌린 키를 또 누르면 repeat
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(cards).toHaveCount(n0 - 1);
  await page.waitForTimeout(600);
  await expect(cards).toHaveCount(n0 - 1);
  await expect(cards.first()).toHaveClass(/linked/);
  await expect(cards.first().locator('.plan-item')).toHaveCount(2);
});

test('마우스로 누르면 초점을 옮기지 않음 (키보드로 누를 때만 옮김)', async ({ page }) => {
  const planSec = await makePlan(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  await link(planSec, 0).locator('.wk-link-mid').click();
  await expect(cards).toHaveCount(n0 - 1);
  await expect(seam(planSec, 0, 0).locator('.wk-seam-btn').first()).not.toBeFocused();
  await expect(undoBtn(page)).not.toBeFocused();
});

/** 알림 닫기 뒤·되돌린 뒤 초점이 몸통(body)으로 빠지지 않고 연결줄이나 이음매 버튼에 있음 */
const onLinkBtn = (planSec: Locator) => planSec.locator('.wk-link-btn:focus, .wk-seam-btn:focus');

test('이름표 끝말 = 보이는 글 (WCAG 2.5.3): 묶음 + 낱개 연결줄은 「묶음에 넣기」로 끝나고 그 버튼으로 묶임', async ({ page }) => {
  const planSec = await makePlan(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  expect(n0).toBeGreaterThanOrEqual(3);
  await link(planSec, 0).locator('.wk-link-btn').first().click();
  await expect(cards).toHaveCount(n0 - 1);
  await page.waitForTimeout(400);
  const btn = link(planSec, 0).locator('.wk-link-btn').first();
  await expect(link(planSec, 0)).toHaveText('묶음에 넣기');
  await expect(btn).toHaveAttribute('aria-label', /묶음에 넣기$/);
  await expect(planSec.getByRole('button', { name: /묶음에 넣기$/ })).toHaveCount(1);
  await btn.click();
  await expect(cards).toHaveCount(n0 - 2);
  await expect(cards.first().locator('.plan-item')).toHaveCount(3);
});

test('알림 닫기(×)를 키보드로 누르면 초점이 연결줄·이음매 버튼으로 (body 로 빠지지 않음)', async ({ page }) => {
  const planSec = await makePlan(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  const linkBtn = link(planSec, 0).locator('.wk-link-btn').first();
  await linkBtn.focus();
  await page.keyboard.press('Enter');
  await expect(cards).toHaveCount(n0 - 1);
  await expect(undoBtn(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(toastOf(page).getByRole('button', { name: '알림 닫기' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(toastOf(page)).toHaveCount(0);
  await expect(cards).toHaveCount(n0 - 1);
  await expect(onLinkBtn(planSec)).toHaveCount(1);
  // 묶은 뒤 닫으면 방금 만든 묶음의 이음매로 (연결줄 버튼이면 Enter 한 번 더가 또 묶어 버림)
  await expect(seam(planSec, 0, 0).locator('.wk-seam-btn').first()).toBeFocused();
  await expect(planSec.locator('.wk-link-btn:focus')).toHaveCount(0);
});

test('알림 안에서 Esc 를 누르면 알림이 닫히고 초점이 연결줄·이음매 버튼으로', async ({ page }) => {
  const planSec = await makePlan(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  await link(planSec, 0).locator('.wk-link-btn').first().focus();
  await page.keyboard.press('Enter');
  await expect(cards).toHaveCount(n0 - 1);
  await expect(undoBtn(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(toastOf(page)).toHaveCount(0);
  await expect(cards).toHaveCount(n0 - 1);
  await expect(onLinkBtn(planSec)).toHaveCount(1);
  await expect(seam(planSec, 0, 0).locator('.wk-seam-btn').first()).toBeFocused();
  await expect(planSec.locator('.wk-link-btn:focus')).toHaveCount(0);
});

test('모두 풀기(키보드) 뒤 1단계로 바꿔도 알림이 남아, 되돌리기 Enter 로 묶음이 돌아오고 초점은 그 블록의 이음매로 (대체 선택자)', async ({ page }) => {
  const planSec = await makePlan(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  await link(planSec, 0).locator('.wk-link-btn').first().click();
  await expect(cards).toHaveCount(n0 - 1);
  await planSec.getByRole('tab', { name: /구체적인 플랜/ }).click();
  await page.waitForTimeout(400);
  await link(planSec, 0).locator('.wk-link-mid').click();
  await expect(cards).toHaveCount(n0 - 2);
  await expect(cards.first().locator('.plan-item')).toHaveCount(3);
  await page.waitForTimeout(400);
  const all = cards.first().getByRole('button', { name: /^모두 풀기: / });
  await all.focus();
  await page.keyboard.press('Enter');
  await expect(cards).toHaveCount(n0);
  await expect(undoBtn(page)).toBeFocused();

  await planSec.getByRole('tab', { name: /추천 운동/ }).click();
  await expect(planSec.getByRole('tab', { name: /추천 운동/ })).toHaveAttribute('aria-selected', 'true');
  await expect(toastOf(page)).toHaveCount(1);
  await expect(planSec.getByRole('button', { name: /^모두 풀기/ })).toHaveCount(0);
  await page.waitForTimeout(400);
  await undoBtn(page).focus();
  await page.keyboard.press('Enter');
  await expect(cards).toHaveCount(n0 - 2);
  await expect(cards.first().locator('.plan-item')).toHaveCount(3);
  await expect(planSec.locator('.wk-seam[data-seam-b="0"] .wk-seam-btn:focus')).toHaveCount(1);
});

test('마우스로 묶은 뒤 [되돌리기]를 키보드로 누르면 되돌리고 초점이 연결줄 버튼으로', async ({ page }) => {
  const planSec = await makePlan(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  await link(planSec, 0).locator('.wk-link-mid').click();
  await expect(cards).toHaveCount(n0 - 1);
  await expect(undoBtn(page)).not.toBeFocused();
  await page.waitForTimeout(400); // 키보드 되돌리기를 막는 350ms가 지난 뒤
  await undoBtn(page).focus();
  await page.keyboard.press('Enter');
  await expect(cards).toHaveCount(n0);
  await expect(toastOf(page)).toHaveCount(0);
  await expect(link(planSec, 0).locator('.wk-link-btn').first()).toBeFocused();
});

/** 사용자 화면과 같이 생성기가 직접 만든 묶음으로 시작: 등 60분 + 「컴파운드 세트」·「묶음 우선」 (컴파운드 세트 2개 + 낱개 1개) */
async function makeGeneratedGroups(page: Page) {
  await page.getByRole('link', { name: '플랜' }).click();
  await page.getByRole('button', { name: '등 선택 안 함' }).click();
  await page.getByRole('dialog', { name: '등 우선순위' }).getByRole('button', { name: '완료' }).click();
  await page.getByRole('button', { name: '60분' }).click();
  await page.locator('details.plan-adv summary').click();
  await page.getByRole('button', { name: '묶음 우선' }).click();
  await page.getByRole('button', { name: '컴파운드 세트', exact: true }).click();
  await page.getByRole('button', { name: '플랜 만들기', exact: true }).click();
  const planSec = page.getByRole('region', { name: '생성된 플랜' });
  await expect(planSec).toBeVisible();
  await expect(planSec.locator('.plan-card').first()).toBeVisible();
  return planSec;
}
const badges = (planSec: Locator) => planSec.locator('.plan-card .badge.kind').allTextContents();

test('생성기가 만든 묶음: 이음매에서 풀고 되돌리면 배지(· 기구 두 개)까지 같은 묶음으로 돌아옴', async ({ page }) => {
  const planSec = await makeGeneratedGroups(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  const badges0 = await badges(planSec);
  const names0 = await order(planSec);
  expect(badges0[0], '생성기가 기구 두 개 컴파운드 세트를 만들어야 시험이 의미 있음').toBe('컴파운드 세트 · 기구 두 개');
  expect(await cards.first().locator('.plan-item').count()).toBe(2);

  await seam(planSec, 0, 0).locator('.wk-seam-mid').click();
  await expect(cards).toHaveCount(n0 + 1);
  await expect(toastOf(page)).toContainText('여기서 풀었어요');
  expect((await badges(planSec)).length).toBe(badges0.length - 1);
  await undoBtn(page).click();
  await expect(cards).toHaveCount(n0);
  expect(await badges(planSec)).toEqual(badges0);
  expect(await order(planSec)).toEqual(names0);
  await expect(cards.first().locator('.plan-item')).toHaveCount(2);

  // 2단계에서 보이는 라운드 후 휴식·시간도 되돌린 뒤 같음
  await planSec.getByRole('tab', { name: /구체적인 플랜/ }).click();
  expect(await badges(planSec)).toEqual(badges0);
});

test('생성기가 만든 묶음 둘 사이: 1단계는 「묶음 합치기」, 4개 묶음이 되고 되돌리면 둘로 돌아옴', async ({ page }) => {
  const planSec = await makeGeneratedGroups(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  const badges0 = await badges(planSec);
  const names0 = await order(planSec);
  expect(await cards.nth(0).locator('.plan-item').count()).toBe(2);
  expect(await cards.nth(1).locator('.plan-item').count()).toBe(2);
  await expect(link(planSec, 0)).toHaveText('묶음 합치기');
  // 1단계는 첫 연결줄에만 글
  await expect(planSec.locator('.wk-link-mid span')).toHaveCount(1);
  await expect(link(planSec, 0).locator('.wk-link-btn').first()).toHaveAttribute('aria-label', /묶음 합치기$/);

  await link(planSec, 0).locator('.wk-link-mid').click();
  await expect(cards).toHaveCount(n0 - 1);
  await expect(cards.first().locator('.plan-item')).toHaveCount(4);
  await expect(cards.first().locator('.badge.kind')).toHaveText('컴파운드 세트');
  await expect(toastOf(page)).toContainText('컴파운드 세트로 묶었어요');
  // 4개가 가득 찬 묶음 뒤에는 더 묶는 연결줄이 없음
  await expect(link(planSec, 0)).toHaveCount(0);

  await undoBtn(page).click();
  await expect(cards).toHaveCount(n0);
  expect(await badges(planSec)).toEqual(badges0);
  expect(await order(planSec)).toEqual(names0);

  // 2단계: 묶음 뒤 낱개는 「묶음에 넣기」, 묶음끼리는 「묶음 합치기」 — 모든 연결줄에 글
  await planSec.getByRole('tab', { name: /구체적인 플랜/ }).click();
  await expect(link(planSec, 0)).toHaveText('묶음 합치기');
  await expect(link(planSec, 1)).toHaveText('묶음에 넣기');
  await expect(planSec.locator('.wk-link-mid span')).toHaveCount(await planSec.locator('.wk-link').count());
});
