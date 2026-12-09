import { Fragment } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AppState } from '../store';
import { activeOf, historyOf, flushPending, getState } from '../store';
import { catalog } from '../catalog';
import type { Workout, Step, SetLog, WorkoutBlock, BlockTiming } from '../../core/session';
import {
  currentStep, completeSet, undoSet, updateSet, stepSet, setItemMemo, setWorkoutMemo, addSet, removeSet, skipItem, swapItem, swapSplitsGroup, appendExercise, moveWorkoutBlock,
  canLinkWorkout, linkWorkoutBlocks, relinkWorkoutBlocks, setBlockTiming, unlinkWorkoutBlockAt, unlinkWorkoutBlock, linkKind,
  adjustTimer, clearTimer, timerRemaining, restOverSec, restOverView, progress, restAfter, completeRound, roundSteps, isGroup, roundOf,
} from '../../core/session';
import { isAutoWarmup, WARMUP_RULE } from '../../core/warmupGuess';
import { setTime, targetReps } from '../../core/time';
import { GradeBadge, Stepper, NumInput, ExercisePicker, MemoSheet, MenuSheet, Metric, mmss } from '../components';
import type { MenuItem } from '../components';
import { Icon } from '../icons';
import { summarize } from '../../core/stats';
import { previousSetsFor, prevFor, prevText, prevSpoken,isBodyweight, workoutPRs, ringDash } from '../../core/workoutHistory';
import type { PrKind, PrevSets } from '../../core/workoutHistory';
import { ScreenHeader } from '../header';
import { resolveGrade } from '../../core/exercises';
import { hasDbInfo } from '../../core/planEdit';
import { updateWorkoutAfterInputs, useFinishError, setFinishError } from '../actions';
import { askAndFinish } from '../finishFlow';
import { PlateSheet } from './Tools';
import { go } from '../nav';
import { RoutineList } from './MyRoutines';

import { unlockAudio, wasAlerted, markAlerted, audioState, playEndSound, playWarnSound } from '../device';
import { diagTimerEnd, diagHaptic } from '../diag';
import { haptic, hapticOn, buzzOnTime, hapticMethod, restHintText } from '../haptics';
import { notifyOn, notifyPermission, showAppNotification } from '../notify';
import { shouldNotify, restNotifyBody } from '../../core/notify';
import { lsGet, lsSet } from '../appName';

/** D-056 휴식 안내를 본 기기 (이 기기만) */
export const REST_HINT_KEY = 'hint.restSilent';
import { remoteActiveOf } from '../store';
import { useDragSort } from '../dragSort';
import { useToastHold } from '../toastHold';
import { remapIndex } from '../../core/reorder';
import { sinceText } from '../../core/dateText';

/** 이름 뒤 과/와 (마지막 글자에 받침이 있으면 과) */
const withGwa = (name: string) => { const c = name.charCodeAt(name.length - 1); return name + (c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0 ? '과' : '와'); };
const timingOf = (b: WorkoutBlock): BlockTiming => ({ kind: b.kind, restSec: b.restSec, roundRestSec: b.roundRestSec, transitionSec: b.transitionSec });
/** 묶기·풀기 알림이 떠 있는 시간 */
const LINK_NOTE_MS = 6000;

/** 모션 목업 v1 C19·C20·C25: 완료 세트의 안정 식별 (운동 + 완료 시각 — 순서가 바뀌거나 세트가 지워져도 그대로) */
const doneId = (exId: string, x: { doneAt?: string }, b: number, i: number, k: number) => (x.doneAt ? `${exId}@${x.doneAt}` : `${b}-${i}-${k}`);
export function WorkoutScreen({ s }: { s: AppState }) {
  const w = activeOf(s);
  const all = catalog(s.custom);
  const byId = new Map(all.map((e) => [e.id, e]));
  const partOf = (id: string) => byId.get(id)?.part;
  const restFor = (id: string) => (byId.get(id)?.mechanics === 'compound' ? s.settings.rest.compound : s.settings.rest.isolation);
  const kindWord = (items: { exerciseId: string }[]) => (linkKind(items, partOf) === 'compound' ? '컴파운드 세트' : '슈퍼세트');
  const [now, setNow] = useState(Date.now());
  const [open, setOpen] = useState<number | null>(null);
  const [picker, setPicker] = useState<{ mode: 'swap'; b: number; i: number } | { mode: 'add' } | null>(null);
  /** 교체 뒤 한 줄 알림 (묶음 다음에 따로 해요), 6초 뒤 사라짐 */
  const [swapNote, setSwapNote] = useState<string | null>(null);
  useEffect(() => { if (!swapNote) return; const t = setTimeout(() => setSwapNote(null), 6000); return () => clearTimeout(t); }, [swapNote]);
  /** 묶기·풀기 뒤 되돌리기 알림 (6초, 알림에 초점·포인터가 있는 동안은 멈춤) */
  const [linkNote, setLinkNote] = useState<{ id: number; text: string; undo: () => Promise<unknown>; back: string; kb?: boolean } | null>(null);
  const noteHold = useToastHold(!!linkNote, linkNote?.id, () => setLinkNote(null), LINK_NOTE_MS);
  const [plate, setPlate] = useState<number | null>(null);
  /** 펼친 세트 줄 (번호를 누르면 RIR·메모). 키 = "블록-운동-세트" */
  const [detail, setDetailKey] = useState<string | null>(null);
  /** ⋯ 메뉴를 연 운동 */
  const [menu, setMenu] = useState<{ b: number; i: number } | null>(null);
  /** 운동 화면이 뜬 시각 (휴식이 끝날 때 이 화면에 있었는지 판정용, 진단) */
  const shownAt = useRef(Date.now());
  // D-056: 이 기기에서 처음 휴식이 시작될 때 한 번 "무음 모드면 소리 대신 진동" 안내 (그 휴식 동안만, 닫을 수 있음)
  const [hintFor, setHintFor] = useState<number | null>(null);
  /** 알림 본문용 다음 세트 이름 (아래에서 계산한 값을 효과에서 씀) */
  const nextRef = useRef('');
  const restId = w?.timer?.startedAt;
  useEffect(() => {
    if (restId === undefined || lsGet(REST_HINT_KEY)) return;
    lsSet(REST_HINT_KEY, '1'); setHintFor(restId);
  }, [restId]);
  // PC 키보드: Ctrl+Enter(맥 ⌘+Enter) = 현재 세트 완료 (D-030)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      // 누르고 있기(반복)·한글 조합 중·시트(메모·교체 등)가 열려 있을 때는 무시
      if (e.repeat || e.isComposing || document.querySelector('.sheet')) return;
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); document.querySelector<HTMLButtonElement>('[aria-label^="현재 세트 완료"]')?.click(); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  const [memo, setMemo] = useState<{ title: string; value?: string; save: (m: string | undefined) => void } | null>(null);
  const warned = useRef<number>(0);
  /** 운동 끝내기가 안 됐을 때 이유 (D-038). 타이머 자리(화면 아래 고정)에 보여 어느 위치에서 눌러도 보임 */
  const finishErr = useFinishError();
  // 블록 끌어서 순서 바꾸기 (D-037). 펼친 카드는 옮긴 자리를 따라감
  // 이동은 하나씩 차례로 (빠르게 ↓↓ 눌러도 순서가 뒤바뀌지 않게), 펼친 카드는 저장된 뒤에 따라감 (깜빡임 방지)
  const moveQ = useRef<Promise<void>>(Promise.resolve());
  const dnd = useDragSort(w?.blocks.length ?? 0, (from, to) => {
    if (!w) return;
    const id = w.id;
    moveQ.current = moveQ.current.then(async () => {
      await updateWorkoutAfterInputs(id, (cw) => moveWorkoutBlock(cw, from, to));
      setOpen((o) => (o === null || o < 0 ? o : remapIndex(o, from, to)));
    }).catch(() => undefined);
  }, (i) => (w?.blocks[i]?.items.map((it) => byId.get(it.exerciseId)?.name_ko ?? it.exerciseId).join(' + ') ?? ''), {
    can: (from, over) => !!w && canLinkWorkout(w, from, over),
    label: (from, over) => (w ? `놓으면 ${kindWord([...w.blocks[from]!.items, ...w.blocks[over]!.items])}` : ''),
    onCombine: (from, over) => { void doLink(over, from, from); },
  });
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, []);
  // 지난번·기록 갱신 계산은 기록(s.workouts)·지금 운동(w)이 바뀔 때만 (1초마다 다시 그려도 전체 기록을 다시 훑지 않음, 검토 v0.9.1)
  const histMemo = useMemo(() => historyOf(s), [s.workouts]);
  const prsMemo = useMemo(() => (w ? workoutPRs(w, histMemo) : new Map<string, PrKind>()), [w, histMemo]);
  const prevCache = useMemo(() => new Map<string, PrevSets>(), [histMemo, w?.id]);

  // 표시 시각은 렌더 순간의 현재 시각 (250ms 틱은 다시 그리기용). 오래된 시각이면 설정보다 1초 길게 보일 수 있음
  const nowMs = Math.max(now, Date.now());
  const rem = w ? timerRemaining(w.timer, nowMs) : 0;
  const curKey = w ? JSON.stringify(currentStep(w) ?? null) : '';
  useEffect(() => {
    // 현재 세트가 타이머에 가리지 않게 화면 가운데로
    const el = document.querySelector('.set-row.current');
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [curKey]);
  useEffect(() => {
    if (!w?.timer) return;
    const key = w.timer.endsAt;
    // 10초 전: (소리 켬) 알림음 한 번, (진동 켬) 짧게 한 번. 소리와 진동은 따로 (D-056 검토 R3)
    if (rem <= 10 && rem > 0 && warned.current !== key) { warned.current = key; if (s.settings.soundOn) playWarnSound(); if (hapticOn()) haptic(1); }
    if (rem === 0 && !wasAlerted(key)) {
      markAlerted(key);
      diagTimerEnd(key, s.settings.soundOn, audioState(), shownAt.current);
      if (s.settings.soundOn) playEndSound();
      // 휴식 끝 진동 3번 (D-056). 다른 앱에 있다가 늦게 돌아왔으면(끝난 지 5초 넘음) 진동하지 않음
      if (hapticOn()) {
        if (buzzOnTime(key, Date.now())) diagHaptic(haptic(3));
        else diagHaptic('late');
      }
      // 실험: 시스템 알림 (켜 두고 허용했을 때, 이 휴식에 한 번, 늦지 않았을 때). 앱이 뒤에 있어도 시도 (타이머가 느려져 늦을 수 있음)
      if (shouldNotify({ on: notifyOn(), permission: notifyPermission(), endsAt: key, now: Date.now() })) void showAppNotification('휴식 끝', restNotifyBody(nextRef.current));
    }
  }, [rem, w?.timer?.endsAt]);

  // 모션 목업 v1 C19·C20·C25: 방금 완료로 바뀐 세트만 잠깐 표시 (처음 그릴 때 이미 완료인 세트는 제외)
  const doneKeys = w ? w.blocks.flatMap((b, bi) => b.items.flatMap((it, ii) => it.sets.flatMap((x, k) => (x.done ? [doneId(it.exerciseId, x, bi, ii, k)] : [])))) : [];
  const doneSig = doneKeys.join(',');
  const prevDone = useRef<{ id: string; keys: Set<string> } | null>(null);
  const [justDone, setJustDone] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    const prev = prevDone.current;
    prevDone.current = w ? { id: w.id, keys: new Set(doneKeys) } : null;
    if (!prev || !w || prev.id !== w.id) return;
    const fresh = doneKeys.filter((k) => !prev.keys.has(k));
    if (!fresh.length) { setJustDone((p) => (p.size ? new Set() : p)); return; } // 취소·되돌림이면 남은 표시도 비움
    setJustDone(new Set(fresh));
    const h = setTimeout(() => setJustDone(new Set()), 800);
    return () => clearTimeout(h);
  }, [doneSig, w?.id]);

  // 훅은 아래 조기 return 앞에 (렌더마다 훅 개수가 같게)
  /** 키보드(클릭 detail 0)로 묶거나 풀었으면 알림의 [되돌리기]로 초점을 옮김 (손가락으로 누른 경우는 그대로) */
  const kbAt = useRef(0);
  const undoRef = useRef<HTMLButtonElement>(null);
  const byKey = (e: MouseEvent) => { kbAt.current = e.detail === 0 ? Date.now() : 0; };
  useEffect(() => { if (linkNote?.kb) undoRef.current?.focus(); }, [linkNote?.id]);
  /** [되돌리기]: 키보드로 묶고·푼 경우 되돌린 뒤 초점을 다시 생긴 연결줄·이음매 버튼으로 (알림이 사라져 초점이 맨 앞으로 튀지 않게) */
  const undoNote = (n: { undo: () => Promise<unknown>; back: string; kb?: boolean }) => {
    void n.undo().then((r) => {
      if (!r) { setSwapNote('되돌리지 못했어요: 그사이 묶음이 바뀌었어요'); return; }
      if (!n.kb) return;
      // 다시 그려진 뒤 그 블록의 버튼으로 (없으면 50ms 간격으로 10번까지 다시 찾음)
      let tries = 0;
      const tick = () => { const el = document.querySelector(n.back) as HTMLElement | null; if (el) el.focus(); else if (++tries < 10) setTimeout(tick, 50); };
      setTimeout(tick, 0);
    });
  };
  if (!w) {
    return (
      <main>
        <ScreenHeader title="운동" />
        {remoteActiveOf(s) && <p role="status" class="card small">운동 「{remoteActiveOf(s)!.name}」은 다른 기기에서 진행 중이에요 (다른 기기로 넘어갔어요). 홈에서 볼 수 있어요.</p>}
        {finishErr && <div class="finish-err row between" style={{ alignItems: 'flex-start' }}><p role="alert" class="err-line"><Icon name="alert" size={18} />{finishErr}</p><button class="ghost icon-btn" aria-label="알림 닫기" onClick={() => setFinishError(null)}><Icon name="close" size={18} /></button></div>}
        <p class="sub">진행 중인 운동이 없어요. 루틴을 골라 시작하세요.</p>
        <div class="row between"><h2>루틴 고르기</h2><div class="row"><button onClick={() => go('#/routines')}>내 루틴 관리</button><button class="primary" onClick={() => go('#/plan')}>+ 플랜</button></div></div>
        <RoutineList s={s} mode="pick" />
      </main>
    );
  }

  // 모든 변경은 입력 중인 값(늦춘 저장)을 먼저 저장한 뒤 적용 (아이폰은 버튼을 눌러도 입력칸 포커스가 안 빠짐)
  const upd = (fn: (x: Workout) => Workout) => updateWorkoutAfterInputs(w.id, fn);
  const cur = currentStep(w);
  const nameOf = (id: string) => byId.get(id)?.name_ko ?? id;
  const idsOf = (b: WorkoutBlock) => b.items.map((it) => it.exerciseId);
  const note = (text: string, undo: () => Promise<unknown>, back: string) => {
    // 키보드로 누른 지 1초 안에 나온 알림만 초점을 옮김 (묶이지 않았던 키보드 누름이 뒤의 손가락 누름에 남지 않게)
    const kb = Date.now() - kbAt.current < 1000; kbAt.current = 0;
    setSwapNote(null); setLinkNote({ id: Date.now(), text, undo, back, kb });
  };
  /** 저장된 최신 기록에 적용하고, 실제로 바뀌었으면 결과를 돌려줌 (그사이 끝낸 세트는 그대로) */
  const change = async (fn: (cw: Workout) => Workout) => {
    const out: { w?: Workout } = {};
    await upd((cw) => { const n = fn(cw); if (n !== cw) out.w = n; return n; });
    return out.w;
  };
  /** 저장된 기록의 i 번째 블록이 화면에서 누른 그 블록(같은 운동·같은 순서)인지. 빠르게 두 번 누르면 화면 번호가 낡을 수 있어서 (검토 0.9.21) */
  const sameAt = (cw: Workout, i: number, ids: string[]) => { const b = cw.blocks[i]; return !!b && b.items.length === ids.length && b.items.every((it, j) => it.exerciseId === ids[j]); };
  /** 되돌리기: 처음 운동 id 로 블록을 다시 찾음 (그사이 순서가 바뀌거나 또 묶었으면 건드리지 않음) */
  const findAt = (cw: Workout, ids: string[]) => cw.blocks.findIndex((b) => b.items[0]?.exerciseId === ids[0]);
  /** 묶기: other 블록이 host 블록 운동 뒤에 붙음 (host 자리). from = 끌어서 묶을 때 끈 블록의 원래 자리 (되돌리면 그 자리로) */
  const doLink = async (host: number, other: number, from?: number) => {
    const hb = w.blocks[host], ob = w.blocks[other];
    if (!hb || !ob || !canLinkWorkout(w, host, other)) return;
    const hostIds = idsOf(hb), otherIds = idsOf(ob), hostT = timingOf(hb), otherT = timingOf(ob);
    const after = await change((cw) => (sameAt(cw, host, hostIds) && sameAt(cw, other, otherIds) ? linkWorkoutBlocks(cw, host, other, partOf) : cw));
    if (!after) return;
    const at = host - (other < host ? 1 : 0);
    setOpen(at);
    const c = currentStep(after);
    const next = c && c.block === at ? ` · 다음: ${nameOf(after.blocks[c.block]!.items[c.item]!.exerciseId)} ${roundOf(after, c) ? `${roundOf(after, c)}세트` : '웜업'}` : '';
    note(`${kindWord(after.blocks[at]!.items)}로 묶었어요${next}`, () => {
      setLinkNote(null);
      return change((cw) => {
        const i = findAt(cw, hostIds);
        if (!sameAt(cw, i, [...hostIds, ...otherIds])) return cw; // 그사이 묶음 안 운동을 바꿨으면 건드리지 않음
        let n = unlinkWorkoutBlockAt(cw, i, hostIds.length - 1, partOf, restFor);
        n = setBlockTiming(setBlockTiming(n, i, hostT), i + 1, otherT);
        return from === undefined ? n : moveWorkoutBlock(n, i + 1, from);
      }).then((r) => { setOpen(host); return r; });
    }, `.wk-link[data-link="${host}"] .wk-link-btn`);
  };
  /** 묶음 bi 를 k 번째 운동 뒤에서 둘로 */
  const doUnlinkAt = async (bi: number, k: number) => {
    const b = w.blocks[bi];
    if (!b) return;
    const ids = idsOf(b), t = timingOf(b);
    const after = await change((cw) => (sameAt(cw, bi, ids) ? unlinkWorkoutBlockAt(cw, bi, k, partOf, restFor) : cw));
    if (!after) return;
    const c = currentStep(after);
    setOpen(c && (c.block === bi || c.block === bi + 1) ? c.block : bi);
    note('여기서 풀었어요', () => {
      setLinkNote(null);
      return change((cw) => {
        const i = findAt(cw, ids);
        if (i < 0 || cw.blocks[i]!.items.length !== k + 1 || cw.blocks[i + 1]?.items[0]?.exerciseId !== ids[k + 1]) return cw;
        return relinkWorkoutBlocks(cw, i, 2, partOf, t);
      }).then((r) => { setOpen(bi); return r; });
    }, `.wk-seam[data-seam-b="${bi}"][data-seam="${k}"] .wk-seam-btn`);
  };
  /** 묶음을 운동마다 낱개로 (⋯ 메뉴) */
  const doUnlinkAll = async (bi: number) => {
    const b = w.blocks[bi];
    if (!b) return;
    const ids = idsOf(b), t = timingOf(b);
    const after = await change((cw) => (sameAt(cw, bi, ids) ? unlinkWorkoutBlock(cw, bi, partOf, restFor) : cw));
    if (!after) return;
    const c = currentStep(after);
    setOpen(c && c.block >= bi && c.block < bi + ids.length ? c.block : bi);
    note('묶음을 풀었어요', () => {
      setLinkNote(null);
      return change((cw) => {
        const i = findAt(cw, ids);
        if (i < 0 || ids.some((id, j) => cw.blocks[i + j]?.items.length !== 1 || cw.blocks[i + j]!.items[0]!.exerciseId !== id)) return cw;
        return relinkWorkoutBlocks(cw, i, ids.length, partOf, t);
      }).then((r) => { setOpen(bi); return r; });
    }, `.wk-seam[data-seam-b="${bi}"] .wk-seam-btn`);
  };
  const openIdx = open ?? cur?.block ?? 0;
  const history = histMemo;
  const prog = progress(w, nowMs, (id, reps) => { const e = byId.get(id); return e ? setTime(e, reps) : 40; });
  const complete = (st: Step) => { unlockAudio(); void upd((cw) => completeSet(cw, st, Date.now())); setOpen(null); };
  /** 큰 ✓(아래 도크)만: 묶음이면 이 라운드 남은 세트를 한 번에 (D-066). 저장된 최신 기록으로 라운드를 다시 고름 */
  const completeMain = (st: Step) => { unlockAudio(); void upd((cw) => completeRound(cw, st, Date.now())); setOpen(null); };
  const curItem = cur ? w.blocks[cur.block]!.items[cur.item]! : undefined;
  const nextRest = cur ? restAfter(w, cur) : null;
  // D-055 2단계: 볼륨(완료 작업 세트), 기록 갱신(앱 기준)
  const volume = summarize(w, byId, s.bodyweight).volume;
  const prs = prsMemo;
  const isBar = (exId: string) => !!byId.get(exId)?.equipment.some((e) => e === 'barbell' || e === 'smith');
  const openPlate = async (b: number, i: number, k: number) => { await flushPending(); setPlate(activeOf(getState())?.blocks[b]?.items[i]?.sets[k]?.weight ?? 20); };

  /** 세트 줄 아래 펼침: 현재 세트는 늘 2줄 (① 무게·횟수 −/+ · 원판, ② RIR · 메모), 다른 세트는 번호를 누르면 (RIR, 원판, 메모) */
  const detailRow = (b: number, i: number, k: number, x: SetLog, isCur: boolean, label: string, timeEx: boolean) => {
    const st = { block: b, item: i, set: k };
    const it = w.blocks[b]!.items[i]!;
    return (
      <div class="set-detail">
        {isCur && (
          /* 값은 위 줄 칸에만 (되풀이하지 않음). 버튼만: kg −2.5 +2.5 · 회 −1 +1 (시간 운동은 초 −5 +5) */
          <div class="row nudge" role="group" aria-label={`${label} 빠른 조절`}>
            <span class="nudge-k" aria-hidden="true">kg</span>
            <button class="tonal nudge-b" aria-label={`${label} 무게 조절 줄이기`} title="2.5kg 줄이기" onClick={() => void upd((cw) => stepSet(cw, st, 'weight', -2.5))}>−2.5</button>
            <button class="tonal nudge-b" aria-label={`${label} 무게 조절 늘리기`} title="2.5kg 늘리기" onClick={() => void upd((cw) => stepSet(cw, st, 'weight', 2.5))}>+2.5</button>
            <span class="nudge-k" aria-hidden="true">{timeEx ? '초' : '회'}</span>
            {timeEx ? <>
              <button class="tonal nudge-b" aria-label={`${label} 초 조절 줄이기`} title="5초 줄이기" onClick={() => void upd((cw) => stepSet(cw, st, 'seconds', -5))}>−5</button>
              <button class="tonal nudge-b" aria-label={`${label} 초 조절 늘리기`} title="5초 늘리기" onClick={() => void upd((cw) => stepSet(cw, st, 'seconds', 5))}>+5</button>
            </> : <>
              <button class="tonal nudge-b" aria-label={`${label} 횟수 조절 줄이기`} title="1회 줄이기" onClick={() => void upd((cw) => stepSet(cw, st, 'reps', -1))}>−1</button>
              <button class="tonal nudge-b" aria-label={`${label} 횟수 조절 늘리기`} title="1회 늘리기" onClick={() => void upd((cw) => stepSet(cw, st, 'reps', 1))}>+1</button>
            </>}
            {isBar(it.exerciseId) && <button class="chip nudge-plate" aria-label={`${label} 원판 계산`} onClick={() => void openPlate(b, i, k)}>원판</button>}
          </div>
        )}
        <div class="row wrap small set-tools">
          {/* 웜업 표시 끄기 (D-070): 아직 안 한 웜업. 미리 표시를 끈 첫 세트(자동 값·15회 이상)는 다시 켤 수 있음 */}
          {!x.done && (x.warmup || (k === 0 && !!x.auto && (x.reps ?? 0) >= WARMUP_RULE.minReps)) && it.target.seconds === undefined && (
            <button class={`chip ${x.warmup ? 'on' : ''}`} aria-pressed={x.warmup} aria-label={`${label} 웜업 표시`} onClick={() => void upd((cw) => updateSet(cw, st, { warmup: !x.warmup }))}>웜업 W</button>
          )}
          {!x.warmup && <>
            <span class="sub" title="남은 횟수 여유 (RIR)">RIR</span>
            {[0, 1, 2, 3].map((r) => <button key={r} class={`chip ${x.rir === r ? 'on' : ''}`} aria-pressed={x.rir === r} onClick={() => upd((cw) => updateSet(cw, st, { rir: x.rir === r ? undefined : r }))}>{r}{r === 3 ? '+' : ''}</button>)}
          </>}
          {!isCur && isBar(it.exerciseId) && <button class="chip" aria-label={`${label} 원판 계산`} onClick={() => void openPlate(b, i, k)}>원판</button>}
          <button class="chip" aria-label={`${label} 메모`} onClick={() => setMemo({ title: `${label} 메모`, value: x.memo, save: (m) => void upd((cw) => updateSet(cw, st, { memo: m })) })}>메모</button>
        </div>
      </div>
    );
  };

  /** letter = 묶음 안 운동 글자 (A·B…, 번호 칸에 "A1"·"AW") */
  const setRow = (b: number, i: number, k: number, x: SetLog, prevSet: SetLog | undefined, letter = '') => {
    const st = { block: b, item: i, set: k };
    const isCur = !!cur && cur.block === b && cur.item === i && cur.set === k;
    const it = w.blocks[b]!.items[i]!;
    const timeEx = it.target.seconds !== undefined;
    const workNo = it.sets.slice(0, k + 1).filter((z) => !z.warmup).length;
    const label = `${nameOf(it.exerciseId)} ${x.warmup ? '웜업' : workNo + '세트'}`;
    const autoW = isAutoWarmup(x);
    const key = `${b}-${i}-${k}`;
    const pr = x.done ? prs.get(key) : undefined;
    const expanded = isCur || detail === key;
    const prevTxt = prevText(prevSet, timeEx, isBodyweight(byId.get(it.exerciseId)));
    return (
      <div key={`${i}-${k}`} class="set-wrap">
        <div class={`set-row ${x.done ? 'done' : ''} ${isCur ? 'current' : ''} ${x.warmup ? 'warm' : ''}`}>
          <button class="set-idx" aria-label={`${label} 자세히 (RIR·메모)`} aria-expanded={expanded} title="누르면 RIR·메모" onClick={() => { if (!isCur) setDetailKey(detail === key ? null : key); }}><span class="idx-n">{letter && <span class={`grp-dot g${(letter.charCodeAt(0) - 65) % 4}`} aria-hidden="true" />}{letter}{x.warmup ? 'W' : workNo}</span><Icon name="chevron" size={12} class={`idx-chev${expanded ? ' open' : ''}`} /></button>
          <span class="set-prev" aria-label={`${label} 지난번 ${prevTxt === '-' ? '없음' : prevSpoken(prevSet, timeEx, isBodyweight(byId.get(it.exerciseId)))}`}>{prevTxt}</span>
          <NumInput pendingKey={`${b}-${i}-${k}-w`} label={`${label} 무게`} value={x.weight} suffix="" onChange={(v) => upd((cw) => updateSet(cw, st, { weight: v }))} />
          {timeEx
            ? <NumInput integer pendingKey={`${b}-${i}-${k}-s`} label={`${label} 초`} value={x.seconds} suffix="" onChange={(v) => upd((cw) => updateSet(cw, st, { seconds: v }))} />
            : <NumInput integer pendingKey={`${b}-${i}-${k}-r`} label={`${label} 횟수`} value={x.reps} suffix="" onChange={(v) => upd((cw) => updateSet(cw, st, { reps: v }))} />}
          {x.done
            ? <button class={`check done${justDone.has(doneId(it.exerciseId, x, b, i, k)) ? ' just-done' : ''}`} data-motion="C19 C20 C25" aria-label="완료 취소" title={`${label} 완료됨 (누르면 완료 취소)`} onClick={() => upd((cw) => undoSet(cw, st))}><Icon name="check" size={22} /></button>
            : <button class={`check ${isCur ? 'cur' : ''}`} aria-label={`${label} 완료`} onClick={() => complete(st)}><Icon name="check" size={22} /></button>}
        </div>
        {autoW && <p class="sub small autow-line">지난번 무게의 절반 이하·15회 이상이라 웜업(W)으로 표시했어요</p>}
        {pr && (
          <div class="pr-line" title="앱 기준: 추정 1RM(Epley, 12회 이하)이 지난 최고보다 크거나, 지난 어떤 세트보다 무겁거나, 그 무게 이상에서 횟수가 더 많음">
            <span class="pr-badge"><Icon name="star" size={14} />기록 갱신</span>
            <span class="sub small">{pr === '1rm' ? '추정 1RM 최고' : pr === 'weight' ? '가장 무거운 무게' : '이 무게 이상 최다 횟수'} · 앱 기준</span>
          </div>
        )}
        {expanded && detailRow(b, i, k, x, isCur, label, timeEx)}
        {x.memo && <div class="pill set-memo memo-line"><Icon name="note" size={14} />{x.memo}</div>}
      </div>
    );
  };

  /** 운동 하나의 ⋯ 메뉴 (교체·건너뛰기/되살리기·메모·원판·정보) */
  const itemMenu = (bi: number, ii: number): MenuItem[] => {
    const it = w.blocks[bi]!.items[ii]!;
    const n = nameOf(it.exerciseId);
    const firstOpen = Math.max(0, it.sets.findIndex((x) => !x.done));
    return [
      { label: '교체', aria: `${n} 교체`, run: () => setPicker({ mode: 'swap', b: bi, i: ii }) },
      { label: it.skipped ? '되살리기' : '건너뛰기', aria: `${n} ${it.skipped ? '되살리기' : '건너뛰기'}`, run: () => void upd((cw) => skipItem(cw, bi, ii, !it.skipped)) },
      ...(w.blocks[bi]!.kind !== 'single' && w.blocks[bi]!.items.length > 1 ? [{ label: '묶음 풀기', aria: `${n} 묶음 풀기`, run: (e?: MouseEvent) => { if (e) byKey(e); void doUnlinkAll(bi); } }] : []),
      { label: '운동 메모', aria: `${n} 메모`, run: () => setMemo({ title: `${n} 메모`, value: it.memo, save: (m) => void upd((cw) => setItemMemo(cw, bi, ii, m)) }) },
      ...(isBar(it.exerciseId) ? [{ label: '원판 계산', aria: `${n} 원판 계산기`, run: () => void openPlate(bi, ii, firstOpen) }] : []),
      { label: '정보 (영상 등급·자세 포인트)', aria: `${n} 정보 보기`, run: () => go(`#/exercises/${encodeURIComponent(it.exerciseId)}`) },
    ];
  };
  const menuBtn = (bi: number, ii: number) => (
    <button class="icon-btn round wk-more" aria-label={`${nameOf(w.blocks[bi]!.items[ii]!.exerciseId)} 메뉴`} aria-haspopup="dialog" onClick={() => setMenu({ b: bi, i: ii })}><Icon name="more" /></button>
  );
  /** D-080: ⋯ 메뉴를 거치지 않는 바로 교체 */
  const swapBtn = (bi: number, ii: number) => (
    <button class="icon-btn round wk-swap" aria-label={`${nameOf(w.blocks[bi]!.items[ii]!.exerciseId)} 바로 교체`} aria-haspopup="dialog" onClick={() => setPicker({ mode: 'swap', b: bi, i: ii })}><Icon name="swap" size={20} /></button>
  );
  const infoLink = (exId: string) => {
    const ex = byId.get(exId);
    return hasDbInfo(ex)
      ? <a class="btn info-btn info-db" href={`#/exercises/${encodeURIComponent(exId)}`} aria-label={`${nameOf(exId)} 정보 (내 운동 DB: 영상 등급·자세 포인트)`} title="내 운동 DB 있음 (영상 등급·자세 포인트)"><span class="ib-dot"><Icon name="exercises" size={18} /></span></a>
      : <a class="btn info-btn" href={`#/exercises/${encodeURIComponent(exId)}`} aria-label={`${nameOf(exId)} 정보 (DB 없음)`} title="정보 (내 운동 DB 없음)"><span class="ib-dot"><Icon name="info" size={18} /></span></a>;
  };

  // 브라우저 기본 confirm()은 조용히 취소될 수 있어 앱 안 확인 창을 씀 (D-038). 빈 운동·늦은 끝내기는 finishFlow 가 물음 (D-065·D-072)
  const finish = () => void askAndFinish(w.id, { left: prog.totalSets - prog.doneSets });
  const prevOf = (exId: string) => prevCache.get(exId) ?? (() => { const p = previousSetsFor(history, exId, w.id); prevCache.set(exId, p); return p; })();
  const footBtns = (bi: number, ii: number) => {
    const it = w.blocks[bi]!.items[ii]!;
    return <>
      <button class="tonal" onClick={() => upd((cw) => addSet(cw, bi, ii))}>+ 세트</button>
      <button class="tonal" onClick={() => upd((cw) => addSet(cw, bi, ii, true))}>+ 웜업</button>
      {it.sets.length > 1 && !it.sets[it.sets.length - 1]!.done && <button class="tonal" onClick={() => upd((cw) => removeSet(cw, { block: bi, item: ii, set: it.sets.length - 1 }))}>− 세트</button>}
    </>;
  };
  /**
   * 묶음 블록 (D-066): 위에 운동 A·B 이름, 아래 세트 표를 라운드별로 묶어 (1라운드: A1·B1 …).
   * 웜업은 맨 앞 한 묶음. 줄마다 ✓는 그 세트만(현재 줄도), 아래 큰 ✓만 라운드 한 번에 (B1, "줄마다 체크는 그대로")
   */
  const groupBody = (bi: number) => {
    const b = w.blocks[bi]!;
    const items = b.items.map((it, ii) => ({ it, ii, letter: String.fromCharCode(65 + ii) }));
    const act = items.filter((x) => !x.it.skipped);
    const warm = act.flatMap((x) => x.it.sets.map((s, k) => ({ ...x, s, k })).filter((y) => y.s.warmup));
    const work = act.map((x) => ({ ...x, idx: x.it.sets.map((s, k) => (s.warmup ? -1 : k)).filter((k) => k >= 0) }));
    const rounds = Math.max(0, ...work.map((x) => x.idx.length));
    const curRound = cur && cur.block === bi && !w.blocks[bi]!.items[cur.item]!.sets[cur.set]!.warmup ? roundOf(w, cur) : 0;
    const allTime = act.length > 0 && act.every((x) => x.it.target.seconds !== undefined);
    const grp = isGroup(w, bi);
    return (
      <>
        {items.map(({ it, ii, letter }) => {
          const ex = byId.get(it.exerciseId);
          const g = ex ? resolveGrade(ex, ex.part, s.settings.level, undefined, s.meta.get(ex.id)?.userGrade) : undefined;
          const nextIt = b.items[ii + 1];
          return (
            <Fragment key={ii}>
            <div class={`wk-item grp-item${it.skipped ? ' skipped' : ''}`}>
              <div class="row wk-item-head">
                {/* 묶음: 운동 글자(A·B)를 맨 앞에, 등급은 이름 뒤 "등급 S" (글자와 헷갈리지 않게) */}
                <strong class="grow"><span class="grp-letter">{letter}.</span> {nameOf(it.exerciseId)}</strong>
                {g && <GradeBadge g={g} prefix />}
                {it.skipped && <span class="pill">건너뜀</span>}
                {infoLink(it.exerciseId)}
                {swapBtn(bi, ii)}
                {menuBtn(bi, ii)}
              </div>
              {it.skipped && <button class="tonal" onClick={() => upd((cw) => skipItem(cw, bi, ii, false))}>되살리기</button>}
              {it.memo && <p class="sub small memo-line"><Icon name="note" size={14} />{it.memo}</p>}
            </div>
            {nextIt && (
              /* 이음매: 아무 곳이나 누르면 여기서 둘로 나뉨 (화면 읽기용 버튼은 왼쪽 하나) */
              <div class="wk-seam" data-seam-b={bi} data-seam={ii}>
                <button class="wk-seam-btn" aria-label={`${nameOf(it.exerciseId)}·${nameOf(nextIt.exerciseId)} 사이에서 묶음 풀기`} onClick={(e) => { byKey(e); void doUnlinkAt(bi, ii); }}><Icon name="chain-linked" size={26} /></button>
                <button class="wk-seam-mid" tabIndex={-1} aria-hidden="true" onClick={(e) => { byKey(e); void doUnlinkAt(bi, ii); }}><span>여기서 풀기</span></button>
                <button class="wk-seam-btn" tabIndex={-1} aria-hidden="true" onClick={(e) => { byKey(e); void doUnlinkAt(bi, ii); }}><Icon name="chain-linked" size={26} /></button>
              </div>
            )}
            </Fragment>
          );
        })}
        {act.length > 0 && (
          <div class="set-table grp-table">
            <div class="set-row set-head" aria-hidden="true"><span>세트</span><span>지난번</span><span>kg</span><span>{allTime ? '초' : '회'}</span><span><Icon name="check" size={16} /></span></div>
            {warm.length > 0 && (
              <div class="round-grp warm" role="group" aria-label="웜업">
                <div class="round-cap">웜업</div>
                {warm.map((y) => setRow(bi, y.ii, y.k, y.s, prevFor(prevOf(y.it.exerciseId), y.it.sets, y.k), y.letter))}
              </div>
            )}
            {Array.from({ length: rounds }, (_, r) => {
              const rows = work.filter((x) => x.idx[r] !== undefined);
              const allDone = rows.every((x) => x.it.sets[x.idx[r]!]!.done);
              const isCurR = grp && curRound === r + 1;
              return (
                <div key={r} class={`round-grp${isCurR ? ' cur' : ''}${allDone ? ' done' : ''}`} role="group" aria-label={`${r + 1}라운드${allDone ? ' 완료' : ''}`}>
                  <div class="round-cap">{r + 1}라운드{allDone ? ' · 완료' : isCurR ? ' · 지금' : ''}</div>
                  {rows.map((x) => setRow(bi, x.ii, x.idx[r]!, x.it.sets[x.idx[r]!]!, prevFor(prevOf(x.it.exerciseId), x.it.sets, x.idx[r]!), x.letter))}
                </div>
              );
            })}
          </div>
        )}
        {act.map((x) => (
          <div class="row set-foot" key={`f${x.ii}`}><span class="grp-foot-l" aria-hidden="true">{x.letter}</span>{footBtns(bi, x.ii)}</div>
        ))}
      </>
    );
  };
  const delta = prog.deltaSec;
  // I-01: 끝난 휴식은 저장된 endsAt 기준으로 계속 보임 (탭을 나갔다 와도). 모든 세트를 끝냈으면(cur 없음) 숨겨 '운동 끝내기'가 보이게
  const over = restOverSec(w.timer, nowMs);
  const overView = restOverView(over);
  const timerOn = !!w.timer && (rem > 0 || !!cur);
  const total = w.timer ? Math.max(1, Math.round((w.timer.endsAt - w.timer.startedAt) / 1000)) : 1;
  const R = 18; const ring = ringDash(rem, total, 2 * Math.PI * R); // 남은 비율만큼 칠함 → 줄어듦
  // 다음 세트 요약 (도크 한 줄, 캡션)
  const curSetLabel = cur && curItem ? (curItem.sets[cur.set]!.warmup ? '웜업' : `${curItem.sets.slice(0, cur.set + 1).filter((z) => !z.warmup).length}세트`) : '';
  const curLetter = cur && w.blocks[cur.block]!.kind !== 'single' ? `${String.fromCharCode(65 + cur.item)}. ` : '';
  // 묶음 라운드 (D-066): 큰 ✓가 이 라운드의 남은 세트를 한 번에 완료
  const round = cur ? roundSteps(w, cur) : [];
  const roundNo = cur && round.length > 1 ? roundOf(w, cur) : 0;
  const roundLetters = round.map((x) => String.fromCharCode(65 + x.item)).join('+');
  // 다음 세트 글은 한 모양 "글자 N세트": 라운드면 "A+B 2세트", 하나면 "B 2세트"(도크) / "B. 이름 2세트"(큰 ✓)
  const nextText = cur && curItem ? (roundNo ? `${roundLetters} ${roundNo}세트` : `${curLetter}${nameOf(curItem.exerciseId)} ${curSetLabel}`) : '';
  const nextShort = roundNo ? `${roundLetters} ${roundNo}세트` : `${curLetter.replace('. ', ' ')}${curSetLabel}`;
  const mainAria = roundNo ? `현재 세트 완료 · ${roundLetters} ${roundNo}세트 한 번에` : '현재 세트 완료';
  const mainRest = cur && roundNo ? restAfter(w, round[round.length - 1]!) : nextRest;
  nextRef.current = nextText;
  const menuItem = menu ? w.blocks[menu.b]?.items[menu.i] : undefined;

  return (
    <main class="wk-main">
      <ScreenHeader eyebrow="운동 중" title={w.name}>
        <div class="row head-actions wk-actions">
          <button class="ghost" aria-label="운동 메모" onClick={() => setMemo({ title: '오늘 운동 메모', value: w.memo, save: (m) => void upd((cw) => setWorkoutMemo(cw, m)) })}><Icon name="note" size={18} />메모</button>
          <button class="wk-finish" data-finish onClick={finish}>끝내기</button>
        </div>
      </ScreenHeader>
      {w.memo && <p class="sub small memo-line"><Icon name="note" size={14} />{w.memo}</p>}
      {/* 숫자 3개 (D-055 2단계): 경과 시간(파랑)·볼륨·세트 */}
      <section class="wk-metrics" aria-label="운동 진행">
        <div class="metrics3">
          <Metric label="시간" parts={[[mmss(prog.elapsedSec), '']]} statusClass="sub">{`남은 예상 ${mmss(prog.remainingSec)}`}</Metric>
          <Metric label="볼륨" roll parts={[[volume.toLocaleString(), 'kg']]} />
          <Metric label="세트" parts={[[`${prog.doneSets}/${prog.totalSets}`, '세트']]} />
        </div>
        <div class="progress" aria-hidden="true"><div data-motion="C13" style={{ width: `${prog.totalSets ? (100 * prog.doneSets) / prog.totalSets : 0}%` }} /></div>
        {delta !== undefined && Math.abs(delta) >= 60 && <div class="sub small wk-delta" aria-label="예정 대비">{delta > 0 ? `예정보다 약 ${Math.round(delta / 60)}분 늦음` : `예정보다 약 ${Math.round(-delta / 60)}분 빠름`}</div>}
      </section>
      <p class="sr-only" aria-live="polite">{dnd.msg}</p>

      {w.blocks.map((b, bi) => {
        const isOpen = bi === openIdx;
        const doneAll = b.items.every((it) => it.skipped || it.sets.every((x) => x.done));
        const single = b.kind === 'single';
        const linked = !single && isGroup(w, bi);
        const nb = w.blocks[bi + 1];
        const canLink = !!nb && canLinkWorkout(w, bi, bi + 1);
        const pairWord = canLink ? kindWord([...b.items, ...nb!.items]) : '';
        const hot = cur?.block === bi;
        const doLinkHere = () => void doLink(bi, bi + 1);
        return (
          <Fragment key={bi}>
          <div class={`card wk-card ${hot ? 'active' : ''} ${doneAll ? 'all-done' : ''}${linked ? ' linked' : ''}`} {...dnd.itemAttrs(bi)}>
            <div class="row wk-head">
              {w.blocks.length > 1 && <button {...dnd.handleProps(bi)}>≡</button>}
              <div class="row between grow wk-title" onClick={() => setOpen(isOpen ? -1 : bi)} role="button" aria-expanded={isOpen}>
                <div class="grow">
                  {!single && <span class="badge kind">{linked && <Icon name="chain-linked" size={16} class="kind-chain" />}{b.kind === 'superset' ? '슈퍼세트' : '컴파운드 세트'} · 번갈아</span>}
                  <div><strong>{b.items.map((it) => nameOf(it.exerciseId)).join(' + ')}</strong>{doneAll && <span class="done-chip"><Icon name="check" size={14} />완료</span>}</div>
                  <div class="pill">{single ? `세트 간 휴식 ${b.restSec}초` : `라운드 후 휴식 ${b.roundRestSec}초`}</div>
                </div>
                <Icon name="chevron" size={18} class={`wk-chev${isOpen ? ' open' : ''}`} />
              </div>
              {single && swapBtn(bi, 0)}
              {single && menuBtn(bi, 0)}
            </div>
            {isOpen && !single && groupBody(bi)}
            {isOpen && single && b.items.map((it, ii) => {
              const ex = byId.get(it.exerciseId);
              const g = ex ? resolveGrade(ex, ex.part, s.settings.level, undefined, s.meta.get(ex.id)?.userGrade) : undefined;
              const prev = prevCache.get(it.exerciseId) ?? (() => { const p = previousSetsFor(history, it.exerciseId, w.id); prevCache.set(it.exerciseId, p); return p; })();
              const timeEx = it.target.seconds !== undefined;
              return (
                <div key={ii} class={`wk-item${it.skipped ? ' skipped' : ''}`}>
                  <div class="row wk-item-head">
                    {g && <GradeBadge g={g} />}
                    {!single ? <strong class="grow">{String.fromCharCode(65 + ii)}. {nameOf(it.exerciseId)}</strong> : <span class="grow sub small">{it.skipped ? '건너뜀' : `지난번 ${prev.at ? sinceText(prev.at, Date.now()) : '기록 없음'}`}</span>}
                    {infoLink(it.exerciseId)}
                    {!single && menuBtn(bi, ii)}
                  </div>
                  {!it.skipped && (
                    <div class="set-table">
                      <div class="set-row set-head" aria-hidden="true"><span>세트</span><span>지난번</span><span>kg</span><span>{timeEx ? '초' : '회'}</span><span><Icon name="check" size={16} /></span></div>
                      {it.sets.map((x, k) => setRow(bi, ii, k, x, prevFor(prev, it.sets, k)))}
                    </div>
                  )}
                  {!it.skipped && (
                    <div class="row set-foot">
                      <button class="tonal" onClick={() => upd((cw) => addSet(cw, bi, ii))}>+ 세트</button>
                      <button class="tonal" onClick={() => upd((cw) => addSet(cw, bi, ii, true))}>+ 웜업</button>
                      {it.sets.length > 1 && !it.sets[it.sets.length - 1]!.done && <button class="tonal" onClick={() => upd((cw) => removeSet(cw, { block: bi, item: ii, set: it.sets.length - 1 }))}>− 세트</button>}
                    </div>
                  )}
                  {it.skipped && <button class="tonal" onClick={() => upd((cw) => skipItem(cw, bi, ii, false))}>되살리기</button>}
                  {it.memo && <p class="sub small memo-line"><Icon name="note" size={14} />{it.memo}</p>}
                </div>
              );
            })}
          </div>
          {canLink && (
            /* 연결줄: 왼쪽·오른쪽 쇠사슬·가운데 어디를 눌러도 바로 묶임 (화면 읽기용 버튼은 왼쪽 하나). 글은 지금 할 운동 아래 줄에만 (반복 줄이기) */
            <div class={`wk-link${hot ? ' hot' : ''}`} data-link={bi}>
              <button class="wk-link-btn" aria-label={`${withGwa(b.items.map((it) => nameOf(it.exerciseId)).join(' + '))} ${nb!.items.map((it) => nameOf(it.exerciseId)).join(' + ')} ${pairWord}로 묶기`} onClick={(e) => { byKey(e); doLinkHere(); }}><Icon name="chain-open" size={26} /></button>
              <button class="wk-link-mid" tabIndex={-1} aria-hidden="true" onClick={(e) => { byKey(e); doLinkHere(); }}>{hot && <span>{`${withGwa(nameOf(nb!.items[0]!.exerciseId))} ${pairWord}로 묶기`}</span>}</button>
              <button class="wk-link-btn" tabIndex={-1} aria-hidden="true" onClick={(e) => { byKey(e); doLinkHere(); }}><Icon name="chain-open" size={26} /></button>
            </div>
          )}
          </Fragment>
        );
      })}
      <button class="big" onClick={() => setPicker({ mode: 'add' })}>+ 운동 추가</button>
      <button class="big wk-finish wk-finish-bottom" data-finish onClick={finish}>운동 끝내기</button>

      {/* 아래 도크 하나 (D-055 2단계): 휴식 중 = [고리·남은 시간·다음] [−15] [+15] [건너뛰기] [✓ 현재 세트 완료], 아닐 때 = 넓은 완료 버튼 한 줄 */}
      <div class={`timer dock${w.timer && rem === 0 ? ' end flash' : ''}`} role="timer" aria-live="polite">
        {finishErr && <div class="finish-err row between" style={{ alignItems: 'flex-start' }}><p role="alert" class="err-line"><Icon name="alert" size={18} />{finishErr}</p><button class="ghost icon-btn" aria-label="알림 닫기" onClick={() => setFinishError(null)}><Icon name="close" size={18} /></button></div>}
        {linkNote && (
          <div class="rest-hint link-note" role="status" {...noteHold}>
            <Icon name="chain-linked" size={20} /><span class="grow">{linkNote.text}</span>
            <button class="ghost" ref={undoRef} onClick={() => undoNote(linkNote)}>되돌리기</button>
            <button class="ghost icon-btn" aria-label="알림 닫기" onClick={() => setLinkNote(null)}><Icon name="close" size={18} /></button>
          </div>
        )}
        {swapNote && (
          <div class="rest-hint" role="status">
            <Icon name="info" size={18} /><span class="grow">{swapNote}</span>
            <button class="ghost icon-btn" aria-label="알림 닫기" onClick={() => setSwapNote(null)}><Icon name="close" size={18} /></button>
          </div>
        )}
        {timerOn && w.timer && hintFor === w.timer.startedAt && (
          <div class="rest-hint" role="note" aria-label="휴식 알림 안내">
            <Icon name="info" size={18} /><span class="grow">{restHintText(hapticOn(), hapticMethod())}</span>
            <button class="ghost icon-btn" aria-label="안내 닫기" onClick={() => setHintFor(null)}><Icon name="close" size={18} /></button>
          </div>
        )}
        {timerOn && w.timer ? (
          <div class={`rest-pill${rem === 0 ? ' end' : ''}${rem === 0 && overView.warn ? ' over' : ''}`}>
            <svg class="ring" width="44" height="44" viewBox="0 0 44 44" aria-hidden="true" data-fraction={ring.fraction.toFixed(3)}>
              <circle cx="22" cy="22" r={R} class="ring-bg" />
              <circle cx="22" cy="22" r={R} class="ring-fg" stroke-dasharray={`${ring.dasharray}`} stroke-dashoffset={`${ring.dashoffset}`} transform="rotate(-90 22 22)" />
            </svg>
            <div class="rp-mid grow">
              <div class="rp-num" aria-hidden={rem === 0 ? 'true' : undefined} aria-label={rem > 0 ? `휴식 남은 시간 ${rem}초` : undefined}>{rem > 0 ? mmss(rem) : overView.capped ? '1시간+' : `+${mmss(over)}`}</div>
              {/* 화면에는 짧게 "다음: …", 화면 읽기·시험에는 휴식 이름 전체 */}
              <div class="rp-label" aria-hidden="true">{rem > 0 ? (curSetLabel ? `다음 ${nextShort}` : '휴식') : overView.label}</div>
              <span class="sr-only">{rem > 0 ? w.timer.label : (overView.warn ? '휴식 끝, 2분 넘게 지남, 다음 세트' : '휴식 끝, 다음 세트')}{nextText ? ` · 다음 ${nextText}` : ''}</span>
            </div>
            {rem > 0 && <button class="rp-btn" aria-label="15초 줄이기" onClick={() => upd((cw) => adjustTimer(cw, -15, Date.now()))}>−15</button>}
            <button class="rp-btn" aria-label="15초 늘리기" onClick={() => upd((cw) => adjustTimer(cw, 15, Date.now()))}>+15</button>
            <button class="rp-btn" aria-label="휴식 건너뛰기" onClick={() => void upd((cw) => clearTimer(cw))}><Icon name="skip" size={20} /></button>
            {cur && curItem && (
              <button class="rp-done" onClick={() => completeMain(cur)} aria-label={mainAria} title={`${nextText} 완료`}>
                <Icon name="check" size={22} /><span class="sr-only">{nextText} 완료</span>
              </button>
            )}
          </div>
        ) : cur && curItem ? (
          <button class="ok wk-done" onClick={() => completeMain(cur)} aria-label={mainAria}>
            <Icon name="check" size={20} /><span class="wd-text">{nextText} 완료</span>
            {mainRest ? <span class="small wd-rest">→ 휴식 {mainRest.sec}초</span> : null}
          </button>
        ) : (
          <button class="primary wk-done" data-finish onClick={() => void askAndFinish(w.id, { plain: true })}>모든 세트 완료 · 운동 끝내기</button>
        )}
      </div>

      {plate !== null && <PlateSheet weight={plate} onClose={() => setPlate(null)} />}
      {memo && <MemoSheet title={memo.title} value={memo.value} onSave={memo.save} onClose={() => setMemo(null)} />}
      {menu && menuItem && <MenuSheet title={nameOf(menuItem.exerciseId)} items={itemMenu(menu.b, menu.i)} onClose={() => setMenu(null)} />}
      {picker && (
        <ExercisePicker s={s} all={all} title={picker.mode === 'swap' ? '운동 교체' : '운동 추가'}
          from={picker.mode === 'swap' ? w.blocks[picker.b]!.items[picker.i]!.exerciseId : undefined}
          part={picker.mode === 'swap' ? byId.get(w.blocks[picker.b]!.items[picker.i]!.exerciseId)?.part : undefined}
          exclude={w.blocks.flatMap((b) => b.items.map((it) => it.exerciseId))} /* 같은 운동 두 번 불가: 동기화·늦은 기록이 운동 이름으로 짝지음 (D-037) */
          onClose={() => setPicker(null)}
          onPick={(e) => {
            if (picker.mode === 'swap') {
              // 완료 세트는 남기고 안 한 세트만 새 운동으로 (묶음이면 묶음 다음에 따로). 새 카드를 열어 보여 줌
              const { b, i } = picker;
              const hadDone = w.blocks[b]!.items[i]!.sets.some((x) => x.done && !x.warmup);
              if (swapSplitsGroup(w, b, i)) setSwapNote('묶음 다음에 따로 해요');
              if (hadDone) setOpen(b + 1);
              void upd((cw) => swapItem(cw, b, i, e.id, history, e));
            }
            else upd((cw) => appendExercise(cw, e.id, 3, e.measure === 'time' ? 0 : targetReps(e), e.mechanics === 'compound' ? s.settings.rest.compound : s.settings.rest.isolation, history, e.measure === 'time' ? e.default_seconds ?? 30 : undefined));
            setPicker(null);
          }} />
      )}
    </main>
  );
}

