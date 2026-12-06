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
  // 움직이는 도중 값도 확인: 클릭 전에 프레임마다 값을 잼 (C20 초록 원 ::before 크기, C25 버튼 크기, C19 체크 선 dashoffset)
  await page.evaluate(() => {
    const w = window as unknown as { __rec: { fill: number[]; pop: number[]; dash: number[] } };
    w.__rec = { fill: [], pop: [], dash: [] };
    const t0 = performance.now();
    const tick = () => {
      const el = document.querySelector('.check.done.just-done');
      if (el) {
        w.__rec.fill.push(new DOMMatrix(getComputedStyle(el, '::before').transform).a);
        w.__rec.pop.push(new DOMMatrix(getComputedStyle(el).transform).a);
        w.__rec.dash.push(parseFloat(getComputedStyle(el.querySelector('path')!).strokeDashoffset));
      }
      if (performance.now() - t0 < 3000) requestAnimationFrame(tick);
    };
    tick();
  });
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
  const rec = await page.evaluate(() => (window as unknown as { __rec: { fill: number[]; pop: number[]; dash: number[] } }).__rec);
  expect(rec.fill.some((v) => v > 0.1 && v < 1.4)).toBe(true); // C20 도중: 0 도 1.5 도 아닌 크기
  expect(Math.max(...rec.fill)).toBeGreaterThan(1.4); // 끝: scale(1.5)
  expect(rec.pop.some((v) => v > 1.02 && v < 1.15)).toBe(true); // C25 도중: 1 과 1.15 사이
  expect(Math.max(...rec.pop)).toBeGreaterThan(1.05); // 최대 1.15 배 (프레임 간격 때문에 꼭대기를 못 잡을 수 있어 여유)
  expect(Math.max(...rec.pop)).toBeLessThan(1.16);
  expect(rec.dash.some((v) => v > 1 && v < 21)).toBe(true); // C19 도중: 선이 반쯤 그려짐 (22 → 0)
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
  const fin = page.locator('.wk-finish-bottom');
  // 누르는 순간의 버튼 자리를 페이지 안에서 잼 (아래 도크에 가리면 click 이 스크롤을 옮기므로 미리 잰 값은 틀릴 수 있음)
  await page.evaluate(() => document.addEventListener('click', (e) => { const b = (e.target as Element).closest('.wk-finish-bottom'); if (b) { const r = b.getBoundingClientRect(); (window as unknown as { finAt: unknown }).finAt = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; } }, true));
  await fin.click();
  // 조각은 끝내기를 시작한 버튼(목업 #finish = [운동 끝내기]) 가운데에서 출발. 확인 창이 뜨면 그 창의 버튼으로 마저 끝냄
  const from = (await page.evaluate(() => (window as unknown as { finAt: { x: number; y: number } }).finAt))!;
  expect(from).toBeTruthy();
  const dlg = page.getByRole('dialog');
  if (await dlg.count()) await dlg.getByRole('button', { name: /^(끝내기|지금)/ }).first().click();
  const burst = page.locator('[data-motion="C21"]');
  await expect(burst).toHaveCount(1);
  expect(await burst.locator('i').count()).toBe(28); // 목업 613줄: 28조각
  expect(await burst.getAttribute('aria-hidden')).toBe('true');
  // 출발 자리와 조각마다 난수 범위 (목업 613줄: dx ±160px, dy -(0~200+70)px, 회전 ±360deg)
  const ps = await burst.locator('i').evaluateAll((els) => els.map((e) => { const s = (e as HTMLElement).style; return { left: parseFloat(s.left), top: parseFloat(s.top), dx: parseFloat(s.getPropertyValue('--dx')), dy: parseFloat(s.getPropertyValue('--dy')), rot: parseFloat(s.getPropertyValue('--rot')) }; }));
  for (const p of ps) {
    expect(Math.abs(p.left - from.x)).toBeLessThan(1.5);
    expect(Math.abs(p.top - from.y)).toBeLessThan(1.5);
    expect(Math.abs(p.dx)).toBeLessThanOrEqual(160);
    expect(p.dy).toBeLessThanOrEqual(-70);
    expect(p.dy).toBeGreaterThanOrEqual(-270);
    expect(Math.abs(p.rot)).toBeLessThanOrEqual(360);
  }
  expect(new Set(ps.map((p) => p.dx)).size).toBeGreaterThan(10); // 조각마다 다름
  const r = await burst.evaluate((el) => ({ pe: getComputedStyle(el).pointerEvents, pos: getComputedStyle(el).position, an: getComputedStyle(el.querySelector('i')!).animationName }));
  expect(r.pe).toBe('none');
  expect(r.pos).toBe('fixed');
  expect(r.an).not.toBe('none');
  // 움직이는 도중: 한 조각이 먼저 위로 솟았다가(처음보다 위) 끝 쪽에서는 처음 자리보다 아래로 떨어짐
  const ys = await burst.locator('i').first().evaluate((el) => new Promise<number[]>((res) => {
    const out: number[] = [];
    const t0 = performance.now();
    const tick = () => { if (!el.isConnected) { res(out); return; } out.push(el.getBoundingClientRect().y); if (performance.now() - t0 < 1400) requestAnimationFrame(tick); else res(out); };
    tick();
  }));
  const top0 = ps[0]!.top;
  expect(Math.min(...ys)).toBeLessThan(top0 - 40);
  expect(ys[ys.length - 1]!).toBeGreaterThan(top0);
  await expect(burst).toHaveCount(0, { timeout: 3000 }); // 1.3초 뒤 지움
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

test('C21 모든 세트를 마치고 [모든 세트 완료 · 운동 끝내기]를 누르면 그 버튼에서 조각이 출발한다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await startWorkout(page);
  const doneBtn = page.getByRole('button', { name: '모든 세트 완료 · 운동 끝내기', exact: true });
  for (let i = 0; i < 12 && !(await doneBtn.isVisible()); i++) {
    const skip = page.getByRole('button', { name: '휴식 건너뛰기', exact: true });
    if (await skip.isVisible()) await skip.click();
    else await page.getByRole('button', { name: '현재 세트 완료', exact: true }).click();
    await page.waitForTimeout(150);
  }
  await expect(doneBtn).toBeVisible();
  await doneBtn.scrollIntoViewIfNeeded();
  const bb = (await doneBtn.boundingBox())!;
  await doneBtn.click();
  const burst = page.locator('[data-motion="C21"]');
  await expect(burst).toHaveCount(1);
  const ps = await burst.locator('i').evaluateAll((els) => els.map((e) => ({ left: parseFloat((e as HTMLElement).style.left), top: parseFloat((e as HTMLElement).style.top) })));
  expect(ps).toHaveLength(28);
  for (const p of ps) {
    expect(Math.abs(p.left - (bb.x + bb.width / 2))).toBeLessThan(1.5);
    expect(Math.abs(p.top - (bb.y + bb.height / 2))).toBeLessThan(1.5);
  }
});

test('C24 운동 화면 무게 칸에 잘못된 값을 넣으면 그 칸이 흔들린다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await startWorkout(page);
  const w = page.getByLabel('바벨 벤치프레스 1세트 무게', { exact: true });
  await w.click();
  await w.pressSequentially('-'); // 숫자가 아님
  // 빨간 테두리 표식(aria-invalid)과 보이는 이유 줄 (목업 571·573줄 .bad + .row-msg). 0 이하·500 초과 기준은 넣지 않음 (0 은 맨몸 운동, 500 상한은 데이터 규칙 — applied_exceptions.json)
  await expect(w).toHaveAttribute('aria-invalid', 'true');
  const why = page.getByRole('alert').filter({ hasText: '숫자만 넣을 수 있어요' });
  await expect(why).toBeVisible();
  await expect(w).toHaveAttribute('aria-describedby', (await why.getAttribute('id'))!);
  await expect(w).toHaveAttribute('data-motion', 'C24');
  await expect(w).toHaveClass(/shake/);
  expect(await w.evaluate((el) => [getComputedStyle(el).animationName, getComputedStyle(el).animationDuration])).toEqual(['wk-c24-shake', '0.3s']);
  // 도중 값: 흔들리는 동안 가로 이동이 0 이 아닌 때가 있음. 잘못된 글자를 넣는 같은 순간부터 재기 시작 (부하가 크면 앞 흔들림 0.3초가 재기 전에 끝날 수 있음)
  const tx = await w.evaluate((el) => new Promise<number[]>((res) => { const inp = el as HTMLInputElement; inp.value += 'q'; inp.dispatchEvent(new Event('input', { bubbles: true })); const out: number[] = []; const t0 = performance.now(); const tick = () => { out.push(new DOMMatrix(getComputedStyle(el).transform).e); if (performance.now() - t0 < 300) requestAnimationFrame(tick); else res(out); }; requestAnimationFrame(tick); }));
  expect(tx.some((v) => Math.abs(v) > 0.5)).toBe(true);
  await expect(w).not.toHaveClass(/shake/, { timeout: 2000 });
  // 모양 (목업 67·68줄): 빨간 선 + 옅은 빨강 바탕, 보이는 칸 크기는 평소(안쪽 36px)와 같음. 이유 줄은 연분홍 12px 로 무게 칸 아래에서 시작해 줄 끝까지
  await expect.poll(() => w.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(239, 68, 68, 0.14)'); // 바탕 전환이 끝난 뒤
  const look = await w.evaluate((el) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); const msg = el.closest('.set-row')!.querySelector('.num-err') as HTMLElement; const m = getComputedStyle(msg); const mr = msg.getBoundingClientRect();
    return { ring: s.boxShadow, clip: s.backgroundClip, visH: r.height - 2 * (parseFloat(s.borderTopWidth) + parseFloat(s.paddingTop)), h: r.height, mc: m.color, mfs: m.fontSize, mw: mr.width, iw: r.width, dl: Math.abs(mr.left - r.left) }; });
  expect(look.ring).toContain('rgb(239, 68, 68)');
  expect(look.ring).toContain('inset');
  expect(look.clip).toBe('padding-box');
  expect(look.h).toBe(44);
  expect(look.visH).toBe(36); // 평소 칸과 같은 보이는 높이 (칸이 부풀지 않음)
  expect(look.mc).toBe('rgb(254, 202, 202)');
  expect(look.mfs).toBe('12px');
  expect(look.dl).toBeLessThan(2); // 무게 칸 왼쪽에서 시작
  expect(look.mw).toBeGreaterThan(look.iw * 2); // 줄 끝까지
  const okLook = await page.getByLabel('바벨 벤치프레스 2세트 무게', { exact: true }).evaluate((el) => { const s = getComputedStyle(el); return el.getBoundingClientRect().height - 2 * (parseFloat(s.borderTopWidth) + parseFloat(s.paddingTop)); });
  expect(okLook).toBe(36);
  expect(await w.evaluate((el) => getComputedStyle(el).outlineOffset)).toBe('-5px'); // 초점선은 빨간 선 안쪽
  // 연달아 잘못된 값이 와도 다시 흔들림
  await w.pressSequentially('x');
  await expect(w).toHaveClass(/shake/);
  await w.pressSequentially('y');
  await expect(w).toHaveClass(/shake/);
  // 맞는 값이면 흔들리지 않음
  await expect(w).toHaveAttribute('aria-invalid', 'true');
  await w.fill('50');
  await expect(w).toHaveValue('50');
  await expect(w).not.toHaveClass(/shake/);
  await expect(w).not.toHaveAttribute('aria-invalid', 'true'); // 맞는 값이 되면 표식·이유 줄이 사라짐 (목업 574줄)
  await expect(why).toHaveCount(0);
  // 잘못된 값을 두고 칸을 벗어나도 이유 줄이 남지 않음 (칸은 저장된 값으로 돌아감)
  await w.fill('z');
  await expect(why).toBeVisible();
  await w.blur();
  await expect(why).toHaveCount(0);
  await expect(w).not.toHaveAttribute('aria-invalid', 'true');
  await expect(w).toHaveValue('50');
  // 숫자 뒤에 다른 글자가 붙어도 잘못 (저장하지 않음), '5.' 는 치는 중이라 받음
  await w.fill('12abc');
  await expect(w).toHaveAttribute('aria-invalid', 'true');
  await w.fill('5.');
  await expect(w).not.toHaveAttribute('aria-invalid', 'true');
  // 횟수 칸의 '8.5' 는 예전처럼 받음 (8 로 저장)
  const reps = page.getByLabel('바벨 벤치프레스 1세트 횟수', { exact: true });
  await reps.fill('8.5');
  await expect(reps).not.toHaveAttribute('aria-invalid', 'true');
  await reps.blur();
  await expect(reps).toHaveValue('8'); // 8 로 저장
  // 소수점 하나('.')는 치는 중: 흔들림·이유 줄 없음
  await w.fill('.');
  await expect(w).not.toHaveAttribute('aria-invalid', 'true');
  await expect(w).not.toHaveClass(/shake/);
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
  // C24: 줄이기 설정에서도 잘못된 값 반응(클래스)은 같되 움직임은 없음
  const wt = page.getByLabel('바벨 벤치프레스 2세트 무게', { exact: true });
  await wt.click();
  await wt.pressSequentially('x');
  expect(await wt.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  // 색종이는 만들지 않음
  await page.locator('.wk-finish-bottom').click();
  const dlg = page.getByRole('dialog');
  if (await dlg.count()) await dlg.getByRole('button', { name: /^(끝내기|지금)/ }).first().click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator('[data-motion="C21"]')).toHaveCount(0);
});
