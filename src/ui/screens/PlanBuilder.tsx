import { lsGet, lsSet, lsRemove, scopedKey } from '../appName';
import { useEffect, useRef, useState, useMemo } from 'preact/hooks';
import { Fragment } from 'preact';
import type { ComponentChildren } from 'preact';
import type { AppState } from '../store';
import { catalog, templates } from '../catalog';
import { historyOf, activeOf } from '../store';
import { useToastHold } from '../toastHold';
import { recoveryByPart, busyParts, agoText, topicJosa, withGwa } from '../../core/recovery';
import { generatePlan } from '../../core/planner';
import { diag } from '../diag';
import type { Plan, PlanBlock, PlanItem, PlanRequest, Priority, Grouping } from '../../core/planner';
import { PARTS } from '../../core/types';
import type { Part, BuiltExercise } from '../../core/types';
import { GRADES } from '../../core/version';
import type { Grade } from '../../core/version';
import { resolveGrade } from '../../core/exercises';
import { DEFAULT_TIME, blockTime, targetReps, warmupFor } from '../../core/time';
import type { TimedBlock } from '../../core/time';
import { GradeBadge, ExercisePicker, Sheet, ToastPortal, mmss, Labeled, MiniStepper, Metric } from '../components';
import type { StepBtn } from '../components';
import { ScreenHeader } from '../header';
import { savePlanAsRoutine, startRoutine } from '../actions';
import { go } from '../nav';
import { focusField } from '../formError';
import { useDragSort } from '../dragSort';
import { BodyMap } from '../bodyMapView';
import { PartSheet } from '../prioritySheet';
import { togglePart as togglePartForm, setPartPriority, resolveEquipmentForPreset, EQUIPMENT_PRESETS } from '../../core/planForm';
import type { EquipmentPreset } from '../../core/planForm';
import { SESSION_CAP, MAX_SETS_BY_LEVEL } from '../../core/volume';
import { stepSets, stepReps, moveBlock, moveBlockTo, addBlock, regenerateWithLocks, groupKindWithNext, mergeWithNextBlock, splitPlanBlock, splitPlanBlockAt, bulkSets, bulkReps, addToGroup, stepRoundRest, stepTransition, GROUP_MAX, ROUND_REST_MIN, ROUND_REST_MAX, ROUND_REST_STEP, TRANSITION_MIN, TRANSITION_MAX, TRANSITION_STEP, rangeText, changedCount, KEEP_ALL, SETS_MIN, SETS_MAX, REPS_MIN, REPS_MAX, SECS_MIN, SECS_MAX } from '../../core/planEdit';
import { AddCustom } from './Exercises';
import { Icon } from '../icons';

const PR_LABEL: Record<Priority, string> = { high: '높음', normal: '보통', low: '낮음' };
const KEY = 'planBuilder.v1';
const PLAN_KEY = 'planBuilder.plan';
const LOCK_KEY = 'planBuilder.locks';

interface Form { parts: Partial<Record<Part, Priority>>; order: Part[]; minGrade: Grade; minutes?: number; groupings: Grouping[]; prefer: boolean; equipPreset?: EquipmentPreset }
const loadForm = (): Form => {
  try { const f = JSON.parse(lsGet(KEY) ?? ''); if (f?.order) return { equipPreset: 'all', ...f }; } catch { /* 처음 */ }
  return { parts: {}, order: [], minGrade: 'B', minutes: 60, groupings: ['superset'], prefer: false, equipPreset: 'all' };
};

/** 화면에서 세트·교체·삭제로 바꾼 뒤 시간 다시 계산 */
export function recompute(plan: Plan, all: BuiltExercise[]): Plan {
  const byId = new Map(all.map((e) => [e.id, e]));
  const blocks = plan.blocks.filter((b) => b.items.length).map((b): PlanBlock => {
    const kind = b.items.length === 1 ? 'single' : b.kind;
    const restSec = kind === 'single' ? (b.restSec ?? (byId.get(b.items[0]!.exerciseId)?.mechanics === 'compound' ? plan.rest.compound : plan.rest.isolation)) : undefined;
    const tb: TimedBlock = kind === 'single'
      ? { kind: 'single', items: b.items.map((i) => ({ exercise: byId.get(i.exerciseId)!, sets: i.sets, reps: i.reps, seconds: i.seconds })), rest: restSec }
      : { kind: 'group', items: b.items.map((i) => ({ exercise: byId.get(i.exerciseId)!, sets: i.sets, reps: i.reps, seconds: i.seconds })), roundRest: b.roundRestSec ?? plan.rest.round, transition: b.transitionSec };
    const out: PlanBlock = { ...b, kind, timeSec: blockTime(tb) };
    if (kind === 'single') out.restSec = restSec; // 라운드 후 휴식·전환은 지움 없이 둠: 풀었다 다시 묶을 때 되살림 (시간 계산엔 안 쓰임)
    return out;
  });
  const est = plan.warmup.seconds + blocks.reduce((t, b) => t + b.timeSec, 0) + Math.max(0, blocks.length - 1) * (DEFAULT_TIME.betweenRestSec + DEFAULT_TIME.moveSec);
  return { ...plan, blocks, estimatedSec: est };
}

export function PlanBuilder({ s }: { s: AppState }) {
  const all = catalog(s.custom);
  const byId = new Map(all.map((e) => [e.id, e]));
  // D-057: 고른 부위 중 회복 중으로 추정되는 부위 안내 (막지 않음)
  const recNow = Math.floor(Date.now() / 60_000);
  const rec = useMemo(() => recoveryByPart(historyOf(s), byId, Date.now()), [s.workouts, all, recNow]);
  const [f, setF] = useState<Form>(loadForm);
  // 만든 플랜은 다른 화면에 다녀와도 남도록 sessionStorage에 보관
  const [plan, setPlanRaw] = useState<Plan | null>(() => { try { return JSON.parse(sessionStorage.getItem(scopedKey(PLAN_KEY)) ?? 'null'); } catch { return null; } });
  const setPlan = (p: Plan | null) => { setPlanRaw(p); if (p) sessionStorage.setItem(scopedKey(PLAN_KEY), JSON.stringify(p)); else sessionStorage.removeItem(scopedKey(PLAN_KEY)); };
  const [locks, setLocksRaw] = useState<Set<string>>(() => new Set(JSON.parse(sessionStorage.getItem(scopedKey(LOCK_KEY)) ?? '[]') as string[]));
  const setLocks = (l: Set<string>) => { setLocksRaw(l); sessionStorage.setItem(scopedKey(LOCK_KEY), JSON.stringify([...l])); };
  const [viewMode, setViewMode] = useState<'summary' | 'detail'>('summary');
  const [addCustomOpen, setAddCustomOpen] = useState(false);
  const [picker, setPicker] = useState<{ b: number; i: number } | null>(null);
  const [adding, setAdding] = useState(false);
  const [groupAdd, setGroupAdd] = useState<number | null>(null); // 묶음에 운동 추가 중인 블록 번호 (D-051)
  // 고르기 창을 연 버튼 (교체·운동 추가·묶음에 추가). 창이 직접 추가 창 때문에 잠시 내려갔다 올라오거나 추가로 끝나도 닫힐 때 초점을 여기로
  const openerRef = useRef<{ el: HTMLElement | null; key: string }>({ el: null, key: '' });
  const rememberOpener = (key: string, e: Event) => { openerRef.current = { el: e.currentTarget as HTMLElement, key }; };
  const opener = (): HTMLElement | null => {
    const o = openerRef.current;
    if (o.el?.isConnected) return o.el;
    return [...document.querySelectorAll<HTMLElement>('[data-opener]')].find((x) => x.dataset.opener === o.key && x.offsetParent !== null) ?? null;
  };
  const customOpenRef = useRef(false);
  customOpenRef.current = addCustomOpen;
  // 직접 추가 창이 열려 고르기 창이 내려가는 순간에는 초점을 옮기지 않음 (null = 그대로)
  const pickerReturn = () => (customOpenRef.current ? null : opener());
  const [pq, setPq] = useState(''); // 고르기 창 검색어: 직접 추가 창을 다녀와도 유지
  const refocus = useRef(false);
  const [moved, setMoved] = useState<{ key: string; d: -1 | 1; msg: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [groupMsg, setGroupMsg] = useState('');
  const flip = useRef(false); // 같은 안내가 반복돼도 다시 읽히게 보이지 않는 글자를 번갈아 붙임 (dragSort와 같은 방식)
  const pendingFocus = useRef<string | null>(null); // 묶음에 운동을 추가한 뒤 초점을 줄 버튼의 aria-label
  // 블록 끌어서 순서 바꾸기 (D-037). ↑↓ 버튼과 같은 결과
  const dnd = useDragSort(plan?.blocks.length ?? 0, (from, to) => {
    if (!plan) return;
    const next = moveBlockTo(plan, from, to);
    if (next !== plan) { setMoved(null); setGroupMsg(''); setPlan(recompute(next, all)); }
  }, (i) => plan?.blocks[i]?.items.map((it) => it.name).join(' + ') ?? '');
  const [name, setName] = useState('');
  const [showReasons, setShowReasons] = useState(true);
  const [tpl, setTpl] = useState('');
  const update = (p: Partial<Form>) => { const n = { ...f, ...p }; setF(n); lsSet(KEY, JSON.stringify(n)); };

  // D-043: 부위는 켜기/끄기만 (켜면 우선순위 '높음'), 우선순위는 고른 부위의 선택 상자로. 고른 순서(같은 우선순위의 앞뒤)는 유지
  const togglePart = (p: Part) => { const n = togglePartForm(f, p); update({ parts: n.parts, order: n.order }); };
  const setPriority = (p: Part, pr: Priority) => update({ parts: setPartPriority(f, p, pr).parts });
  // D-047: 부위를 누르면 (처음이면 '높음'으로 고르고) 우선순위 창을 연다. 빼기는 창에서
  const [partSheet, setPartSheet] = useState<Part | null>(null);
  const openPart = (p: Part) => { if (!f.parts[p]) togglePart(p); setPartSheet(p); };
  const request = (form: Form = f): PlanRequest => ({
    parts: form.order.filter((p) => form.parts[p]).map((p) => ({ part: p, priority: form.parts[p]! })),
    level: s.settings.level, minGrade: form.minGrade, targetMinutes: form.minutes, groupings: form.groupings,
    groupingPreference: form.prefer ? 'prefer' : 'when_needed',
    equipment: resolveEquipmentForPreset(form.equipPreset ?? 'all', s.settings.equipment),
    excluded: [...s.meta.values()].filter((m) => m.excluded).map((m) => m.exerciseId),
    favorites: [...s.meta.values()].filter((m) => m.favorite).map((m) => m.exerciseId),
    userGrades: Object.fromEntries([...s.meta.values()].filter((m) => m.userGrade).map((m) => [m.exerciseId, m.userGrade!])),
    recent: s.workouts.filter((w) => w.endedAt && Date.now() - Date.parse(w.endedAt) < 14 * 86400000).flatMap((w) => w.blocks.flatMap((b) => b.items.map((i) => i.exerciseId))),
  });
  const generate = (keepLocks = false, form: Form = f) => {
    const req = request(form);
    setGroupMsg('');
    const t0 = performance.now();
    let p: Plan;
    if (keepLocks && plan) {
      // 잠긴 운동은 바꾼 횟수·초까지 유지, 고르지 않은 부위에서 직접 추가한 운동도 남김 (D-015, D-036)
      p = recompute(regenerateWithLocks(plan, locks, req, (r) => generatePlan(r, all)), all);
      const ids = new Set(p.blocks.flatMap((b) => b.items.map((i) => i.exerciseId)));
      if ([...locks].some((id) => !ids.has(id))) setLocks(new Set([...locks].filter((id) => ids.has(id))));
    } else { setLocks(new Set()); p = generatePlan(req, all); }
    diag('plan', { v: performance.now() - t0 });
    const noop = !!plan && p.reasons[0] === KEEP_ALL;
    setPlan(p);
    if (!plan) setViewMode('summary');
    if (noop) setShowReasons(true); // 그대로 둔 이유가 보이게
    else setName(defaultName(req));
  };
  // D-041: 목표보다 짧을 때 제안 부위를 '보통'으로 더해 바로 다시 만듦 (잠금은 유지)
  const addPartAndGenerate = (p: Part) => {
    const n: Form = { ...f, parts: { ...f.parts, [p]: 'normal' }, order: [...f.order.filter((x) => x !== p), p] };
    update(n);
    generate(locks.size > 0, n);
  };
  const defaultName = (req: PlanRequest) => `${req.parts.map((p) => p.part).join('+')}${req.targetMinutes ? ` ${req.targetMinutes}분` : ''}`;
  const applyTemplate = (id: string, day: number) => {
    const t = templates.find((x) => x.id === id)!;
    const d = t.days[day]!;
    const prio = (k: number): Priority => (d.length <= 2 ? (k === 0 ? 'high' : 'normal') : k < Math.ceil(d.length / 3) ? 'high' : k < Math.ceil((2 * d.length) / 3) ? 'normal' : 'low');
    update({ parts: Object.fromEntries(d.map((p, k) => [p, prio(k)])), order: [...d] });
  };
  /** 방금 직접 추가한 운동은 아직 화면의 운동 목록(all)에 없으므로 extra 로 넘겨 다시 셈에 쓴다 */
  const withExtra = (e?: BuiltExercise) => (e && !all.some((x) => x.id === e.id) ? [...all, e] : all);
  const editItem = (bi: number, ii: number, fn: (i: PlanItem) => PlanItem | null, extra?: BuiltExercise) => {
    if (!plan) return;
    setGroupMsg('');
    const old = plan.blocks[bi]!.items[ii]!;
    const blocks = plan.blocks.map((b, x) => x !== bi ? b : { ...b, items: b.items.map((it, y) => (y === ii ? fn(it) : it)).filter((it): it is PlanItem => !!it) });
    const next = recompute({ ...plan, blocks }, withExtra(extra));
    setPlan(next);
    // 지우거나 바꾼 운동의 잠금은 정리
    const still = new Set(next.blocks.flatMap((b) => b.items.map((i) => i.exerciseId)));
    if (locks.has(old.exerciseId) && !still.has(old.exerciseId)) { const n = new Set(locks); n.delete(old.exerciseId); setLocks(n); }
  };
  // D-051: 일괄·묶음 고치기. 바뀐 게 없으면(끝값) 아무것도 안 함
  const applyEdit = (next: Plan, msg: string, extra?: BuiltExercise): Plan | null => {
    if (!plan || next === plan) return null;
    const after = recompute(next, withExtra(extra));
    setMoved(null);
    setPlan(after);
    flip.current = !flip.current;
    setGroupMsg(msg + (flip.current ? '\u200b' : ''));
    return after;
  };
  // 일괄 세트·횟수: 몇 개가 바뀌었는지 안내. bi가 없으면 모든 운동
  const bulkDo = (kind: 'sets' | 'reps', d: number, bi?: number) => {
    if (!plan) return;
    const next = (kind === 'sets' ? bulkSets : bulkReps)(plan, d, bi);
    // 시간 운동이 섞여 있으면 "횟수·시간"으로 (N-3)
    const timed = plan.blocks.some((b, x) => (bi === undefined || x === bi) && b.items.some((i) => i.seconds !== undefined));
    applyEdit(next, `${bi === undefined ? '운동' : '묶음 운동'} ${changedCount(plan, next)}개 ${kind === 'sets' ? '세트' : timed ? '횟수·시간' : '횟수'} ${sgn(d)}`);
  };
  const bulkOff = (kind: 'sets' | 'reps', d: number, bi?: number) => !plan || (kind === 'sets' ? bulkSets : bulkReps)(plan, d, bi) === plan;
  // 라벨과 스테퍼를 한 덩어리로 (줄바꿈은 덩어리 단위로만)
  const labeled = (label: string, node: ComponentChildren) => <Labeled label={label}>{node}</Labeled>;
  const sgn = (d: number) => (d > 0 ? '+1' : '-1');
  const stepper = (label: string, mid: string, dec: StepBtn, inc: StepBtn) => <MiniStepper label={label} mid={mid} dec={dec} inc={inc} />;
  const addToGroupExercise = (bi: number, e: BuiltExercise) => {
    if (!plan) return;
    const g = resolveGrade(e, e.part, s.settings.level, undefined, s.meta.get(e.id)?.userGrade);
    const item: PlanItem = { exerciseId: e.id, name: e.name_ko, part: e.part, sets: 3, reps: e.measure === 'time' ? 0 : targetReps(e),
      ...(e.measure === 'time' ? { seconds: e.default_seconds ?? 30 } : {}),
      grade: g.value, gradeSource: g.source, estimated: g.estimated, substituted: false, locked: false, why: `${e.part} ${g.value} (직접 추가)`, rank: 99 };
    if (addToGroup(plan, bi, item) !== plan) pendingFocus.current = `${e.name_ko} 세트 늘리기`;
    applyEdit(addToGroup(plan, bi, item), `${e.name_ko}: 묶음에 추가했어요`, e);
  };
  const blockName = (b: PlanBlock) => b.items.map((i) => i.name).join(' + ');
  const blockKey = (b: PlanBlock) => b.items.map((i) => i.exerciseId).join('\u0001');
  const move = (bi: number, d: -1 | 1) => {
    if (!plan) return;
    const b = plan.blocks[bi]!;
    const next = moveBlock(plan, bi, d);
    if (next === plan) return;
    setPlan(recompute(next, all));
    setGroupMsg('');
    setMoved({ key: blockKey(b), d, msg: `${blockName(b)}: ${bi + 1 + d}번째로 옮김` });
  };
  // 쇠사슬로 묶기·풀기 (운동 화면과 같은 방식). 카드가 다시 만들어져 초점이 풀리므로 되돌린 뒤 초점을 돌려줄 버튼의 선택자를 적어 둠
  const linkFocus = useRef<string[] | null>(null);
  const [focusTick, setFocusTick] = useState(0); // 플랜은 그대로인데(알림만 닫음) 초점 효과를 다시 돌릴 때
  // 묶기·풀기 뒤 6초 되돌리기 알림 (Workout.tsx 의 link-note 와 같은 방식, 알림에 초점·포인터가 있는 동안은 멈춤)
  // before = 누르기 전 플랜 그대로, after = 그 동작이 만든 플랜 (그사이 다른 고치기가 있었으면 되돌리지 않음)
  const [linkNote, setLinkNote] = useState<{ id: number; text: string; before: Plan; after: Plan; back: string[]; closeBack: string[]; bi: number; kb: boolean; at: number } | null>(null);
  const noteSeq = useRef(0);
  const noteHold = useToastHold(!!linkNote, linkNote?.id, () => setLinkNote(null), 6000);
  const undoRef = useRef<HTMLButtonElement>(null);
  const planRef = useRef(plan);
  planRef.current = plan;
  useEffect(() => { if (linkNote?.kb) undoRef.current?.focus(); }, [linkNote?.id]);
  useEffect(() => { if (linkNote && plan !== linkNote.after) setLinkNote(null); }, [plan]);
  // 빠른 두 번 탭이 묶자마자 풀어 버리지 않게: 같은 자리(블록 번호 bi: 연결줄·그 묶음의 이음매·모두 풀기가 같은 열쇠)에 350ms 안에 또 오면 무시. 다른 자리의 동작은 막지 않음
  const lastLink = useRef({ bi: -1, at: 0 });
  const linkTooSoon = (bi: number) => {
    const now = performance.now();
    if (bi === lastLink.current.bi && now - lastLink.current.at < 350) return true;
    lastLink.current = { bi, at: now };
    return false;
  };
  // 키보드로 눌렀을 때만(click 의 detail 이 0) 알림의 [되돌리기]로 초점을 옮김 (Workout.tsx 의 byKey 와 같은 판정). 꾹 누른 Enter·Space 반복은 무시
  const byKey = (e: MouseEvent) => e.detail === 0;
  const heldKey = (e: KeyboardEvent) => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault(); };
  /** back = 초점을 돌려줄 버튼의 선택자를 앞에서부터 (눌렀던 연결줄·이음매·모두 풀기). 첫 번째가 없으면(다른 단계 등) 다음 것 */
  const applyLink = (next: Plan, msg: string, text: string, kb: boolean, bi: number, back: string[], closeBack: string[] = back) => {
    const before = plan, after = applyEdit(next, msg);
    if (before && after) setLinkNote({ id: ++noteSeq.current, text, before, after, back, closeBack, bi, kb, at: performance.now() });
  };
  const linkWith = (bi: number, kb: boolean) => {
    if (!plan) return;
    const kind = groupKindWithNext(plan, bi), a = plan.blocks[bi], nx = plan.blocks[bi + 1];
    if (!kind || !a || !nx || linkTooSoon(bi)) return;
    const word = kind === 'compound' ? '컴파운드 세트' : '슈퍼세트';
    applyLink(mergeWithNextBlock(plan, bi), `${blockName(a)} + ${blockName(nx)}: ${word}로 묶었어요`, `${word}로 묶었어요`, kb, bi, [`.wk-link[data-link="${bi}"] .wk-link-btn`],
      [`.wk-seam[data-seam-b="${bi}"][data-seam="${a.items.length - 1}"] .wk-seam-btn`]);
  };
  const unlinkAt = (bi: number, ii: number, kb: boolean) => {
    if (!plan) return;
    const next = splitPlanBlockAt(plan, bi, ii);
    if (next === plan || linkTooSoon(bi)) return;
    const items = plan.blocks[bi]!.items;
    applyLink(next, `${items[ii]!.name}·${items[ii + 1]!.name} 사이에서 풀었어요`, '여기서 풀었어요', kb, bi, [`.wk-seam[data-seam-b="${bi}"][data-seam="${ii}"] .wk-seam-btn`]);
  };
  const unlinkAll = (bi: number, kb: boolean) => {
    if (!plan) return;
    const next = splitPlanBlock(plan, bi);
    if (next === plan || linkTooSoon(bi)) return;
    applyLink(next, `${blockName(plan.blocks[bi]!)}: 묶음을 풀었어요`, '묶음을 풀었어요', kb, bi, [`button[data-unlink-all="${bi}"]`, `.wk-seam[data-seam-b="${bi}"] .wk-seam-btn`]);
  };
  /** 알림 닫기(×·Esc): 키보드로 닫았을 때만 초점을 돌려줌. 묶은 뒤에는 방금 만든 이음매(연결줄은 다음 블록과 또 묶는 버튼이라 아님), 누른 버튼이 이미 없으면 그 블록의 연결줄·이음매, 그것도 없으면 첫 연결줄 */
  const closeNote = (kb: boolean) => {
    const n = linkNote;
    setLinkNote(null);
    if (!n || !kb) return;
    linkFocus.current = [...n.closeBack, `.wk-link[data-link="${n.bi}"] .wk-link-btn`, `.wk-seam[data-seam-b="${n.bi}"] .wk-seam-btn`, '.wk-link-btn'];
    setFocusTick((t) => t + 1);
  };
  /** [되돌리기]: 키보드로 꾹 누르거나 두 번 눌러도 바로 되돌려지지 않게 키보드 누름은 알림이 뜬 뒤 350ms 안이면 무시 */
  const undoLink = (kb: boolean) => {
    const n = linkNote;
    if (!n || (kb && performance.now() - n.at < 350)) return;
    setLinkNote(null);
    if (planRef.current !== n.after) return;
    linkFocus.current = n.kb || kb ? n.back : null;
    setMoved(null);
    setPlan(n.before);
    flip.current = !flip.current;
    setGroupMsg('되돌렸어요' + (flip.current ? '​' : ''));
  };
  useEffect(() => {
    const sels = linkFocus.current;
    if (!sels) return;
    linkFocus.current = null;
    let tries = 0, timer = 0, touched = false;
    // 사파리가 지워진 버튼의 blur 를 늦게 처리해 포커스를 잃는 일이 있어, 50ms 간격으로 최대 10번 다시 확인. 어디든 눌렀으면(포인터) 그만둠
    const touch = () => { touched = true; };
    document.addEventListener('pointerdown', touch, true);
    const tick = () => {
      if (touched) return;
      let el: HTMLElement | null = null;
      for (const q of sels) { el = document.querySelector<HTMLElement>(q); if (el) break; }
      const cur = document.activeElement;
      if (tries > 0 && (cur === el || linkFocus.current || (cur && cur !== document.body))) return;
      el?.focus({ preventScroll: true });
      if (tries++ < 10) timer = window.setTimeout(tick, 50);
    };
    tick();
    return () => { window.clearTimeout(timer); document.removeEventListener('pointerdown', touch, true); };
  }, [plan, focusTick]);
  /** 카드 사이 연결줄: 왼쪽·가운데·오른쪽 어디를 눌러도 묶임 (화면 읽기용 버튼은 왼쪽 하나) */
  const linkRow = (bi: number) => {
    if (!plan) return null;
    const kind = groupKindWithNext(plan, bi), a = plan.blocks[bi], nx = plan.blocks[bi + 1];
    if (!kind || !a || !nx) return null;
    const label = kind === 'compound' ? '컴파운드 세트' : '슈퍼세트';
    const run = (e: MouseEvent) => linkWith(bi, byKey(e));
    // 2단계는 모든 연결줄에 글, 1단계는 목록의 첫 연결줄에만 (운동 화면처럼 반복 줄이기). 글은 양쪽이 낱개면 종류, 한쪽이 묶음이면 「묶음에 넣기」, 둘 다 묶음이면 「묶음 합치기」
    const first = viewMode === 'detail' || plan.blocks.findIndex((_, x) => groupKindWithNext(plan, x) !== null) === bi;
    const ga = a.items.length > 1, gb = nx.items.length > 1;
    const mid = ga && gb ? '묶음 합치기' : ga || gb ? '묶음에 넣기' : `${label}로 묶기`;
    return (
      <div class="wk-link plan-link" data-link={bi}>
        <button class="wk-link-btn" aria-label={`${withGwa(blockName(a))} ${blockName(nx)} ${mid}`} onClick={run} onKeyDown={heldKey}><Icon name="chain-open" size={26} /></button>
        <button class="wk-link-mid" tabIndex={-1} aria-hidden="true" onClick={run} onKeyDown={heldKey}>{first && <span>{mid}</span>}</button>
        <button class="wk-link-btn" tabIndex={-1} aria-hidden="true" onClick={run} onKeyDown={heldKey}><Icon name="chain-open" size={26} /></button>
      </div>
    );
  };
  /** 묶음 안 이음매: 아무 곳이나 누르면 여기서 둘로 나뉨 */
  const seamRow = (bi: number, ii: number) => {
    const b = plan?.blocks[bi], a = b?.items[ii], nx = b?.items[ii + 1];
    if (!b || b.kind === 'single' || !a || !nx) return null;
    const run = (e: MouseEvent) => unlinkAt(bi, ii, byKey(e));
    return (
      <div class="wk-seam plan-seam" data-seam-b={bi} data-seam={ii}>
        <button class="wk-seam-btn" aria-label={`${a.name}·${nx.name} 사이에서 묶음 풀기`} onClick={run} onKeyDown={heldKey}><Icon name="chain-linked" size={26} /></button>
        <button class="wk-seam-mid" tabIndex={-1} aria-hidden="true" onClick={run} onKeyDown={heldKey}><span>여기서 풀기</span></button>
        <button class="wk-seam-btn" tabIndex={-1} aria-hidden="true" onClick={run} onKeyDown={heldKey}><Icon name="chain-linked" size={26} /></button>
      </div>
    );
  };
  const addExercise = (e: BuiltExercise) => {
    if (!plan) return;
    const g = resolveGrade(e, e.part, s.settings.level, undefined, s.meta.get(e.id)?.userGrade);
    const item: PlanItem = { exerciseId: e.id, name: e.name_ko, part: e.part, sets: 3, reps: e.measure === 'time' ? 0 : targetReps(e),
      ...(e.measure === 'time' ? { seconds: e.default_seconds ?? 30 } : {}),
      grade: g.value, gradeSource: g.source, estimated: g.estimated, substituted: false, locked: false, why: `${e.part} ${g.value} (직접 추가)`, rank: 99 };
    // 빈 플랜(시간 부족·후보 없음)에 처음 넣으면 웜업도 정해서 정상 플랜으로
    const base: Plan = plan.blocks.length ? plan : { ...plan, status: 'ok', warmup: warmupFor(plan.targetSec !== undefined ? plan.targetSec / 60 : undefined, e.part === '하체', { exercise: e, sets: 1, reps: item.reps, ...(item.seconds !== undefined ? { seconds: item.seconds } : {}) }) };
    setPlan(recompute(addBlock(base, item), withExtra(e)));
  };
  useEffect(() => { if (!picker && !adding && groupAdd === null) setPq(''); }, [picker, adding, groupAdd]);
  // 직접 추가로 고르기 흐름이 끝나면 카드가 다시 만들어져도 초점은 연 버튼으로
  useEffect(() => {
    if (!refocus.current || addCustomOpen || picker || adding || groupAdd !== null) return;
    refocus.current = false;
    opener()?.focus();
  }, [plan, picker, adding, groupAdd, addCustomOpen]);
  // 묶음에 운동을 추가하면 카드가 다시 만들어져 초점이 풀림: 새 운동의 '세트 늘리기'로 옮김
  useEffect(() => {
    const want = pendingFocus.current;
    if (!want || groupAdd !== null) return;
    const btn = [...document.querySelectorAll<HTMLButtonElement>('button[aria-label]')].find((x) => x.getAttribute('aria-label') === want);
    if (btn) { btn.focus(); pendingFocus.current = null; }
  }, [plan, groupAdd]);
  // 순서를 바꾼 뒤: 같은 블록의 누른 방향 버튼에 초점(끝에 닿아 꺼졌으면 반대쪽), 바뀐 자리는 aria-live로 읽음
  useEffect(() => {
    if (!moved) return;
    const btns = [...document.querySelectorAll<HTMLButtonElement>('button[data-move]')].filter((x) => x.dataset.move === moved.key);
    const act = document.activeElement as HTMLElement | null;
    if (act && btns.includes(act as HTMLButtonElement) && !(act as HTMLButtonElement).disabled) return;
    if (act && act !== document.body && !btns.includes(act as HTMLButtonElement)) return; // 다른 곳에 초점이 있으면 건드리지 않음
    // 카드가 DOM에서 옮겨지면 초점이 풀림: 누른 방향 버튼 먼저, 꺼졌으면 반대쪽
    (btns.find((x) => x.dataset.dir === String(moved.d) && !x.disabled) ?? btns.find((x) => !x.disabled))?.focus();
  }, [moved]);
  const moveBtns = (bi: number) => {
    if (!plan || plan.blocks.length <= 1) return null;
    const b = plan.blocks[bi]!; const key = blockKey(b); const nm = blockName(b);
    return (
      <span class="row gap4">
        <button {...dnd.handleProps(bi)}>≡</button>
        <span class="sub small" aria-hidden="true">{bi + 1}번째</span>
        <button class="ghost" data-move={key} data-dir="-1" aria-label={`${nm} 위로 (지금 ${bi + 1}번째)`} disabled={bi === 0} onClick={() => move(bi, -1)}>↑</button>
        <button class="ghost" data-move={key} data-dir="1" aria-label={`${nm} 아래로 (지금 ${bi + 1}번째)`} disabled={bi === plan.blocks.length - 1} onClick={() => move(bi, 1)}>↓</button>
      </span>
    );
  };
  const nParts = f.order.filter((p) => f.parts[p]).length;
  // 부위 없이 [플랜 만들기]를 누르면 오류 표시 (부위를 고르면 사라짐)
  const [partErr, setPartErr] = useState(false);
  const partsBox = useRef<HTMLDivElement>(null);
  useEffect(() => { if (nParts) setPartErr(false); }, [nParts]);

  return (
    <main>
      <ScreenHeader
        title="플랜 만들기"
        actions={<button class="icon-btn round head-add" aria-label="운동 직접 추가" title="운동 직접 추가" onClick={() => setAddCustomOpen(true)}><Icon name="plus" /></button>}
      />
      {/* PC 넓은 화면: 왼쪽 조건, 오른쪽 결과 (D-030) */}
      <div class="wide-2"><div>
      {/* 모션 목업 v1 C15 단계 선: 부위 없음 = 1, 부위 있고 플랜 없음 = 2, 결과 카드 있음 = 3. 읽기용 글은 "3단계 중 n단계" */}
      {(() => {
        const step = plan && plan.blocks.length ? 3 : nParts ? 2 : 1;
        return (
          <div class="pstep" data-motion="C15" data-step={step} data-testid="plan-steps">
            <span class="sr-only" role="status">3단계 중 {step}단계</span>
            <span class={`pstep-dot${step >= 1 ? ' on' : ''}`} aria-hidden="true">1</span>
            <span class={`pstep-seg${step >= 2 ? ' fill' : ''}`} aria-hidden="true" />
            <span class={`pstep-dot${step >= 2 ? ' on' : ''}`} aria-hidden="true">2</span>
            <span class={`pstep-seg${step >= 3 ? ' fill' : ''}`} aria-hidden="true" />
            <span class={`pstep-dot${step >= 3 ? ' on' : ''}`} aria-hidden="true">3</span>
          </div>
        );
      })()}
      {/* D-055 3단계: 단계 카드 1 부위·우선순위 → 2 시간·등급·묶음 → 3 결과 */}
      <section class="card step-card" aria-label="1단계 부위·우선순위">
      <div class="card-head"><span class="step-no" aria-hidden="true">1</span><span class="card-title grow">부위·우선순위</span><span class="sub small">{nParts ? `${nParts}개 고름` : '아직 없음'}</span></div>
      <div class="row" style={{ margin: '4px 0 8px' }}>
        <button class="btn sub-btn" style={{ width: '100%', justifyContent: 'center' }} onClick={() => setAddCustomOpen(true)}>
          <Icon name="plus" size={16} /> 내가 원하는 운동 직접 추가 (최고 등급 S로 플랜 반영)
        </button>
      </div>
      <p class="sub small step-hint">그림이나 버튼을 누르면 우선순위를 고르는 창이 열려요 · 기본 높음</p>
      {/* 그림 먼저, 버튼은 아래: 버튼 글자가 길어져도 그림 위치가 바뀌지 않게 (연속으로 누를 때 빗나가지 않게) */}
      <BodyMap sel={f.parts} onPart={openPart} />
      <div class={`row wrap${partErr ? ' is-invalid' : ''}`} role="group" aria-label="부위" ref={partsBox} aria-describedby={partErr ? 'plan-parts-err' : undefined}>
        {PARTS.map((p) => {
          const pr = f.parts[p];
          return <button key={p} class={`chip ${pr ? 'p-' + pr : ''}`} onClick={() => openPart(p)} aria-pressed={!!pr} aria-haspopup="dialog" aria-label={`${p} ${pr ? PR_LABEL[pr] : '선택 안 함'}`}>{p}{pr ? ` · ${PR_LABEL[pr]}` : ''}</button>;
        })}
      </div>
      {partErr && <p class="field-err" id="plan-parts-err" role="alert">부위를 1개 이상 골라 주세요</p>}
      {busyParts(rec, PARTS.filter((p) => f.parts[p])).map((r) => (
        <p key={r.part} class="rec-note" role="note" data-testid="plan-rec-note"><Icon name="info" size={18} /><span>{topicJosa(r.part)} {agoText(r.elapsedH)}에 했어요 · 회복 추정 약 {r.remainingH}시간 남음 (앱 판단 추정, 막지 않아요)</span></p>
      ))}
      {partSheet && <PartSheet part={partSheet} pr={f.parts[partSheet]} onPick={(x) => setPriority(partSheet, x)}
        onRemove={() => { if (f.parts[partSheet]) togglePart(partSheet); setPartSheet(null); }} onClose={() => setPartSheet(null)} />}
      <label>분할 템플릿으로 채우기 (선택)</label>
      <div class="grid2 form-1col">
        <select value={tpl} onChange={(e) => setTpl((e.target as HTMLSelectElement).value)} aria-label="분할 템플릿">
          <option value="">템플릿 고르기</option>
          {templates.filter((t) => t.generatable).map((t) => <option key={t.id} value={t.id}>{t.name}{t.grades.length ? ` (${t.grades.filter((g) => !g.sub_goal_only).map((g) => g.value + (g.levels.length ? ' ' + g.levels.join('·') : '')).join(', ')})` : ''}</option>)}
        </select>
        {tpl && <select value="" onChange={(e) => applyTemplate(tpl, Number((e.target as HTMLSelectElement).value))} aria-label="템플릿 요일">
          <option value="">몇 일차?</option>
          {templates.find((t) => t.id === tpl)!.days.map((d, i) => <option key={i} value={i}>{i + 1}일차: {d.join('+')}</option>)}
        </select>}
      </div>
      </section>
      <section class="card step-card" aria-label="2단계 시간·등급·묶음">
      <div class="card-head">
        <span class="step-no" aria-hidden="true">2</span>
        <span class="card-title grow">시간·기구·등급</span>
        <span class="sub small">
          {f.minutes ? `${f.minutes}분` : '제한 없음'} · {EQUIPMENT_PRESETS.find((p) => p.id === (f.equipPreset ?? 'all'))?.label ?? '기구 전체'} · {f.minGrade} 이상
        </span>
      </div>
      <label class="first">운동 시간</label>
      <div class="row wrap">
        {[30, 45, 60, 75, 90].map((m) => <button key={m} class={`chip ${f.minutes === m ? 'on' : ''}`} onClick={() => update({ minutes: m })}>{m}분</button>)}
        <button class={`chip ${f.minutes === undefined ? 'on' : ''}`} onClick={() => update({ minutes: undefined })}>제한 없음</button>
      </div>
      <label>운동 기구</label>
      <div class="row wrap" role="group" aria-label="운동 기구">
        {EQUIPMENT_PRESETS.map((p) => {
          const on = (f.equipPreset ?? 'all') === p.id;
          return (
            <button
              key={p.id}
              class={`chip ${on ? 'on' : ''}`}
              aria-pressed={on}
              onClick={() => update({ equipPreset: p.id })}
            >
              {p.label}
            </button>
          );
        })}
      </div>
      <p class="sub small step-hint">
        {EQUIPMENT_PRESETS.find((p) => p.id === (f.equipPreset ?? 'all'))?.desc}
      </p>
      <details class="plan-adv">
        <summary>고급 설정: {f.minGrade} 이상 · {s.settings.level} · {[...f.groupings.map((g) => (g === 'superset' ? '슈퍼세트' : '컴파운드 세트')), ...(f.prefer ? ['묶음 우선'] : [])].join('·') || '묶음 없음'}</summary>
        <div class="grid2 form-1col">
          <div><label>최소 등급</label>
            <select value={f.minGrade} onChange={(e) => update({ minGrade: (e.target as HTMLSelectElement).value as Grade })} aria-label="최소 등급">
              {GRADES.filter((g) => g !== 'C-').map((g) => <option key={g} value={g}>{g} 이상</option>)}
            </select></div>
          <div><label>수준</label><button class="chip on full level-chip" aria-label={`수준 ${s.settings.level}, 설정에서 변경`} title="설정에서 변경" onClick={() => go('#/settings?open=workout')}>{s.settings.level}<Icon name="chevron" size={14} /></button></div>
        </div>
        <p class="sub small" data-testid="level-rule">{s.settings.level}: 운동당 최대 {MAX_SETS_BY_LEVEL[s.settings.level]}세트(앱 기준) · 한 근육은 한 번에 {SESSION_CAP[s.settings.level]}세트까지({s.settings.level === '초보' ? '앱 기준' : '연구 근거'}, 보조로 쓰이면 0.5세트로 셈)</p>
        <label>세트 방식 (시간이 부족하면 자동으로 묶음)</label>
        <div class="row wrap">
          {(['superset', 'compound'] as Grouping[]).map((g) => (
            <button key={g} class={`chip ${f.groupings.includes(g) ? 'on' : ''}`} aria-pressed={f.groupings.includes(g)}
              onClick={() => update({ groupings: f.groupings.includes(g) ? f.groupings.filter((x) => x !== g) : [...f.groupings, g] })}>{g === 'superset' ? '슈퍼세트' : '컴파운드 세트'}</button>
          ))}
          <button class={`chip ${f.prefer ? 'on' : ''}`} aria-pressed={f.prefer} onClick={() => update({ prefer: !f.prefer })}>묶음 우선</button>
        </div>
      </details>
      <div class="step-go">
        <button class={plan ? 'big' : 'primary big'} aria-describedby={partErr ? 'plan-parts-err' : undefined} onClick={() => {
          if (!nParts) { setPartErr(true); focusField(partsBox.current?.querySelector<HTMLElement>('button') ?? null); return; }
          setViewMode('summary'); generate(false);
        }}>플랜 만들기</button>
      </div>
      </section>

      </div><div>
      {plan && (
        <section aria-label="생성된 플랜">
          <div class="panel step-card result-card">{/* .card 아님: 아래 운동 카드 목록(.card)과 구분 */}
          <div class="card-head">
            <span class="step-no" aria-hidden="true">3</span>
            <h2 class="card-title grow">
              {plan.blocks.length === 0 ? '플랜을 만들 수 없어요' : viewMode === 'summary' ? '1단계 · 추천 운동 제안' : (plan.status === 'reduced' ? '2단계 · 구체적인 플랜 (일부 부위만)' : '2단계 · 구체적인 플랜')}
            </h2>
          </div>
          {plan.blocks.length > 0 && (() => {
            const items = plan.blocks.flatMap((b) => b.items);
            const sets = items.reduce((n, i) => n + i.sets, 0);
            return (
              <>
                <div class="row tab-switcher" role="tablist" style={{ gap: '6px', margin: '8px 0 10px' }}>
                  <button
                    role="tab"
                    class={`chip grow ${viewMode === 'summary' ? 'on' : ''}`}
                    aria-selected={viewMode === 'summary'}
                    onClick={() => setViewMode('summary')}
                  >
                    📋 1. 추천 운동 ({items.length}개)
                  </button>
                  <button
                    role="tab"
                    class={`chip grow ${viewMode === 'detail' ? 'on' : ''}`}
                    aria-selected={viewMode === 'detail'}
                    onClick={() => setViewMode('detail')}
                  >
                    ⚙️ 2. 구체적인 플랜 (세트·휴식)
                  </button>
                </div>
                <div class="metrics3 plan-metrics" aria-label="플랜 요약">
                  <Metric label="예상 시간" value={mmss(plan.estimatedSec)} status={plan.targetSec ? `목표 ${Math.round(plan.targetSec / 60)}분` : '제한 없음'} />{/* 예상 시간은 여기 한 곳만 (분:초) */}
                  <Metric label="세트" parts={[[sets, '세트']]} status={`웜업 제외`} />
                  <Metric label="운동" parts={[[items.length, '개']]} status={`블록 ${plan.blocks.length}개`} />
                </div>
              </>
            );
          })()}
          <p class="sr-only" aria-live="polite">{moved?.msg ?? (groupMsg || dnd.msg)}</p>
          {plan.blocks.length > 0 && plan.targetSec !== undefined && plan.estimatedSec > plan.targetSec && <p class="pill warn-text" role="status">목표 시간보다 약 {Math.ceil((plan.estimatedSec - plan.targetSec) / 60)}분 길어요 (직접 바꾼 내용은 그대로 둠)</p>}
          {plan.blocks.length > 0 && plan.slack && plan.targetSec !== undefined && plan.estimatedSec < plan.targetSec - 300 && (
            <div class="slack-note" role="status" aria-label="목표 시간보다 짧은 이유">
              <strong>목표보다 약 {Math.floor((plan.targetSec - plan.estimatedSec) / 60)}분 짧아요</strong>
              <ul class="reasons">
                {plan.slack.cause.includes('cap') && <li>{plan.slack.level === '초보' ? `초보 기준(앱 판단)으로 한 근육은 한 번에 ${plan.slack.cap}세트까지라 더 넣지 않았어요` : `연구(회차당 볼륨 메타 회귀)에서 한 근육을 한 번에 약 ${plan.slack.cap}세트보다 많이 해도 근성장 차이를 확인하기 어려웠다고 해서 더 넣지 않았어요`}</li>}
                {plan.slack.level === '초보' && plan.slack.atMax && <li>초보는 운동당 최대 {plan.slack.maxSets}세트(앱 기준)라 세트도 더 늘리지 않았어요</li>}
                {plan.slack.cause.includes('pool') && <li>고를 수 있는 후보 운동을 모두 썼어요. 최소 등급을 낮추거나 부위를 더하면 늘어나요</li>}
                {plan.slack.cause.includes('time') && <li>운동이나 세트를 하나 더 넣으면 목표 시간을 넘어요</li>}
              </ul>
              {plan.slack.suggest.length > 0 && <div class="row wrap">{plan.slack.suggest.map((p) => <button key={p} class="chip" onClick={() => addPartAndGenerate(p)}>+ {p} 더해서 다시 만들기</button>)}</div>}
            </div>
          )}
          {plan.blocks.length > 0 && <p class="sub small">{plan.warmup.label ? `${plan.warmup.label} · ` : ''}휴식 다관절 {plan.rest.compound}초 · 단관절 {plan.rest.isolation}초{plan.blocks.some((b) => b.kind !== 'single') ? ` · 묶음 라운드 후 ${plan.rest.round}초` : ''}</p>}
          {plan.blocks.length > 0 && viewMode === 'detail' && (
            <div class="row wrap bulk-row">
              {labeled('모든 운동 세트', stepper('모든 운동 세트', rangeText(plan.blocks.flatMap((b) => b.items), 'sets'),
                { aria: '모든 운동 세트 줄이기', off: bulkOff('sets', -1), on: () => bulkDo('sets', -1) },
                { aria: '모든 운동 세트 늘리기', off: bulkOff('sets', 1), on: () => bulkDo('sets', 1) }))}
              {labeled('모든 운동 횟수', stepper('모든 운동 횟수', rangeText(plan.blocks.flatMap((b) => b.items), 'reps'),
                { aria: '모든 운동 횟수 줄이기', off: bulkOff('reps', -1), on: () => bulkDo('reps', -1) },
                { aria: '모든 운동 횟수 늘리기', off: bulkOff('reps', 1), on: () => bulkDo('reps', 1) }))}
            </div>
          )}
          {plan.blocks.length > 0 && viewMode === 'summary' && (
            <p class="sub small" style={{ margin: '4px 0 0' }}>
              조건에 맞춰 추천된 종목입니다. 종목을 확인·교체하고 아래 버튼을 눌러 구체적인 플랜을 완성하세요.
            </p>
          )}
          </div>

          {/* 1단계: 추천 운동 안내 / 제안 모드 */}
          {viewMode === 'summary' && (
            <div>
              {plan.blocks.map((b, bi) => (
                <Fragment key={blockKey(b)}>
                <div
                  class={`card plan-card${b.kind !== 'single' ? ' linked' : ''}`}
                  {...dnd.itemAttrs(bi)}
                  style={{ margin: '8px 0', padding: '12px 14px' }}
                >
                  {b.kind !== 'single' && (
                    <div class="row between" style={{ marginBottom: '8px', alignItems: 'center' }}>
                      <span class="badge kind"><Icon name="chain-linked" size={16} class="kind-chain" />{b.kind === 'superset' ? '슈퍼세트' : '컴파운드 세트'}{b.twoStations ? ' · 기구 두 개' : ''}</span>
                      <span class="pill">라운드 후 휴식 {b.roundRestSec ?? plan.rest.round}초</span>
                    </div>
                  )}
                  {b.items.map((it, ii) => (
                    <Fragment key={it.exerciseId}>
                    <div class={ii ? 'plan-item next' : 'plan-item'} style={{ marginTop: ii ? '10px' : 0 }}>
                      <div class="row between" style={{ alignItems: 'center', gap: '8px' }}>
                        {ii === 0 && plan.blocks.length > 1 && (
                          <div class="row gap4" style={{ alignItems: 'center', flexShrink: 0 }}>
                            <button
                              {...dnd.handleProps(bi)}
                              class="ghost drag-handle"
                              style={{
                                minWidth: '44px',
                                minHeight: '44px',
                                padding: 0,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '20px',
                                touchAction: 'none',
                                cursor: 'grab',
                              }}
                            >
                              ≡
                            </button>
                            <button
                              class="ghost"
                              data-move={blockKey(b)}
                              data-dir="-1"
                              aria-label={`${blockName(b)} 위로 (지금 ${bi + 1}번째)`}
                              disabled={bi === 0}
                              onClick={() => move(bi, -1)}
                              style={{ minWidth: '44px', minHeight: '44px', padding: 0 }}
                            >
                              ↑
                            </button>
                            <button
                              class="ghost"
                              data-move={blockKey(b)}
                              data-dir="1"
                              aria-label={`${blockName(b)} 아래로 (지금 ${bi + 1}번째)`}
                              disabled={bi === plan.blocks.length - 1}
                              onClick={() => move(bi, 1)}
                              style={{ minWidth: '44px', minHeight: '44px', padding: 0 }}
                            >
                              ↓
                            </button>
                          </div>
                        )}
                        <div class="grow" style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <GradeBadge g={{ value: it.grade, source: it.gradeSource, estimated: it.estimated }} />
                          <strong style={{ fontSize: '15px' }}>{it.name}</strong>
                        </div>
                      </div>
                      <div class="row between wrap" style={{ alignItems: 'center', gap: '8px', marginTop: '6px' }}>
                        <div class="pill" style={{ margin: 0 }}>{it.why}</div>
                        <div class="row gap4" style={{ alignItems: 'center', flexShrink: 0 }}>
                          <button
                            class={locks.has(it.exerciseId) ? 'chip on' : 'chip'}
                            aria-pressed={locks.has(it.exerciseId)}
                            style={{ minWidth: '44px', minHeight: '44px', padding: '0 10px' }}
                            onClick={() => {
                              const n = new Set(locks);
                              if (n.has(it.exerciseId)) n.delete(it.exerciseId);
                              else n.add(it.exerciseId);
                              setLocks(n);
                            }}
                          >
                            {locks.has(it.exerciseId) ? <><Icon name="lock" size={16} />잠금됨</> : '잠금'}
                          </button>
                          <button
                            style={{ minWidth: '44px', minHeight: '44px', padding: '0 12px' }}
                            data-opener={`swap-${bi}-${ii}`}
                            onClick={(e) => { rememberOpener(`swap-${bi}-${ii}`, e); setPicker({ b: bi, i: ii }); }}
                          >
                            교체
                          </button>
                          <button
                            class="danger"
                            style={{ minWidth: '44px', minHeight: '44px', padding: '0 12px' }}
                            aria-label={`${it.name} 삭제`}
                            onClick={() => editItem(bi, ii, () => null)}
                          >
                            삭제
                          </button>
                        </div>
                      </div>
                    </div>
                    {seamRow(bi, ii)}
                    </Fragment>
                  ))}
                </div>
                {linkRow(bi)}
                </Fragment>
              ))}

              <div class="row gap4" style={{ margin: '8px 0' }}>
                <button class="grow" data-opener="add" onClick={(e) => { rememberOpener('add', e); setAdding(true); }}>+ 운동 추가</button>
                <button class="grow" onClick={() => generate(false)}>바꾼 것 지우고 다시 추천</button>
              </div>

              {/* 구체적인 플랜 만들기 유도 CTA */}
              <div class="panel" style={{ padding: '16px', margin: '14px 0 10px', background: 'var(--card2)', textAlign: 'center', borderRadius: 'var(--r-card)' }}>
                <div style={{ fontSize: '16px', fontWeight: 700, marginBottom: '4px' }}>
                  이 운동들로 플랜을 확정하시겠어요?
                </div>
                <p class="sub small" style={{ margin: '0 0 12px' }}>
                  추천 운동을 바탕으로 세트 수, 횟수, 휴식을 설정하는 구체적인 플랜을 만듭니다.
                </p>
                <button
                  class="primary big"
                  style={{ width: '100%', justifyContent: 'center', fontSize: '16px', fontWeight: 700 }}
                  onClick={() => setViewMode('detail')}
                >
                  👉 구체적인 플랜 만들기 (세트·휴식 설정)
                </button>
              </div>

              <button class="ghost" onClick={() => setShowReasons(!showReasons)}><Icon name="chevron" size={16} class={`rot${showReasons ? ' open' : ''}`} />이렇게 짠 이유</button>
              {showReasons && <ul class="reasons">{plan.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>}

              <div class="row plan-save">
                <button class="grow" onClick={() => generate(true)}>다시 생성{locks.size ? ` (잠금 ${locks.size}개 유지)` : ''}</button>
                <button class="grow" onClick={() => setSaving(true)}>루틴으로 저장</button>
                <button class="tonal grow" onClick={async () => {
                  const r = await savePlanAsRoutine(name || '내 루틴', plan.blocks, plan.estimatedSec, plan.warmup.seconds);
                  setPlan(null);
                  await startRoutine(s, r);
                }}>바로 시작</button>
              </div>
            </div>
          )}

          {/* 2단계: 구체적인 플랜 / 세부 설정 모드 */}
          {viewMode === 'detail' && (
            <div>
              <div class="row between" style={{ margin: '6px 0 10px', alignItems: 'center' }}>
                <button class="ghost small" onClick={() => setViewMode('summary')}>
                  ← 1단계: 추천 운동 목록 다시 보기
                </button>
                <span class="sub small">세트·횟수·휴식을 자유롭게 조절하세요</span>
              </div>

              {plan.blocks.map((b, bi) => (
            <Fragment key={blockKey(b)}>
            <div class={`card plan-card${b.kind !== 'single' ? ' linked' : ''}`} {...dnd.itemAttrs(bi)}>
              {plan.blocks.length > 1 && <div class="row between">{moveBtns(bi)}{b.kind === 'single' && <span class="pill">휴식 {b.restSec}초 · {mmss(b.timeSec)}</span>}</div>}
              {b.kind !== 'single' && <div class="row between"><span class="badge kind"><Icon name="chain-linked" size={16} class="kind-chain" />{b.kind === 'superset' ? '슈퍼세트' : '컴파운드 세트'}{b.twoStations ? ' · 기구 두 개' : ''}</span><span class="pill">라운드 후 휴식 {b.roundRestSec ?? plan.rest.round}초 · {mmss(b.timeSec)}</span></div>}
              {b.kind !== 'single' && (() => {
                // D-052: 이 묶음 세트·횟수는 접지 않고 항상 보임
                const nm = blockName(b);
                return (
                  <div class="row wrap group-bulk">
                    {labeled('이 묶음 세트', stepper(`${nm} 세트 모두`, rangeText(b.items, 'sets'),
                      { aria: `${nm} 세트 모두 줄이기`, off: bulkOff('sets', -1, bi), on: () => bulkDo('sets', -1, bi) },
                      { aria: `${nm} 세트 모두 늘리기`, off: bulkOff('sets', 1, bi), on: () => bulkDo('sets', 1, bi) }))}
                    {labeled('이 묶음 횟수', stepper(`${nm} 횟수 모두`, rangeText(b.items, 'reps'),
                      { aria: `${nm} 횟수 모두 줄이기`, off: bulkOff('reps', -1, bi), on: () => bulkDo('reps', -1, bi) },
                      { aria: `${nm} 횟수 모두 늘리기`, off: bulkOff('reps', 1, bi), on: () => bulkDo('reps', 1, bi) }))}
                  </div>
                );
              })()}
              {b.items.map((it, ii) => (
                <Fragment key={it.exerciseId}>
                <div class={ii ? 'plan-item next' : 'plan-item'}>
                  <div class="row between">
                    <div class="grow">
                      <div class="row"><GradeBadge g={{ value: it.grade, source: it.gradeSource, estimated: it.estimated }} /><strong>{it.name}</strong></div>
                      <div class="pill">{it.why}</div>
                    </div>
                    {b.kind === 'single' && plan.blocks.length <= 1 && <span class="pill">휴식 {b.restSec}초 · {mmss(b.timeSec)}</span>}
                  </div>
                  <div class="row wrap plan-steps">
                    <span class="mini-step" role="group" aria-label={`${it.name} 세트`}>
                      <button aria-label={`${it.name} 세트 줄이기`} disabled={it.sets <= SETS_MIN} onClick={() => editItem(bi, ii, (x) => stepSets(x, -1))}>−</button>
                      <span class="val">{it.sets}세트</span>
                      <button aria-label={`${it.name} 세트 늘리기`} disabled={it.sets >= SETS_MAX} onClick={() => editItem(bi, ii, (x) => stepSets(x, 1))}>+</button>
                    </span>
                    <span class="sub">×</span>
                    <span class="mini-step" role="group" aria-label={`${it.name} ${it.seconds !== undefined ? '시간' : '횟수'}`}>
                      <button aria-label={`${it.name} ${it.seconds !== undefined ? '시간' : '횟수'} 줄이기`} disabled={it.seconds !== undefined ? it.seconds <= SECS_MIN : it.reps <= REPS_MIN} onClick={() => editItem(bi, ii, (x) => stepReps(x, -1))}>−</button>
                      <span class="val">{it.seconds !== undefined ? `${it.seconds}초` : `${it.reps}회`}</span>
                      <button aria-label={`${it.name} ${it.seconds !== undefined ? '시간' : '횟수'} 늘리기`} disabled={it.seconds !== undefined ? it.seconds >= SECS_MAX : it.reps >= REPS_MAX} onClick={() => editItem(bi, ii, (x) => stepReps(x, 1))}>+</button>
                    </span>
                  </div>
                  <div class="row wrap plan-actions">
                    <button class={locks.has(it.exerciseId) ? 'chip on' : 'chip'} aria-pressed={locks.has(it.exerciseId)} onClick={() => { const n = new Set(locks); if (n.has(it.exerciseId)) n.delete(it.exerciseId); else n.add(it.exerciseId); setLocks(n); }}>{locks.has(it.exerciseId) ? <><Icon name="lock" size={16} />잠금됨</> : '잠금'}</button>
                    <button data-opener={`swap-${bi}-${ii}`} onClick={(e) => { rememberOpener(`swap-${bi}-${ii}`, e); setPicker({ b: bi, i: ii }); }}>교체</button>
                    <button class="danger" aria-label={`${it.name} 삭제`} onClick={() => editItem(bi, ii, () => null)}>삭제</button>
                  </div>
                </div>
                {seamRow(bi, ii)}
                </Fragment>
              ))}
              {b.kind !== 'single' && (() => {
                const nm = blockName(b);
                const rr = b.roundRestSec ?? plan.rest.round, tr = b.transitionSec ?? DEFAULT_TIME.transitionSec;
                const full = b.items.length >= GROUP_MAX;
                return (
                  <div>
                    {/* 묶음 설정은 기본으로 접어 둠. 요약에 지금 값을 보여 줌 */}
                    <details class="group-settings">
                      <summary>묶음 설정 · 라운드 후 {rr}초 · 전환 {tr}초</summary>
                      <div role="group" aria-label={`${nm} 묶음 설정`}>
                        <div class="row wrap">
                          {labeled('라운드 후 휴식', stepper(`${nm} 라운드 후 휴식`, `${rr}초`,
                            { aria: `${nm} 라운드 후 휴식 줄이기`, off: rr <= ROUND_REST_MIN, on: () => applyEdit(stepRoundRest(plan, bi, -1), `${nm} 라운드 후 휴식 ${Math.max(ROUND_REST_MIN, rr - ROUND_REST_STEP)}초`) },
                            { aria: `${nm} 라운드 후 휴식 늘리기`, off: rr >= ROUND_REST_MAX, on: () => applyEdit(stepRoundRest(plan, bi, 1), `${nm} 라운드 후 휴식 ${Math.min(ROUND_REST_MAX, rr + ROUND_REST_STEP)}초`) }))}
                        </div>
                        <div class="row wrap">
                          {labeled('운동 사이 전환', stepper(`${nm} 운동 사이 전환`, `${tr}초`,
                            { aria: `${nm} 운동 사이 전환 줄이기`, off: tr <= TRANSITION_MIN, on: () => applyEdit(stepTransition(plan, bi, -1), `${nm} 운동 사이 전환 ${Math.max(TRANSITION_MIN, tr - TRANSITION_STEP)}초`) },
                            { aria: `${nm} 운동 사이 전환 늘리기`, off: tr >= TRANSITION_MAX, on: () => applyEdit(stepTransition(plan, bi, 1), `${nm} 운동 사이 전환 ${Math.min(TRANSITION_MAX, tr + TRANSITION_STEP)}초`) }))}
                        </div>
                      </div>
                    </details>
                    <div class="row wrap plan-actions">
                      <button aria-label={`+ 묶음에 운동 추가: ${nm}`} disabled={full} data-opener={`group-${bi}`} onClick={(e) => { rememberOpener(`group-${bi}`, e); setGroupAdd(bi); }}>+ 묶음에 운동 추가</button>
                      {full && <span class="sub small">묶음은 {GROUP_MAX}개까지</span>}
                      {b.items.length >= 3 && <button class="ghost unlink-all" data-unlink-all={bi} aria-label={`모두 풀기: ${nm}`} onClick={(e) => unlinkAll(bi, byKey(e))} onKeyDown={heldKey}>모두 풀기</button>}
                    </div>
                  </div>
                );
              })()}
            </div>
            {linkRow(bi)}
            </Fragment>
          ))}
          <button class="big plan-add" data-opener="add" onClick={(e) => { rememberOpener('add', e); setAdding(true); }}>+ 운동 추가</button>
          <button class="ghost" onClick={() => setShowReasons(!showReasons)}><Icon name="chevron" size={16} class={`rot${showReasons ? ' open' : ''}`} />이렇게 짠 이유</button>
          {showReasons && <ul class="reasons">{plan.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>}
          <div class="row plan-save">
            <button class="grow" onClick={() => generate(true)}>다시 생성{locks.size ? ` (잠금 ${locks.size}개 유지)` : ''}</button>
            {plan.blocks.length > 0 && <button class="primary grow" onClick={() => setSaving(true)}>루틴으로 저장</button>}
          </div>
            </div>
          )}
        </section>
      )}

      {/* 새 운동 직접 추가 창이 떠 있는 동안은 고르기 창을 내림 (초점·Esc 가 한 창에서만). 상태(picker 등)는 그대로라 추가가 끝나면 이어서 반영하고, 추가 없이 닫으면 다시 보임 */}
      {picker && plan && !addCustomOpen && (
        <ExercisePicker s={s} all={all} part={plan.blocks[picker.b]!.items[picker.i]!.part} from={plan.blocks[picker.b]!.items[picker.i]!.exerciseId} title="운동 교체"
          query={pq} onQuery={setPq} returnFocus={pickerReturn}
          exclude={plan.blocks.flatMap((b) => b.items.map((i) => i.exerciseId))}
          onClose={() => setPicker(null)}
          onAddCustom={() => setAddCustomOpen(true)}
          onPick={(e) => {
            const old = plan.blocks[picker.b]!.items[picker.i]!;
            const g = resolveGrade(e, old.part, s.settings.level, undefined, s.meta.get(e.id)?.userGrade);
            editItem(picker.b, picker.i, () => ({ ...old, exerciseId: e.id, name: e.name_ko, reps: e.measure === 'time' ? 0 : targetReps(e), ...(e.measure === 'time' ? { seconds: e.default_seconds ?? 30 } : { seconds: undefined }),
              grade: g.value, gradeSource: g.source, estimated: g.estimated, substituted: false, why: `${old.part} ${g.value} (직접 교체)` }));
            const nl = new Set(locks); nl.delete(plan.blocks[picker.b]!.items[picker.i]!.exerciseId); nl.add(e.id); setLocks(nl);
            setPicker(null);
          }} />
      )}
      {adding && plan && !addCustomOpen && (
        <ExercisePicker s={s} all={all} title="운동 추가" query={pq} onQuery={setPq} returnFocus={pickerReturn} ctxParts={plan.blocks.flatMap((b) => b.items.map((i) => i.part))}
          exclude={plan.blocks.flatMap((b) => b.items.map((i) => i.exerciseId))}
          onClose={() => setAdding(false)}
          onAddCustom={() => setAddCustomOpen(true)}
          onPick={(e) => { addExercise(e); setAdding(false); }} />
      )}
      {groupAdd !== null && plan && plan.blocks[groupAdd] && !addCustomOpen && (
        <ExercisePicker s={s} all={all} title="묶음에 운동 추가" query={pq} onQuery={setPq} returnFocus={pickerReturn} ctxParts={plan.blocks.flatMap((b) => b.items.map((i) => i.part))}
          exclude={plan.blocks.flatMap((b) => b.items.map((i) => i.exerciseId))}
          onClose={() => setGroupAdd(null)}
          onAddCustom={() => setAddCustomOpen(true)}
          onPick={(e) => { addToGroupExercise(groupAdd, e); setGroupAdd(null); }} />
      )}
      {addCustomOpen && (
        <AddCustom
          s={s}
          initialPart={f.order[0]}
          onClose={() => setAddCustomOpen(false)}
          onAdded={(newEx: BuiltExercise) => {
            if (!f.parts[newEx.part]) togglePart(newEx.part);
            if (picker && plan) {
              const old = plan.blocks[picker.b]!.items[picker.i]!;
              const g = resolveGrade(newEx, old.part, s.settings.level, undefined, s.meta.get(newEx.id)?.userGrade);
              editItem(picker.b, picker.i, () => ({
                ...old,
                exerciseId: newEx.id,
                name: newEx.name_ko,
                reps: newEx.measure === 'time' ? 0 : targetReps(newEx),
                ...(newEx.measure === 'time' ? { seconds: newEx.default_seconds ?? 30 } : { seconds: undefined }),
                grade: g.value,
                gradeSource: g.source,
                estimated: g.estimated,
                substituted: false,
                why: `${old.part} ${g.value} (직접 교체)`,
              }), newEx);
              const nl = new Set(locks);
              nl.delete(plan.blocks[picker.b]!.items[picker.i]!.exerciseId);
              nl.add(newEx.id);
              setLocks(nl);
              setPicker(null);
              refocus.current = true;
            } else if (adding && plan) {
              addExercise(newEx);
              setAdding(false);
              refocus.current = true;
            } else if (groupAdd !== null && plan) {
              addToGroupExercise(groupAdd, newEx);
              setGroupAdd(null);
            }
          }}
        />
      )}
      {linkNote && (
        <ToastPortal aboveBanner={!!activeOf(s)}>
          <div class={`toast link-toast${activeOf(s) ? ' above-banner' : ''}`} {...noteHold} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); closeNote(true); } }}>
            <Icon name="chain-linked" size={20} /><span class="grow">{linkNote.text}</span>
            <button class="ghost" ref={undoRef} onClick={(e) => undoLink(byKey(e))} onKeyDown={heldKey}>되돌리기</button>
            <button class="ghost icon-btn" aria-label="알림 닫기" onClick={(e) => closeNote(byKey(e))} onKeyDown={heldKey}><Icon name="close" size={18} /></button>
          </div>
        </ToastPortal>
      )}
      {saving && plan && (
        <Sheet title="루틴으로 저장" onClose={() => setSaving(false)}>
          <label>이름</label>
          <input value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} aria-label="루틴 이름" />
          <div class="row plan-save">
            <button class="grow" onClick={async () => { await savePlanAsRoutine(name || '내 루틴', plan.blocks, plan.estimatedSec, plan.warmup.seconds); setPlan(null); go('#/'); }}>저장만</button>
            <button class="primary grow" onClick={async () => { const r = await savePlanAsRoutine(name || '내 루틴', plan.blocks, plan.estimatedSec, plan.warmup.seconds); setPlan(null); await startRoutine(s, r); }}>저장하고 시작</button>
          </div>
        </Sheet>
      )}
      {!plan && <p class="sub small step-go">{byId.size}개 운동 중에서 등급·수준·장비·시간에 맞게 고릅니다. 영상 등급이 없는 운동은 "추정"으로 표시돼요.</p>}
      </div></div>
    </main>
  );
}
