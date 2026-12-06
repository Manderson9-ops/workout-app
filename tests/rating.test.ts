/**
 * 별점 (모션 목업 v1 C27): 백업 검사(1~5 정수만), 별점 없는 옛 백업, 별점 있는 백업 왕복, 별점 저장은 "고침"을 남기지 않음
 */
import { describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { makeBackup, parseBackup } from '../src/core/backup';
import { WorkoutDB, exportAll, importAll, clearAllLocal } from '../src/db/db';
import { planToRoutine, startWorkout } from '../src/core/session';
import { isRating } from '../src/core/types';
import { Clock, memoryClockStore } from '../src/core/hlc';
import { emptyState, handleSync } from '../src/core/syncMerge';
import type { SyncRequest } from '../src/core/syncMerge';
import { syncOnce } from '../src/db/sync';
import type { Transport } from '../src/db/sync';

const now = '2026-09-30T10:00:00.000Z';
const routine = planToRoutine('r1', '등', now, [{ kind: 'single', items: [{ exerciseId: 'a', name: 'A', part: '등', sets: 1, reps: 8, grade: 'S', gradeSource: 'VIDEO', estimated: false, substituted: false, locked: false, why: '', rank: 0 }], restSec: 150, timeSec: 0 }], 1200);
const base = { ...startWorkout('w1', routine, now, []), endedAt: '2026-09-30T11:00:00.000Z' };
const fileWith = (w: Record<string, unknown>) => JSON.stringify(makeBackup({ routines: [routine], workouts: [w as never], meta: [], custom: [], settings: [], bodyweight: [], diag: [], feedback: [] }, '0.9.19', now));

describe('별점 검사', () => {
  it('1~5 정수는 받아들임', () => {
    for (const r of [1, 2, 3, 4, 5]) {
      expect(isRating(r)).toBe(true);
      expect(parseBackup(fileWith({ ...base, rating: r })).ok).toBe(true);
    }
  });
  it('0·6·2.5·문자는 거절 (백업 전체를 거절해 기존 데이터를 지키게)', () => {
    for (const r of [0, 6, 2.5, '3', null]) {
      expect(isRating(r)).toBe(false);
      expect(parseBackup(fileWith({ ...base, rating: r }))).toEqual({ ok: false, error: expect.stringContaining('운동 기록') });
    }
  });
  it('별점 칸이 없는 옛 백업도 그대로 불러옴', () => {
    const r = parseBackup(fileWith(base));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.file.data.workouts[0]!.rating).toBeUndefined();
  });
});

describe('별점 저장', () => {
  it('백업 왕복: 내보내기 → 지우기 → 가져오기에서 별점이 그대로', async () => {
    const db = new WorkoutDB(`rt-${Math.random()}`);
    await db.workouts.put({ ...base, rating: 4 });
    const before = await exportAll(db);
    expect(before.workouts[0]!.rating).toBe(4);
    const text = JSON.stringify(makeBackup(before, '0.9.19', now));
    await clearAllLocal(db);
    const parsed = parseBackup(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) await importAll(db, parsed.file.data);
    expect((await db.workouts.get('w1'))!.rating).toBe(4);
    expect(await exportAll(db)).toEqual(before);
    db.close();
  });
  it('별점만 바꾸면 동기화 표시(보낼 것)는 붙고 고친 시각(editedAt)은 없음', async () => {
    const db = new WorkoutDB(`rt-${Math.random()}`);
    await db.workouts.put(base);
    const s0 = ((await db.workouts.get('w1')) as unknown as { _s: { q: number } })._s;
    const cur = (await db.workouts.get('w1'))!;
    await db.workouts.put({ ...cur, rating: 5 });
    const after = (await db.workouts.get('w1')) as unknown as { rating: number; editedAt?: string; _s: { q: number; y: number } };
    expect(after.rating).toBe(5);
    expect(after.editedAt).toBeUndefined();
    expect(after._s.y).toBe(1);
    expect(after._s.q).toBe(s0.q + 1);
    db.close();
  });
});

describe('별점 동기화', () => {
  it('폰(A)에서 매긴 별점이 서버를 거쳐 PC(B)에 그대로, 고친 시각은 없음', async () => {
    let T = 1_750_000_000_000;
    const state = emptyState();
    const J = <X,>(x: X): X => JSON.parse(JSON.stringify(x));
    const transport: Transport = async (req: SyncRequest) => J(handleSync(state, J(req), T));
    const dev = (id: string) => new WorkoutDB(`rs-${id}-${Math.random()}`, { clock: new Clock(memoryClockStore(), () => T), deviceId: () => id });
    const sync = async (db: WorkoutDB) => { T += 1000; return syncOnce(db, transport); };
    const A = dev('A'), B = dev('B');
    await A.workouts.put({ ...base, ownerDeviceId: 'A', ownerSeq: 1 });
    await sync(A); await sync(B);
    const a = (await A.workouts.get('w1'))!;
    await A.workouts.put({ ...a, rating: 3 });
    await sync(A); await sync(B);
    const b = (await B.workouts.get('w1'))!;
    expect(b.rating).toBe(3);
    expect(b.editedAt).toBeUndefined();
    expect(await B.workouts.count()).toBe(1); // 사본(다른 기기 수정본) 없음
    A.close(); B.close();
  });
});

describe('별점 저장 함수 setRating (D-085 2회: 읽기·쓰기 한 트랜잭션)', () => {
  it('끝난 기록에 저장하고 "고침"은 남기지 않음, 같은 값이면 다시 쓰지 않음', async () => {
    const { setRating } = await import('../src/ui/actions');
    const { db: appDb } = await import('../src/ui/store');
    const { vi } = await import('vitest');
    await appDb.workouts.put({ ...base, id: 'sr1' });
    expect(await setRating('sr1', 4)).toBe(true);
    const got = await appDb.workouts.get('sr1');
    expect(got!.rating).toBe(4);
    expect(got!.editedAt).toBeUndefined();
    const spy = vi.spyOn(appDb.workouts, 'put');
    expect(await setRating('sr1', 4)).toBe(true);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
  it('안 끝난 기록·합치기 대기 사본·없는 기록은 false, 저장소는 그대로', async () => {
    const { setRating } = await import('../src/ui/actions');
    const { db: appDb } = await import('../src/ui/store');
    await appDb.workouts.put({ ...base, id: 'sr2', endedAt: undefined });
    await appDb.workouts.put({ ...base, id: 'sr3', pendingMerge: 'sr1' });
    expect(await setRating('sr2', 3)).toBe(false);
    expect(await setRating('sr3', 3)).toBe(false);
    expect(await setRating('none', 3)).toBe(false);
    expect((await appDb.workouts.get('sr2'))!.rating).toBeUndefined();
    expect((await appDb.workouts.get('sr3'))!.rating).toBeUndefined();
  });
});
