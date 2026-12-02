/**
 * 배포된 판이 저장소의 최신 버전(CHANGELOG.json versions[0])인지: 설정의 앱 정보 줄 버전 + 판 칩(본판/β 미리 보기) + 업데이트 내역의 모든 바뀐 점 줄.
 * 어느 버전에서나 쓸 수 있게 버전·문구를 CHANGELOG.json 에서 읽는다.
 */
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startFresh, shot, expectedEdition } from './helpers';

const latest = (JSON.parse(readFileSync(fileURLToPath(new URL('../CHANGELOG.json', import.meta.url)), 'utf-8')) as { versions: { version: string; changes: string[] }[] }).versions[0]!;
const shown = latest.version.split('-')[0]!;
/** 화면은 줄을 "제목(…) + 설명"으로 나눠 그리므로(changeHeadline) 공백·'…'·':' 를 뺀 글자만 견줌 */
const squash = (s: string) => s.replace(/[\s…:]/g, '');

test.beforeEach(async ({ page }) => { await startFresh(page); });

test(`버전 ${shown}: 설정 앱 정보 줄에 버전, 판 칩(본판/β 미리 보기), 업데이트 내역에 바뀐 점 ${latest.changes.length}줄 모두`, async ({ page }) => {
  await page.evaluate(() => { location.hash = '#/settings'; });
  const row = page.getByRole('link', { name: /^앱 정보·업데이트 내역/ });
  await expect(row).toBeVisible();
  await expect(row.locator('.rl-sub')).toContainText(shown);
  await row.click();
  await expect(page).toHaveURL(/#\/settings\/about$/);
  await expect(page.getByTestId('about-version')).toHaveText(shown);
  await expect(page.getByTestId('about-edition')).toHaveText(expectedEdition());
  const item = page.locator('.cl-item').filter({ has: page.locator('.cl-ver', { hasText: new RegExp(`^${shown.replace(/\./g, '\\.')}$`) }) }).first();
  await expect(item).toBeVisible();
  const lines = await item.locator('li').allTextContents();
  const got = lines.map(squash);
  for (const c of latest.changes) expect(got, `바뀐 점 줄이 화면에 있음: ${c}`).toContain(squash(c));
  expect(lines.length, '바뀐 점 줄 수').toBe(latest.changes.length);
  await shot(page, 'version');
});
