import { scopedKey } from '../appName';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AppState } from '../store';
import { mutate, historyOf } from '../store';
import { catalog, families, videoUrl, sourceVideos } from '../catalog';
import { PARTS, EQUIPMENT, EQUIPMENT_LABEL, LEVELS } from '../../core/types';
import type { Part, Equipment, Mechanics, BuiltExercise } from '../../core/types';
import { resolveGrade, eligibleParts, patternFor } from '../../core/exercises';
import { matchesQuery } from '../../core/search';
import { lastSets } from '../../core/session';
import { exerciseHistory } from '../../core/stats';
import { isBodyweight, timedLong, weightLabel } from '../../core/workoutHistory';
import { LineChart, BarChart } from '../charts';
import { GRADES } from '../../core/version';
import type { Grade } from '../../core/version';
import { GradeBadge, Sheet, Metric, Empty } from '../components';
import { ScreenHeader } from '../header';
import { Icon } from '../icons';
import { setMeta } from '../actions';
import { newId, softDelete } from '../../db/db';
import { go } from '../nav';
import { focusField } from '../formError';
import { askConfirm } from '../confirm';
import { groupOf } from '../../core/volume';
import { sinceText, axisText, dateText } from '../../core/dateText';

/** D-041: 주 근육·보조 근육 표시 (플랜은 주 1세트, 보조 0.5세트로 셈) */
export const muscleText = (muscles: readonly string[]) =>
  muscles.length ? `주 ${label(muscles[0]!)}${muscles.length > 1 ? ` · 보조 ${muscles.slice(1).map(label).join(', ')}` : ''}` : '';
/** 근육 이름이 그룹 이름과 다르면 그룹을 괄호로 (필터의 그룹 이름과 맞춰 보이게: 비복근(종아리)) */
const label = (m: string) => (groupOf(m) !== m ? `${m}(${groupOf(m)})` : m);

const KEY = 'exerciseFilter.v1';

export function Exercises({ s }: { s: AppState }) {
  const all = catalog(s.custom);
  const saved = (() => { try { return JSON.parse(sessionStorage.getItem(scopedKey(KEY)) ?? '{}'); } catch { return {}; } })();
  const [q, setQ] = useState<string>(saved.q ?? '');
  const [part, setPart] = useState<Part | undefined>(saved.part);
  const [favOnly, setFavOnly] = useState<boolean>(!!saved.favOnly);
  const [videoOnly, setVideoOnly] = useState<boolean>(!!saved.videoOnly);
  const [adding, setAdding] = useState(false);
  const [equip, setEquip] = useState<Equipment | ''>(saved.equip ?? '');
  const [minG, setMinG] = useState<Grade | ''>(saved.minG ?? '');
  const [muscle, setMuscle] = useState<string>(saved.muscle ?? '');
  const active2 = (equip ? 1 : 0) + (minG ? 1 : 0) + (muscle ? 1 : 0);
  const [moreOpen, setMoreOpen] = useState<boolean>(active2 > 0);
  const remember = (p: object) => sessionStorage.setItem(scopedKey(KEY), JSON.stringify({ q, part, favOnly, videoOnly, equip, minG, muscle, ...p }));
  const level = s.settings.level;
  const inPart = all.filter((e) => (part ? eligibleParts(e).includes(part) : true));
  // 근육 필터 목록: 고른 부위 운동들의 주 근육 그룹 (가나다순)
  const groups = [...new Set(inPart.map((e) => groupOf(e.muscles[0] ?? e.part)))].sort((a, b) => a.localeCompare(b));
  const mg = groups.includes(muscle) ? muscle : '';
  const rows = inPart
    .filter((e) => (mg ? groupOf(e.muscles[0] ?? e.part) === mg : true))
    .filter((e) => matchesQuery(q, [e.name_ko, ...(e.aliases ?? [])]))
    .filter((e) => (favOnly ? s.meta.get(e.id)?.favorite : true))
    .map((e) => ({ e, g: resolveGrade(e, part ?? e.part, level, undefined, s.meta.get(e.id)?.userGrade) }))
    .filter((x) => (videoOnly ? !x.g.estimated : true))
    .filter((x) => (equip ? x.e.equipment.includes(equip) : true))
    .filter((x) => (minG ? GRADES.indexOf(x.g.value) <= GRADES.indexOf(minG) : true))
    .sort((a, b) => GRADES.indexOf(a.g.value) - GRADES.indexOf(b.g.value) || (a.g.estimated ? 1 : 0) - (b.g.estimated ? 1 : 0) || a.e.name_ko.localeCompare(b.e.name_ko));
  return (
    <main>
      <ScreenHeader title="운동 종목" actions={<button class="icon-btn round head-add" aria-label="운동 직접 추가" title="운동 직접 추가" onClick={() => setAdding(true)}><Icon name="plus" /></button>} />
      <input placeholder="검색 (초성 가능: ㄹㅍㄷ, 별칭: 사레레)" value={q} aria-label="운동 검색" onInput={(e) => { const v = (e.target as HTMLInputElement).value; setQ(v); remember({ q: v }); }} />
      <div class="row wrap filter-row">
        <button class={`chip ${!part ? 'on' : ''}`} onClick={() => { setPart(undefined); remember({ part: undefined }); }}>전체</button>
        {PARTS.map((p) => <button key={p} class={`chip ${part === p ? 'on' : ''}`} onClick={() => { setPart(p); remember({ part: p }); }}>{p}</button>)}
      </div>
      <div class="row wrap">
        <button class={`chip ${favOnly ? 'on' : ''}`} aria-pressed={favOnly} onClick={() => { setFavOnly(!favOnly); remember({ favOnly: !favOnly }); }}><Icon name={favOnly ? 'star' : 'starLine'} size={16} />즐겨찾기만</button>
        <button class={`chip ${videoOnly ? 'on' : ''}`} aria-pressed={videoOnly} onClick={() => { setVideoOnly(!videoOnly); remember({ videoOnly: !videoOnly }); }}>영상 등급만</button>
        <button class={`chip filter-toggle${active2 ? ' on' : ''}`} aria-expanded={moreOpen} aria-controls="ex-more-filters" aria-label={`필터 (장비·등급·주 근육)${active2 ? `, ${active2}개 적용` : ''}`} onClick={() => setMoreOpen(!moreOpen)}>
          <Icon name="chevron" size={14} class={`rot${moreOpen ? ' open' : ''}`} />필터{active2 > 0 && <span class="f-count" aria-hidden="true">{active2}</span>}
        </button>
      </div>
      {moreOpen && <div id="ex-more-filters">
      <div class="grid2 filter-row">
        <select value={equip} aria-label="장비 필터" onChange={(e) => { const v = (e.target as HTMLSelectElement).value as Equipment | ''; setEquip(v); remember({ equip: v }); }}>
          <option value="">장비 전체</option>{EQUIPMENT.map((x) => <option key={x} value={x}>{EQUIPMENT_LABEL[x]}</option>)}
        </select>
        <select value={minG} aria-label="등급 필터" onChange={(e) => { const v = (e.target as HTMLSelectElement).value as Grade | ''; setMinG(v); remember({ minG: v }); }}>
          <option value="">등급 전체</option>{GRADES.filter((g) => g !== 'C-').map((g) => <option key={g} value={g}>{g} 이상</option>)}
        </select>
      </div>
      <select value={mg} aria-label="주 근육 필터" class="filter-row" onChange={(e) => { const v = (e.target as HTMLSelectElement).value; setMuscle(v); remember({ muscle: v }); }}>
        <option value="">주 근육 전체</option>{groups.map((g) => <option key={g} value={g}>주 근육: {g}</option>)}
      </select>
      </div>}
      <p class="sub small ex-count" aria-live="polite">{rows.length}개</p>
      {/* D-055 3단계: 목록 줄 = 등급 배지(영상/추정/내 등급) · 이름(즐겨찾기 별) · 부위 태그 · 종류·장비 · 주/보조 근육 */}
      {rows.length > 0 ? (
        <div class="card ex-list">
          {rows.map(({ e, g }) => {
            const m = s.meta.get(e.id);
            return (
              <div class="list-item ex-row" key={e.id} role="button" aria-label={e.name_ko} onClick={() => go(`#/exercises/${encodeURIComponent(e.id)}`)}>
                <GradeBadge g={g} />
                <div class="grow">
                  <div class="ex-name">{e.name_ko}{m?.favorite && <Icon name="star" size={14} class="ex-fav" />}{m?.excluded && <span class="pill"> 제외됨</span>}</div>
                  <div class="row wrap ex-tags"><span class="tag">{e.part}</span><span class="sub small">{e.mechanics === 'compound' ? '다관절' : '단관절'} · {e.equipment.map((x) => EQUIPMENT_LABEL[x]).join(', ')}{e.guide.length ? ` · 자세 포인트 ${e.guide.length}` : ''}</span></div>
                  {e.muscles.length > 0 && <div class="muscles">{muscleText(e.muscles)}</div>}
                </div>
                <Icon name="chevron" size={16} class="card-more" />
              </div>
            );
          })}
        </div>
      ) : (
        // 가이드 A05(2026-10-28): 필터 결과 0건은 진짜 0건과 구분해 [필터 초기화] 를 줌
        <Empty label="검색 결과 없음" text="검색 결과가 없어요" hint="다른 이름·초성으로 찾거나 필터를 풀어 보세요">
          {(q || part || favOnly || videoOnly || active2 > 0) && <button class="tonal" onClick={() => {
            setQ(''); setPart(undefined); setFavOnly(false); setVideoOnly(false); setEquip(''); setMinG(''); setMuscle('');
            remember({ q: '', part: undefined, favOnly: false, videoOnly: false, equip: '', minG: '', muscle: '' });
            requestAnimationFrame(() => document.querySelector<HTMLInputElement>('input[aria-label="운동 검색"]')?.focus()); // 버튼이 사라지므로 초점을 검색 칸으로
          }}>필터 초기화</button>}
        </Empty>
      )}
      {adding && <AddCustom s={s} onClose={() => setAdding(false)} />}
    </main>
  );
}

export function AddCustom({ s, initialPart, onClose, onAdded }: { s: AppState; initialPart?: Part; onClose: () => void; onAdded?: (e: BuiltExercise) => void }) {
  const [name, setName] = useState('');
  const [part, setPart] = useState<Part>(initialPart ?? '가슴');
  const [mech, setMech] = useState<Mechanics>('isolation');
  const [eq, setEq] = useState<Equipment>('bodyweight');
  const [uni, setUni] = useState(false);
  const exists = catalog(s.custom).some((e) => e.name_ko === name.trim());
  // 검증 시점: 입력 중에는 조용히, 이름칸을 벗어나거나 [운동 추가하기]를 누른 뒤에만 오류 표시
  const [touched, setTouched] = useState(false);
  const [tried, setTried] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const nameErr = !name.trim() ? (tried ? '운동 이름을 적어 주세요' : '') : exists && (touched || tried) ? '같은 이름의 운동이 이미 있어요' : '';
  return (
    <Sheet title="운동 직접 추가" onClose={onClose}>
      <label>이름</label><input ref={nameRef} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} onBlur={() => setTouched(true)} aria-label="운동 이름" placeholder="예: 푸시업 변형, 친업" aria-invalid={nameErr ? 'true' : undefined} aria-describedby={nameErr ? 'custom-name-err' : undefined} />
      {nameErr && <p class="field-err" id="custom-name-err" role="alert">{nameErr}</p>}
      <label>부위</label><select value={part} onChange={(e) => setPart((e.target as HTMLSelectElement).value as Part)} aria-label="부위">{PARTS.map((p) => <option key={p}>{p}</option>)}</select>
      <div class="grid2 form-1col">
        <div><label>종류</label><select value={mech} onChange={(e) => setMech((e.target as HTMLSelectElement).value as Mechanics)} aria-label="종류"><option value="compound">다관절</option><option value="isolation">단관절</option></select></div>
        <div><label>장비</label><select value={eq} onChange={(e) => setEq((e.target as HTMLSelectElement).value as Equipment)} aria-label="장비">{EQUIPMENT.map((x) => <option key={x} value={x}>{EQUIPMENT_LABEL[x]}</option>)}</select></div>
      </div>
      <label class="row"><input type="checkbox" class="ck24" checked={uni} onChange={() => setUni(!uni)} /> 한쪽씩 하는 운동</label>
      <p class="sub small">직접 추가한 운동은 최고 등급 "S"로 설정되어 플랜 생성에 최우선 반영돼요. (상세 화면에서 변경 가능)</p>
      <button class="primary big" onClick={async () => {
        if (!name.trim() || exists) { setTried(true); focusField(nameRef.current); return; }
        const id = newId('custom').replace(/-/g, '_');
        const item = { id, name_ko: name.trim(), family: id, part, muscles: [part], pattern: patternFor(part, mech), mechanics: mech, equipment: [eq], unilateral: uni, custom: true as const, createdAt: new Date().toISOString() };
        await mutate(async (d) => {
          await d.custom.put(item);
          await d.meta.put({ exerciseId: id, userGrade: 'S' });
        });
        onAdded?.({ ...item, grades: [], guide: [] });
        onClose();
      }}>운동 추가하기</button>
    </Sheet>
  );
}

/** 즐겨찾기 칩. 모션 목업 v1 C30: 켜는 순간에만 별이 1 → 1.3 → 1 (.4s). 처음부터 켜져 있으면 튀지 않음 */
function FavChip({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  const [pop, setPop] = useState(false);
  useEffect(() => { if (!on) setPop(false); }, [on]);
  return (
    <button class={`chip ${on ? 'on' : ''}`} data-motion="C30" aria-pressed={on} onClick={() => { if (!on) setPop(true); onToggle(); }}>
      <Icon name={on ? 'star' : 'starLine'} size={16} class={on && pop ? 'fav-pop' : undefined} />즐겨찾기
    </button>
  );
}

export function ExerciseDetail({ s, id }: { s: AppState; id: string }) {
  const all = catalog(s.custom);
  const e = all.find((x) => x.id === id);
  if (!e) return <main><p>운동을 찾을 수 없어요.</p><button onClick={() => history.back()}>뒤로</button></main>;
  const m = s.meta.get(e.id);
  const g = resolveGrade(e, e.part, s.settings.level, undefined, m?.userGrade);
  const prev = lastSets(historyOf(s), e.id);
  const hist = exerciseHistory(historyOf(s), e.id, e, s.bodyweight);
  const best = hist.reduce((mx, h) => Math.max(mx, h.best1RM ?? 0), 0);
  const title = (vid: string) => sourceVideos.find((v) => v.video_id === vid)?.title ?? vid;
  const lastH = hist[hist.length - 1];
  const lastW = lastH?.maxWeight ?? lastH?.bestSet?.weight;
  const lastDate = lastH ? sinceText(lastH.date, Date.now()) : undefined; // "3일 전" (D-060)
  return (
    <main>
      <ScreenHeader back={{ label: '뒤로', onClick: () => history.back(), aria: '뒤로' }} />
      <div class="row ex-title"><GradeBadge g={g} /><h1 class="grow">{e.name_ko}</h1></div>
      <p class="sub">{e.part} · {e.mechanics === 'compound' ? '다관절' : '단관절'} · {e.equipment.map((x) => EQUIPMENT_LABEL[x]).join(', ')}{e.unilateral ? ' · 한쪽씩' : ''}{e.heavy ? ' · 무거운 운동' : ''}</p>
      <p class="sub small">{muscleText(e.muscles)} · 묶음: {families[e.family] ?? '직접 추가'}{e.aliases?.length ? ` · 다른 이름: ${e.aliases.join(', ')}` : ''}</p>
      {e.note && <p class="sub small">메모: {e.note}</p>}
      {/* D-055 3단계: 내 기록 숫자 3개 (추정 1RM = Epley, 12회 이하 · 최근 무게 · 해 본 횟수(운동 번수, 반복 횟수 아님)) */}
      <section class="card ex-metrics" aria-label="내 기록 요약">
        <div class="metrics3">
          <Metric label="추정 1RM" value={best > 0 ? best : undefined} unit="kg" status={best > 0 ? 'Epley 추정' : '아직 없음'} />
          <Metric label="최근 무게" value={lastW !== undefined ? lastW : undefined} unit="kg" status={lastDate ? lastDate : '아직 없음'} />
          <Metric label="해 본 횟수" value={hist.length || undefined} unit="번" status={hist.length ? '운동한 날 기준' : '아직 없음'} />
        </div>
      </section>
      <div class="row wrap ex-actions">
        <FavChip on={!!m?.favorite} onToggle={() => setMeta(e.id, { favorite: !m?.favorite })} />
        <button class={`chip ${m?.excluded ? 'on' : ''}`} aria-pressed={!!m?.excluded} onClick={() => setMeta(e.id, { excluded: !m?.excluded })}>{m?.excluded ? '플랜에서 제외됨' : '플랜에서 제외'}</button>
      </div>
      <label>내 등급 (플랜에서 영상 등급보다 우선)</label>
      <select value={m?.userGrade ?? ''} aria-label="내 등급" onChange={(ev) => { const v = (ev.target as HTMLSelectElement).value; void setMeta(e.id, { userGrade: v || undefined }); }}>
        <option value="">정하지 않음</option>
        {GRADES.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>

      <h2>영상 등급</h2>
      {!e.grades.length && <p class="sub">영상 등급 없음 → 앱 기본값 B "추정"</p>}
      {e.grades.map((x, i) => (
        <div class="card" key={i}>
          <div class="row"><span class="badge video">{x.value}</span><span class="grow">{x.purpose_part} 목적{x.purpose_note ? ` · ${x.purpose_note}` : ''}{x.sub_goal_only ? ' (세부 목표 전용)' : ''}</span></div>
          <div class="pill">수준: {x.levels.length ? x.levels.join('·') : LEVELS.join('·')}{x.target ? ` · 대상: ${x.target}` : ''}{x.primary_topic === false ? ' · 참고용' : ''}</div>
          {x.why && <p class="small">{x.why}</p>}
          {x.video_id && <a class="video-link" href={videoUrl(x.video_id, x.timestamp)} target="_blank" rel="noopener"><Icon name="video" size={18} />{title(x.video_id)} ({x.timestamp})</a>}
        </div>
      ))}
      {e.guide.length > 0 && <h2>자세 포인트</h2>}
      {e.guide.map((x, i) => (
        <div class="card" key={i}>
          <p class="small">{x.text}</p>
          <a class="small video-link" href={videoUrl(x.video_id, x.timestamp)} target="_blank" rel="noopener"><Icon name="video" size={16} />{x.timestamp} 영상 보기</a>
        </div>
      ))}
      <h2>내 기록</h2>
      {prev.length ? <p>지난번: {prev.map((p) => (p.reps === undefined && p.seconds !== undefined ? timedLong(p.weight, p.seconds, isBodyweight(e)) : `${weightLabel(p.weight, isBodyweight(e)).long} × ${p.reps ?? '-'}`)).join(', ')}</p> : <p class="sub">아직 기록이 없어요</p>}
      {hist.some((h) => h.best1RM) && (
        <>
          <p class="small">추정 1RM 최고 {best}kg <span class="sub">(Epley 공식 추정)</span></p>
          <LineChart label="추정 1RM 추이" unit="kg" points={hist.filter((h) => h.best1RM).slice(-20).map((h) => ({ label: axisText(h.date), value: h.best1RM! }))} />
          <BarChart label="볼륨 추이" unit="kg" points={hist.slice(-8).map((h) => ({ label: axisText(h.date), value: Math.round(h.volume) }))} />
        </>
      )}
      {hist.length > 0 && (
        <div class="card">
          {[...hist].reverse().slice(0, 10).map((h) => (
            <div class="row between small hist-row" key={h.workoutId}>
              <span>{dateText(h.date, Date.now())}</span>
              <span>{h.sets}세트{h.bestSet ? ` · 최고 ${h.bestSet.weight}kg×${h.bestSet.reps}` : ''}{h.seconds ? ` · ${h.seconds}초` : ''}</span>
              <span class="sub">{h.volume ? `${Math.round(h.volume).toLocaleString()}kg` : ''}</span>
            </div>
          ))}
        </div>
      )}
      {'custom' in e && <button class="danger" onClick={async () => { if (await askConfirm({ title: '직접 추가한 운동을 지울까요?', message: '운동 기록은 남아요.', ok: '지우기', danger: true })) { await mutate((d) => softDelete(d, 'custom', e.id)); go('#/exercises'); } }}>이 운동 삭제</button>}
    </main>
  );
}
