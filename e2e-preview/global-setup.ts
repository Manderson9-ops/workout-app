import { request } from '@playwright/test';
import type { FullConfig } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] });

/**
 * 실행 첫 줄들에 출처: 어느 주소를 · 어느 저장소 커밋(+고친 파일 수)에서 · 이 시험 파일의 해시 · 언제 · 어느 Playwright 로 · 어느 프로젝트만,
 * 그리고 배포된 쪽의 신원(index·sw.js 의 ETag·Last-Modified, sw.js 의 BUILD 이름). list 보고서와 같은 stdout
 */
export default async function globalSetup(config: FullConfig): Promise<void> {
  const base = config.projects[0]?.use.baseURL ?? '';
  let commit = 'unknown'; let dirty = 'unknown';
  try { commit = git('rev-parse', '--short', 'HEAD').trim(); dirty = String(git('status', '--porcelain').split('\n').filter(Boolean).length); } catch { /* git 없음 */ }
  let suite = 'unknown';
  try {
    const h = createHash('sha256');
    h.update(readFileSync('playwright.preview.config.ts'));
    for (const f of readdirSync('e2e-preview').filter((n) => n.endsWith('.ts')).sort()) h.update(readFileSync(`e2e-preview/${f}`));
    suite = h.digest('hex').slice(0, 10);
  } catch { /* 무시 */ }
  let pw = 'unknown';
  try { pw = (createRequire(import.meta.url)('@playwright/test/package.json') as { version: string }).version; } catch { /* 무시 */ }
  const argv = process.argv.slice(2);
  const filt: string[] = [];
  argv.forEach((a, i) => { if (a.startsWith('--project=')) filt.push(a.slice(10)); else if (a === '--project' && argv[i + 1]) filt.push(argv[i + 1]!); });
  console.log(`[accept:preview] baseURL=${base} · repo HEAD=${commit} dirty=${dirty} · suite sha256=${suite} · ${new Date().toISOString()} · playwright ${pw} · project=${filt.length ? filt.join(',') : '(전체)'}`);

  const deployed: string[] = [];
  const ctx = await request.newContext();
  try {
    for (const path of ['', 'sw.js']) {
      try {
        const r = await ctx.get(`${base}${path}`, { timeout: 15_000 });
        const hd = r.headers();
        let extra = '';
        if (path === 'sw.js' && r.ok()) extra = ` BUILD=${(await r.text()).match(/const BUILD = '([^']+)'/)?.[1] ?? '(없음)'}`;
        deployed.push(`${path || 'index'} ${r.status()} etag=${hd['etag'] ?? '-'} last-modified=${hd['last-modified'] ?? '-'}${extra}`);
      } catch (e) { deployed.push(`${path || 'index'} 읽기 실패(${(e as Error).message.split('\n')[0]})`); }
    }
  } finally { await ctx.dispose(); }
  console.log(`[accept:preview] 배포본: ${deployed.join(' | ')}`);
}
