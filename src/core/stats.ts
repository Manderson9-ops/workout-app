/**
 * 기록과 통계 (BLUEPRINT 4.5), 도구 (4.6). 화면과 분리된 순수 함수.
 * - 볼륨 = 무게 × 횟수 (웜업 제외). 맨몸 운동에 무게가 비어 있으면 그날 체중을 씀 (D-002)
 * - 1RM은 Epley 추정 (화면에 "추정" 표시)
 * - 날짜는 기기 현지 시간 기준 (한국 시간)
 */
import type { Workout, SetLog } from './session';
import { epley1RM } from './session';
import { isBodyweight } from './workoutHistory';
import type { Exercise, Part } from './types';
import { PARTS } from './types';

export interface BodyweightEntry { date: string; kg: number }

/** 현지 날짜 'YYYY-MM-DD' */
export function localDate(iso: string | number | Date): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 그 날짜(포함) 이전의 가장 최근 체중 */
export function bodyweightOn(entries: BodyweightEntry[], date: string): number | undefined {
  let best: BodyweightEntry | undefined;
  for (const e of entries) if (e.date <= date && (!best || e.date > best.date)) best = e;
  return best?.kg;
}

/**
 * 운동의 날짜·주 시작일 (0.9.3 성능 관문, 기록 1,000회): 여러 집계가 운동마다 날짜를 다시 계산하지 않게 운동 객체별로 기억.
 * startedAt 이 바뀌면 다시 계산 (객체를 고쳐 써도 안전)
 */
const dayCache = new WeakMap<Workout, { at: string; date: string; week: string }>();
function dayOf(w: Workout): { date: string; week: string } {
  let c = dayCache.get(w);
  if (!c || c.at !== w.startedAt) { const date = localDate(w.startedAt); c = { at: w.startedAt, date, week: weekStart(date) }; dayCache.set(w, c); }
  return c;
}

const workSets = (sets: SetLog[]) => sets.filter((s) => s.done && !s.warmup);

/** 세트 하나의 무게 (맨몸 운동이고 무게가 비었으면 체중) */
function setWeight(s: SetLog, ex: Exercise | undefined, bw: number | undefined): number | undefined {
  if (s.weight !== undefined && s.weight > 0) return s.weight;
  if (isBodyweight(ex) && bw) return bw;
  return s.weight;
}

export interface ExerciseDay { date: string; workoutId: string; sets: number; bestSet?: { weight: number; reps: number }; best1RM?: number; volume: number; maxWeight?: number; seconds?: number }

/** 운동 하나의 날짜별 기록 (오래된 순) */
export function exerciseHistory(workouts: Workout[], exerciseId: string, ex: Exercise | undefined, bw: BodyweightEntry[] = []): ExerciseDay[] {
  const out: ExerciseDay[] = [];
  for (const w of workouts.filter((x) => x.endedAt).sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1))) {
    const date = localDate(w.startedAt);
    const bwKg = bodyweightOn(bw, date);
    const sets = w.blocks.flatMap((b) => b.items.filter((i) => i.exerciseId === exerciseId).flatMap((i) => workSets(i.sets)));
    if (!sets.length) continue;
    let volume = 0, best1RM: number | undefined, bestSet: ExerciseDay['bestSet'], maxWeight: number | undefined, seconds = 0;
    for (const s of sets) {
      const kg = setWeight(s, ex, bwKg);
      if (s.seconds) seconds += s.seconds;
      if (kg === undefined || !s.reps) continue;
      volume += kg * s.reps;
      const orm = epley1RM(kg, s.reps);
      if (best1RM === undefined || orm > best1RM) { best1RM = orm; bestSet = { weight: kg, reps: s.reps }; }
      if (maxWeight === undefined || kg > maxWeight) maxWeight = kg;
    }
    out.push({ date, workoutId: w.id, sets: sets.length, volume: Math.round(volume * 10) / 10, ...(best1RM !== undefined ? { best1RM, bestSet } : {}), ...(maxWeight !== undefined ? { maxWeight } : {}), ...(seconds ? { seconds } : {}) });
  }
  return out;
}

export interface WorkoutSummary { id: string; name: string; date: string; durationSec: number; plannedSec?: number; workSets: number; volume: number; parts: Partial<Record<Part, number>> }

export interface PvaRow { label: string; plannedMin: number; actualMin: number }
/** 분 표시: 10분 미만은 소수 한 자리(짧은 운동이 0으로 사라지지 않게), 그 이상은 정수 */
export function minutesLabel(sec: number): number { const m = sec / 60; return m < 10 ? Math.round(m * 10) / 10 : Math.round(m); }
/**
 * 예상 대비 실제 그래프 막대 (오래된 것 → 최근). plannedVsActual 과 같은 운동만 센다(예상 있음, 시간 > 0, 완료 세트 > 0).
 * 같은 날 운동이 여러 번이면 라벨 뒤에 순번(10/7 ②)을 붙여 겹치지 않게 한다. sums 는 최신순.
 */
export function plannedVsActualRows(sums: WorkoutSummary[], last = 8): PvaRow[] {
  const xs = sums.filter((x) => x.plannedSec && x.durationSec > 0 && x.workSets > 0).slice(0, last).reverse();
  const perDate = new Map<string, number>();
  for (const x of xs) perDate.set(x.date, (perDate.get(x.date) ?? 0) + 1);
  const seen = new Map<string, number>();
  const circ = '①②③④⑤⑥⑦⑧⑨';
  return xs.map((x) => {
    const k = (seen.get(x.date) ?? 0) + 1; seen.set(x.date, k);
    const md = `${Number(x.date.slice(5, 7))}/${Number(x.date.slice(8))}`;
    return { label: (perDate.get(x.date)! > 1 ? `${md} ${circ[k - 1] ?? k}` : md), plannedMin: minutesLabel(x.plannedSec!), actualMin: minutesLabel(x.durationSec) };
  });
}

export function summarize(w: Workout, byId: Map<string, Exercise>, bw: BodyweightEntry[] = []): WorkoutSummary {
  const date = localDate(w.startedAt);
  const bwKg = bodyweightOn(bw, date);
  let volume = 0, n = 0;
  const parts: Partial<Record<Part, number>> = {};
  for (const b of w.blocks) for (const it of b.items) {
    const ex = byId.get(it.exerciseId);
    for (const s of workSets(it.sets)) {
      n++;
      if (ex) parts[ex.part] = (parts[ex.part] ?? 0) + 1;
      const kg = setWeight(s, ex, bwKg);
      if (kg !== undefined && s.reps) volume += kg * s.reps;
    }
  }
  const end = w.endedAt ?? w.startedAt;
  return { id: w.id, name: w.name, date, durationSec: Math.max(0, Math.round((Date.parse(end) - Date.parse(w.startedAt)) / 1000)), ...(w.plannedSec ? { plannedSec: w.plannedSec } : {}), workSets: n, volume: Math.round(volume), parts };
}

/** 주의 시작(일요일) 날짜. 앱 전체가 일~토 주 기준 (D-054) */
export function weekStart(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(y!, m! - 1, d!);
  dt.setDate(dt.getDate() - dt.getDay()); // 일=0
  return localDate(dt);
}

/** 날짜 'YYYY-MM-DD'에 n일을 더한 날짜 (음수 가능) */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return localDate(new Date(y!, m! - 1, d! + n));
}

/** 운동 시간 문구 (기록 탭 전체 공통): 60초 미만 "N초", 1시간 미만 "N분", 이상 "N시간 M분" (M이 0이면 "N시간"). 분을 먼저 반올림한 뒤 나눠서 "1:60" 같은 올림 오류가 없음 */
export function durText(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s === 0) return '0분';
  if (s < 60) return `${s}초`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}분`;
  const hh = (n: number) => n.toLocaleString('ko-KR'); // 1,000시간 이상은 쉼표
  return m % 60 ? `${hh(Math.floor(m / 60))}시간 ${m % 60}분` : `${hh(m / 60)}시간`;
}

/** durText 를 숫자·단위 쌍으로 (큰 숫자 + 작은 단위 표시용, D-055). 글자를 이으면 durText 와 같음(띄어쓰기 제외) */
export function durParts(sec: number): [number | string, string][] {
  const s = Math.max(0, Math.round(sec));
  if (s === 0) return [[0, '분']];
  if (s < 60) return [[s, '초']];
  const m = Math.round(s / 60);
  if (m < 60) return [[m, '분']];
  const hh = (n: number): number | string => (n >= 1000 ? n.toLocaleString('ko-KR') : n);
  return m % 60 ? [[hh(Math.floor(m / 60)), '시간'], [m % 60, '분']] : [[hh(m / 60), '시간']];
}

/** 통계에 셈하는 운동: 끝났고 완료한 작업 세트가 하나 이상 (D-054). 세트 0개 운동은 기록 목록에만 흐리게 보임 */
export function isCountedWorkout(w: Workout): boolean {
  return !!w.endedAt && w.blocks.some((b) => b.items.some((i) => workSets(i.sets).length > 0));
}

export interface WeekSummary { count: number; sets: number; volume: number; durationSec: number; days: Set<string> }

/** 그 주(weekStartDate = 일요일)의 끝난 운동 합계: 운동 수, 작업 세트, 볼륨, 운동 시간(초), 운동한 날짜들. throughDate를 주면 그 날짜까지만 (지난주 같은 요일까지 비교용). 완료 세트 0 운동은 뺌 */
export function weekSummary(workouts: Workout[], byId: Map<string, Exercise>, weekStartDate: string, bw: BodyweightEntry[] = [], throughDate?: string): WeekSummary {
  const out: WeekSummary = { count: 0, sets: 0, volume: 0, durationSec: 0, days: new Set() };
  const ws = weekStart(weekStartDate);
  for (const w of workouts) {
    if (!isCountedWorkout(w)) continue;
    const { date, week } = dayOf(w);
    if (week !== ws || (throughDate && date > throughDate)) continue;
    const s = summarize(w, byId, bw);
    out.count++; out.sets += s.workSets; out.volume += s.volume; out.durationSec += s.durationSec; out.days.add(date);
  }
  return out;
}

export interface ExerciseLine { exerciseId: string; name: string; sets: number; best?: string }

/** 한 운동 항목의 "최고" 세트 문구: 무게가 있으면 가장 무거운 세트 (같으면 횟수 많은 쪽) "12kg × 2회", 무게 없으면 "12회", 시간 운동은 "60초". 완료 작업 세트가 없으면 undefined */
export function bestSetLabel(sets: SetLog[]): string | undefined {
  const ws = workSets(sets);
  if (!ws.length) return undefined;
  const timed = ws.filter((s) => s.seconds);
  if (timed.length) return `${Math.max(...timed.map((s) => s.seconds!))}초`;
  const weighted = ws.filter((s) => s.weight !== undefined && s.weight > 0);
  if (weighted.length) {
    const b = weighted.reduce((a, s) => (s.weight! > a.weight! || (s.weight === a.weight && (s.reps ?? 0) > (a.reps ?? 0)) ? s : a));
    return b.reps ? `${b.weight}kg × ${b.reps}회` : `${b.weight}kg`;
  }
  const reps = Math.max(...ws.map((s) => s.reps ?? 0));
  return reps > 0 ? `${reps}회` : undefined;
}

/** 운동 기록의 종목별 줄 (완료한 작업 세트가 있는 종목만, 기록 순서) */
export function exerciseLines(w: Workout, byId: Map<string, Exercise>): ExerciseLine[] {
  const out: ExerciseLine[] = [];
  for (const b of w.blocks) for (const it of b.items) {
    const n = workSets(it.sets).length;
    if (!n) continue;
    const best = bestSetLabel(it.sets);
    out.push({ exerciseId: it.exerciseId, name: byId.get(it.exerciseId)?.name_ko ?? it.exerciseId, sets: n, ...(best ? { best } : {}) });
  }
  return out;
}

/** 부위별 주간 작업 세트 수 (끝난 운동, 운동의 기본 부위 기준). 최근 weeks 주, 오래된 순 */
export function weeklyPartSets(workouts: Workout[], byId: Map<string, Exercise>, today: string, weeks = 4): { week: string; parts: Record<Part, number>; total: number }[] {
  const starts: string[] = [];
  let cur = weekStart(today);
  for (let i = 0; i < weeks; i++) {
    starts.unshift(cur);
    const [y, m, d] = cur.split('-').map(Number);
    cur = localDate(new Date(y!, m! - 1, d! - 7));
  }
  return starts.map((week) => {
    const parts = Object.fromEntries(PARTS.map((p) => [p, 0])) as Record<Part, number>;
    for (const w of workouts) {
      if (!w.endedAt || dayOf(w).week !== week) continue;
      for (const b of w.blocks) for (const it of b.items) {
        const ex = byId.get(it.exerciseId);
        if (ex) parts[ex.part] += workSets(it.sets).length;
      }
    }
    return { week, parts, total: PARTS.reduce((s, p) => s + parts[p], 0) };
  });
}

/**
 * 기록 탭 부위 창 (D-055 3단계, Fitbod 식): 그 주(일~토)에 그 부위(운동의 주 부위)로 한 운동·작업 세트·최고 세트.
 * weeklyPartSets 와 같은 기준 (끝난 운동, 완료한 작업 세트, 웜업 제외) → 막대 숫자와 합이 같음
 */
export interface PartWeekRow { date: string; workoutId: string; workoutName: string; exerciseId: string; name: string; sets: number; best?: string }
export function partWeekDetail(workouts: Workout[], byId: Map<string, Exercise>, weekStartDate: string, part: Part): PartWeekRow[] {
  const out: PartWeekRow[] = [];
  for (const w of workouts) {
    if (!w.endedAt || weekStart(localDate(w.startedAt)) !== weekStartDate) continue;
    for (const b of w.blocks) for (const it of b.items) {
      const ex = byId.get(it.exerciseId);
      const n = workSets(it.sets).length;
      if (!ex || ex.part !== part || !n) continue;
      out.push({ date: localDate(w.startedAt), workoutId: w.id, workoutName: w.name, exerciseId: it.exerciseId, name: ex.name_ko, sets: n, ...(bestSetLabel(it.sets) ? { best: bestSetLabel(it.sets)! } : {}) });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** 달력: 그 달의 날짜별 운동 수 (끝난 운동) */
export function monthDays(workouts: Workout[], year: number, month: number): Map<number, number> {
  const out = new Map<number, number>();
  for (const w of workouts) {
    if (!isCountedWorkout(w)) continue;
    const d = new Date(w.startedAt);
    if (d.getFullYear() === year && d.getMonth() + 1 === month) out.set(d.getDate(), (out.get(d.getDate()) ?? 0) + 1);
  }
  return out;
}

/** 연속 운동 주 (이번 주 포함, 한 번이라도 운동한 주가 이어진 수) */
export function weekStreak(workouts: Workout[], today: string): number {
  const weeks = new Set(workouts.filter((w) => isCountedWorkout(w) && dayOf(w).date <= today).map((w) => dayOf(w).week)); // 오늘 뒤 날짜 기록은 안 셈 (합계와 같음)
  let n = 0;
  let cur = weekStart(today);
  if (!weeks.has(cur)) { const [y, m, d] = cur.split('-').map(Number); cur = localDate(new Date(y!, m! - 1, d! - 7)); } // 이번 주는 아직 안 했어도 끊긴 것 아님
  while (weeks.has(cur)) { n++; const [y, m, d] = cur.split('-').map(Number); cur = localDate(new Date(y!, m! - 1, d! - 7)); }
  return n;
}

// ---------- 도구 (4.6) ----------

const biggerFirst = (a: number[], b: number[]) => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i]! > b[i]!; return false; };
export interface PlateResult { perSide: number[]; achieved: number; remainder: number }
export const ONE_RM_MAX_REPS = 12;
export const PLATE_MAX_KG = 500;
/**
 * 원판 계산: 목표 무게를 만들기 위해 한쪽에 끼울 원판 (큰 것부터).
 * 가진 원판으로 **정확히** 만들 수 있으면 원판 수가 가장 적은 조합, 안 되면 목표 아래에서 가장 가까운 무게.
 * (큰 것부터 채우는 방식은 [15, 10]으로 한쪽 20kg을 못 찾는 문제가 있어 동적 계획법으로 모든 조합을 봄)
 * plates: 쓸 수 있는 원판 무게, pairs: 원판별 쌍 개수 (없으면 무제한)
 */
export function plateCalc(target: number, bar: number, plates: number[] = [25, 20, 15, 10, 5, 2.5, 1.25], pairs?: Record<string, number>): PlateResult {
  const U = 0.25; // 계산 단위 kg (1.25·2.5·0.5 원판 모두 정수로)
  // 목표는 PLATE_MAX_KG까지만 계산 (잘못 친 10000kg에 화면이 멈추지 않게)
  const side = Math.floor(((Math.min(target, PLATE_MAX_KG) - bar) / 2) / U + 1e-9);
  // 목표가 바 무게 이하: 원판 없음. remainder가 음수면 바만으로도 목표보다 무거움
  if (side <= 0) return { perSide: [], achieved: bar, remainder: Math.round((target - bar) * 100) / 100 };
  // 한쪽에 쓸 수 있는 원판 목록 (쌍 개수만큼, 한쪽 목표를 넘지 않는 만큼만)
  const items: number[] = [];
  // 0.25kg 단위로 딱 떨어지는 원판만 (0.1kg 같은 값은 무한 반복을 막기 위해 제외)
  for (const p of [...new Set(plates)].filter((p) => p >= U && Math.abs(p / U - Math.round(p / U)) < 1e-9).sort((a, b) => b - a)) {
    const u = Math.round(p / U);
    const n = Math.min(pairs?.[String(p)] ?? Infinity, Math.floor(side / u));
    for (let i = 0; i < n; i++) items.push(u);
  }
  // best[w] = 한쪽 무게 w를 만드는 최소 원판 수, from[w] = 마지막에 넣은 원판 (0/1 배낭)
  const best = new Array<number>(side + 1).fill(Infinity); best[0] = 0;
  const pick: number[][] = Array.from({ length: side + 1 }, () => []);
  for (const u of items) {
    for (let w = side; w >= u; w--) {
      const n = best[w - u]! + 1;
      if (n > best[w]!) continue;
      const cand = [...pick[w - u]!, u].sort((a, b) => b - a);
      // 원판 수가 같으면 큰 원판 먼저인 조합 (25+15를 20+20보다 먼저: 끼우고 빼기 쉬움, 헬스장 관례)
      if (n < best[w]! || biggerFirst(cand, pick[w]!)) { best[w] = n; pick[w] = cand; }
    }
  }
  let w = side; while (w > 0 && best[w] === Infinity) w--;
  const perSide = pick[w]!.map((u) => u * U).sort((a, b) => b - a);
  const achieved = Math.round((bar + 2 * perSide.reduce((s, x) => s + x, 0)) * 100) / 100;
  return { perSide, achieved, remainder: Math.round((target - achieved) * 100) / 100 };
}

/**
 * 1RM 계산기: Epley 추정과 %별 무게. 100% 줄은 추정값 그대로, 나머지는 2.5kg 단위 반올림.
 * Epley는 1~12회 정도에서만 믿을 만해서 그보다 많은 횟수는 reliable=false (화면에 경고)
 */
export function oneRMTable(weight: number, reps: number): { oneRM: number; reliable: boolean; rows: { pct: number; kg: number; reps: number }[] } {
  const oneRM = epley1RM(weight, reps);
  const rows = [100, 95, 90, 85, 80, 75, 70, 65, 60, 50].map((pct) => {
    const kg = pct === 100 ? oneRM : Math.round((oneRM * pct) / 100 / 2.5) * 2.5;
    // Epley 역산: 이 무게로 할 수 있는 대략의 횟수
    const r = pct >= 100 ? 1 : Math.max(1, Math.round(30 * (100 / pct - 1)));
    return { pct, kg, reps: r };
  });
  return { oneRM, reliable: reps >= 1 && reps <= ONE_RM_MAX_REPS, rows };
}

/** 주별 총 볼륨·작업 세트·운동 수 (최근 weeks 주, 오래된 순). 볼륨 추이 그래프용 */
export function weeklyTotals(workouts: Workout[], byId: Map<string, Exercise>, today: string, weeks = 8, bw: BodyweightEntry[] = []): { week: string; volume: number; sets: number; count: number }[] {
  const starts: string[] = [];
  let cur = weekStart(today);
  for (let i = 0; i < weeks; i++) {
    starts.unshift(cur);
    const [y, m, d] = cur.split('-').map(Number);
    cur = localDate(new Date(y!, m! - 1, d! - 7));
  }
  const out = new Map(starts.map((w) => [w, { week: w, volume: 0, sets: 0, count: 0 }]));
  for (const w of workouts) {
    if (!isCountedWorkout(w)) continue;
    const row = out.get(dayOf(w).week);
    if (!row) continue;
    const s = summarize(w, byId, bw);
    row.volume += s.volume; row.sets += s.workSets; row.count++;
  }
  return [...out.values()];
}

/** 예상 대비 실제 시간: 예상이 있는 끝난 운동들의 평균 차이(초, +면 더 오래 걸림)와 개수 */
export function plannedVsActual(sums: WorkoutSummary[], last = 10): { n: number; avgDiffSec: number; avgRatio: number } | undefined {
  const xs = sums.filter((x) => x.plannedSec && x.durationSec > 0 && x.workSets > 0).slice(0, last); // 완료 세트 0 운동은 제외 (D-054)
  if (!xs.length) return undefined;
  const avgDiffSec = Math.round(xs.reduce((s, x) => s + (x.durationSec - x.plannedSec!), 0) / xs.length);
  const avgRatio = Math.round((xs.reduce((s, x) => s + x.durationSec / x.plannedSec!, 0) / xs.length) * 100) / 100;
  return { n: xs.length, avgDiffSec, avgRatio };
}

// ---- D-082 훈련 부하 (SPEC #5): 최근 7일 작업 세트 ÷ 4주 평균. 계산식 정본 = docs/mockups/records/SPEC.md ----

export type LoadZone = 'low' | 'ok' | 'warn' | 'bad';

/** 날짜별 작업 세트 수: 센 운동만, 현지 날짜, 오늘까지. 완료했고 웜업이 아닌 세트는 맨몸·시간 운동도 1세트 */
export function dailyWorkSets(workouts: Workout[], byId: Map<string, Exercise>, today: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const w of workouts) {
    if (!isCountedWorkout(w)) continue;
    const { date } = dayOf(w);
    if (date > today) continue;
    out.set(date, (out.get(date) ?? 0) + summarize(w, byId).workSets);
  }
  return out;
}

/** 달력 날짜 차이 (b − a) */
function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by!, bm! - 1, bd!) - Date.UTC(ay!, am! - 1, ad!)) / 86400000);
}

/** day 의 부하 비율 (원래 값). 첫 기록일부터 21일이 안 됐으면 null, 4주 합이 0 이면 0. 분모는 쉰 날을 포함한 달력 날 수(최대 28) */
export function loadRatio(daily: Map<string, number>, first: string, day: string): number | null {
  const nd = Math.min(28, daysBetween(first, day) + 1);
  if (nd < 21) return null;
  let a7 = 0, c = 0;
  for (let i = 0; i < nd; i++) {
    const v = daily.get(addDays(day, -i)) ?? 0;
    if (i < 7) a7 += v;
    c += v;
  }
  return c === 0 ? 0 : a7 / (c / (nd / 7));
}

/** 화면 값: 소수 둘째 자리 (0.625 → 0.63). Math.round(v*100)/100 은 부동소수 때문에 틀릴 수 있어 toFixed 로 */
export const loadVd = (v: number): number => Number(v.toFixed(2));

/** 구간은 화면 값(vd)으로: 0.8 미만 / 1.3 이하 / 1.5 이하 / 그 위 */
export function loadZone(vd: number): LoadZone {
  return vd < 0.8 ? 'low' : vd <= 1.3 ? 'ok' : vd <= 1.5 ? 'warn' : 'bad';
}

export interface LoadHidden { show: false; histDays: number; nd: number }
export interface LoadShown {
  show: true; histDays: number; nd: number;
  /** 오늘 화면 값·구간 */
  vd: number; zone: LoadZone;
  /** 오늘까지 7일 작업 세트 */
  last7: number;
  /** 지난주 같은 요일 화면 값 (없으면 null) */
  prevVd: number | null;
  /** 오늘−6 … 오늘 날짜와 비율(원래 값, 없는 날 null), 각각 7일 전 비율 */
  days: string[]; rs: (number | null)[]; rp: (number | null)[];
  /** 점 그래프 세로 범위 */
  lo: number; hi: number;
  /** 띠 위 표시 위치(%) = min(100, vd/2·100) */
  mk: number;
}
export type LoadView = LoadHidden | LoadShown;

/** 훈련 부하 카드 값 한 번에. first = 첫 기록일(period.ts firstRecordDate, 없으면 null) */
export function loadView(workouts: Workout[], byId: Map<string, Exercise>, today: string, first: string | null): LoadView {
  if (first === null) return { show: false, histDays: 0, nd: 0 };
  const histDays = daysBetween(first, today) + 1;
  const nd = Math.min(28, histDays);
  if (histDays < 21) return { show: false, histDays, nd };
  const daily = dailyWorkSets(workouts, byId, today);
  const v = loadRatio(daily, first, today) ?? 0;
  const vd = loadVd(v);
  let last7 = 0;
  for (let i = 0; i < 7; i++) last7 += daily.get(addDays(today, -i)) ?? 0;
  const pv = loadRatio(daily, first, addDays(today, -7));
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const rs = days.map((d) => loadRatio(daily, first, d));
  const rp = days.map((d) => loadRatio(daily, first, addDays(d, -7)));
  const seen = [...rs, ...rp].filter((x): x is number => x !== null);
  let lo = Math.max(0, Math.floor((Math.min(...seen) - 0.15) * 10) / 10), hi = Math.ceil((Math.max(...seen) + 0.15) * 10) / 10;
  if (hi - lo < 0.6) { lo = Math.max(0, Math.round(((hi + lo) / 2 - 0.3) * 10) / 10); hi = Number((lo + 0.6).toFixed(1)); }
  return { show: true, histDays, nd, vd, zone: loadZone(vd), last7, prevVd: pv === null ? null : loadVd(pv), days, rs, rp, lo, hi, mk: Math.min(100, vd / 2 * 100) };
}
