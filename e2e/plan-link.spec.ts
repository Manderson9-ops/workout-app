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
  await expect(link(planSec, 0)).toContainText('로 묶기');
  await expect(planSec.locator('.plan-card.linked')).toHaveCount(0);

  // 오른쪽 쇠사슬(화면 읽기용이 아닌 보조 버튼)도 묶임
  await link(planSec, 0).locator('.wk-link-btn').nth(1).click();
  await expect(cards).toHaveCount(n0 - 1);
  const first = cards.first();
  await expect(first).toHaveClass(/linked/);
  await expect(first.locator('.badge.kind')).toHaveText('컴파운드 세트');
  await expect(first.locator('.badge.kind svg')).toHaveCount(1);
  expect(await first.evaluate((el) => getComputedStyle(el).boxShadow), '묶인 카드 왼쪽 띠').toContain('inset');
  expect(await cards.nth(1).evaluate((el) => getComputedStyle(el).boxShadow), '안 묶인 카드에는 4px 띠 없음').not.toMatch(/4px 0px 0px 0px/);
  await expect(planSec.locator('p.sr-only[aria-live="polite"]')).toContainText('컴파운드 세트로 묶었어요');
  await touchTargets(page);

  // 이음매 가운데를 누르면 그 자리에서 풀림
  await expect(seam(planSec, 0, 0)).toBeVisible();
  await seam(planSec, 0, 0).locator('.wk-seam-mid').click();
  await expect(cards).toHaveCount(n0);
  await expect(planSec.locator('.plan-card.linked')).toHaveCount(0);
  expect(await order(planSec)).toEqual(names0);
});

test('1단계 키보드: 왼쪽 쇠사슬에서 Enter → 새 이음매로 초점, 거기서 Enter → 연결줄로 초점', async ({ page }) => {
  const planSec = await makePlan(page);
  const cards = planSec.locator('.plan-card');
  const n0 = await cards.count();
  const linkBtn = link(planSec, 0).locator('.wk-link-btn').first();
  const seamBtn = seam(planSec, 0, 0).locator('.wk-seam-btn').first();
  await linkBtn.focus();
  await expect(linkBtn).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(cards).toHaveCount(n0 - 1);
  await expect(seamBtn).toBeFocused();
  await expect(seamBtn).toHaveAttribute('aria-label', /사이에서 묶음 풀기$/);
  await page.keyboard.press('Enter');
  await expect(cards).toHaveCount(n0);
  await expect(linkBtn).toBeFocused();
  await expect(planSec.locator('p.sr-only[aria-live="polite"]')).toContainText('사이에서 풀었어요');
});

test('2단계: 가운데 글로 묶기, 「다음과 … 묶기」 글자 버튼은 없고 「묶음 풀기」는 그대로, 1단계에서 묶은 것도 묶음', async ({ page }) => {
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

  // 2단계: 묶음 뒤 연결줄 가운데로 한 번 더 묶기. 글자 버튼 「다음과 … 묶기」는 없음
  await expect(planSec.getByRole('button', { name: /^다음과 / })).toHaveCount(0);
  await expect(link(planSec, 0)).toContainText(/(컴파운드 세트|슈퍼세트)로 묶기/);
  await link(planSec, 0).locator('.wk-link-mid').click();
  await expect(cards).toHaveCount(n0 - 2);
  await expect(cards.first().locator('.badge.kind')).toBeVisible();
  await expect(cards.first().locator('.plan-item')).toHaveCount(3);

  // 묶음 풀기(통째로): 운동마다 단일 블록으로
  await cards.first().getByRole('button', { name: /^묶음 풀기: / }).click();
  await expect(cards).toHaveCount(n0);
  await expect(planSec.locator('.plan-card.linked')).toHaveCount(0);
  expect(await order(planSec)).toEqual(names0);

  // 2단계에서도 이음매로 풀기
  await link(planSec, 0).locator('.wk-link-mid').click();
  await expect(cards).toHaveCount(n0 - 1);
  await seam(planSec, 0, 0).locator('.wk-seam-mid').click();
  await expect(cards).toHaveCount(n0);
  expect(await order(planSec)).toEqual(names0);
});
