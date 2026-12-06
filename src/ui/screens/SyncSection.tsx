import { useState } from 'preact/hooks';
import type { AppState } from '../store';
import { useSyncStatus, syncEnabled, enableSync, disableSync, syncNow, answerConflicts, reuploadStash, discardStash, syncErrorText } from '../sync';
import { getSendConfig } from '../autoSend';
import { saveBackupFile, SAVE_MESSAGE } from '../backupActions';
import { tombKey } from '../../core/syncStamp';
import type { Conflict } from '../../db/sync';
import { IS_PREVIEW } from '../appName';
import { askConfirm } from '../confirm';
import { Icon } from '../icons';
import { agoText, dateTimeText } from '../../core/dateText';
import '../motion/settings.css';

/** 모션 목업 v1 C08: 기다리는 글 뒤 점 3개 (차례로 튐). 점은 화면 읽기에서 빼서 글만 읽힘 */
export function WaitDots() {
  return <span class="wdots" data-motion="C08" aria-hidden="true"><i /><i /><i /></span>;
}
/** 모션 목업 v1 C01·C18: 버튼 안 작은 회전 원 (id 로 어느 모션인지 표시) */
export function Spin({ id }: { id: 'C01' | 'C18' }) {
  return <span class="s-spin" data-motion={id} aria-hidden="true" />;
}

/** 충돌 비교 정보: 이 기기 / 서버 */
function compare(c: Conflict): string {
  const d = (x: Record<string, unknown>) => {
    if (c.table === 'routines') { const b = (x.blocks as { items: unknown[] }[] | undefined) ?? []; return `운동 ${b.reduce((n, y) => n + y.items.length, 0)}개${x.updatedAt ? ` · ${dateTimeText(String(x.updatedAt), Date.now())}` : ''}`; }
    if (c.table === 'workouts') { const b = (x.blocks as { items: { sets: { done?: boolean }[] }[] }[] | undefined) ?? []; return `세트 ${b.flatMap((y) => y.items.flatMap((i) => i.sets)).filter((s) => s.done).length}개`; }
    if (c.table === 'bodyweight') return `${x.kg}kg`;
    return Object.keys(x).filter((k) => JSON.stringify(x[k]) !== JSON.stringify((c.table === 'settings' ? c.server : c.local)[k])).slice(0, 3).join(', ') || '내용 다름';
  };
  return `이 기기: ${d(c.local)} / 서버: ${d(c.server)}`;
}

const ago = (t?: string) => (t ? agoText(t, Date.now()) : '아직 없음'); // "방금", "5분 전", "오늘 오전 9:10" (D-060)

/** 화면 위 작은 동기화 상태 (켜져 있을 때만) */
export function SyncBadge() {
  const st = useSyncStatus();
  if (st.phase === 'off') return null;
  const text = st.phase === 'syncing' ? <>동기화 중<WaitDots /></> : st.phase === 'error' ? `동기화 안 됨 · ${syncErrorText(st.error)}` : st.pending ? `보낼 것 ${st.pending}건` : `동기화됨 · ${ago(st.lastOkAt)}`;
  return (
    <div role="status" aria-label="동기화 상태" class={`sync-line${st.phase === 'error' ? ' t-warn' : ''}`}>
      <Icon name={st.phase === 'error' ? 'alert' : 'sync'} size={14} />{text}
    </div>
  );
}

/** 설정: PC ↔ 폰 동기화 (D-027). 연결 마법사: ① 백업 ② 받기 ③ 비교 ④ 고르기 ⑤ 올리기 */
export function SyncSection({ s }: { s: AppState }) {
  if (IS_PREVIEW) return <><h2>PC ↔ 폰 동기화</h2><p class="sub small">미리 보기 판은 동기화하지 않아요 (본판 데이터와 섞이지 않게). 본판 데이터로 써 보려면 본판에서 백업 파일을 저장해 여기서 불러오세요.</p></>;
  const st = useSyncStatus();
  const [on, setOn] = useState(syncEnabled());
  const [step, setStep] = useState<'idle' | 'backup' | 'go'>('idle');
  const [msg, setMsg] = useState('');
  const cfg = getSendConfig();
  const [picks, setPicks] = useState<Record<string, 'local' | 'server'>>({});
  void s;
  return (
    <div class="card" aria-label="PC와 폰 동기화">
      <strong>PC ↔ 폰 동기화</strong>
      <p class="sub small">루틴·기록·체중·설정을 PC와 폰이 자동으로 맞춰요. 인터넷이 없어도 각자 쓰다가 연결되면 맞춰져요. 기록은 내 구글 드라이브(WORK_OUT_APP\sync\db)에만 저장돼요.</p>
      {!cfg && <p class="small" style={{ color: 'var(--warn)' }}>먼저 위 "자동 보내기"에 연결 설정(주소#키)을 붙여넣어 주세요. 같은 설정을 써요.</p>}
      {cfg && !on && step === 'idle' && (
        <>
          <p class="small">처음 연결할 때는 <strong>기록이 많은 기기(보통 폰)부터</strong> 연결하세요.</p>
          <button class="tonal" onClick={() => setStep('backup')}>동기화 연결하기</button>
        </>
      )}
      {cfg && !on && step === 'backup' && (
        <>
          <p class="small">① 안전을 위해 지금 기록을 백업 파일로 먼저 저장해요.</p>
          <div class="row wrap">
            <button class="primary" onClick={async () => { const r = await saveBackupFile(); setMsg(SAVE_MESSAGE[r]); if (r === 'shared' || r === 'downloaded') setStep('go'); }}>백업 파일 저장</button>
            <button onClick={() => setStep('go')}>이미 저장했어요</button>
          </div>
        </>
      )}
      {cfg && !on && step === 'go' && (
        <>
          <p class="small">② 서버 기록을 먼저 받아 이 기기 것과 비교하고, 다른 게 있으면 고르게 한 뒤 ③ 이 기기 기록을 올려요.</p>
          <button class="primary" onClick={async () => { setOn(true); setStep('idle'); await enableSync(); setMsg('연결했어요'); }}>연결 시작</button>
        </>
      )}
      {st.conflicts && (
        <div role="dialog" aria-label="다른 내용 고르기" class="card" style={{ margin: '8px 0' }}>
          <p class="small"><strong>같은 기록인데 내용이 달라요.</strong> 어느 쪽을 남길까요?</p>
          {st.conflicts.map((c) => {
            const k = tombKey(c.table, c.id);
            const p = picks[k] ?? 'local';
            return (
              <div key={k} class="row between small" style={{ minHeight: '44px' }}>
                <span>{c.table === 'settings' ? '설정' : c.table === 'routines' ? `루틴 「${c.label}」` : c.table === 'workouts' ? `운동 「${c.label}」` : `${c.label}`}<br /><span class="sub">{compare(c)}</span></span>
                <span class="row">
                  <button class={`chip ${p === 'local' ? 'on' : ''}`} aria-pressed={p === 'local'} onClick={() => setPicks({ ...picks, [k]: 'local' })}>이 기기</button>
                  <button class={`chip ${p === 'server' ? 'on' : ''}`} aria-pressed={p === 'server'} onClick={() => setPicks({ ...picks, [k]: 'server' })}>서버</button>
                </span>
              </div>
            );
          })}
          <div class="row wrap">
            <button class="primary" onClick={() => answerConflicts(Object.fromEntries(st.conflicts!.map((c) => [tombKey(c.table, c.id), picks[tombKey(c.table, c.id)] ?? 'local'])))}>이대로 합치기</button>
            <button onClick={() => { answerConflicts(null); setOn(false); }}>취소 (연결 안 함)</button>
          </div>
        </div>
      )}
      {on && (
        <>
          <p class="small">{st.phase === 'syncing' ? <>동기화 중<WaitDots /></> : st.phase === 'error' ? `오류: ${syncErrorText(st.error)}` : `동기화됨 · ${ago(st.lastOkAt)}`}{st.pending ? ` · 보낼 것 ${st.pending}건` : ''}</p>
          {/* 모션 목업 v1 C14: 동기화 중 흐르는 가는 막대 (값 없는 진행 표시) */}
          {st.phase === 'syncing' && <div class="sync-bar" role="progressbar" aria-label="동기화 중" data-motion="C14"><i /></div>}
          <div class="row wrap">
            <button class="tonal" disabled={st.phase === 'syncing'} aria-busy={st.phase === 'syncing' ? 'true' : undefined} onClick={() => void syncNow('manual')}>{st.phase === 'syncing' && <Spin id="C01" />}지금 동기화</button>
            <button class="danger" onClick={async () => { if (await askConfirm({ title: '동기화를 끌까요?', message: '이 기기 기록은 그대로 남아요.', ok: '끄기', danger: true })) { await disableSync(); setOn(false); } }}>끄기</button>
          </div>
        </>
      )}
      {st.stash > 0 && (
        <div class="card" role="alert" style={{ margin: '8px 0' }}>
          <p class="small">서버 기록이 예전 상태로 되돌려졌어요. 이 기기에만 있던 수정 {st.stash}건이 따로 보관돼 있어요.</p>
          <div class="row wrap">
            <button class="tonal" onClick={() => void reuploadStash()}>다시 올리기</button>
            <button onClick={async () => { if (await askConfirm({ title: '보관한 수정을 버릴까요?', ok: '버리기', danger: true })) await discardStash(); }}>버리기</button>
          </div>
        </div>
      )}
      {msg && <p role="status" class="small">{msg}</p>}
    </div>
  );
}
