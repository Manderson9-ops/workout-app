/**
 * 운동 기록 세션 (BLUEPRINT 4.3, 4.4). 화면과 분리된 순수 함수. 모든 변경은 새 객체를 돌려준다.
 */
import type { PlanBlock } from './planner';
import type { Exercise, Rating } from './types';
import { blockTime, DEFAULT_TIME, targetReps } from './time';
import type { TimedBlock } from './time';
import { moveItem } from './reorder';
import { findItem } from './syncMerge';
import { preMarkWarmup } from './warmupGuess';
import { GROUP_MAX } from './planEdit';

export interface RoutineItem { exerciseId: string; sets: number; reps: number; seconds?: number }
export interface RoutineBlock { kind: 'single' | 'superset' | 'compound'; items: RoutineItem[]; restSec: number; roundRestSec: number; transitionSec: number }
export interface Routine { id: string; name: string; createdAt: string; updatedAt: string; blocks: RoutineBlock[]; estimatedSec?: number; warmupSec?: number; note?: string }

export interface SetLog {
  weight?: number; reps?: number; seconds?: number; rir?: number; warmup: boolean; done: boolean; doneAt?: string;
  /** 무게가 자동으로 채워짐 (지난 기록·앞 세트). 사용자가 고치면 false. 앞 세트 완료 시 자동 값만 이어받는다 */
  auto?: boolean;
  memo?: string;
}
export interface WorkoutItem { exerciseId: string; target: { sets: number; reps: number; seconds?: number }; sets: SetLog[]; skipped?: boolean; memo?: string;
  /** D-080 검토: 묶음 밖으로 갈라 교체한 새 운동이 바꾼 원래 운동 id. 끝낼 때 루틴 비교에서 "교체"로 접어 봄 (운동 기록은 그대로) */
  swappedFrom?: string;
  /** D-080 6차: 갈라 교체 때 원래 운동이 남긴 완료 작업 세트 수. 그 뒤 원래 운동에 세트를 더하면 접을 때 더한 만큼 셈 */
  splitWork?: number }
export interface WorkoutBlock { kind: RoutineBlock['kind']; items: WorkoutItem[]; restSec: number; roundRestSec: number; transitionSec: number }
export interface Timer { startedAt: number; endsAt: number; label: string; kind: 'set' | 'transition' | 'round' | 'between' | 'warmup' }
export interface Workout {
  id: string; routineId?: string; name: string;
  /** 진행 중 운동의 주인 기기 (동기화, D-029). 없으면 이 기기 것 (옛 기록) */
  ownerDeviceId?: string;
  /** 주인이 된 시각 (가져오기 때 새로. 더 오래된 주인의 늦은 기록을 가려냄) */
  ownerAt?: string;
  /** 주인이 바뀐 횟수 (가져올 때마다 +1). 서버가 이 번호로 새 주인·옛 주인을 가림 (기기 시계와 무관, D-029) */
  ownerSeq?: number;
  /** 다른 기기에서 늦게 온 기록 사본: 원래 운동 ID (통계에서 빼고 합치기/지우기) */
  pendingMerge?: string;
  startedAt: string; endedAt?: string;
  blocks: WorkoutBlock[];
  timer: Timer | null;
  memo?: string;
  /** 블록(운동) 사이 휴식 (시작 때 설정값) */
  betweenSec?: number;
  /** 루틴의 예상 시간 (예정 대비 앞서는지/늦는지 표시용) */
  plannedSec?: number;
  /** 끝낸 뒤 고친 시각 (D-035). 상세 화면에 "고침" 표시 */
  editedAt?: string;
  /** 별점 1~5 (D-085, 모션 목업 C27). 매겨도 "고침"(editedAt)은 남기지 않음. 없으면 안 매김 */
  rating?: Rating;
}

export const REST_DEFAULTS = { betweenSec: 60, warmupSec: 60 };

export function planToRoutine(id: string, name: string, now: string, blocks: PlanBlock[], estimatedSec?: number, warmupSec?: number): Routine {
  return {
    id, name, createdAt: now, updatedAt: now, estimatedSec, ...(warmupSec !== undefined ? { warmupSec } : {}),
    blocks: blocks.map((b) => ({
      kind: b.kind,
      items: b.items.map((i) => ({ exerciseId: i.exerciseId, sets: i.sets, reps: i.reps, ...(i.seconds !== undefined ? { seconds: i.seconds } : {}) })),
      // 낱개 블록이 플랜 화면에서 지닌 옛 묶음 값은 저장하지 않음 (routineDiff 의 단일→슈퍼세트 접기가 120·10 을 전제)
      restSec: b.restSec ?? 90,
      roundRestSec: b.kind === 'single' ? 120 : b.roundRestSec ?? 120,
      transitionSec: b.kind === 'single' ? 10 : b.transitionSec ?? 10,
    })),
  };
}

/** 지난 기록에서 운동별 마지막 작업 세트들 (웜업 제외) */
export function lastSets(history: Workout[], exerciseId: string): SetLog[] {
  const done = history.filter((w) => w.endedAt).sort((a, b) => (a.endedAt! < b.endedAt! ? 1 : -1));
  for (const w of done) for (const b of w.blocks) for (const it of b.items) {
    if (it.exerciseId !== exerciseId) continue;
    const work = it.sets.filter((s) => s.done && !s.warmup);
    if (work.length) return work;
  }
  return [];
}

export function startWorkout(id: string, routine: Routine, now: string, history: Workout[], opts: { betweenSec?: number } = {}): Workout {
  return {
    id, routineId: routine.id, name: routine.name, startedAt: now, timer: null,
    ...(opts.betweenSec !== undefined ? { betweenSec: opts.betweenSec } : {}),
    ...(routine.estimatedSec !== undefined ? { plannedSec: routine.estimatedSec } : {}),
    blocks: routine.blocks.map((b) => ({
      kind: b.kind, restSec: b.restSec, roundRestSec: b.roundRestSec, transitionSec: b.transitionSec,
      items: b.items.map((i) => {
        const prev = lastSets(history, i.exerciseId);
        return {
          exerciseId: i.exerciseId, target: { sets: i.sets, reps: i.reps, ...(i.seconds !== undefined ? { seconds: i.seconds } : {}) },
          // 첫 세트가 지난번 작업 무게의 50% 이하·15회 이상이면 웜업으로 미리 표시 (D-070)
          sets: preMarkWarmup(Array.from({ length: i.sets }, (_, k) => {
            const p = prev[Math.min(k, prev.length - 1)];
            return {
              warmup: false, done: false,
              ...(p?.weight !== undefined ? { weight: p.weight, auto: true } : {}),
              ...(i.seconds !== undefined ? { seconds: p?.seconds ?? i.seconds } : { reps: p?.reps ?? i.reps }),
            };
          }), prev),
        };
      }),
    })),
  };
}

export interface Step { block: number; item: number; set: number }

/** 운동 순서: 단일 블록은 세트 순서, 묶음은 라운드마다 운동을 번갈아. 웜업 세트는 해당 운동 첫 작업 세트 앞 */
export function steps(w: Workout): Step[] {
  const out: Step[] = [];
  w.blocks.forEach((b, bi) => {
    const active = b.items.map((it, ii) => ({ it, ii })).filter((x) => !x.it.skipped);
    if (b.kind === 'single' || active.length <= 1) {
      for (const { it, ii } of active) it.sets.forEach((_, si) => out.push({ block: bi, item: ii, set: si }));
      return;
    }
    // 웜업 세트는 묶음 시작 전에 먼저
    for (const { it, ii } of active) it.sets.forEach((s, si) => { if (s.warmup) out.push({ block: bi, item: ii, set: si }); });
    const work = active.map(({ it, ii }) => ({ ii, idx: it.sets.map((s, si) => (s.warmup ? -1 : si)).filter((x) => x >= 0) }));
    const rounds = Math.max(0, ...work.map((x) => x.idx.length));
    for (let r = 0; r < rounds; r++) for (const x of work) if (x.idx[r] !== undefined) out.push({ block: bi, item: x.ii, set: x.idx[r]! });
  });
  return out;
}

export function currentStep(w: Workout): Step | undefined {
  return steps(w).find((s) => !w.blocks[s.block]!.items[s.item]!.sets[s.set]!.done);
}

/** 이 세트를 마친 뒤 쉴 시간과 종류 (BLUEPRINT 4.4) */
export function restAfter(w: Workout, step: Step): { sec: number; kind: Timer['kind']; label: string } | null {
  const all = steps(w);
  const i = all.findIndex((s) => s.block === step.block && s.item === step.item && s.set === step.set);
  const next = all.slice(i + 1).find((s) => !w.blocks[s.block]!.items[s.item]!.sets[s.set]!.done);
  if (!next) return null;
  const b = w.blocks[step.block]!;
  const cur = b.items[step.item]!.sets[step.set]!;
  if (cur.warmup) return { sec: REST_DEFAULTS.warmupSec, kind: 'warmup', label: '웜업 후 휴식' };
  if (next.block !== step.block) return { sec: w.betweenSec ?? REST_DEFAULTS.betweenSec, kind: 'between', label: '다음 운동으로 이동' };
  if (b.kind === 'single' || b.items.filter((x) => !x.skipped).length <= 1) return { sec: b.restSec, kind: 'set', label: '세트 간 휴식' };
  if (next.item !== step.item && !w.blocks[next.block]!.items[next.item]!.sets[next.set]!.warmup) {
    // 같은 라운드의 다음 운동인지: 다음 운동의 이번 라운드 번호가 현재와 같으면 전환
    const roundOf = (s: Step) => w.blocks[s.block]!.items[s.item]!.sets.slice(0, s.set + 1).filter((x) => !x.warmup).length;
    if (roundOf(next) === roundOf(step)) return { sec: b.transitionSec, kind: 'transition', label: '다음 운동으로 바로 (묶음)' };
  }
  return { sec: b.roundRestSec, kind: 'round', label: '라운드 후 휴식' };
}

/** 운동 하나(블록 b의 i번째)만 바꾼 새 Workout. 모든 운동 단위 변경이 이 함수를 거친다 */
export function patchItem(w: Workout, block: number, item: number, fn: (it: WorkoutItem) => WorkoutItem): Workout {
  return { ...w, blocks: w.blocks.map((b, bi) => bi !== block ? b : { ...b, items: b.items.map((it, ii) => (ii === item ? fn(it) : it)) }) };
}
/** 세트 하나만 바꿈 */
function patchSet(w: Workout, s: Step, fn: (x: SetLog) => SetLog): Workout {
  return patchItem(w, s.block, s.item, (it) => ({ ...it, sets: it.sets.map((x, si) => (si === s.set ? fn(x) : x)) }));
}

/** 저장된 최신 값에 변화량을 더함 (−/+ 버튼). 0 아래로는 내려가지 않음. 횟수·초는 정수 */
export function stepSet(w: Workout, s: Step, field: 'weight' | 'reps' | 'seconds', delta: number): Workout {
  const cur = w.blocks[s.block]!.items[s.item]!.sets[s.set]![field] ?? 0;
  const v = field === 'weight' ? Math.round((cur + delta) * 10) / 10 : Math.round(cur + delta);
  return updateSet(w, s, { [field]: Math.max(0, v) });
}
/** 사용자 입력. 무게를 직접 고치면 더 이상 자동 값이 아님 */
export function updateSet(w: Workout, s: Step, patch: Partial<SetLog>): Workout {
  return patchSet(w, s, (x) => ({ ...x, ...patch, ...('weight' in patch ? { auto: false } : {}) }));
}

/** 세트 완료 → 휴식 타이머 자동 시작. 같은 운동의 뒤 세트 중 무게가 비었거나 자동 값이면 이번 무게로 채움 (웜업·직접 입력한 값은 제외) */
export function completeSet(w: Workout, s: Step, nowMs: number): Workout {
  const cur = w.blocks[s.block]!.items[s.item]!.sets[s.set]!;
  const carry = !cur.warmup && cur.weight !== undefined;
  const done = patchItem(w, s.block, s.item, (it) => ({
    ...it,
    sets: it.sets.map((x, si) => {
      if (si === s.set) return { ...x, done: true, doneAt: new Date(nowMs).toISOString() };
      if (carry && si > s.set && !x.done && !x.warmup && (x.weight === undefined || x.auto)) return { ...x, weight: cur.weight, auto: true };
      return x;
    }),
  }));
  const r = restAfter(w, s);
  return { ...done, timer: r ? { startedAt: nowMs, endsAt: nowMs + r.sec * 1000, label: r.label, kind: r.kind } : null };
}

/** 묶음 블록인지 (슈퍼세트·컴파운드, 건너뛰지 않은 운동이 2개 이상) */
export function isGroup(w: Workout, block: number): boolean {
  const b = w.blocks[block];
  return !!b && b.kind !== 'single' && b.items.filter((x) => !x.skipped).length > 1;
}

/** 작업 세트 순번 (1부터, 웜업이면 0) */
export function roundOf(w: Workout, s: Step): number {
  const sets = w.blocks[s.block]!.items[s.item]!.sets;
  return sets[s.set]!.warmup ? 0 : sets.slice(0, s.set + 1).filter((x) => !x.warmup).length;
}

/**
 * 이 세트가 속한 라운드의 남은 세트들 (D-066). 묶음의 작업 세트면 같은 라운드 번호의 아직 안 한 세트(운동 순서대로),
 * 묶음이 아니거나 웜업이면 이 세트 하나
 */
export function roundSteps(w: Workout, s: Step): Step[] {
  if (!isGroup(w, s.block) || roundOf(w, s) === 0) return [s];
  const r = roundOf(w, s);
  return steps(w).filter((x) => x.block === s.block && roundOf(w, x) === r && !w.blocks[x.block]!.items[x.item]!.sets[x.set]!.done);
}

/**
 * 라운드 한 번에 완료 (D-066): 라운드의 남은 세트를 모두 완료(세트마다 무게 이어받기는 completeSet과 같음),
 * 휴식은 라운드 마지막 세트 뒤 한 번 (마지막 운동을 체크했을 때와 같은 restAfter)
 */
export function completeRound(w: Workout, s: Step, nowMs: number): Workout {
  const list = roundSteps(w, s);
  if (list.length <= 1) return completeSet(w, list[0] ?? s, nowMs);
  // 끝낸 시각은 1ms씩 띄움 (늦은 기록 합치기가 끝낸 시각으로 같은 세트를 가려서)
  let cur = w;
  list.forEach((x, i) => { cur = completeSet(cur, x, nowMs + i); });
  const last = list[list.length - 1]!;
  const r = restAfter(cur, last);
  return { ...cur, timer: r ? { startedAt: nowMs, endsAt: nowMs + r.sec * 1000, label: r.label, kind: r.kind } : null };
}

export function undoSet(w: Workout, s: Step): Workout {
  const next = patchSet(w, s, ({ doneAt: _d, ...rest }) => ({ ...rest, done: false }));
  return { ...next, timer: null };
}

export function addSet(w: Workout, block: number, item: number, warmup = false): Workout {
  return patchItem(w, block, item, (it) => {
    const last = it.sets.filter((x) => x.warmup === warmup).slice(-1)[0] ?? it.sets[0];
    const ns: SetLog = { warmup, done: false, ...(last?.weight !== undefined ? { weight: warmup ? Math.round((last.weight * 0.5) / 2.5) * 2.5 : last.weight } : {}), ...(it.target.seconds !== undefined ? { seconds: it.target.seconds } : { reps: warmup ? 10 : it.target.reps }) };
    return { ...it, sets: warmup ? [ns, ...it.sets] : [...it.sets, ns] };
  });
}

export function removeSet(w: Workout, s: Step): Workout {
  return patchItem(w, s.block, s.item, (it) => (it.sets.length <= 1 ? it : { ...it, sets: it.sets.filter((_, si) => si !== s.set) }));
}

export function skipItem(w: Workout, block: number, item: number, skipped = true): Workout {
  return patchItem(w, block, item, (it) => ({ ...it, skipped }));
}

export function setWorkoutMemo(w: Workout, memo: string | undefined): Workout { return { ...w, memo }; }

export function setItemMemo(w: Workout, block: number, item: number, memo: string | undefined): Workout {
  return patchItem(w, block, item, (it) => ({ ...it, memo }));
}

type Target = { reps: number; seconds?: number };
/**
 * D-080 교체 때 목표 (횟수·시간 운동이 다르면 새 운동 기본값). 시간→시간·횟수→횟수는 옛 목표를 이어받음.
 * 시간 운동 = { reps: 0, seconds }, 횟수 운동 = { reps } (seconds 키 없음)
 */
export function swapTarget(old: Target, e: Pick<Exercise, 'measure' | 'default_seconds' | 'default_reps' | 'mechanics'>): Target {
  const timed = e.measure === 'time';
  if (timed && old.seconds !== undefined) return { reps: old.reps, seconds: old.seconds };
  if (!timed && old.seconds === undefined) return { reps: old.reps };
  return timed ? { reps: 0, seconds: e.default_seconds ?? 30 } : { reps: targetReps(e as Exercise) };
}
type SwapEx = Pick<Exercise, 'measure' | 'default_seconds' | 'default_reps' | 'mechanics'>;

/** e 를 주면 목표(횟수·시간)를 swapTarget 으로 새 운동에 맞춤. 안 주면 옛 목표 그대로 */
export function replaceItem(w: Workout, block: number, item: number, exerciseId: string, history: Workout[], e?: SwapEx): Workout {
  const prev = lastSets(history, exerciseId);
  return patchItem(w, block, item, (it) => {
    const t: Target = e ? swapTarget(it.target, e) : it.target;
    let work = -1;
    return {
      ...it, exerciseId, skipped: false,
      target: { sets: it.target.sets, reps: t.reps, ...(t.seconds !== undefined ? { seconds: t.seconds } : {}) },
      sets: preMarkWarmup(it.sets.map((s) => {
        if (!s.warmup) work++;
        if (s.done) return s;
        // 웜업 세트는 지난 작업 무게를 받지 않는다. 작업 세트는 작업 세트 순번으로 맞춤
        const p = s.warmup ? undefined : prev[Math.min(work, prev.length - 1)];
        return { warmup: s.warmup, done: false, ...(p?.weight !== undefined ? { weight: p.weight, auto: true } : {}), ...(t.seconds !== undefined ? { seconds: t.seconds } : { reps: s.warmup ? s.reps ?? 10 : p?.reps ?? t.reps }) };
      }), prev),
    };
  });
}
/** 시작 때 루틴 세트의 첫 세트를 웜업으로 미리 표시(D-070)했고 세트 수를 그대로 둔 운동 칸인가 */
export function isPreMarkedWarmup(it: WorkoutItem): boolean {
  const work = it.sets.filter((s) => !s.warmup).length;
  return it.sets.length === it.target.sets && !!it.sets[0]?.warmup && work === it.target.sets - 1;
}
/**
 * D-080 운동 중 바로 교체. 완료한 작업 세트가 없으면 replaceItem 과 같다(웜업만 끝낸 것 포함). 있으면 원래 운동은 완료 세트만 남기고
 * (target.sets = 완료한 작업 세트 수, skipped 해제), 안 한 작업 세트 수만큼 새 운동을 같은 휴식의 단일 블록으로 바로 다음에 넣는다
 * (새 운동 swappedFrom = 원래 운동). 묶음 안에 새 운동을 넣으면 roundOf 가 작업 세트 순번이라 라운드가 어긋나고 같은 운동 두 번은 금지(D-037)라서 묶음 다음에 따로 둔다.
 * 이미 운동에 있는 운동(자기 자신 포함)으로는 바꾸지 않는다 (같은 운동 두 번 금지)
 */
export function swapItem(w: Workout, block: number, item: number, exerciseId: string, history: Workout[], e?: SwapEx): Workout {
  const b = w.blocks[block], it = b?.items[item];
  if (!b || !it) return w;
  if (w.blocks.some((x) => x.items.some((y) => y.exerciseId === exerciseId))) return w;
  const done = it.sets.filter((s) => s.done);
  const doneWork = done.filter((s) => !s.warmup).length;
  if (!doneWork) return replaceItem(w, block, item, exerciseId, history, e);
  const prev = lastSets(history, exerciseId);
  const t: Target = e ? swapTarget(it.target, e) : it.target;
  // 남은 작업 세트가 없어도 새 운동은 1세트 (빈 운동 칸을 만들지 않음)
  const left = Math.max(1, it.sets.filter((s) => !s.done && !s.warmup).length);
  const pre = isPreMarkedWarmup(it);
  const fresh: WorkoutItem = {
    exerciseId, target: { sets: left, reps: t.reps, ...(t.seconds !== undefined ? { seconds: t.seconds } : {}) }, swappedFrom: it.exerciseId,
    // 운동 중간이라 이미 몸이 풀렸음: 웜업을 미리 표시하지 않음
    sets: Array.from({ length: left }, (_, k) => {
      const p = prev[Math.min(k, prev.length - 1)];
      return { warmup: false, done: false, ...(p?.weight !== undefined ? { weight: p.weight, auto: true } : {}), ...(t.seconds !== undefined ? { seconds: t.seconds } : { reps: p?.reps ?? t.reps }) };
    }),
  };
  const kept: WorkoutItem = { ...it, splitWork: doneWork, skipped: false, target: { ...it.target, sets: pre ? it.target.sets - left : doneWork }, sets: done };
  const blocks = w.blocks.map((x, bi) => (bi === block ? { ...x, items: x.items.map((y, ii) => (ii === item ? kept : y)) } : x));
  blocks.splice(block + 1, 0, { kind: 'single', items: [fresh], restSec: b.restSec, roundRestSec: b.roundRestSec, transitionSec: b.transitionSec });
  return { ...w, blocks };
}
/** swapItem 이 새 운동을 묶음 밖으로 따로 빼는 경우인가 (화면에 "묶음 다음에 따로 해요" 알림용) */
export function swapSplitsGroup(w: Workout, block: number, item: number): boolean {
  const it = w.blocks[block]?.items[item];
  return !!it && w.blocks[block]!.kind !== 'single' && it.sets.some((s) => s.done && !s.warmup);
}
export function appendExercise(w: Workout, exerciseId: string, sets: number, reps: number, restSec: number, history: Workout[], seconds?: number): Workout {
  const prev = lastSets(history, exerciseId);
  const item: WorkoutItem = {
    exerciseId, target: { sets, reps, ...(seconds !== undefined ? { seconds } : {}) },
    sets: preMarkWarmup(Array.from({ length: sets }, (_, k) => ({ warmup: false, done: false, ...(prev[k]?.weight !== undefined ? { weight: prev[k]!.weight, auto: true } : {}), ...(seconds !== undefined ? { seconds } : { reps: prev[k]?.reps ?? reps }) })), prev),
  };
  return { ...w, blocks: [...w.blocks, { kind: 'single', items: [item], restSec, roundRestSec: 120, transitionSec: 10 }] };
}

export function adjustTimer(w: Workout, deltaSec: number, nowMs: number): Workout {
  if (!w.timer) return w;
  // I-01: 이미 끝난 휴식의 −15는 아무 일도 하지 않음 (endsAt 을 지금으로 당기면 넘김 시간이 +0:00 으로 뛰고, 알림 키가 endsAt 이라 끝 알림이 다시 울림)
  if (deltaSec < 0 && nowMs >= w.timer.endsAt) return w;
  // 휴식이 이미 끝난 뒤 +15는 지금부터 15초
  const endsAt = Math.max(nowMs, Math.max(nowMs, w.timer.endsAt) + deltaSec * 1000);
  return { ...w, timer: { ...w.timer, endsAt } };
}

export function clearTimer(w: Workout): Workout { return { ...w, timer: null }; }

/** 남은 초 (시작 시각 기준 계산이라 앱을 다시 열어도 정확) */
export function timerRemaining(t: Timer | null, nowMs: number): number {
  return t ? Math.max(0, Math.ceil((t.endsAt - nowMs) / 1000)) : 0;
}

/** 휴식이 끝난 뒤 지난 초 (I-01). 끝나기 전·타이머 없음은 0. 앱을 다시 열어도 endsAt 기준이라 정확 */
export function restOverSec(t: Timer | null, nowMs: number): number {
  return t && nowMs >= t.endsAt ? Math.floor((nowMs - t.endsAt) / 1000) : 0;
}

// ASSUMED(앱 판단, 연구 근거 없음 — 사용자 개선 메모로 조정)
export const REST_OVER_MIN_SEC = 60;
// ASSUMED(앱 판단, 연구 근거 없음 — 사용자 개선 메모로 조정)
export const REST_OVER_WARN_SEC = 120;

// ASSUMED(앱 판단, 연구 근거 없음 — 사용자 개선 메모로 조정)
export const REST_OVER_CAP_SEC = 3600;

/** 휴식 끝난 뒤 보여 줄 글자 (I-01): 1분 전 "휴식 끝!", 1분부터 "휴식 끝 · N분 넘김", 2분부터 강조(warn), 1시간부터 "1시간 넘게"(capped) */
export function restOverView(overSec: number): { minutes: number; label: string; warn: boolean; capped?: true } {
  const minutes = Math.floor(overSec / 60);
  if (overSec >= REST_OVER_CAP_SEC) return { minutes, label: '휴식 끝 · 1시간 넘게', warn: true, capped: true };
  return { minutes, label: overSec >= REST_OVER_MIN_SEC ? `휴식 끝 · ${minutes}분 넘김` : '휴식 끝!', warn: overSec >= REST_OVER_WARN_SEC };
}

export function finishWorkout(w: Workout, now: string): Workout { return { ...w, endedAt: now, timer: null }; }

/**
 * 운동 끝내기 판단 (D-038). 끝낼 수 없을 때 조용히 넘어가지 않도록 이유를 돌려준다.
 *  - missing: 저장소에 기록이 없음 (다른 기기에서 지워짐 등)
 *  - other-device: 다른 기기로 넘어간 운동 (이 기기에서 고치면 새 주인 기록과 부딪힘)
 *  - already: 이미 끝난 운동 (두 번 눌림, 다른 기기에서 끝냄 등) → 성공으로 봄, 기존 끝난 시각 유지
 */
export type FinishDecision = { kind: 'ok'; w: Workout } | { kind: 'already'; w: Workout } | { kind: 'missing' } | { kind: 'other-device' };
export function decideFinish(cur: Workout | undefined, myDeviceId: string, now: string): FinishDecision {
  if (!cur) return { kind: 'missing' };
  // 이미 끝남(다른 기기에서 끝낸 것 포함)은 성공으로: 끝내려던 목적은 이뤄짐 (검토 N1)
  if (cur.endedAt) return { kind: 'already', w: cur };
  if (cur.ownerDeviceId && cur.ownerDeviceId !== myDeviceId) return { kind: 'other-device' };
  return { kind: 'ok', w: finishWorkout(cur, now) };
}

export interface Progress {
  doneSets: number; totalSets: number; elapsedSec: number; remainingSec: number;
  /** 예상 종료 - 예정 종료 (초). 양수면 늦음. 루틴 예상 시간이 없으면 undefined */
  deltaSec?: number;
}
/** 진행 상황과 남은 예상 시간 (남은 세트 × 평균 세트 시간 + 휴식) */
export function progress(w: Workout, nowMs: number, secPerSet: (exerciseId: string, reps: number) => number): Progress {
  const all = steps(w);
  let remaining = 0, doneSets = 0;
  const pending = all.filter((s) => { const d = w.blocks[s.block]!.items[s.item]!.sets[s.set]!.done; if (d) doneSets++; return !d; });
  pending.forEach((s, i) => {
    const it = w.blocks[s.block]!.items[s.item]!;
    remaining += secPerSet(it.exerciseId, it.sets[s.set]!.reps ?? it.target.reps);
    if (i < pending.length - 1) remaining += restAfter(w, s)?.sec ?? 0;
  });
  remaining += timerRemaining(w.timer, nowMs);
  const elapsedSec = Math.max(0, Math.round((nowMs - Date.parse(w.startedAt)) / 1000));
  return { doneSets, totalSets: all.length, elapsedSec, remainingSec: remaining, ...(w.plannedSec ? { deltaSec: elapsedSec + remaining - w.plannedSec } : {}) };
}

/** 1RM 추정 (Epley). 화면에 "추정" 표시 */
export function epley1RM(weight: number, reps: number): number {
  return reps <= 1 ? weight : Math.round(weight * (1 + reps / 30) * 10) / 10;
}

// ---------- 루틴 편집 (BLUEPRINT 4.2) ----------

export function emptyRoutine(id: string, name: string, now: string): Routine {
  return { id, name, createdAt: now, updatedAt: now, blocks: [] };
}

/** 루틴 예상 시간 (웜업 제외, 블록 + 블록 사이 휴식·이동). 편집 뒤 다시 계산 */
export function routineEstimate(r: Routine, byId: Map<string, Exercise>, betweenSec = DEFAULT_TIME.betweenRestSec): number {
  const blocks = r.blocks.filter((b) => b.items.every((i) => byId.has(i.exerciseId)));
  const t = blocks.reduce((s, b) => {
    const items = b.items.map((i) => ({ exercise: byId.get(i.exerciseId)!, sets: i.sets, reps: i.reps, seconds: i.seconds }));
    const tb: TimedBlock = b.kind === 'single' || items.length === 1 ? { kind: 'single', items, rest: b.restSec } : { kind: 'group', items, roundRest: b.roundRestSec };
    return s + blockTime(tb, { ...DEFAULT_TIME, transitionSec: b.transitionSec });
  }, 0);
  return t + Math.max(0, blocks.length - 1) * (betweenSec + DEFAULT_TIME.moveSec);
}

/** 이 블록과 다음 블록을 묶음(슈퍼세트·컴파운드 세트)으로 합침 */
export function mergeWithNext(r: Routine, bi: number, kind: 'superset' | 'compound'): Routine {
  const a = r.blocks[bi], b = r.blocks[bi + 1];
  if (!a || !b) return r;
  const merged: RoutineBlock = { kind, items: [...a.items, ...b.items], restSec: a.restSec, roundRestSec: a.kind === 'single' ? 120 : a.roundRestSec, transitionSec: a.transitionSec || 10 };
  return { ...r, blocks: [...r.blocks.slice(0, bi), merged, ...r.blocks.slice(bi + 2)] };
}

/** 루틴 블록 순서 바꾸기 (끌어서 놓기·↑↓, D-037). 범위 밖·같은 자리면 그대로 */
export function moveRoutineBlock(r: Routine, from: number, to: number): Routine {
  const blocks = moveItem(r.blocks, from, to);
  return blocks === r.blocks ? r : { ...r, blocks: blocks as RoutineBlock[] };
}

/**
 * 운동 중 블록 순서 바꾸기 (D-037). 세트 기록·완료 여부는 블록과 함께 옮겨지고,
 * 현재 세트는 새 순서에서 "아직 안 끝낸 첫 세트"로 다시 정해진다 (currentStep). 휴식 타이머는 그대로.
 */
export function moveWorkoutBlock(w: Workout, from: number, to: number): Workout {
  const blocks = moveItem(w.blocks, from, to);
  return blocks === w.blocks ? w : { ...w, blocks: blocks as WorkoutBlock[] };
}

type PartOf = (exerciseId: string) => string | undefined;
export interface BlockTiming { kind: WorkoutBlock['kind']; restSec: number; roundRestSec: number; transitionSec: number }

/** 묶음 종류: 모든 운동이 한 부위로 같으면 컴파운드, 아니면(부위를 모르면 포함) 슈퍼세트 (플랜 규칙, planEdit.groupKindWithNext 와 같음) */
export function linkKind(items: readonly { exerciseId: string }[], partOf: PartOf): 'superset' | 'compound' {
  const parts = new Set(items.map((i) => partOf(i.exerciseId)));
  return parts.size === 1 && !parts.has(undefined) ? 'compound' : 'superset';
}

/** 건너뛰지 않은 운동의 세트가 모두 끝난 블록 */
export function blockDone(b: WorkoutBlock): boolean {
  return b.items.every((it) => it.skipped || it.sets.every((x) => x.done));
}

/** 운동 중 두 블록을 묶을 수 있는가: 서로 다른 블록, 운동 수 합 4개 이하, 둘 다 안 끝난 블록 */
export function canLinkWorkout(w: Workout, a: number, b: number): boolean {
  const x = w.blocks[a], y = w.blocks[b];
  if (a === b || !x || !y) return false;
  return x.items.length + y.items.length <= GROUP_MAX && !blockDone(x) && !blockDone(y);
}

/** at 부터 count 개 블록을 한 묶음으로 (검사 없음). 휴식값은 첫 블록 기준, 루틴 mergeWithNext 와 같은 기본값 */
function mergeBlocks(w: Workout, at: number, count: number, partOf: PartOf): Workout {
  const group = w.blocks.slice(at, at + count);
  const host = group[0];
  if (!host || group.length < 2) return w;
  const items = group.flatMap((b) => b.items);
  const merged: WorkoutBlock = { kind: linkKind(items, partOf), items, restSec: host.restSec, roundRestSec: host.kind === 'single' ? 120 : host.roundRestSec, transitionSec: host.transitionSec || 10 };
  return { ...w, blocks: [...w.blocks.slice(0, at), merged, ...w.blocks.slice(at + count)] };
}

/**
 * 운동 중 묶기: other 블록을 빼고 host 블록 운동 뒤에 other 운동을 붙인 묶음 하나로 (host 자리).
 * 세트 기록·완료·타이머는 그대로라 steps() 가 아직 안 한 세트부터 번갈아 이어 감. 묶을 수 없으면 w 그대로
 */
export function linkWorkoutBlocks(w: Workout, host: number, other: number, partOf: PartOf): Workout {
  if (!canLinkWorkout(w, host, other)) return w;
  const h = w.blocks[host]!, o = w.blocks[other]!;
  const rest = w.blocks.filter((_, i) => i !== other);
  const at = rest.indexOf(h);
  return mergeBlocks({ ...w, blocks: [...rest.slice(0, at), h, o, ...rest.slice(at + 1)] }, at, 2, partOf);
}

/** 되돌리기용: at 부터 count 개 블록을 다시 묶음으로 (끝난 블록도 허용), timing 을 주면 원래 휴식값·종류로 */
export function relinkWorkoutBlocks(w: Workout, at: number, count: number, partOf: PartOf, timing?: BlockTiming): Workout {
  const next = mergeBlocks(w, at, count, partOf);
  return next === w || !timing ? next : setBlockTiming(next, at, timing);
}

/** 블록 하나의 종류·휴식값만 되돌려 놓음 (세트 기록은 건드리지 않음) */
export function setBlockTiming(w: Workout, bi: number, t: BlockTiming): Workout {
  return { ...w, blocks: w.blocks.map((b, i) => (i === bi ? { ...b, ...t } : b)) };
}

/** 묶음 bi 를 k 번째 운동 뒤에서 둘로 (앞 = 0..k, 뒤 = k+1..). 한 운동만 남은 조각은 일반 블록 (세트 간 휴식 = restFor) */
export function unlinkWorkoutBlockAt(w: Workout, bi: number, k: number, partOf: PartOf, restFor: (exerciseId: string) => number): Workout {
  const b = w.blocks[bi];
  if (!b || b.kind === 'single' || !Number.isInteger(k) || k < 0 || k >= b.items.length - 1) return w;
  const piece = (items: WorkoutItem[]): WorkoutBlock => (items.length === 1
    ? { kind: 'single', items, restSec: restFor(items[0]!.exerciseId), roundRestSec: b.roundRestSec, transitionSec: b.transitionSec }
    : { kind: linkKind(items, partOf), items, restSec: b.restSec, roundRestSec: b.roundRestSec, transitionSec: b.transitionSec });
  return { ...w, blocks: [...w.blocks.slice(0, bi), piece(b.items.slice(0, k + 1)), piece(b.items.slice(k + 1)), ...w.blocks.slice(bi + 1)] };
}

/** 묶음을 운동마다 일반 블록으로 */
export function unlinkWorkoutBlock(w: Workout, bi: number, partOf: PartOf, restFor: (exerciseId: string) => number): Workout {
  const b = w.blocks[bi];
  if (!b || b.kind === 'single' || b.items.length < 2) return w;
  let cur = w;
  for (let j = 0; j < b.items.length - 1; j++) cur = unlinkWorkoutBlockAt(cur, bi + j, 0, partOf, restFor);
  return cur;
}

/** 묶음을 풀어 운동마다 일반 블록으로 */
export function splitBlock(r: Routine, bi: number, restFor: (exerciseId: string) => number): Routine {
  const b = r.blocks[bi];
  if (!b || b.items.length < 2) return r;
  const singles: RoutineBlock[] = b.items.map((i) => ({ kind: 'single', items: [i], restSec: restFor(i.exerciseId), roundRestSec: b.roundRestSec, transitionSec: b.transitionSec }));
  return { ...r, blocks: [...r.blocks.slice(0, bi), ...singles, ...r.blocks.slice(bi + 1)] };
}

/** 루틴 전체 휴식 한 번에 바꾸기 (루틴 기본값) */
export function applyRestToAll(r: Routine, singleRestSec: number, roundRestSec: number): Routine {
  return { ...r, blocks: r.blocks.map((b) => ({ ...b, restSec: singleRestSec, roundRestSec })) };
}

/**
 * 늦게 온 기록을 원래 운동에 합치기: 같은 운동(같은 자리 먼저, 순서를 바꿨으면 다른 블록, D-037)의 아직 안 한 세트를 채우고,
 * 남는 세트가 없으면 뒤에 붙임. 원래 운동에 없는 운동(그사이 교체·삭제)은 맨 뒤에 새 블록으로 (버리지 않음)
 */
export function mergeLate(orig: Workout, copy: Workout): Workout {
  const blocks = orig.blocks.map((b) => ({ ...b, items: b.items.map((i) => ({ ...i, sets: [...i.sets] })) }));
  copy.blocks.forEach((cb, bi) => cb.items.forEach((ci) => {
    const item = findItem(blocks, bi, ci.exerciseId);
    if (!item) {
      if (ci.sets.some((s) => s.done)) blocks.push({ kind: 'single', restSec: cb.restSec, roundRestSec: cb.roundRestSec, transitionSec: cb.transitionSec, items: [{ ...ci, sets: [...ci.sets] }] });
      return;
    }
    for (const s of ci.sets) {
      if (s.doneAt && item.sets.some((x) => x.done && x.doneAt === s.doneAt)) continue; // 이미 있는 세트 (끝낸 시각이 같음)
      const k = item.sets.findIndex((x) => !x.done && x.warmup === s.warmup);
      if (k >= 0) item.sets[k] = s; else item.sets.push(s);
    }
  }));
  return { ...orig, blocks };
}

/**
 * 홈 "최근 운동"에서만 빼기 (D-040). 뺀 운동 ID 목록은 설정(settings.homeHidden)에 둠:
 * 운동 기록 자체를 고치지 않으므로, 다른 기기에서 같은 기록을 고친 것과 부딪혀 고친 내용을 잃는 일이 없음.
 * (설정은 항목 단위로 합쳐짐. 두 기기가 동시에 빼면 한쪽 빼기만 남을 수 있음 = 표시만의 문제)
 */
export function withHidden(list: readonly string[] | undefined, id: string): string[] { const l = list ?? []; return l.includes(id) ? [...l] : [...l, id]; }
export function withoutHidden(list: readonly string[] | undefined, id: string): string[] { return (list ?? []).filter((x) => x !== id); }
/** 홈에서 뺀 기록 표시 글자 (기록 탭 목록·상세, 시험에서도 같이 씀) */
export const HOME_HIDDEN_LABEL = '홈에서 뺌';
/** 홈 "최근 운동" 목록: 뺀 것을 건너뛰고 n개 (history는 최신순) */
export function homeRecent(history: Workout[], hidden: readonly string[] | undefined, n: number): Workout[] {
  const h = new Set(hidden ?? []);
  return history.filter((w) => !h.has(w.id)).slice(0, n);
}