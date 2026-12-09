/**
 * 끝낼 때 루틴 반영 묻기 (D-068, 사용 분석 P4). 화면과 분리된 순수 함수.
 * 루틴으로 시작한 운동이 루틴과 운동 구성이 달라졌는지: 더함·지움(건너뛰고 한 세트도 안 함)·교체·순서 바꿈.
 * 순서는 블록·운동 자리로 비교 (완료 시각 아님). 무게·횟수·세트 수만 바뀐 것은 묻지 않음 (Hevy 방식)
 */
import type { Routine, RoutineBlock, RoutineItem, Workout, WorkoutBlock, WorkoutItem } from './session';
import { isPreMarkedWarmup } from './session';

export interface RoutineDiff {
  added: string[];
  removed: string[];
  swapped: { from: string; to: string }[];
  reordered: boolean;
  /** 묶음 구성이 바뀜 (둘 다 있는 운동끼리 같은 블록인지가 루틴과 다름). D-087: 이것만으로는 묻지 않음(changed 에 안 넣음), 다른 변경으로 창이 뜨면 「묶음 바뀜」으로 알림 — [루틴 업데이트]는 묶음 구조도 이번 운동대로 씀 */
  regrouped: boolean;
  changed: boolean;
}

/** 운동에 남은 운동: 건너뛰고 완료 세트가 없는 것은 지운 것으로 봄 */
const present = (it: WorkoutItem) => !(it.skipped && !it.sets.some((s) => s.done));

/** 접은 운동 칸: it = 지금 하는 운동, sets = 합친 세트 수, root = 접혀서 자리를 이어받은 원래 운동(없으면 접히지 않은 칸) */
export interface FoldItem { it: WorkoutItem; sets: number; root?: string; from?: string }
export interface FoldBlock { src: WorkoutBlock; items: FoldItem[] }

/**
 * D-080 검토: 운동 중 ⇄ 로 갈라 둔 교체(새 운동 N.swappedFrom = 원래 운동 X)를 비교·반영용으로만 접는다 (운동 기록은 안 바꿈).
 * N 이 X 의 자리(블록·위치)를 차지하고 N 의 블록은 뺀다. 연쇄(X→N1→N2)는 마지막 운동이 맨 앞 자리를 차지한다.
 * X 를 못 찾으면 N 은 그대로 둔다
 */
export function foldSwaps(w: Workout): FoldBlock[] {
  const fb: FoldBlock[] = w.blocks.map((b) => ({ src: b, items: b.items.filter(present).map((it) => ({ it, sets: setCount(it), from: it.swappedFrom })) }));
  const all = fb.flatMap((b) => b.items);
  const byId = new Map<string, FoldItem>();
  for (const f of all) byId.set(f.it.exerciseId, f);
  const succ = new Map<FoldItem, FoldItem>(), hasPred = new Set<FoldItem>();
  for (const n of all) {
    const k = n.from ? byId.get(n.from) : undefined;
    if (!k || k === n || succ.has(k)) continue;
    succ.set(k, n);
    hasPred.add(n);
  }
  // 사슬(X→N1→N2…)마다 맨 앞 칸 자리에 마지막 운동 하나: 세트 수 = 뒤가 있는 칸들의 목표 세트 수 합 + 마지막 칸의 setCount (순서 무관)
  const drop = new Set<FoldItem>();
  const folded = new Map<FoldItem, FoldItem>();
  for (const root of all) {
    if (hasPred.has(root) || !succ.has(root)) continue;
    let sets = 0, cur = root;
    const chain = new Set<FoldItem>([root]);
    for (let nx = succ.get(cur); nx && !chain.has(nx); nx = succ.get(cur)) { sets += Math.max(1, cur.it.target.sets + extraSets(cur.it)); chain.add(nx); cur = nx; }
    for (const c of chain) if (c !== root) drop.add(c);
    folded.set(root, { it: cur.it, sets: sets + setCount(cur.it), root: root.it.exerciseId, from: root.from });
  }
  for (const b of fb) b.items = b.items.filter((f) => !drop.has(f)).map((f) => folded.get(f) ?? f);
  return fb.filter((b) => b.items.length);
}

/** 갈라 교체 뒤 원래 운동에 더한(+) 또는 뺀(-) 작업 세트 수 (splitWork 없는 옛 기록은 0) */
const extraSets = (it: WorkoutItem): number => {
  const work = it.sets.filter((s) => !s.warmup).length;
  return work - (it.splitWork ?? work);
};

export function routineDiff(r: Routine, w: Workout): RoutineDiff {
  const rb = r.blocks.map((b) => b.items.map((i) => i.exerciseId)).filter((b) => b.length);
  const wb = foldSwaps(w).map((b) => b.items.map((f) => f.it.exerciseId));
  const R = new Set(rb.flat()), W = new Set(wb.flat());
  let added = [...new Set(wb.flat().filter((id) => !R.has(id)))];
  let removed = [...new Set(rb.flat().filter((id) => !W.has(id)))];
  // 운동 블록 ↔ 루틴 블록 짝짓기: 같은 운동이 있으면 짝, 남은 것은 같은 운동 수끼리 순서대로 (교체한 단일 블록 등)
  const match: (number | undefined)[] = wb.map(() => undefined);
  const used = new Set<number>();
  wb.forEach((ids, j) => {
    const i = rb.findIndex((rids, k) => !used.has(k) && rids.some((x) => ids.includes(x)));
    if (i >= 0) { match[j] = i; used.add(i); }
  });
  wb.forEach((ids, j) => {
    if (match[j] !== undefined) return;
    const i = rb.findIndex((rids, k) => !used.has(k) && rids.length === ids.length && rids.every((x) => !W.has(x)));
    if (i >= 0) { match[j] = i; used.add(i); }
  });
  const swapped: { from: string; to: string }[] = [];
  let reordered = false;
  wb.forEach((ids, j) => {
    const i = match[j];
    if (i === undefined) return;
    const rids = rb[i]!;
    const gone = rids.filter((x) => removed.includes(x)), fresh = ids.filter((x) => added.includes(x));
    for (let k = 0; k < Math.min(gone.length, fresh.length); k++) swapped.push({ from: gone[k]!, to: fresh[k]! });
    // 블록 안 순서 (둘 다 있는 운동끼리)
    const a = rids.filter((x) => W.has(x) && ids.includes(x)), b = ids.filter((x) => R.has(x) && rids.includes(x));
    if (a.join('\n') !== b.join('\n')) reordered = true;
  });
  added = added.filter((id) => !swapped.some((s) => s.to === id));
  removed = removed.filter((id) => !swapped.some((s) => s.from === id));
  // 블록 순서: 짝지은 루틴 블록 번호가 운동 순서대로 커지는지
  const seq = match.filter((x): x is number => x !== undefined);
  if (seq.some((x, k) => k > 0 && x < seq[k - 1]!)) reordered = true;
  const blockOf = (bs: string[][]) => { const m = new Map<string, number>(); bs.forEach((ids, i) => ids.forEach((id) => m.set(id, i))); return m; };
  const rOf = blockOf(rb), wOf = blockOf(wb);
  const common = [...R].filter((id) => W.has(id));
  const regrouped = common.some((a, x) => common.slice(x + 1).some((b) => (rOf.get(a) === rOf.get(b)) !== (wOf.get(a) === wOf.get(b))));
  return { added, removed, swapped, reordered, regrouped, changed: !!(added.length || removed.length || swapped.length || reordered) };
}

/** 바뀐 점 한 줄 (확인 창): "추가 1개 · 교체 1개 · 순서 바뀜" */
export function diffText(d: RoutineDiff, nameOf: (id: string) => string): string {
  const parts: string[] = [];
  if (d.added.length) parts.push(`추가: ${d.added.map(nameOf).join(', ')}`);
  if (d.swapped.length) parts.push(`교체: ${d.swapped.map((s) => `${nameOf(s.from)} → ${nameOf(s.to)}`).join(', ')}`);
  if (d.removed.length) parts.push(`빠짐: ${d.removed.map(nameOf).join(', ')}`);
  if (d.reordered) parts.push('순서 바뀜');
  if (d.regrouped) parts.push('묶음 바뀜');
  return parts.join('\n');
}

/**
 * 운동 칸 하나의 세트 수 = 웜업이 아닌 세트 수 (웜업은 루틴 세트 수에 넣지 않음).
 * 단, 시작 때 루틴 세트의 첫 세트를 웜업으로 미리 표시(D-070)했고 세트 수를 그대로 뒀으면 루틴 세트 수 그대로
 */
export function setCount(it: WorkoutItem): number {
  const work = it.sets.filter((s) => !s.warmup).length;
  return Math.max(1, isPreMarkedWarmup(it) ? it.target.sets : work);
}

/**
 * 이번 운동의 운동 목록·순서·세트 수로 바꾼 루틴 (이름·웜업·메모는 그대로, 예상 시간은 부르는 쪽이 다시 계산).
 * 루틴에 있던 운동은 루틴의 목표 횟수·초를 유지, 새 운동은 운동 때 목표를 씀
 */
export function routineFromWorkout(r: Routine, w: Workout, now: string): Routine {
  const old = new Map<string, RoutineItem>();
  for (const b of r.blocks) for (const i of b.items) if (!old.has(i.exerciseId)) old.set(i.exerciseId, i);
  return { ...r, blocks: foldedRoutineBlocks(w, old, false), updatedAt: now };
}

/**
 * 접은 운동 칸 → 루틴 블록. 접힌 교체(갈라 교체)는 이번 운동의 실제 세트 수(f.sets = 남긴 세트 + 새 운동 세트), 횟수·초는 새 운동 목표.
 * dropSkipped = 건너뛴 운동 칸을 뺌 ("다시 하기"용)
 */
function foldedRoutineBlocks(w: Workout, old: Map<string, RoutineItem>, dropSkipped: boolean): RoutineBlock[] {
  const blocks: RoutineBlock[] = [];
  for (const b of foldSwaps(w)) {
    const items: RoutineItem[] = b.items.filter((f) => !(dropSkipped && f.root === undefined && f.it.skipped)).map((f) => {
      const it = f.it;
      if (f.root !== undefined) return { exerciseId: it.exerciseId, sets: f.sets, reps: it.target.reps, ...(it.target.seconds !== undefined ? { seconds: it.target.seconds } : {}) };
      const o = old.get(it.exerciseId);
      const reps = o ? o.reps : it.target.reps;
      const seconds = o ? o.seconds : it.target.seconds;
      return { exerciseId: it.exerciseId, sets: f.sets, reps, ...(seconds !== undefined ? { seconds } : {}) };
    });
    if (!items.length) continue;
    const b0 = b.src;
    blocks.push({ kind: items.length > 1 ? (b0.kind === 'single' ? 'superset' : b0.kind) : 'single', items, restSec: b0.restSec, roundRestSec: b0.roundRestSec, transitionSec: b0.transitionSec });
  }
  return blocks;
}

/** 지난 운동을 새 루틴으로 ("다시 하기"): 갈라 교체는 접어 새 운동이 원래 자리에 한 번만 */
export function routineFromPastWorkout(w: Workout, id: string, name: string, now: string): Routine {
  return { id, name, createdAt: now, updatedAt: now, blocks: foldedRoutineBlocks(w, new Map(), true) };
}

/** 새 루틴으로 저장 */
export function newRoutineFromWorkout(r: Routine, w: Workout, id: string, name: string, now: string): Routine {
  const base = routineFromWorkout(r, w, now);
  const { estimatedSec: _e, ...rest } = base;
  return { ...rest, id, name, createdAt: now, updatedAt: now };
}

/** 운동을 시작한 뒤 루틴이 고쳐졌는지 (루틴 updatedAt > 운동 startedAt). 그러면 [루틴 업데이트]로 덮어쓰지 않음 (P4) */
export const routineChangedDuring = (r: Pick<Routine, 'updatedAt'>, w: Pick<Workout, 'startedAt'>): boolean => Date.parse(r.updatedAt) > Date.parse(w.startedAt);
