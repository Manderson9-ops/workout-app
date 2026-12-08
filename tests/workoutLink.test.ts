import { describe, expect, it } from 'vitest';
import type { Workout, WorkoutBlock, WorkoutItem } from '../src/core/session';
import { canLinkWorkout, completeSet, currentStep, linkKind, linkWorkoutBlocks, relinkWorkoutBlocks, setBlockTiming, steps, unlinkWorkoutBlock, unlinkWorkoutBlockAt } from '../src/core/session';

const PART: Record<string, string> = { bench: 'chest', fly: 'chest', row: 'back', curl: 'arms', squat: 'legs' };
const partOf = (id: string) => PART[id];
const restFor = (id: string) => (id === 'bench' || id === 'squat' || id === 'row' ? 90 : 60);

const item = (exerciseId: string, sets = 2, doneCount = 0): WorkoutItem => ({
  exerciseId, target: { sets, reps: 10 },
  sets: Array.from({ length: sets }, (_, k) => ({ warmup: false, done: k < doneCount, reps: 10, weight: 20 })),
});
const single = (id: string, sets = 2, doneCount = 0): WorkoutBlock => ({ kind: 'single', items: [item(id, sets, doneCount)], restSec: 75, roundRestSec: 120, transitionSec: 10 });
const wk = (blocks: WorkoutBlock[]): Workout => ({ id: 'w', name: 't', startedAt: '2026-01-01T00:00:00Z', timer: null, blocks });
const order = (w: Workout) => steps(w).map((s) => `${w.blocks[s.block]!.items[s.item]!.exerciseId}${s.set + 1}`);
const names = (w: Workout) => w.blocks.map((b) => b.items.map((i) => i.exerciseId));

describe('linkKind', () => {
  it('같은 부위면 컴파운드, 다른 부위·부위 모름은 슈퍼세트', () => {
    expect(linkKind([item('bench'), item('fly')], partOf)).toBe('compound');
    expect(linkKind([item('bench'), item('row')], partOf)).toBe('superset');
    expect(linkKind([item('mystery1'), item('mystery2')], partOf)).toBe('superset');
    expect(linkKind([item('bench'), item('mystery1')], partOf)).toBe('superset');
  });
});

describe('canLinkWorkout', () => {
  it('운동 수 합이 4개를 넘으면 거부, 4개까지는 허용', () => {
    const three: WorkoutBlock = { kind: 'superset', items: [item('bench'), item('row'), item('curl')], restSec: 75, roundRestSec: 120, transitionSec: 10 };
    expect(canLinkWorkout(wk([three, single('squat')]), 0, 1)).toBe(true);
    const four: WorkoutBlock = { ...three, items: [...three.items, item('fly')] };
    expect(canLinkWorkout(wk([four, single('squat')]), 0, 1)).toBe(false);
  });
  it('다 끝난 블록·같은 블록·없는 블록은 거부', () => {
    const w = wk([single('bench', 2, 2), single('row'), single('curl')]);
    expect(canLinkWorkout(w, 0, 1)).toBe(false);
    expect(canLinkWorkout(w, 1, 2)).toBe(true);
    expect(canLinkWorkout(w, 1, 1)).toBe(false);
    expect(canLinkWorkout(w, 1, 5)).toBe(false);
  });
  it('건너뛴 운동만 남은 블록도 끝난 것으로 봄', () => {
    const skipped: WorkoutBlock = { ...single('bench'), items: [{ ...item('bench'), skipped: true }] };
    expect(canLinkWorkout(wk([skipped, single('row')]), 0, 1)).toBe(false);
  });
  it('끝난 블록이면 linkWorkoutBlocks 는 w 그대로', () => {
    const w = wk([single('bench', 2, 2), single('row')]);
    expect(linkWorkoutBlocks(w, 0, 1, partOf)).toBe(w);
  });
});

describe('linkWorkoutBlocks', () => {
  it('다른 부위는 슈퍼세트 하나로, 값은 host 기준', () => {
    const w = linkWorkoutBlocks(wk([single('bench'), single('row'), single('curl')]), 0, 1, partOf);
    expect(w.blocks).toHaveLength(2);
    expect(w.blocks[0]).toMatchObject({ kind: 'superset', restSec: 75, roundRestSec: 120, transitionSec: 10 });
    expect(names(w)).toEqual([['bench', 'row'], ['curl']]);
  });
  it('같은 부위는 컴파운드', () => {
    expect(linkWorkoutBlocks(wk([single('bench'), single('fly')]), 0, 1, partOf).blocks[0]!.kind).toBe('compound');
  });
  it('host 가 묶음이면 라운드 휴식·전환을 이어받음', () => {
    const grp: WorkoutBlock = { kind: 'superset', items: [item('bench'), item('row')], restSec: 80, roundRestSec: 150, transitionSec: 20 };
    const w = linkWorkoutBlocks(wk([grp, single('curl')]), 0, 1, partOf);
    expect(w.blocks[0]).toMatchObject({ kind: 'superset', restSec: 80, roundRestSec: 150, transitionSec: 20 });
  });
  it('끌어서 묶기: 앞 블록을 뒤 카드에 붙이면 그 카드 운동 뒤에, 그 카드 자리로', () => {
    const w = linkWorkoutBlocks(wk([single('bench'), single('row'), single('curl')]), 2, 0, partOf);
    expect(names(w)).toEqual([['row'], ['curl', 'bench']]);
  });
  it('세트 기록·done 은 그대로, 묶은 뒤 순서는 A1,B1,A2,B2', () => {
    const w = linkWorkoutBlocks(wk([single('bench', 2), single('row', 2)]), 0, 1, partOf);
    expect(order(w)).toEqual(['bench1', 'row1', 'bench2', 'row2']);
  });
  it('이미 A1 을 했으면 다음 세트는 B1, 한 세트 기록 보존', () => {
    const before = completeSet(wk([single('bench', 2), single('row', 2)]), { block: 0, item: 0, set: 0 }, 1000);
    const w = linkWorkoutBlocks(before, 0, 1, partOf);
    const cur = currentStep(w)!;
    expect(w.blocks[cur.block]!.items[cur.item]!.exerciseId).toBe('row');
    expect(cur.set).toBe(0);
    expect(w.blocks[0]!.items[0]!.sets[0]).toMatchObject({ done: true, weight: 20, reps: 10 });
    expect(w.timer).toEqual(before.timer);
  });
});

describe('unlinkWorkoutBlockAt', () => {
  const three = (): Workout => wk([{ kind: 'superset', items: [item('bench'), item('row'), item('curl')], restSec: 70, roundRestSec: 130, transitionSec: 15 }]);
  it('3개 묶음 k=0: 앞 1개는 일반, 뒤 2개는 묶음 유지', () => {
    const w = unlinkWorkoutBlockAt(three(), 0, 0, partOf, restFor);
    expect(names(w)).toEqual([['bench'], ['row', 'curl']]);
    expect(w.blocks[0]).toMatchObject({ kind: 'single', restSec: 90 });
    expect(w.blocks[1]).toMatchObject({ kind: 'superset', restSec: 70, roundRestSec: 130, transitionSec: 15 });
  });
  it('3개 묶음 k=1: 앞 2개 묶음, 뒤 1개 일반 (휴식 = restFor)', () => {
    const w = unlinkWorkoutBlockAt(three(), 0, 1, partOf, restFor);
    expect(names(w)).toEqual([['bench', 'row'], ['curl']]);
    expect(w.blocks[0]).toMatchObject({ kind: 'superset', roundRestSec: 130 });
    expect(w.blocks[1]).toMatchObject({ kind: 'single', restSec: 60 });
  });
  it('조각의 종류는 다시 정함 (같은 부위만 남으면 컴파운드)', () => {
    const w = wk([{ kind: 'superset', items: [item('bench'), item('fly'), item('row')], restSec: 70, roundRestSec: 130, transitionSec: 15 }]);
    expect(unlinkWorkoutBlockAt(w, 0, 1, partOf, restFor).blocks[0]!.kind).toBe('compound');
  });
  it('범위 밖·일반 블록은 그대로', () => {
    const w = three();
    expect(unlinkWorkoutBlockAt(w, 0, 2, partOf, restFor)).toBe(w);
    expect(unlinkWorkoutBlockAt(w, 0, -1, partOf, restFor)).toBe(w);
    expect(unlinkWorkoutBlockAt(w, 4, 0, partOf, restFor)).toBe(w);
    const s = wk([single('bench')]);
    expect(unlinkWorkoutBlockAt(s, 0, 0, partOf, restFor)).toBe(s);
  });
  it('풀어도 완료 세트는 그대로, 현재 세트는 순서에서 다시 정해짐', () => {
    const done = completeSet(three(), { block: 0, item: 0, set: 0 }, 1000);
    const w = unlinkWorkoutBlockAt(done, 0, 0, partOf, restFor);
    expect(w.blocks[0]!.items[0]!.sets[0]!.done).toBe(true);
    expect(order(w).slice(0, 2)).toEqual(['bench1', 'bench2']);
    expect(w.blocks[currentStep(w)!.block]!.items[currentStep(w)!.item]!.exerciseId).toBe('bench');
  });
});

describe('unlinkWorkoutBlock · 되돌림', () => {
  it('모두 낱개로', () => {
    const w = wk([{ kind: 'superset', items: [item('bench'), item('row'), item('curl')], restSec: 70, roundRestSec: 130, transitionSec: 15 }, single('squat')]);
    const out = unlinkWorkoutBlock(w, 0, partOf, restFor);
    expect(names(out)).toEqual([['bench'], ['row'], ['curl'], ['squat']]);
    expect(out.blocks.every((b) => b.kind === 'single')).toBe(true);
    expect(out.blocks.map((b) => b.restSec)).toEqual([90, 90, 60, 75]);
  });
  it('묶었다 풀면 원래 블록과 같은 운동·세트', () => {
    const base = wk([single('bench', 3, 1), single('row', 2), single('curl')]);
    const linked = linkWorkoutBlocks(base, 0, 1, partOf);
    const back = unlinkWorkoutBlockAt(linked, 0, 0, partOf, restFor);
    expect(names(back)).toEqual(names(base));
    expect(back.blocks.map((b) => b.items)).toEqual(base.blocks.map((b) => b.items));
  });
  it('묶기 되돌리기: 풀고 원래 휴식값으로 복원하면 원래 블록과 같음', () => {
    const base = wk([single('bench'), single('row')]);
    const timing = (i: number) => ({ kind: base.blocks[i]!.kind, restSec: base.blocks[i]!.restSec, roundRestSec: base.blocks[i]!.roundRestSec, transitionSec: base.blocks[i]!.transitionSec });
    const undone = setBlockTiming(setBlockTiming(unlinkWorkoutBlockAt(linkWorkoutBlocks(base, 0, 1, partOf), 0, 0, partOf, restFor), 0, timing(0)), 1, timing(1));
    expect(undone).toEqual(base);
  });
  it('풀기 되돌리기: relink 에 원래 값을 주면 원래 묶음과 같음', () => {
    const grp: WorkoutBlock = { kind: 'superset', items: [item('bench'), item('row'), item('curl')], restSec: 70, roundRestSec: 130, transitionSec: 15 };
    const base = wk([grp]);
    const split = unlinkWorkoutBlock(base, 0, partOf, restFor);
    const { kind, restSec, roundRestSec, transitionSec } = grp;
    expect(relinkWorkoutBlocks(split, 0, 3, partOf, { kind, restSec, roundRestSec, transitionSec })).toEqual(base);
  });
  it('끝난 블록이 낀 조각도 되돌리기(relink)는 됨', () => {
    const w = wk([single('bench', 2, 2), single('row')]);
    expect(relinkWorkoutBlocks(w, 0, 2, partOf).blocks).toHaveLength(1);
  });
});
