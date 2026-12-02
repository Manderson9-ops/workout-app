/**
 * 0.9.19 인수 시험: 배포된 미리 보기 판에서 0.9.19 의 화면 변화를 확인 (e2e/app.spec.ts·swap.spec.ts 의 시험을 그대로 옮김).
 * 저장소 이름은 배포 주소에서 정함 (helpers.ts dbName).
 */
import { test, expect } from '@playwright/test';
import type { Page, Locator } from '@playwright/test';
import { idbPut, shot, startFresh } from './helpers';

const nativeDialogs: string[] = [];
test.beforeEach(async ({ page }) => {
  nativeDialogs.length = 0;
  page.on('dialog', (d) => { nativeDialogs.push(`${d.type()}: ${d.message()}`); void d.dismiss().catch(() => undefined); });
  await startFresh(page);
});
test.afterEach(() => { expect(nativeDialogs, '브라우저 기본 확인·알림 창 (D-039)').toEqual([]); });

type HW = Window & { __wkTest?: boolean; __dn?: () => number };

async function pickPart(p: Page, part: string, pr?: '높음' | '보통' | '낮음') {
  await p.getByRole('button', { name: `${part} 선택 안 함` }).click();
  const dlg = p.getByRole('dialog', { name: `${part} 우선순위` });
  if (pr) await dlg.getByRole('radio', { name: new RegExp('^' + pr + ':') }).click();
  await dlg.getByRole('button', { name: '완료' }).click();
}
async function makeRoutine(page: Page, parts: string[], minutes: string) {
  await page.getByRole('link', { name: '플랜' }).click();
  for (const [k, p] of parts.entries()) await pickPart(page, p, k === 1 ? '보통' : undefined);
  await page.getByRole('button', { name: minutes }).click();
  await page.getByRole('button', { name: '플랜 만들기', exact: true }).click();
  await page.getByRole('button', { name: '루틴으로 저장', exact: true }).click();
  await page.getByRole('button', { name: '저장만' }).click();
}

const MIN = 60_000;
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const one = (exerciseId: string, sets: number) => ({ kind: 'single', items: [{ exerciseId, sets, reps: 10 }], restSec: 90, roundRestSec: 120, transitionSec: 10 });
const pair = (a: string, b: string, sets: number) => ({ kind: 'superset', items: [{ exerciseId: a, sets, reps: 10 }, { exerciseId: b, sets, reps: 10 }], restSec: 75, roundRestSec: 120, transitionSec: 10 });
const routine = (id: string, name: string, blocks: Record<string, unknown>[]) => ({ id, name, createdAt: iso(Date.now() - DAY), updatedAt: iso(Date.now() - DAY), blocks, warmupSec: 0 });

type RW = HW & { __hapticCalls?: { pulses: number }[] };
const END_CLASS = /(^| )end( |$)/;
const OVER_CLASS = /(^| )over( |$)/;

/** 이두 루틴으로 운동을 시작해 첫 세트를 끝내 휴식을 시작함. 휴식 길이(초)·시계 앞당기기(처음 시각 기준 누적 아님, 절대 ms)·알약을 돌려줌 */
async function startRest(page: Page) {
  await page.addInitScript(() => { (window as HW).__wkTest = true; });
  await page.reload();
  await makeRoutine(page, ['이두'], '30분');
  await page.getByRole('button', { name: /^다음 운동으로 시작/ }).click();
  await page.getByRole('button', { name: '현재 세트 완료' }).click();
  const total = Number((await page.getByLabel(/휴식 남은 시간/).getAttribute('aria-label'))!.match(/\d+/)![0]);
  const shift = (ms: number) => page.evaluate((m) => { const w = window as HW; w.__dn ??= Date.now.bind(Date); const o = w.__dn; Date.now = () => o() + m; }, ms);
  return { total, shift, pill: page.locator('.rest-pill') };
}
/** 알약의 +m:ss 를 초로 */
async function overSecOf(pill: Locator): Promise<number> {
  const m = (await pill.locator('.rp-num').textContent())!.match(/^\+(\d+):(\d\d)$/)!;
  return Number(m[1]) * 60 + Number(m[2]);
}
const bgOf = (l: Locator) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
/** CSS 변수(--ok·--warn)가 지금 화면에서 실제로 풀리는 색 */
const cssColor = (page: Page, v: string) => page.evaluate((name) => { const d = document.createElement('div'); d.style.background = `var(${name})`; document.body.appendChild(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; }, v);

test('I-01-1 휴식 끝: +m:ss 로 세어 보여 주고, 홈에 갔다 와도 그대로 이어서 셈', async ({ page }) => {
  const { total, shift, pill } = await startRest(page);
  await shift((total + 3) * 1000);
  await expect(pill).toHaveClass(END_CLASS, { timeout: 15000 });
  await expect(pill.locator('.rp-num')).toHaveText(/^\+0:0\d$/);
  await expect(pill.locator('.rp-label')).toHaveText('휴식 끝!');
  // 홈에 갔다 와도 (다시 그려도) 그대로: 넘긴 초가 줄지 않고(≥), 오래 뛰지도 않음(≤ +5초)
  const before = await overSecOf(pill);
  await page.evaluate(() => { location.hash = '#/'; });
  await expect(page.getByRole('heading', { name: '오늘' })).toBeVisible();
  await page.evaluate(() => { location.hash = '#/workout'; });
  await expect(pill).toBeVisible();
  await expect(pill.locator('.rp-num')).toHaveText(/^\+/);
  await expect(pill.locator('.rp-label')).toContainText('휴식 끝');
  const after = await overSecOf(pill);
  expect(after).toBeGreaterThanOrEqual(before);
  expect(after).toBeLessThanOrEqual(before + 5);
  // 갔다 온 뒤에도 계속 셈: 20초 뒤로 앞당기면 그만큼 늘어남
  await shift((total + 23) * 1000);
  await expect.poll(() => overSecOf(pill)).toBeGreaterThanOrEqual(22);
  await shot(page, 'i01-1-counting');
});

test('I-01-2 휴식 끝 뒤 −15 없음: 쉬는 중에는 −15·+15 둘 다, 끝나면 +15 만, 끝 알림(진동 3번)은 한 번만', async ({ page }) => {
  const { total, shift, pill } = await startRest(page);
  // 쉬는 중에는 −15 가 있음 (끝난 뒤 사라짐을 가리는 기준)
  await expect(page.getByRole('button', { name: '15초 줄이기' })).toBeVisible();
  await expect(page.getByRole('button', { name: '15초 늘리기' })).toBeVisible();
  await shift((total + 3) * 1000);
  await expect(pill).toHaveClass(END_CLASS, { timeout: 15000 });
  await expect(page.getByRole('button', { name: '15초 줄이기' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '15초 늘리기' })).toBeVisible();
  // 끝 알림 = 끝에 3번 진동 기록 (window.__hapticCalls, src/ui/haptics.ts): 정확히 한 번, 기다려도 그대로
  const ends = () => page.evaluate(() => ((window as RW).__hapticCalls ?? []).filter((c) => c.pulses === 3).length);
  await expect.poll(ends).toBe(1);
  await page.waitForTimeout(1000);
  expect(await ends()).toBe(1);
  await shot(page, 'i01-2-no-minus15');
});

test('I-01-3 1분·2분 넘김: "1분 넘김" 글자, 2분부터 over 와 노랑(--warn), 그 전에는 초록(--ok)', async ({ page }) => {
  const { total, shift, pill } = await startRest(page);
  const ok = await cssColor(page, '--ok');
  const warn = await cssColor(page, '--warn');
  expect(ok).not.toBe(warn);
  await shift((total + 3) * 1000);
  await expect(pill).toHaveClass(END_CLASS, { timeout: 15000 });
  await expect(pill).not.toHaveClass(OVER_CLASS);
  expect(await bgOf(pill)).toBe(ok);
  await shift((total + 70) * 1000);
  await expect(pill.locator('.rp-label')).toHaveText('휴식 끝 · 1분 넘김');
  await expect(pill).not.toHaveClass(OVER_CLASS);
  expect(await bgOf(pill)).toBe(ok);
  await shift((total + 130) * 1000);
  await expect(pill.locator('.rp-label')).toHaveText('휴식 끝 · 2분 넘김');
  await expect(pill).toHaveClass(OVER_CLASS);
  expect(await bgOf(pill)).toBe(warn);
  expect(await bgOf(pill)).not.toBe(ok);
  await shot(page, 'i01-3-over');
});

test('I-01-4 1시간 넘으면 "1시간 넘게" 로 멈춤: 더 시간이 지나도 글자가 그대로', async ({ page }) => {
  const { total, shift, pill } = await startRest(page);
  await shift((total + 3700) * 1000);
  await expect(pill).toHaveClass(END_CLASS, { timeout: 15000 });
  await expect(pill.locator('.rp-label')).toHaveText('휴식 끝 · 1시간 넘게');
  await expect(pill.locator('.rp-num')).toHaveText('1시간+');
  await expect(pill).toHaveClass(OVER_CLASS);
  await shift((total + 7300) * 1000);
  await page.waitForTimeout(1500); // 화면이 한 번 이상 다시 그려질 시간
  await expect(pill.locator('.rp-label')).toHaveText('휴식 끝 · 1시간 넘게');
  await expect(pill.locator('.rp-num')).toHaveText('1시간+');
  await shot(page, 'i01-4-cap');
});

test('I-01-5 (회귀) 넘김 상태에서 현재 세트 완료: 다음 휴식이 시작되고, 남은 세트를 모두 끝내면 알약이 사라지고 끝내기 버튼', async ({ page }) => {
  const { total, shift, pill } = await startRest(page);
  await shift((total + 130) * 1000);
  await expect(pill).toHaveClass(OVER_CLASS, { timeout: 15000 });
  // over 상태에서 보통 클릭 1회: 다음 휴식이 시작돼야 함 (알약이 안정 대기에 걸려 못 누르는 문제가 없는지, e2e/app.spec.ts D-056 시험 (d))
  await page.getByRole('button', { name: '현재 세트 완료' }).click();
  await expect(page.getByLabel(/휴식 남은 시간 \d+초/)).toBeVisible();
  for (let i = 0; i < 30 && !(await page.getByRole('button', { name: '모든 세트 완료 · 운동 끝내기' }).isVisible()); i++) {
    // 연달아 누르면 알약이 다시 그려지는 사이 Playwright '안정' 대기에 걸려 click 이벤트를 직접 보냄
    await page.getByRole('button', { name: '현재 세트 완료' }).evaluate((el) => (el as HTMLButtonElement).click());
    await page.waitForTimeout(150);
  }
  await expect(page.getByRole('button', { name: '모든 세트 완료 · 운동 끝내기' })).toBeVisible();
  await expect(pill).toHaveCount(0);
  await shot(page, 'i01-5-all-done');
});

test('I-16 바꾼 것 지우고 다시 추천: 교체·삭제한 뒤 누르면 같은 입력으로 처음 추천과 같은 운동 목록', async ({ page }) => {
  await page.getByRole('link', { name: '플랜' }).click();
  await pickPart(page, '이두');
  await page.getByRole('button', { name: '60분' }).click();
  await page.getByRole('button', { name: '플랜 만들기', exact: true }).click();
  const planSec = page.getByRole('region', { name: '생성된 플랜' });
  const names = () => planSec.locator('.plan-item strong').allTextContents();
  const original = await names();
  expect(original.length).toBeGreaterThan(2);
  // 첫 운동은 코어(플랭크)로 교체, 마지막 운동은 삭제
  await planSec.getByRole('button', { name: '교체' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('운동 검색').fill('플랭크');
  await dlg.getByRole('button', { name: /^플랭크 · / }).click();
  await planSec.getByRole('button', { name: `${original[original.length - 1]} 삭제` }).click();
  const edited = await names();
  expect(edited).not.toEqual(original);
  await shot(page, 'i16-before-reset');
  await planSec.getByRole('button', { name: '바꾼 것 지우고 다시 추천' }).click();
  await expect.poll(names).toEqual(original);
});

test('I-08 운동 중 묶음: 세트 번호 앞 색 점 A·B 가 서로 다른 색이고, 글자 A·B 도 그대로', async ({ page }) => {
  await idbPut(page, 'routines', [routine('r8', '점 테스트', [pair('incline_db_press', 'chin_up', 3)])]);
  await page.reload();
  await page.getByRole('button', { name: '점 테스트 시작', exact: true }).first().click();
  const g0 = page.locator('.set-idx .grp-dot.g0').first();
  const g1 = page.locator('.set-idx .grp-dot.g1').first();
  await expect(g0).toBeVisible();
  await expect(g1).toBeVisible();
  const bg = (l: ReturnType<Page['locator']>) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
  const [c0, c1] = [await bg(g0), await bg(g1)];
  expect(c0).not.toBe('rgba(0, 0, 0, 0)');
  expect(c0).not.toBe(c1);
  // 글자(A1·B1)가 점 옆에 그대로 있음 (색만으로 구분하지 않음)
  await expect(page.locator('.set-idx .idx-n').filter({ hasText: /^A1$/ }).first()).toBeVisible();
  await expect(page.locator('.set-idx .idx-n').filter({ hasText: /^B1$/ }).first()).toBeVisible();
  await shot(page, 'i08-group-dots');
});

test('I-12 루틴 편집: 이름이 길어 줄이 바뀌어도 화살표(.rt-chev)가 제목 맨 위 오른쪽에 있음', async ({ page }) => {
  await idbPut(page, 'routines', [routine('r12', '긴 이름', [one('kelso_shrug', 3)])]);
  await page.goto('./#/routines');
  await page.reload();
  await page.getByRole('group', { name: '루틴 긴 이름' }).getByRole('button', { name: '긴 이름 메뉴' }).click();
  await page.getByRole('button', { name: '긴 이름 편집' }).click();
  const title = page.locator('.rt-title').first();
  await expect(title).toBeVisible();
  const m = await page.evaluate(() => {
    const t = document.querySelector('.rt-title')!.getBoundingClientRect();
    const s = document.querySelector('.rt-title > strong')!.getBoundingClientRect();
    const c = document.querySelector('.rt-chev')!.getBoundingClientRect();
    return { titleTop: t.top, chevTop: c.top, strongH: s.height, chevRight: c.right, titleRight: t.right };
  });
  await shot(page, 'i12-chevron');
  expect(m.strongH, '이름이 두 줄 이상으로 줄바꿈되는 폭인지').toBeGreaterThan(30);
  expect(Math.abs(m.chevTop - m.titleTop)).toBeLessThanOrEqual(6);
  expect(m.titleRight - m.chevRight, '오른쪽 끝에 붙음').toBeLessThanOrEqual(6);
});

test('I-12 루틴 편집: 묶음 블록 배지가 넘치지 않고 화살표와 겹치지 않음', async ({ page }) => {
  await idbPut(page, 'routines', [routine('r12b', '긴 묶음', [pair('kelso_shrug', 'long_rope_pushdown', 3)])]);
  await page.goto('./#/routines');
  await page.reload();
  await page.getByRole('group', { name: '루틴 긴 묶음' }).getByRole('button', { name: '긴 묶음 메뉴' }).click();
  await page.getByRole('button', { name: '긴 묶음 편집' }).click();
  const title = page.locator('.rt-title').first();
  await expect(title.locator('.badge')).toBeVisible();
  const m = await title.evaluate((t) => {
    const b = t.querySelector('.badge')!;
    const c = t.querySelector('.rt-chev')!.getBoundingClientRect();
    const r = t.getBoundingClientRect();
    return { overflow: b.scrollWidth - b.clientWidth, badgeRight: b.getBoundingClientRect().right, chevLeft: c.left, chevTop: c.top, titleTop: r.top };
  });
  await shot(page, 'i12-badge');
  expect(m.overflow, '배지 글자가 넘치지 않음').toBeLessThanOrEqual(1);
  expect(m.badgeRight, '배지와 화살표가 겹치지 않음').toBeLessThanOrEqual(m.chevLeft);
  expect(Math.abs(m.chevTop - m.titleTop), '화살표가 제목 맨 위').toBeLessThanOrEqual(6);
});

/** 무게 없는 세트 기록: 랫풀다운(기구) 10회, 풀업(맨몸) 8회 */
const seedNoWeight = (page: Page) => {
  const start = Date.now() - 3 * DAY;
  const noW = (exerciseId: string, reps: number) => ({ exerciseId, target: { sets: 1, reps }, sets: [{ warmup: false, done: true, reps, doneAt: iso(start + 5 * MIN) }] });
  return idbPut(page, 'workouts', [{ id: 'i10w', name: '무게 없는 기록', startedAt: iso(start), endedAt: iso(start + 40 * MIN), timer: null,
    blocks: [{ kind: 'single', restSec: 90, roundRestSec: 120, transitionSec: 10, items: [noW('lat_pulldown', 10), noW('pull_up', 8)] }] }]);
};

test('I-10-a 기록 상세: 무게 없는 기구는 "무게 미기록 × 10회", 맨몸 운동은 "맨몸 × 8회"', async ({ page }) => {
  await seedNoWeight(page);
  await page.reload();
  await page.getByRole('group', { name: /^최근 운동 / }).first().locator('button.wcard').click(); // 홈의 최근 운동 카드로 상세
  await expect(page).toHaveURL(/#\/stats\/w\/i10w$/);
  await expect(page.getByText('무게 미기록 × 10회')).toBeVisible();
  await expect(page.getByText('맨몸 × 8회')).toBeVisible();
  await shot(page, 'i10-a-record');
});

test('I-10-b 운동 중 지난번 칸: 무게 없는 기구는 "—×10" (읽기 "무게 없음 10회")', async ({ page }) => {
  await seedNoWeight(page);
  await idbPut(page, 'routines', [routine('r10', '당기기 테스트', [one('lat_pulldown', 2)])]);
  await page.goto('./#/routines');
  await page.reload();
  await page.getByRole('button', { name: '당기기 테스트 시작', exact: true }).first().click();
  const prev = page.locator('.set-prev').first();
  await expect(prev).toHaveText('—×10');
  await expect(prev).toHaveAttribute('aria-label', /무게 없음 10회/);
  await shot(page, 'i10-b-set-prev');
});

test('I-10-c 교체 창(랫풀다운 교체): 풀업은 맨몸 운동이라 "지난번 맨몸×8" (읽기 "맨몸 8회")', async ({ page }) => {
  await seedNoWeight(page);
  await idbPut(page, 'routines', [routine('r10c', '당기기 테스트', [one('lat_pulldown', 2)])]);
  await page.goto('./#/routines');
  await page.reload();
  await page.getByRole('button', { name: '당기기 테스트 시작', exact: true }).first().click();
  await page.getByRole('button', { name: '랫풀다운 바로 교체', exact: true }).click();
  const sim = page.getByRole('dialog', { name: '운동 교체' }).getByRole('group', { name: '비슷한 운동' });
  const row = sim.getByRole('button', { name: /^풀업 · / });
  await expect(row).toContainText('지난번 맨몸×8');
  await expect(row).toHaveAttribute('aria-label', /지난번 맨몸 8회/);
  await shot(page, 'i10-c-swap-bodyweight');
});

test('I-10 교체 창: 무게 없는 기구(랫풀다운)는 "지난번 —×10" (읽기 "무게 없음 10회")', async ({ page }) => {
  await seedNoWeight(page);
  await idbPut(page, 'routines', [routine('r10s', '풀업 테스트', [one('pull_up', 2)])]);
  await page.goto('./#/routines');
  await page.reload();
  await page.getByRole('button', { name: '풀업 테스트 시작', exact: true }).first().click();
  await page.getByRole('button', { name: '풀업 바로 교체', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: '운동 교체' });
  await dlg.getByLabel('운동 검색').fill('랫풀다운'); // 풀업의 비슷한 운동 5개에는 랫풀다운이 없어 검색으로 찾음
  const row = dlg.getByRole('button', { name: /^랫풀다운 · / });
  await expect(row.locator('.last-line')).toContainText('지난번 —×10');
  await expect(row).toHaveAttribute('aria-label', /지난번 무게 없음 10회/);
  await shot(page, 'i10-swap-machine');
});

test('I-10 루틴 미리보기: 지난번이 맨몸 운동은 "지난 맨몸×8", 무게 없는 기구는 "지난 —×10"', async ({ page }) => {
  await seedNoWeight(page);
  await idbPut(page, 'routines', [routine('r10p', '미리보기 테스트', [one('lat_pulldown', 2), one('pull_up', 2)])]);
  await page.goto('./#/routines');
  await page.reload();
  await page.getByRole('group', { name: '루틴 미리보기 테스트' }).getByRole('button', { name: '미리보기 테스트 내용 보기' }).click();
  const pv = page.getByRole('dialog', { name: '미리보기 테스트 내용' });
  const rowOf = (name: string) => pv.locator('.pv-row').filter({ has: page.locator('.pv-name', { hasText: new RegExp(`^${name}$`) }) });
  await expect(rowOf('랫풀다운').locator('.pill')).toHaveText('2×10 · 지난 —×10');
  await expect(rowOf('풀업').locator('.pill')).toHaveText('2×10 · 지난 맨몸×8');
  await shot(page, 'i10-preview');
});

test('I-10 종목 상세: 무게 없는 기구(랫풀다운)는 "무게 미기록 × 10", 맨몸 운동(풀업)은 "맨몸 × 8"', async ({ page }) => {
  await seedNoWeight(page);
  await page.goto('./#/exercises/lat_pulldown');
  await page.reload();
  await expect(page.getByRole('heading', { name: '랫풀다운', exact: true })).toBeVisible();
  await expect(page.getByText('지난번: 무게 미기록 × 10', { exact: true })).toBeVisible();
  await page.evaluate(() => { location.hash = '#/exercises/pull_up'; });
  await expect(page.getByRole('heading', { name: '풀업', exact: true })).toBeVisible();
  await expect(page.getByText('지난번: 맨몸 × 8', { exact: true })).toBeVisible();
  await shot(page, 'i10-exercise-detail');
});

/** 시간 세트: 플랭크(맨몸) 47초 · 파머스 워크(덤벨) 20kg 33초 — data/exercises.base.json 의 equipment 로 확인한 운동 */
const seedTimed = (page: Page) => {
  const start = Date.now() - 2 * DAY;
  const set = (x: Record<string, unknown>) => ({ warmup: false, done: true, doneAt: iso(start + 5 * MIN), ...x });
  return idbPut(page, 'workouts', [{ id: 'tm1', name: '시간 세트 기록', startedAt: iso(start), endedAt: iso(start + 30 * MIN), timer: null,
    blocks: [
      { kind: 'single', restSec: 60, roundRestSec: 90, transitionSec: 10, items: [{ exerciseId: 'plank', target: { sets: 1, reps: 0, seconds: 47 }, sets: [set({ seconds: 47 })] }] },
      { kind: 'single', restSec: 60, roundRestSec: 90, transitionSec: 10, items: [{ exerciseId: 'farmers_walk', target: { sets: 1, reps: 0, seconds: 33 }, sets: [set({ weight: 20, seconds: 33 })] }] },
    ] }]);
};

test('시간 세트(기록 상세): 맨몸 플랭크는 "47초", 기구 파머스 워크는 "20kg · 33초"', async ({ page }) => {
  await seedTimed(page);
  await page.reload();
  await page.getByRole('group', { name: /^최근 운동 / }).first().locator('button.wcard').click();
  await expect(page).toHaveURL(/#\/stats\/w\/tm1$/);
  await expect(page.locator('.pill').filter({ hasText: /^1\. 47초$/ })).toBeVisible();
  await expect(page.locator('.pill').filter({ hasText: /^1\. 20kg · 33초$/ })).toBeVisible();
  await shot(page, 'timed-record');
});

test('시간 세트(종목 상세): 플랭크 지난번은 "47초", 파머스 워크 지난번은 "20kg · 33초"', async ({ page }) => {
  await seedTimed(page);
  await page.goto('./#/exercises/plank');
  await page.reload();
  await expect(page.getByRole('heading', { name: '플랭크', exact: true })).toBeVisible();
  await expect(page.getByText('지난번: 47초', { exact: true })).toBeVisible();
  await page.evaluate(() => { location.hash = '#/exercises/farmers_walk'; });
  await expect(page.getByRole('heading', { name: '파머스 워크', exact: true })).toBeVisible();
  await expect(page.getByText('지난번: 20kg · 33초', { exact: true })).toBeVisible();
  await shot(page, 'timed-exercise');
});
