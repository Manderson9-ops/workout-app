import { defineConfig, devices } from '@playwright/test';

/**
 * 배포된 미리 보기 판(또는 PREVIEW_URL)에 대한 인수 시험. 서버를 띄우지 않고 이미 배포된 주소를 연다.
 * 실행: npm run accept:preview  (-- --project=iphone-chromium 처럼 하나만 가능)
 */
const raw = process.env.PREVIEW_URL || 'https://manderson9-ops.github.io/workout-app-next/';
const BASE = raw.endsWith('/') ? raw : `${raw}/`;

export default defineConfig({
  testDir: 'e2e-preview',
  globalSetup: './e2e-preview/global-setup.ts',
  timeout: 60_000,
  retries: 0,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: BASE, trace: 'off' },
  projects: [
    { name: 'iphone-webkit', use: { ...devices['iPhone 13'] } },
    { name: 'iphone-chromium', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
  ],
});
