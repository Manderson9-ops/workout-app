import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

/** 저장소(IndexedDB) 이름 = 배포 주소의 마지막 폴더 (src/ui/appName.ts appFromBase 와 같은 규칙) */
export function dbName(): string {
  const base = test.info().project.use.baseURL ?? 'https://manderson9-ops.github.io/workout-app/';
  return new URL(base).pathname.split('/').filter(Boolean).pop() || 'workout-app';
}

/** 앱 정보 화면의 판 칩 글자: 배포 폴더가 workout-app 이면 본판, 그 밖(workout-app-next)은 미리 보기 (src/ui/appName.ts IS_PREVIEW) */
export const expectedEdition = () => (dbName() === 'workout-app' ? '판: 본판' : '판: β 미리 보기');

export type Row = Record<string, unknown>;

/** 배포된 앱의 저장소에 직접 넣기 (e2e/swap.spec.ts 의 idbPut 과 같은 방식, DB 이름만 판에 맞춤) */
export const idbPut = (page: Page, store: string, rows: Row[]) => page.evaluate(async ([name, s, rs]) => {
  const db: IDBDatabase = await new Promise((res, rej) => { const r = indexedDB.open(name); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  await new Promise<void>((res, rej) => { const tx = db.transaction(s, 'readwrite'); for (const x of rs) tx.objectStore(s).put(x); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
  db.close();
}, [dbName(), store, rows] as const);

/** 첫 실행 안내("기록은 이 기기에만 저장돼요")를 닫고 홈에서 시작 (e2e 의 beforeEach 와 같음) */
export async function startFresh(page: Page): Promise<void> {
  await page.goto('./#/');
  await expect(page.getByText('기록은 이 기기에만 저장돼요')).toBeVisible();
  await page.getByRole('button', { name: '알겠어요' }).click();
}

/** 화면 전체 스크린샷 1장: <PREVIEW_SHOTS 또는 저장소 루트 preview-shots/ (Playwright 가 test-results/ 를 비워도 남음)>/<프로젝트>-<짧은 이름>.png */
export async function shot(page: Page, id: string): Promise<void> {
  const dir = process.env.PREVIEW_SHOTS || 'preview-shots';
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${test.info().project.name}-${id}.png`), fullPage: true });
}
