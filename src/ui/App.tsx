import { useEffect, useState } from 'preact/hooks';

import './styles.css';
import './motion/nav.css'; // 모션 목업 v1 C35·C11
import './motion/workout.css'; // 모션 목업 v1 (그룹 W: C13·C19·C20·C21·C22·C24·C25·C28) — 알림·입력 흔들림·종이 조각이 모든 화면에서 쓰여 앱 전체에서 로드
import { useAppState, activeOf } from './store';
import { Home } from './screens/Home';
import { RoutinesScreen } from './screens/MyRoutines';
import { FeedbackButton } from './screens/FeedbackUi';
import { lazyScreen, preloadScreens } from './lazy';
import { ensureFullCatalog } from './catalog';
import { mmss } from './components';
import { Icon } from './icons';
import type { IconName } from './icons';
import { useAudioUnlock, useWakeLock, useFlushOnHide } from './device';
import { useDailyWatchRun } from './watchRun';
import { useUpdateAvailable, markFirstScreen } from './update';
import { ConfirmHost, askConfirm } from './confirm';
import { ToastHost } from './toast';
import { EndAskBanner } from './EndAskBanner';
import { useWhatsNew, WhatsNewSheet, newDotTargets, clearDotIfVisited } from './whatsNew';
import { displayVersion } from '../core/changelog';
import type { TabId } from '../core/changelog';

let lastNavIdx = 0; // 아래 메뉴 선택 표시의 마지막 자리 (모션 목업 v1 C35)

/** 홈 말고 다른 화면은 처음 열 때 받음 (0.9.3 성능 관문). 운동 목록을 쓰는 화면은 자세 포인트까지 든 전체 목록도 함께 기다림 */
const withFull = <T,>(p: Promise<T>) => Promise.all([p, ensureFullCatalog()]).then(([m]) => m);
const PlanBuilder = lazyScreen(() => withFull(import('./screens/PlanBuilder')).then((m) => m.PlanBuilder), '플랜 만들기');
const Exercises = lazyScreen(() => withFull(import('./screens/Exercises')).then((m) => m.Exercises), '운동 종목');
const ExerciseDetail = lazyScreen(() => withFull(import('./screens/Exercises')).then((m) => m.ExerciseDetail));
const WorkoutScreen = lazyScreen(() => withFull(import('./screens/Workout')).then((m) => m.WorkoutScreen), '운동');
const SettingsScreen = lazyScreen(() => withFull(import('./screens/Settings')).then((m) => m.SettingsScreen), '설정');
const AboutScreen = lazyScreen(() => import('./screens/About').then((m) => m.AboutScreen), '앱 정보');
const RoutineEditor = lazyScreen(() => withFull(import('./screens/RoutineEditor')).then((m) => m.RoutineEditor), '루틴');
const Stats = lazyScreen(() => withFull(import('./screens/Stats')).then((m) => m.Stats), '기록');
const WorkoutDetail = lazyScreen(() => withFull(import('./screens/Stats')).then((m) => m.WorkoutDetail));
const WorkoutEdit = lazyScreen(() => withFull(import('./screens/WorkoutEdit')).then((m) => m.WorkoutEdit));
const RecoveryTips = lazyScreen(() => import('./screens/Recovery').then((m) => m.RecoveryTips), '회복 팁');
const RecoveryPapers = lazyScreen(() => import('./screens/Recovery').then((m) => m.RecoveryPapers), '근거 논문');
const WatchScreen = lazyScreen(() => import('./screens/Watch').then((m) => m.WatchScreen), '애플워치 연동');
const ToolsScreen = lazyScreen(() => import('./screens/Tools').then((m) => m.ToolsScreen), '도구');

export function useHash(): string {
  const [h, set] = useState(location.hash || '#/');
  useEffect(() => {
    const on = () => { set(location.hash || '#/'); window.scrollTo(0, 0); };
    const sync = () => set(location.hash || '#/'); // dropQuery: 쿼리만 걷어 낸 것 (이동 아님)
    window.addEventListener('hashchange', on);
    window.addEventListener('hashsync', sync);
    return () => { window.removeEventListener('hashchange', on); window.removeEventListener('hashsync', sync); };
  }, []);
  return h;
}

/**
 * 새 버전 배너 (D-055): "새 버전 0.9.1 준비됨" + 바뀐 점 한 줄 + [지금 적용] [나중에]. version.json 을 못 읽으면 "새 버전이 있어요".
 * 운동 중이면 작게 한 줄 (운동 화면에서는 숨김), 적용 전에 확인 (기록은 저장돼 있음).
 */
function UpdateBanner({ active, onWorkout }: { active: boolean; onWorkout: boolean }) {
  const [u, apply, later] = useUpdateAvailable();
  if (!u.ready || onWorkout) return null;
  const go = async () => { if (!active || await askConfirm({ title: '운동 중이에요', message: '기록은 저장돼 있어요. 새 버전으로 바꿀까요?', ok: '바꾸기' })) apply(); };
  const title = u.info ? `새 버전 ${displayVersion(u.info.version)} 준비됨` : '새 버전이 있어요';
  if (active) {
    return (
      <div class="upd-banner small-b" role="status" aria-label="새 버전 안내">
        <Icon name="sparkle" size={18} /><span class="grow upd-short">새 버전 준비됨</span>
        <button class="ghost" onClick={later}>나중에</button><button class="tonal" onClick={go}>지금 적용</button>
      </div>
    );
  }
  return (
    <div class="upd-banner" role="status" aria-label="새 버전 안내">
      <div class="row" style={{ alignItems: 'flex-start' }}>
        <Icon name="sparkle" size={20} class="upd-ico" />
        <div class="grow">
          <strong>{title}</strong>
          {u.info?.changes[0] && <p class="upd-line">{u.info.changes[0]}</p>}
          {!u.info && <p class="upd-line">적용하면 바뀐 점을 알려 드려요</p>}
          {u.note && <p class="upd-line t-warn" role="alert">{u.note}</p>}
        </div>
      </div>
      <div class="row upd-btns">
        <button class="ghost grow" onClick={later}>나중에</button>
        <button class="tonal grow" onClick={go}>지금 적용</button>
      </div>
    </div>
  );
}

const TABS: { id: TabId; h: string; ico: IconName; label: string; on: (p: string) => boolean }[] = [
  { id: 'home', h: '#/', ico: 'home', label: '홈', on: (p) => p === '/' || p === '' || p.startsWith('/routine') },
  { id: 'plan', h: '#/plan', ico: 'plan', label: '플랜', on: (p) => p.startsWith('/plan') },
  { id: 'workout', h: '#/workout', ico: 'workout', label: '운동', on: (p) => p.startsWith('/workout') },
  { id: 'stats', h: '#/stats', ico: 'stats', label: '기록', on: (p) => p.startsWith('/stats') },
  { id: 'exercises', h: '#/exercises', ico: 'exercises', label: '종목', on: (p) => p.startsWith('/exercises') },
];

export function App() {
  const s = useAppState();
  const hash = useHash();
  const [, tick] = useState(0);
  const active = activeOf(s);
  useAudioUnlock(s.settings.soundOn);
  useFlushOnHide();
  useWakeLock(!!active && s.settings.keepAwake);
  useDailyWatchRun(s.ready, !!active);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  const [news, closeNews] = useWhatsNew(s);
  const path = hash.replace(/^#/, '');
  useEffect(() => { clearDotIfVisited(path); tick((x) => x + 1); }, [path]);
  useEffect(() => { if (s.ready) { markFirstScreen(); preloadScreens(); } }, [s.ready]);
  if (!s.ready) return <main><p class="sub">불러오는 중…</p></main>;

  let screen;
  if (path.startsWith('/plan')) screen = <PlanBuilder s={s} />;
  else if (path.startsWith('/exercises/')) screen = <ExerciseDetail s={s} id={decodeURIComponent(path.slice(11))} />;
  else if (path.startsWith('/exercises')) screen = <Exercises s={s} />;
  else if (path.startsWith('/workout')) screen = <WorkoutScreen s={s} />;
  else if (path.startsWith('/settings/about')) screen = <AboutScreen />;
  else if (path.startsWith('/settings/watch')) screen = <WatchScreen s={s} />;
  else if (path.startsWith('/settings')) screen = <SettingsScreen key={path.split('?')[0]} s={s} />; // ?open= 은 화면이 스스로 읽고 걷어 냄 (다시 그리지 않음)
  else if (path === '/stats/new') screen = <WorkoutEdit key={path} s={s} id="new" />;
  else if (path.startsWith('/stats/w/') && path.endsWith('/edit')) screen = <WorkoutEdit key={path} s={s} id={decodeURIComponent(path.slice(9, -5))} />;
  else if (path.startsWith('/stats/w/')) screen = <WorkoutDetail s={s} id={decodeURIComponent(path.slice(9))} />;
  else if (path.startsWith('/stats')) screen = <Stats key={path.split('?')[0]} s={s} />; // ?tab= 은 화면이 스스로 읽고 걷어 냄 (다시 그리지 않음)
  else if (path.startsWith('/tools')) screen = <ToolsScreen />;
  else if (path.startsWith('/recovery/papers')) screen = <RecoveryPapers key={path} query={path.split('?')[1] ?? ''} />;
  else if (path.startsWith('/recovery')) screen = <RecoveryTips s={s} />;
  else if (path.startsWith('/routines')) screen = <RoutinesScreen s={s} />;
  else if (path.startsWith('/routine/')) screen = <RoutineEditor key={path} s={s} id={decodeURIComponent(path.slice(9))} />;
  else screen = <Home s={s} />;

  const onWorkout = path.startsWith('/workout');
  const dots = newDotTargets();
  const navIdx = TABS.findIndex((t) => t.on(path)); // 선택 표시가 미끄러져 갈 칸 (모션 목업 v1 C35)
  if (navIdx >= 0) lastNavIdx = navIdx; // 선택 칸 없는 화면에선 표시가 마지막 자리에서 사라졌다 나타남 (옛 홈 자리에서 미끄러지지 않게)
  return (
    <>
      <UpdateBanner active={!!active} onWorkout={onWorkout} />
      <EndAskBanner active={active} />
      <FeedbackButton s={s} />
      {screen}
      {active && !onWorkout && (
        <a class="banner" href="#/workout" aria-label="운동 계속하기">
          <span>운동 중 · {active.name}</span><span class="row num-s">{mmss((Date.now() - Date.parse(active.startedAt)) / 1000)}<Icon name="chevron" size={18} /></span>
        </a>
      )}
      <ConfirmHost />
      <ToastHost />
      {news && <WhatsNewSheet list={news} onClose={closeNews} />}
      {/* 점의 뜻 (색·모양만으로 전하지 않게 화면 읽기에 설명) */}
      <span id="new-dot-desc" class="sr-only">새 기능 있음</span>
      <span id="wk-dot-desc" class="sr-only">진행 중인 운동 있음</span>
      <div class="nav-scrim" aria-hidden="true" />
      <nav class="nav" aria-label="주 메뉴">
        {/* 모션 목업 v1 C35: 선택 표시는 하나만 있고 칸 사이를 미끄러짐 (탭마다 배경이 없으니 두 탭이 켜져 보일 수 없음) */}
        <span class={`nav-ind${navIdx < 0 ? ' off' : ''}`} data-motion="C35" aria-hidden="true" style={{ '--i': String(lastNavIdx) }} />
        {TABS.map((t) => {
          const on = t.on(path);
          const wk = t.id === 'workout' && !!active;
          const nd = dots.has(t.id) && !on;
          return (
            <a key={t.id} href={t.h} class={on ? 'on' : ''} aria-label={t.label} aria-current={on ? 'page' : undefined}
              aria-describedby={wk ? 'wk-dot-desc' : nd ? 'new-dot-desc' : undefined}>
              <span class="ico"><Icon name={t.ico} />{wk && <i class="ndot live" aria-hidden="true" />}{!wk && nd && <i class="ndot" data-motion="C11" aria-hidden="true" />}{/* C11 파란 점 한 번 맥박 (nav.css) */}</span>
              <span class="lbl">{t.label}</span>
            </a>
          );
        })}
      </nav>
    </>
  );
}
