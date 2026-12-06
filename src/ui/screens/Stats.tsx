import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AppState } from '../store';
import { mutate, historyOf, flushPending, load } from '../store';
import { catalog } from '../catalog';
import { summarize, weeklyPartSets, weeklyTotals, plannedVsActual, monthDays, localDate, weekStart, addDays, durText, partWeekDetail, plannedVsActualRows } from '../../core/stats';
import type { PartWeekRow } from '../../core/stats';
import type { WorkoutSummary } from '../../core/stats';
import { BW_MIN, BW_MAX } from '../../core/backup';
import { PARTS } from '../../core/types';
import type { Exercise, Part } from '../../core/types';
import type { Workout } from '../../core/session';
import { BodyHeat } from '../bodyMapView';
import { recoveryByPart } from '../../core/recovery';
import { isBodyweight, timedLong, weightLabel } from '../../core/workoutHistory';
import { RecoveryCard } from './RecoveryCard';
import { PeriodCard, usePeriodView } from './PeriodCard';
import { PeriodHistory } from './PeriodHistory';
import { LoadCard } from './LoadCard';
import { RecordFixCard } from './RecordFix';
import { lastNight, watchReason, watchReasonLines, WATCH_PENDING, WATCH_GATE } from '../../core/health';
import { LineChart, BarChart, PairBarChart } from '../charts';
import { NumInput, Empty, Sheet } from '../components';
import { ScreenHeader } from '../header';
import { WorkoutCard, shortPart } from './WorkoutCard';
import { startRoutine, setHomeHidden, setRating } from '../actions';
import { getSyncStatus, syncEnabled, syncNow } from '../sync';
import { RATINGS } from '../../core/types';
import type { Rating } from '../../core/types';
import '../motion/records.css'; // 모션 목업 v1 C27·C05·C06
import { newId, softDelete } from '../../db/db';
import type { Routine } from '../../core/session';
import { HOME_HIDDEN_LABEL } from '../../core/session';
import { routineFromPastWorkout } from '../../core/routineDiff';
import { go, dropQuery } from '../nav';
import { askConfirm } from '../confirm';
import { Icon } from '../icons';
import { showToast } from '../toast';
import { axisText, weekRangeText, dateText, dateTimeText, timeRangeText, fullText, fullDateText } from '../../core/dateText';

const WD = ['일', '월', '화', '수', '목', '금', '토']; // 주는 일요일 시작 (D-054)
const md = axisText; // 그래프 축 전용 "10/4" (D-060)
const wdClass = (i: number) => (i === 0 ? 'sun' : i === 6 ? 'sat' : '');
const weekRange = (ws: string) => weekRangeText(ws, Date.now()); // "10월 4일~10일", "9월 27일~10월 3일"
const MAX_WEEKS_BACK = 11; // 이번 주 포함 12주
const MARK = 10; // 연구 참고 범위 아래 끝 (부위당 주 10세트, Schoenfeld 외 2017)
const BAND_HI = 20; // 연구 참고 범위 위 끝 (Baz-Valle 외 2022: 훈련된 남성 12~20세트 제안, 20 넘는 양은 근거가 적음)

function PartSets({ done, byId, today }: { done: Workout[]; byId: Map<string, Exercise>; today: string }) {
  const [off, setOff] = useState(0);
  const thisWs = weekStart(today);
  const ws = addDays(thisWs, -7 * off);
  const [parts, prevParts] = useMemo(() => [weeklyPartSets(done, byId, ws, 1)[0]!.parts, weeklyPartSets(done, byId, addDays(ws, -7), 1)[0]!.parts], [done, byId, ws]);
  const total = PARTS.reduce((s, p) => s + parts[p], 0);
  const prevTotal = PARTS.reduce((s, p) => s + prevParts[p], 0);
  const rows = [...PARTS].sort((a, b) => parts[b] - parts[a]);
  const scale = Math.max(BAND_HI + 2, ...PARTS.map((p) => parts[p]));
  const pct = (n: number) => `${(n / scale) * 100}%`;
  const [sheetPart, setSheetPart] = useState<Part | null>(null);
  const prevTop = [...PARTS].filter((p) => prevParts[p] > 0).sort((a, b) => prevParts[b] - prevParts[a]).slice(0, 3);
  const label = off === 0 ? '이번 주' : off === 1 ? '지난주' : weekRange(ws);
  const weeks = useMemo(() => weeklyPartSets(done, byId, today, 4), [done, byId, today]);
  const activeParts = PARTS.filter((p) => weeks.some((w) => w.parts[p] > 0));
  return (
    <>
      <section class="card" data-testid="part-sets">
        <div class="card-head"><span class="card-title">부위별 세트</span><span class="sub small">누르면 그 부위 운동</span></div>
        <div class="row between">
          <button aria-label="이전 주" disabled={off >= MAX_WEEKS_BACK} onClick={() => setOff(off + 1)}>‹</button>
          <strong aria-live="polite" data-testid="part-week">{label}{off > 1 ? '' : <span class="sub small"> · {weekRange(ws)}</span>}</strong>
          <button aria-label="다음 주" disabled={off === 0} onClick={() => setOff(off - 1)}>›</button>
        </div>
        {total === 0 ? (
          <div class="empty-week">
            <p>{off === 0 ? '이번 주는 아직 운동이 없어요' : '이 주에는 운동 기록이 없어요'}</p>
            {off === 0 && prevTotal > 0 && <p class="sub small">지난주: {prevTop.map((p) => `${shortPart(p)} ${prevParts[p]}세트`).join(' · ')}</p>}
            {off === 0 && <button class="primary" onClick={() => go('#/workout')}>운동 시작</button>}
          </div>
        ) : (
          <div class="part-grid">
            <div class="part-bars" role="list" aria-label={`${label} 부위별 작업 세트`}>
              <div class="part-row axis" aria-hidden="true"><span /><span class="track"><i class="band-label" style={{ left: pct(MARK), width: pct(BAND_HI - MARK) }}>{MARK}~{BAND_HI} 참고</i></span><span /></div>
              {rows.map((p) => (
                <div role="listitem" key={p} class="part-li">
                  {/* 막대 줄을 누르면 그 부위 이번 주 운동 (Fitbod 식). 띠 = 연구 참고 범위 10~20 (Gentler Streak 식, 목표 아님) */}
                  <button class={`part-row${parts[p] === 0 ? ' zero' : ''}`} data-testid="part-row" disabled={parts[p] === 0}
                    aria-label={`${p} ${parts[p]}세트${parts[p] ? ', 이 주 운동 보기' : ''}`} aria-haspopup={parts[p] ? 'dialog' : undefined} onClick={() => setSheetPart(p)}>
                    <span class="pn">{shortPart(p)}</span>
                    <span class="track" aria-hidden="true"><i class="band" style={{ left: pct(MARK), width: pct(BAND_HI - MARK) }} /><i class="fill" style={{ width: pct(parts[p]) }} /></span>
                    <span class="pv">{parts[p]}세트</span>
                  </button>
                </div>
              ))}
            </div>
            <BodyHeat sets={parts} onPart={(p) => { if (parts[p] > 0) setSheetPart(p); }} />
          </div>
        )}
        {/* D-079 2차(M19): 굵은 첫머리 한 줄만 보이고 근거는 접음 */}
        <details class="sub small part-note">
          <summary style={{ minHeight: '44px', display: 'flex', alignItems: 'center' }}><span><b>옅은 띠 = 연구 참고 10~20세트</b> · 목표·상한 아님 · 근거</span></summary>
          부위당 주 10세트 이상에서 근육 증가가 더 컸고(Schoenfeld 외 2017 메타분석), 훈련된 남성에게 12~20세트를 제안한 리뷰도 있어요(Baz-Valle 외 2022). 20세트보다 많은 양은 근거가 적어요. 색 구간(1~4·5~9·10+)과 '주 부위만 세기(웜업 제외)'는 앱 기준이에요.
        </details>
        {activeParts.length > 0 && (
          <>
            <div class="sub small trend-head">최근 4주</div>
            <table class="trend" aria-label="최근 4주 부위별 작업 세트">
              <thead><tr><th>주</th>{activeParts.map((p) => <th key={p}>{shortPart(p)}</th>)}<th>합계</th></tr></thead>
              <tbody>{weeks.map((w) => <tr key={w.week}><td>{dateText(w.week, Date.now(), { weekday: false })}~</td>{activeParts.map((p) => <td key={p}>{w.parts[p] || '·'}</td>)}<td><strong>{w.total}</strong></td></tr>)}</tbody>
            </table>
          </>
        )}
      </section>
      {sheetPart && <PartWeekSheet part={sheetPart} rows={partWeekDetail(done, byId, ws, sheetPart)} week={label} onClose={() => setSheetPart(null)} />}
    </>
  );
}

/** 부위 창 (D-055 3단계): 그 주 그 부위로 한 운동·작업 세트·최고 세트, 누르면 기록 상세 */
function PartWeekSheet({ part, rows, week, onClose }: { part: Part; rows: PartWeekRow[]; week: string; onClose: () => void }) {
  const total = rows.reduce((n, r) => n + r.sets, 0);
  // 운동(종목)별 세트 합: 같은 운동을 여러 번 했어도 운동 1개로 센다
  const byEx = new Map<string, { name: string; sets: number }>();
  for (const r of rows) { const x = byEx.get(r.exerciseId) ?? { name: r.name, sets: 0 }; x.sets += r.sets; byEx.set(r.exerciseId, x); }
  return (
    <Sheet title={`${part} · ${week}`} onClose={onClose} trap>
      <p class="sub">작업 세트 {total}개 · 운동 {byEx.size}개 · {rows.length}회 (웜업 제외, 주 부위 기준)</p>
      <ul class="pw-ex" aria-label="운동별 세트">{[...byEx.values()].map((x, i) => <li key={i}><span>{x.name}</span><b>{x.sets}세트</b></li>)}</ul>
      <div class="pw-list">
        {rows.map((r, i) => (
          <button key={i} class="pw-row" onClick={() => { onClose(); go(`#/stats/w/${encodeURIComponent(r.workoutId)}`); }}
            aria-label={`${fullDateText(r.date)} ${r.name} ${r.sets}세트${r.best ? ` 최고 ${r.best}` : ''}, 기록 보기`}>
            <span class="pw-date">{dateText(r.date, Date.now())}</span>
            <span class="grow"><span class="pw-name">{r.name}</span><span class="sub small">{r.workoutName}</span></span>
            <span class="pw-sets"><span class="pw-n"><b>{r.sets}</b><small>세트</small></span>{r.best && <span class="sub small">최고 {r.best}</span>}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/** 요약 탭의 기간 묶음: 기간 카드 → 훈련 부하 → 회복(recovery) → 기간 내역. 보는 기간·고른 칸은 카드와 내역이 usePeriodView 로 나눠 씀 */
function PeriodSummary({ done, sorted, byId, bw, today, recovery, onAll }: { done: Workout[]; sorted: Workout[]; byId: Map<string, Exercise>; bw: AppState['bodyweight']; today: string; recovery: ComponentChildren; onAll: () => void }) {
  const v = usePeriodView(done, today);
  return (
    <>
      <PeriodCard v={v} done={done} byId={byId} today={today} bw={bw} />
      <LoadCard workouts={done} byId={byId} today={today} />
      {recovery}
      {sorted.length ? <PeriodHistory v={v} sorted={sorted} byId={byId} bw={bw} today={today} onAll={onAll} /> : (
        <>
          <div class="row between" style={{ alignItems: 'center', margin: '20px 0 10px' }}>
            <h2 style={{ margin: 0 }}>기간 내역</h2>
            <button class="ghost" style={{ minHeight: '44px', padding: '0 12px' }} onClick={onAll}>전체 기록 보기</button>
          </div>
          <Empty text="아직 끝낸 운동이 없어요" hint="운동을 끝내면 여기에 기간별 내역이 보여요.">
            <button class="tonal" onClick={() => go('#/workout')}>운동 시작</button>
            <button onClick={() => go('#/stats/new')}>직접 작성</button>
          </Empty>
        </>
      )}
    </>
  );
}

/** 별점 줄 (모션 목업 v1 C27): 고른 별까지 80ms 간격으로 차례로 채워지며 톡 튐. "고침"은 남기지 않음 */
function RatingStars({ w }: { w: Workout }) {
  const [pick, setPick] = useState<Rating | undefined>(undefined); // 저장이 끝나 다시 읽을 때까지 먼저 보여 줌
  // 누를 때마다 튐을 다시 시작: 같은 모양 키프레임 a·b 를 번갈아 써서 애니메이션 이름이 바뀌게 함.
  // 별 아이콘(svg)은 그대로 두어야 채움 전환(80ms 간격)이 실제로 돎
  const [tick, setTick] = useState(0);
  useEffect(() => setPick((p) => (p === w.rating ? undefined : p)), [w.rating]); // 마지막으로 누른 값이 저장된 뒤에만 지움 (빠르게 연달아 눌러도 앞 값으로 깜빡이지 않게)
  const value = pick ?? w.rating;
  const fail = () => { setPick(undefined); showToast('별점을 저장하지 못했어요. 다시 눌러 주세요'); };
  // 저장이 끝나면(같은 값이라 쓰기를 건너뛴 경우 포함) 이 고르기의 임시 값을 지움 — 그 뒤엔 저장된 값(다른 기기에서 바뀐 값 포함)을 그대로 보임
  const choose = (n: Rating) => { setPick(n); setTick((t) => t + 1); setRating(w.id, n).then((ok) => { if (!ok) fail(); else setPick((p) => (p === n ? undefined : p)); }, fail); };
  /** 하나만 고르기: 방향키로 옮기면 바로 그 별점 (초점도 따라감) */
  const keys = (e: KeyboardEvent) => {
    const k = e.key, d = k === 'ArrowRight' || k === 'ArrowDown' ? 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 0; // 하나만 고르기 표준: ↓→ 다음, ↑← 이전 (내 수준과 같음)
    if (!d && k !== 'Home' && k !== 'End') return;
    e.preventDefault();
    const i = value ?? 0;
    const n = (k === 'Home' ? 1 : k === 'End' ? 5 : Math.min(5, Math.max(1, i + d))) as Rating;
    choose(n);
    (e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="radio"]')[n - 1]?.focus();
  };
  return (
    <div class={`rate-row${tick ? (tick % 2 ? ' rate-anim-a' : ' rate-anim-b') : ''}`} role="radiogroup" aria-label="별점" data-motion="C27" onKeyDown={keys}>
      {RATINGS.map((n) => (
        <button key={n} class={`rate-star${value !== undefined && n <= value ? ' on' : ''}`} style={{ '--i': String(n - 1) }}
          role="radio" aria-label={`별 ${n}개`} aria-checked={value === n} tabIndex={(value ?? 1) === n ? 0 : -1} onClick={() => choose(n)}>
          <span class="rate-ico"><Icon name="star" size={28} /></span>
        </button>
      ))}
    </div>
  );
}

/* C05 끌어서 다시 읽기: 동기화가 켜져 있으면 지금 동기화, 아니면 저장소에서 다시 읽기 */
const refreshLog = async (): Promise<boolean> => {
  if (syncEnabled()) await syncNow('manual');
  await load(); // 동기화가 받은 것이 없거나 실패해도 저장소는 다시 읽음 (다른 탭에서 바뀐 것 포함)
  return !syncEnabled() || getSyncStatus().phase !== 'error';
};
const PULL_GO = 50; // 이만큼 당기면 놓을 때 다시 읽음 (목업 652줄)
const PULL_MAX = 70; // 당김 최대 (목업 651줄: 손가락 이동의 절반, 70 까지)
const SPIN_MIN = 900; // 다시 읽는 표시 최소 시간 (목업 648줄 motionOn()?900:200)
const SPIN_MIN_REDUCED = 200; // 동작 줄이기 켬일 때
const EAT_MIN = 5; // 마우스로 이만큼(손 이동 10px) 넘게 당겼을 때만 뒤따르는 click 을 삼킴 — 누르는 사이 1~2px 흔들린 보통 누름은 그대로 (5회 검토 지적)
const ROT_PER_PX = 5; // 당긴 1px 당 고리 회전 5deg (목업 645줄 setPull)
const PTR_IDLE = '아래로 끌면 다시 읽어요'; // 안내 줄 글자 (목업 227줄·424줄·648줄)
const PTR_BUSY = '다시 읽는 중…'; // 목업 647줄
const STAMP_FIRST = '방금 갱신'; // 머리 줄 끝난 시각 칸의 처음 글자 (목업 423줄)
const clockNote = (d = new Date()): string => { const p = (n: number) => String(n).padStart(2, '0'); return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} 갱신`; }; // 끝난 시각 (목업 648줄 'HH:MM:SS 갱신')
/** 안내 줄 글자만 따로 다시 그림: 당기는 동안 기록 화면 전체가 다시 그려지지 않게 (usePullRefresh 가 hub.set 으로 글자를 바꿈, '' = 평소 글자) */
type PtrHub = { set?: (t: string) => void };
function PtrText({ hub }: { hub: PtrHub }) {
  const [t, setT] = useState('');
  hub.set = setT;
  useEffect(() => () => { hub.set = undefined; }, []);
  return <span class="ptr-txt" data-testid="ptr-txt">{t || PTR_IDLE}</span>;
}
/** 맨 위에서 아래로 당기기 (모션 목업 v1 C05). 터치 듣기는 passive 라 보통 스크롤은 막지 않음.
 * 당기는 동안은 화면을 다시 그리지 않고 고리 칸(ptr)의 높이·회전만 직접 바꿈 (기록 1,000회 화면이 손가락 이벤트마다 다시 그려지지 않게) */
function usePullRefresh(on: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const ptrRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const hub = useRef<PtrHub>({}).current;
  const run = useRef(0); // 다시 읽기 번호: 가장 최근 것만 도는 표시·글자를 바꿈 (탭을 오가며 옛 다시 읽기가 늦게 끝나도 새 것을 끄지 않게)
  const [stamp, setStamp] = useState(STAMP_FIRST); // 머리 줄 오른쪽 끝난 시각 (목업 423·648줄: 다시 읽기가 끝나면 'HH:MM:SS 갱신'으로 바뀌어 남음)
  useEffect(() => {
    const el = ref.current;
    if (!on || !el) return;
    let y0: number | null = null, cur = 0, spinning = false, alive = true;
    let clear: ReturnType<typeof setTimeout> | undefined;
    // C05: 브라우저 탭에서 기본 당겨서 새로 고침(페이지 전체 다시 읽기)이 함께 돌지 않게, 기록 보기 동안만 막음
    // (overscroll-behavior 를 모르는 엔진에서도 켠 상태를 확인할 수 있게 인라인 스타일 대신 클래스 → records.css)
    const html = document.documentElement;
    html.classList.add('ptr-on');
    const atTop = () => (document.scrollingElement?.scrollTop ?? window.scrollY) <= 0;
    /** C05 당긴 만큼 높이(--pull)·회전(--rot = px × 5deg) (0 이면 인라인 값을 지워 CSS 상태로 돌아감) */
    const paint = (px: number) => {
      const p = ptrRef.current;
      if (!p) return;
      p.classList.toggle('pulling', px > 0);
      if (px > 0) {
        p.style.setProperty('--pull', `${px}px`);
        p.style.setProperty('--rot', `${px * ROT_PER_PX}deg`);
      } else {
        p.style.removeProperty('--pull'); p.style.removeProperty('--rot');
      }
      // 당기는 동안에도 안내 줄 글자는 평소 그대로 (목업 650줄 pMove 는 글자를 바꾸지 않음)
    };
    const reset = () => { y0 = null; if (cur) { cur = 0; paint(0); } };
    const begin = (y: number | null) => { if (cur) paint(0); cur = 0; y0 = !spinning && atTop() && y !== null ? y : null; };
    const drag = (y: number) => {
      if (y0 === null) return;
      const dy = y - y0;
      if (dy <= 0 || !atTop()) { reset(); return; } // 위로 밀거나 스크롤이 시작되면 당기기 아님
      cur = Math.min(PULL_MAX, dy * 0.5);
      paint(cur);
    };
    const start = (e: TouchEvent) => begin(e.touches.length === 1 ? e.touches[0]!.clientY : null);
    const move = (e: TouchEvent) => { if (e.touches[0]) drag(e.touches[0].clientY); };
    // 마우스로도 끌어 내림 (목업 656~658줄: mousedown 은 화면에서, mousemove·mouseup 은 창 전체)
    const mdown = (e: MouseEvent) => { if (e.button === 0) begin(e.clientY); };
    const mmove = (e: MouseEvent) => { if (y0 === null) return; if (!(e.buttons & 1)) { reset(); return; } drag(e.clientY); if (cur) e.preventDefault(); }; // 창 밖에서 놓쳐 버튼이 떼어졌으면 끝냄
    // 마우스로 당겼다 놓으면 뒤따르는 click 한 번을 삼킴: 카드 위에서 시작해도 카드가 열리지 않게 (목업 기록 줄은 누를 수 없는 줄이라 목업엔 없는 경우)
    const mup = () => {
      if (y0 !== null && cur >= EAT_MIN) {
        const eat = (ev: MouseEvent) => { ev.preventDefault(); ev.stopPropagation(); };
        window.addEventListener('click', eat, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 0);
      }
      void end();
    };
    const end = async () => {
      if (y0 === null) return;
      const go = cur >= PULL_GO;
      reset();
      if (!go) return;
      const me = ++run.current;
      if (clear) { clearTimeout(clear); clear = undefined; }
      spinning = true; setBusy(true); setMsg(''); hub.set?.(PTR_BUSY);
      const t0 = Date.now();
      let ok = true;
      try { ok = await refreshLog(); } catch { ok = false; }
      const left = (matchMedia('(prefers-reduced-motion: reduce)').matches ? SPIN_MIN_REDUCED : SPIN_MIN) - (Date.now() - t0);
      if (left > 0) await new Promise((r) => setTimeout(r, left));
      spinning = false;
      if (run.current !== me) return; // 탭을 바꿔 정리됐거나 더 새 다시 읽기가 있음 (정리할 때 돌기 표시는 이미 끔)
      setBusy(false);
      if (!alive) return;
      const fail = '동기화하지 못했어요. 이 기기 기록을 다시 읽었어요';
      setMsg(ok ? '새로 읽었어요' : fail); // 화면 읽기용 (aria-live)
      hub.set?.(ok ? '' : fail); // 안내 줄: 평소 글자로 (목업 648줄) / 동기화 실패면 실패 문구를 잠깐 (목업에 없는 상태 — 동기화가 없는 목업)
      if (ok) setStamp(clockNote()); // 머리 줄 끝난 시각
      clear = setTimeout(() => { clear = undefined; if (!alive || run.current !== me) return; setMsg(''); hub.set?.(''); }, 3000); // 다음 당기기도 다시 읽어 주게 비움
    };
    const opt = { passive: true };
    el.addEventListener('touchstart', start, opt); el.addEventListener('touchmove', move, opt);
    el.addEventListener('touchend', end, opt); el.addEventListener('touchcancel', reset, opt);
    el.addEventListener('mousedown', mdown); window.addEventListener('mousemove', mmove); window.addEventListener('mouseup', mup);
    return () => {
      alive = false; if (clear) clearTimeout(clear);
      run.current++; // 아직 도는 옛 다시 읽기는 끝나도 화면을 바꾸지 않음
      setBusy(false); // 기록 보기를 떠나면(다른 탭) 도는 표시도 끝냄: 돌아왔을 때 남아 있지 않게
      html.classList.remove('ptr-on');
      el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', reset);
      el.removeEventListener('mousedown', mdown); window.removeEventListener('mousemove', mmove); window.removeEventListener('mouseup', mup);
    };
  }, [on]);
  return { ref, ptrRef, busy, msg, hub, stamp };
}

const PAGE = 20; // 모션 목업 v1 C06: 처음 20장, 끝에 닿을 때마다 20장 더
const AUTO_MAX = 40; // C06: 끝에 닿아 저절로 더하는 건 40장까지. 그 뒤는 [더 보기]로만 (아래 달력에 닿을 수 있게, 1초마다 다시 그리는 카드 수도 묶음)

type StatsTab = 'summary' | 'log' | 'analysis';
const STATS_TABS: { id: StatsTab; label: string; q: string }[] = [{ id: 'summary', label: '요약', q: 'summary' }, { id: 'log', label: '운동 기록', q: 'log' }, { id: 'analysis', label: '분석', q: 'analysis' }];
const TAB_KEY = 'stats.tab.v1';
function hashTab(): StatsTab | null {
  if (!location.hash.startsWith('#/stats?')) return null; // 다른 화면 주소의 ?tab= 은 이 화면 몫이 아님
  try { const v = new URLSearchParams(location.hash.split('?')[1] ?? '').get('tab'); return STATS_TABS.find((t) => t.q === v)?.id ?? null; } catch { return null; }
}
/** 주소의 ?tab= 이 먼저, 없으면 기기에 저장된 값, 없으면 요약 */
function readTab(): StatsTab {
  const fromHash = hashTab();
  if (fromHash) return fromHash;
  try { const v = localStorage.getItem(TAB_KEY); const t = STATS_TABS.find((x) => x.id === v)?.id; if (t) return t; } catch { /* 무시 */ }
  return 'summary';
}

export function Stats({ s }: { s: AppState }) {
  const today = localDate(Date.now());
  // 0.9.3 성능 관문 (기록 1,000회): 앱은 1초마다 다시 그리므로 무거운 계산은 기록·운동 목록·체중·날짜가 바뀔 때만
  const all = catalog(s.custom);
  const { byId, done, wById, sorted, sumOf, take, totals, pva, pvaRows } = useMemo(() => {
    const byId = new Map(all.map((e) => [e.id, e]));
    const done = historyOf(s);
    const wById = new Map(done.map((w) => [w.id, w]));
    const sorted = [...done].sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0)); // 최신순 (저장소 순서에 기대지 않음)
    // 요약은 필요한 것만 최신순으로 (기록 1,000회여도 화면에 쓰는 건 최근 30개·예상 대비 10개·고른 날 뿐)
    const cache = new Map<string, WorkoutSummary>();
    const sumOf = (w: Workout) => { let x = cache.get(w.id); if (!x) { x = summarize(w, byId, s.bodyweight); cache.set(w.id, x); } return x; };
    /** 최신순으로 조건에 맞는 요약 n개 (전체를 요약한 뒤 거른 것과 같은 결과) */
    const take = (n: number, ok: (x: WorkoutSummary) => boolean = () => true) => { const out: WorkoutSummary[] = []; for (const w of sorted) { if (out.length >= n) break; const x = sumOf(w); if (ok(x)) out.push(x); } return out; };
    const timed = (x: WorkoutSummary) => !!x.plannedSec && x.durationSec > 0 && x.workSets > 0; // plannedVsActual·plannedVsActualRows 와 같은 조건
    const totals = weeklyTotals(done, byId, today, 8, s.bodyweight);
    return { byId, done, wById, sorted, sumOf, take, totals, pva: plannedVsActual(take(10, timed)), pvaRows: plannedVsActualRows(take(8, timed)) };
  }, [all, s.workouts, s.bodyweight, today]);
  // D-057 회복 상태: 분 단위로 다시 계산 (앱은 1초마다 다시 그림)
  const nowMin = Math.floor(Date.now() / 60_000);
  const rec = useMemo(() => recoveryByPart(done, byId, Date.now()), [done, byId, nowMin]);
  // D-058 어젯밤 수면·안정 심박·HRV (애플워치, 참고. 회복 계산에는 안 씀)
  const night = useMemo(() => lastNight(s.health, Date.now()), [s.health, nowMin]);
  const [ym, setYm] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() + 1 }; });
  const [day, setDay] = useState<number | null>(null);
  const hiddenSet = new Set(s.settings.homeHidden ?? []); // 홈에서 뺀 기록 표시 (D-040)
  const days = useMemo(() => monthDays(done, ym.y, ym.m), [done, ym.y, ym.m]);
  const monthCount = [...days.values()].reduce((a, b) => a + b, 0);
  const first = new Date(ym.y, ym.m - 1, 1);
  const lead = first.getDay(); // 일=0
  const nDays = new Date(ym.y, ym.m, 0).getDate();
  const dateOf = (n: number) => `${ym.y}-${String(ym.m).padStart(2, '0')}-${String(n).padStart(2, '0')}`;
  const dayList = day ? sorted.filter((w) => localDate(w.startedAt) === dateOf(day)).map(sumOf).filter((x) => x.workSets > 0) : [];
  const move = (d: number) => { setDay(null); setYm(({ y, m }) => { const n = new Date(y, m - 1 + d, 1); return { y: n.getFullYear(), m: n.getMonth() + 1 }; }); };
  const card = (x: WorkoutSummary, fresh = false) => <WorkoutCard key={x.id} x={x} w={wById.get(x.id)} byId={byId} hidden={hiddenSet.has(x.id)} health={s.health} fresh={fresh} />;
  const [tab, setTab] = useState<StatsTab>(readTab);
  // C06: 최근 limit 개를 주별로 묶음. 마지막으로 이어 붙인 20장(그 기록 id)만 떠오름 → 목록이 밀려도 다른 카드는 다시 떠오르지 않음
  const [page, setPage] = useState<{ limit: number; fresh: ReadonlySet<string> }>(() => ({ limit: PAGE, fresh: new Set() }));
  const { limit } = page;
  const sortedRef = useRef(sorted);
  sortedRef.current = sorted;
  const grow = () => setPage((p) => ({ limit: p.limit + PAGE, fresh: new Set(sortedRef.current.slice(p.limit, p.limit + PAGE).map((w) => w.id)) }));
  const more = sorted.length > limit;
  const auto = more && limit < AUTO_MAX;
  const groups: { ws: string; items: { x: WorkoutSummary; fresh: boolean }[] }[] = [];
  take(limit).forEach((x) => {
    const ws = weekStart(x.date);
    const g = groups[groups.length - 1];
    const it = { x, fresh: page.fresh.has(x.id) };
    if (g && g.ws === ws) g.items.push(it); else groups.push({ ws, items: [it] });
  });
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => { if (tab !== 'log') setPage({ limit: PAGE, fresh: new Set() }); }, [tab]); // 다른 탭에 갔다 오면 처음 20장부터
  useEffect(() => {
    const el = sentinel.current;
    if (tab !== 'log' || !auto || !el || typeof IntersectionObserver === 'undefined') return;
    // C06 끝 표시가 보이면 20장 더. 더한 뒤에도 보이면 새 관찰자가 처음 알림을 다시 줌
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) grow(); }, { rootMargin: '0px 0px 120px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [tab, auto, limit]);
  const ptr = usePullRefresh(tab === 'log');
  // C27: 오늘 끝낸 운동 가운데 가장 최근 것 (없으면 카드 숨김)
  const rateToday = sorted.find((w) => localDate(w.endedAt!) === today);
  const pickTab = (t: StatsTab) => { setTab(t); try { localStorage.setItem(TAB_KEY, t); } catch { /* 저장 불가면 이번 방문만 기억 */ } };
  // 주소의 ?tab= 은 한 번 쓰면 고른 탭으로 저장하고 주소에서 걷어 냄 → 뒤로 가기·같은 탭 다시 누르기가 사용자가 마지막에 본 탭을 따름
  useEffect(() => {
    const eat = () => { const t = hashTab(); if (t) { pickTab(t); dropQuery('#/stats'); } };
    eat();
    window.addEventListener('hashchange', eat);
    return () => window.removeEventListener('hashchange', eat);
  }, []);
  /** 탭 목록 화살표 키 (← → Home End): 고른 탭으로 옮기고 초점도 그 탭으로 (선택된 탭만 Tab 키가 닿음) */
  const tabKey = (e: KeyboardEvent, i: number) => {
    const n = STATS_TABS.length;
    const to = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i + n - 1) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    pickTab(STATS_TABS[to]!.id);
    document.getElementById(`stats-tab-${STATS_TABS[to]!.id}`)?.focus();
  };
  const thisWs = weekStart(today);
  const groupTitle = (ws: string) => (ws === thisWs ? '이번 주' : ws === addDays(thisWs, -7) ? '지난주' : weekRange(ws));

  return (
    <main>
      <ScreenHeader
        title="기록"
        actions={<>{tab === 'log' && <span class="sub small ptr-stamp" data-testid="ptr-stamp" data-motion="C05">{ptr.stamp}</span>}<button class="icon-btn round head-add" aria-label="운동 기록 직접 작성" title="운동 기록 직접 작성" onClick={() => go('#/stats/new')}><Icon name="plus" /></button></>}
      />
      <div class="row tab-switcher" role="tablist" aria-label="기록 보기" style={{ gap: '6px', margin: '4px 0 10px' }}>
        {STATS_TABS.map((t, i) => (
          <button key={t.id} role="tab" id={`stats-tab-${t.id}`} aria-controls={tab === t.id ? `stats-panel-${t.id}` : undefined} tabIndex={tab === t.id ? 0 : -1} class={`chip grow ${tab === t.id ? 'on' : ''}`} aria-selected={tab === t.id} onClick={() => pickTab(t.id)} onKeyDown={(e) => tabKey(e, i)}>{t.label}</button>
        ))}
      </div>

      {tab === 'summary' && (
        <div role="tabpanel" id="stats-panel-summary" aria-labelledby="stats-tab-summary" aria-label="요약">
          <RecordFixCard s={s} byId={byId} />
          <PeriodSummary done={done} sorted={sorted} byId={byId} bw={s.bodyweight} today={today} recovery={<RecoveryCard m={rec} night={night} />}
            onAll={() => { pickTab('log'); document.getElementById('stats-tab-log')?.focus(); }} />
        </div>
      )}
      {tab === 'log' && (
        <div role="tabpanel" id="stats-panel-log" aria-labelledby="stats-tab-log" aria-label="운동 기록" ref={ptr.ref}>
          {/* C05: 당긴 만큼 고리가 돌고, 놓으면 돌며 다시 읽음 */}
          <div ref={ptr.ptrRef} class={`ptr${ptr.busy ? ' busy' : ''}`} data-motion="C05" data-testid="ptr" aria-hidden="true">
            <span class="ptr-ring" />
            <PtrText hub={ptr.hub} />
          </div>
          <p class="sr-only" aria-live="polite" data-testid="ptr-live">{ptr.msg}</p>
          <div class="row between" style={{ alignItems: 'center', margin: '20px 0 10px' }}>
            <h2 style={{ margin: 0 }}>운동 기록</h2>
            <button class="ghost" style={{ minHeight: '44px', padding: '0 12px' }} aria-label="운동 기록 직접 작성" onClick={() => go('#/stats/new')}>+ 직접 작성</button>
          </div>
          {rateToday && (
            <section class="card rate-today" data-testid="rate-today" aria-label="오늘 운동 어땠나요">
              <div class="card-head"><span class="card-title">오늘 운동 어땠나요</span><span class="sub small rate-name">{rateToday.name}</span></div>
              <RatingStars key={rateToday.id} w={rateToday} />
            </section>
          )}
          {!sorted.length && (
            <Empty text="아직 끝낸 운동이 없어요" hint="운동을 끝내면 여기에 주별 카드로 쌓여요. 과거 운동을 직접 기록할 수도 있어요.">
              <div class="row" style={{ gap: '8px' }}>
                <button class="tonal" onClick={() => go('#/workout')}>운동 시작</button>
                <button onClick={() => go('#/stats/new')}>직접 작성</button>
              </div>
            </Empty>
          )}
          <div data-testid="log-list">
            {groups.map((g) => (
              <section key={g.ws} aria-label={groupTitle(g.ws)}>
                <h3 class="wk-head">{groupTitle(g.ws)}</h3>
                {g.items.map((it) => card(it.x, it.fresh))}
              </section>
            ))}
          </div>
          {more && (
            <div class="log-more" ref={sentinel} data-testid="log-more">
              <p class="sub small">{auto ? '아래로 내리면 더 나와요' : '[더 보기]를 누르면 20개 더 나와요'}</p>
              <button class="ghost" onClick={grow}>더 보기</button>
            </div>
          )}

          <section class="card">
            <div class="card-head"><span class="card-title">달력</span></div>
            <div class="row between">
              <button aria-label="이전 달" onClick={() => move(-1)}>‹</button>
              <strong>{ym.y}년 {ym.m}월 · {ym.y === Number(today.slice(0, 4)) && ym.m === Number(today.slice(5, 7)) ? '이번 달' : '이 달'} {monthCount}회</strong>
              <button aria-label="다음 달" onClick={() => move(1)}>›</button>
            </div>
            <div class="cal-grid">
              {WD.map((d, i) => <div key={d} class={`pill cal-wd ${wdClass(i)}`}>{d}</div>)}
              {Array.from({ length: lead }, (_, i) => <div key={`e${i}`} />)}
              {Array.from({ length: nDays }, (_, i) => {
                const n = i + 1; const c = days.get(n) ?? 0;
                const dt = dateOf(n);
                return (
                  <button key={n} class={`cal-day ${wdClass((lead + i) % 7)} ${dt === today ? 'is-today' : ''} ${dt > today ? 'future' : ''} ${day === n ? 'sel' : ''}`}
                    aria-label={`${fullDateText(dt)}${c ? `, 운동 ${c}회` : ''}`} aria-pressed={day === n} disabled={!c}
                    onClick={() => setDay(day === n ? null : n)}>
                    <span>{n}</span>{c ? <i class="dot" /> : null}
                  </button>
                );
              })}
            </div>
            {dayList.map((x) => card(x))}
          </section>
        </div>
      )}
      {tab === 'analysis' && (
        <div role="tabpanel" id="stats-panel-analysis" aria-labelledby="stats-tab-analysis" aria-label="분석">
          <PartSets done={done} byId={byId} today={today} />

          <section class="card">
            <div class="card-head"><span class="card-title">주간 볼륨</span><span class="sub small">최근 8주</span></div>
            {totals.some((t) => t.volume > 0)
              ? <BarChart label="최근 8주 주간 볼륨" unit="kg" points={totals.map((t) => ({ label: md(t.week), value: Math.round(t.volume) }))} />
              : <p class="sub" style={{ margin: '12px 0' }}>최근 8주 운동 기록이 쌓이면 막대가 보여요</p>}
            <p class="sub small">볼륨 = 무게 × 횟수 합계 (웜업 제외). 이번 주 {totals[totals.length - 1]!.sets}세트 · {totals[totals.length - 1]!.count}회 운동</p>
          </section>

          {pva && pva.n >= 2 && (
            <>
              <section class="card" aria-label="예상 시간 대비 실제">
                <div class="card-head"><span class="card-title">예상 시간 대비 실제</span></div>
                <p>최근 {pva.n}회 평균: {Math.abs(pva.avgDiffSec) < 60 ? '예상과 거의 같아요' : `예상보다 ${Math.round(Math.abs(pva.avgDiffSec) / 60)}분 ${pva.avgDiffSec > 0 ? '더 걸려요' : '덜 걸려요'}`} <span class="sub small">(실제 ÷ 예상 = {pva.avgRatio})</span></p>
                <PairBarChart label="최근 운동 예상 대비 실제 시간" unit="분" points={pvaRows.map((r) => ({ label: r.label, planned: r.plannedMin, actual: r.actualMin }))} />
                <p class="sub small">플랜의 예상 시간과 비교해요. 차이가 계속 크면 알려 주세요 (시간 계산을 고칠 수 있어요).</p>
              </section>
            </>
          )}

          <Bodyweight s={s} today={today} />
        </div>
      )}
    </main>
  );
}

function Bodyweight({ s, today }: { s: AppState; today: string }) {
  const [date, setDate] = useState(today);
  const [kg, setKg] = useState<number | undefined>(undefined);
  // 아이폰은 버튼을 눌러도 입력칸 포커스가 안 빠져서, 저장 직전에 입력 대기분을 먼저 반영하고 ref로 최신 값을 읽음
  const kgRef = useRef<number | undefined | null>(null);
  const [err, setErr] = useState('');
  const sorted = [...s.bodyweight].sort((a, b) => (a.date < b.date ? -1 : 1));
  const existing = s.bodyweight.find((b) => b.date === date)?.kg;
  const save = async () => {
    await flushPending();
    const v = kgRef.current === null ? existing : kgRef.current;
    if (v === undefined || v < BW_MIN || v > BW_MAX) { setErr(`${BW_MIN}~${BW_MAX}kg 사이로 적어 주세요`); return; }
    if (date > today) { setErr('앞으로의 날짜는 적을 수 없어요'); return; }
    setErr('');
    await mutate((d) => d.bodyweight.put({ date, kg: v }));
    setKg(undefined); kgRef.current = null;
  };
  return (
    <>
      <section class="card">
        <div class="card-head"><span class="card-title">체중</span></div>
        <input class="date" type="date" aria-label="체중 날짜" style={{ width: '100%', marginBottom: '6px' }} value={date} max={today} onInput={(e) => { setDate((e.target as HTMLInputElement).value || today); setKg(undefined); kgRef.current = null; }} />
        <div class="row">
          <div class="grow" style={{ minWidth: 0 }}><NumInput label="체중" value={kg ?? existing} suffix="kg" onChange={(v) => { kgRef.current = v; setKg(v); }} /></div>
          <button class="tonal" onClick={save}>{existing !== undefined ? '고치기' : '기록'}</button>
        </div>
        {err && <p role="alert" class="small" style={{ color: 'var(--bad)' }}>{err}</p>}
        <LineChart label="체중" unit="kg" points={sorted.slice(-30).map((b) => ({ label: md(b.date), value: b.kg }))} />
        {sorted.length > 0 && (
          <details>
            <summary class="small sub" style={{ minHeight: '44px', display: 'flex', alignItems: 'center' }}>체중 기록 {sorted.length}개 보기·지우기</summary>
            {[...sorted].reverse().slice(0, 30).map((b) => (
              <div class="row between small" key={b.date}>
                <span>{dateText(b.date, Date.now())} · {b.kg}kg</span>
                <button class="ghost" aria-label={`${fullDateText(b.date)} 체중 지우기`} onClick={async () => { if (await askConfirm({ title: '체중 기록을 지울까요?', message: `${dateText(b.date, Date.now())} · ${b.kg}kg`, ok: '지우기', danger: true })) void mutate((d) => softDelete(d, 'bodyweight', b.date)); }}>지우기</button>
              </div>
            ))}
          </details>
        )}
        <p class="sub small">맨몸 운동(풀업 등)에 무게를 비워 두면 그날 체중으로 볼륨을 계산해요.</p>
      </section>
    </>
  );
}

/** D-058 상세 애플워치 한 줄. D-071(승인안): 원인을 고칠 때까지 숫자는 모두 숨기고 "확인 중" + [왜?] (이 운동의 이유) */
function DetailWatch({ w, s }: { w: Workout; s: AppState }) {
  const [info, setInfo] = useState(false);
  const r = watchReason(w, s.health);
  if (!r) return null;
  const g = WATCH_GATE;
  return (
    <>
      <p class="wc-watch detail pending" data-testid="detail-watch-pending"><Icon name="heart" size={16} />{WATCH_PENDING}
        <button class="ghost wc-why" aria-haspopup="dialog" onClick={() => setInfo(true)}>왜?</button></p>
      {info && (
        <Sheet title={WATCH_PENDING} onClose={() => setInfo(false)} modal trap>
          <p class="small" data-testid="watch-pending-info">애플워치에서 받은 심박·칼로리 중 사람에게 나오기 어려운 값이 있어서, 원인을 고칠 때까지 모든 운동의 숫자를 보여 주지 않아요.</p>
          <p class="small"><b>이 운동</b></p>
          <ul class="small" data-testid="watch-reason">{watchReasonLines(r).map((t, i) => <li key={i}>{t}</li>)}</ul>
          <p class="sub small">믿을 수 있는 값의 기준: 최고 심박 {g.hrMax} 이하, 평균 심박 {g.hrAvgMin}~{g.hrAvgMax}, 운동 중 심박 {g.hrNMin}개 이상, 칼로리는 분당 {g.kcalPerMin}kcal 이하. 운동 기록(세트·무게)에는 영향이 없어요.</p>
          <button class="big" style={{ width: '100%' }} onClick={() => setInfo(false)}>알겠어요</button>
        </Sheet>
      )}
    </>
  );
}

export function WorkoutDetail({ s, id }: { s: AppState; id: string }) {
  const w = s.workouts.find((x) => x.id === id);
  const all = catalog(s.custom);
  const byId = new Map(all.map((e) => [e.id, e]));
  if (!w) return <main><p>기록을 찾을 수 없어요.</p><button onClick={() => go('#/stats')}>기록으로</button></main>;
  const sum = summarize(w, byId, s.bodyweight);
  const asRoutine = (): Routine => ({
    ...routineFromPastWorkout(w, newId('r'), `${w.name} (다시)`, new Date().toISOString()),
    ...(w.plannedSec ? { estimatedSec: w.plannedSec } : {}),
  });
  return (
    <main>
      <ScreenHeader back={{ label: '기록', onClick: () => go('#/stats') }} title={w.name} />
      <p class="sub" aria-label={`${fullText(w.startedAt)}부터 ${durText(sum.durationSec)}`}>{w.endedAt ? `${dateText(w.startedAt, Date.now())} ${timeRangeText(w.startedAt, w.endedAt, Date.now())}` : dateTimeText(w.startedAt, Date.now(), { relative: false })} · {durText(sum.durationSec)}{sum.plannedSec ? ` (예상 ${durText(sum.plannedSec)})` : ''}</p>
      <p class="sub small">작업 세트 {sum.workSets} · 볼륨 {sum.volume.toLocaleString()}kg · {PARTS.filter((p) => sum.parts[p]).map((p) => `${p} ${sum.parts[p]}`).join(', ')}</p>
      {w.editedAt && <p class="sub small">{dateTimeText(w.editedAt, Date.now())}에 고침</p>}
      {w.memo && <p class="memo-line"><Icon name="note" size={16} />{w.memo}</p>}
      <DetailWatch w={w} s={s} />
      {w.endedAt && !w.pendingMerge && <div class="rate-detail" data-testid="rate-detail"><span class="sub small">별점</span><RatingStars key={w.id} w={w} /></div>}
      {(s.settings.homeHidden ?? []).includes(w.id) && (
        <div class="card row between" role="note" aria-label={`${HOME_HIDDEN_LABEL} 기록`}>
          <span class="small">홈 "최근 운동"에서 뺀 기록이에요. 기록·통계에는 그대로예요.</span>
          <button onClick={() => void setHomeHidden(w.id, false)}>홈에 다시 보이기</button>
        </div>
      )}
      {w.blocks.map((b, bi) => b.items.map((it, ii) => (
        <div class="card" key={`${bi}-${ii}`}>
          <div class="row between"><strong>{byId.get(it.exerciseId)?.name_ko ?? it.exerciseId}</strong>{it.skipped && <span class="pill">건너뜀</span>}</div>
          {it.sets.map((x, k) => (
            <div class="pill" key={k} style={{ opacity: x.done ? 1 : 0.5 }}>
              {x.warmup ? 'W' : `${it.sets.slice(0, k + 1).filter((z) => !z.warmup).length}`}. {x.seconds ? timedLong(x.weight, x.seconds, isBodyweight(byId.get(it.exerciseId))) : `${weightLabel(x.weight, isBodyweight(byId.get(it.exerciseId))).long} × ${x.reps ?? '-'}회`}{x.rir !== undefined ? ` · RIR ${x.rir}` : ''}{x.done ? '' : ' (안 함)'}{x.memo ? ` · 메모: ${x.memo}` : ''}
            </div>
          ))}
          {it.memo && <p class="small memo-line"><Icon name="note" size={14} />{it.memo}</p>}
        </div>
      )))}
      <div class="row" style={{ marginTop: '10px' }}>
        <button class="primary grow" onClick={async () => { const r = asRoutine(); await mutate((d) => d.routines.put(r)); await startRoutine(s, r); }}>이 운동 다시 하기</button>
        {w.endedAt && !w.pendingMerge && <button onClick={() => go(`#/stats/w/${encodeURIComponent(w.id)}/edit`)}>수정</button>}
        <button class="danger" onClick={async () => { if (await askConfirm({ title: '이 운동 기록을 지울까요?', message: '되돌릴 수 없어요.', ok: '지우기', danger: true })) { await mutate((d) => softDelete(d, 'workouts', w.id)); go('#/stats'); } }}>삭제</button>
      </div>
    </main>
  );
}
