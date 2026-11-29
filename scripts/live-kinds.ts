/**
 * Live check of the new video kinds with REAL muapi calls: a look (claymation), a game-show (trivia), a two-city world tour, a faceless narrated video
 * and a two-guest poll. Dry run by default (prices only, free). A real run needs --run and a cap, runs in priority order and SKIPS anything that
 * would push the running total past the cap (it never submits a call whose estimate does not fit).
 *
 *   NODE_USE_ENV_PROXY=1 npx vite-node scripts/live-kinds.ts <outDir>
 *   NODE_USE_ENV_PROXY=1 npx vite-node scripts/live-kinds.ts <outDir> --run --cap 3.70 [--only look,trivia,tour,narrated,poll]
 *
 * Auth: MUAPI_KEY if set, or the credential-injecting proxy of the sandbox. Run with dummy VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_TAKE, buildNativePrompt, type TakeSpec } from '../src/lib/interview';
import { applyShow } from '../src/lib/shows';
import { planTour } from '../src/lib/tour';
import { pollSpecs } from '../src/lib/poll';
import { planNarrated, scenePrompt } from '../src/lib/narrated';
import { TTS_SLUG, buildTtsInput, FALLBACK_ELEVEN } from '../src/lib/muapi/voices';
import { extractError, extractMediaUrl, normalizeStatus } from '../src/lib/muapi/result';

const argv = process.argv.slice(2).filter(a => a !== '--');
const opt = (n: string) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const outDir = argv.find(a => !a.startsWith('--') && ![opt('--cap'), opt('--only')].includes(a));
if (!outDir) { console.error('usage: live-kinds.ts <outDir> [--run --cap USD] [--only look,trivia,tour,narrated,poll]'); process.exit(2); }
mkdirSync(outDir, { recursive: true });
const RUN = argv.includes('--run');
const CAP = Number(opt('--cap')) || 0;
const ONLY = new Set((opt('--only') ?? 'look,trivia,tour,narrated,poll').split(',').map(s => s.trim()));
const API = 'https://api.muapi.ai';
const headers: Record<string, string> = { 'content-type': 'application/json', ...(process.env.MUAPI_KEY ? { 'x-api-key': process.env.MUAPI_KEY } : {}) };
const VIDEO = 'veo3.1-fast-text-to-video';
const IMAGE = 'gpt-image-2-text-to-image';

interface Step { kind: string; label: string; slug: string; body: Record<string, unknown>; file: string }
interface Group { kind: string; title: string; steps: Step[] }
const video = (kind: string, label: string, spec: TakeSpec, file: string): Step => ({ kind, label, slug: VIDEO, file, body: { prompt: buildNativePrompt(spec), aspect_ratio: '9:16', duration: 8 } });

const base: TakeSpec = { ...DEFAULT_TAKE };
const groups: Group[] = [];
if (ONLY.has('look')) groups.push({ kind: 'look', title: 'Art style: claymation', steps: [video('look', 'claymation Hot Take', { ...base, look: 'claymation' }, 'look-claymation.mp4')] });
if (ONLY.has('trivia')) groups.push({ kind: 'trivia', title: 'Game show: quick trivia', steps: [video('trivia', 'trivia', { ...applyShow(base, 'trivia'), question: 'What is the capital of Australia?', take: 'Canberra, not Sydney.' }, 'trivia.mp4')] });
if (ONLY.has('tour')) groups.push({ kind: 'tour', title: 'World tour: London and Tokyo', steps: planTour(base, ['london', 'tokyo']).map(s => video('tour', `tour ${s.label}`, s.spec, `tour-${s.cityId}.mp4`)) });
if (ONLY.has('narrated')) {
  const plan = planNarrated({ kind: 'story', text: 'The train was late again. Maya checked her phone and sighed. Then a stranger offered her a seat, and the whole morning changed. It taught her to look up more often.' });
  const v = FALLBACK_ELEVEN[0];
  groups.push({ kind: 'narrated', title: 'Narrated story (voice + pictures)', steps: [
    { kind: 'narrated', label: 'voice', slug: TTS_SLUG[v.provider], body: buildTtsInput(v.provider, plan.script, v.id), file: 'narrated-voice.mp3' },
    ...plan.beats.map((b, i): Step => ({ kind: 'narrated', label: `picture ${i + 1}`, slug: IMAGE, body: { prompt: scenePrompt(b, 'cinematic', '9:16', 'story'), aspect_ratio: '9:16', resolution: '1K', quality: 'low' }, file: `narrated-scene-${i + 1}.png` })),
  ] });
}
if (ONLY.has('poll')) groups.push({ kind: 'poll', title: 'Vox-pop poll: two guests', steps: pollSpecs(base, 'Is a hot dog a sandwich?', [{ label: 0, text: 'Yes, obviously, it is meat between bread.' }, { label: 1, text: 'No, absolutely not, it is its own thing.' }]).map((s, i) => video('poll', `poll guest ${i + 1}`, s, `poll-guest-${i + 1}.mp4`)) });

async function estimate(s: Step): Promise<number | null> {
  const r = await fetch(`${API}/api/v1/models/${s.slug}/estimate-cost`, { method: 'POST', headers, body: JSON.stringify(s.body) });
  if (!r.ok) return null;
  const j = await r.json() as { cost?: number | { amount_usd?: number } };
  const c = typeof j.cost === 'number' ? j.cost : j.cost?.amount_usd;
  return typeof c === 'number' ? c : null;
}

const prices = new Map<Step, number | null>();
console.log(RUN ? `REAL RUN, cap $${CAP.toFixed(2)}\n` : 'DRY RUN (prices only, nothing is generated)\n');
for (const g of groups) {
  for (const s of g.steps) { prices.set(s, await estimate(s)); }
  const total = g.steps.reduce((n, s) => n + (prices.get(s) ?? NaN), 0);
  console.log(`${g.title.padEnd(40)} ${g.steps.length} call(s)  ${Number.isFinite(total) ? '$' + total.toFixed(2) : 'price unavailable'}`);
  for (const s of g.steps) console.log(`   ${s.label.padEnd(24)} ${s.slug.padEnd(34)} ${prices.get(s) == null ? '?' : '$' + prices.get(s)!.toFixed(3)}`);
}
const everything = groups.reduce((n, g) => n + g.steps.reduce((m, s) => m + (prices.get(s) ?? NaN), 0), 0);
console.log(`\nTOTAL if everything runs: ${Number.isFinite(everything) ? '$' + everything.toFixed(2) : 'unknown'}`);
writeFileSync(join(outDir, 'plan.json'), JSON.stringify(groups.map(g => ({ kind: g.kind, steps: g.steps.map(s => ({ label: s.label, slug: s.slug, price: prices.get(s) ?? null, body: s.body })) })), null, 1));
if (!RUN) { console.log('\nDry run only. Add --run --cap <USD> to spend.'); process.exit(0); }
if (!(CAP > 0)) { console.error('--run needs --cap <USD>'); process.exit(2); }

async function submitAndWait(s: Step): Promise<{ url: string; requestId: string }> {
  const r = await fetch(`${API}/api/v1/${s.slug}`, { method: 'POST', headers, body: JSON.stringify(s.body) });
  const j = await r.json() as { request_id?: string };
  if (!r.ok || !j.request_id) throw new Error(`submit failed (${r.status}): ${JSON.stringify(j).slice(0, 200)}`);
  for (let i = 0; i < 200; i++) {
    await new Promise(res => setTimeout(res, s.slug === VIDEO ? 6000 : 3000));
    const p = await (await fetch(`${API}/api/v1/predictions/${j.request_id}/result`, { headers })).json();
    const st = normalizeStatus(p);
    if (st === 'completed') { const url = extractMediaUrl(p); if (!url) throw new Error('completed without an output URL'); return { url, requestId: j.request_id }; }
    if (st === 'failed' || st === 'cancelled') throw new Error(extractError(p) || `job ${st}`);
  }
  throw new Error('timed out');
}

let spent = 0;
const report: string[] = [];
for (const g of groups) {
  const cost = g.steps.reduce((n, s) => n + (prices.get(s) ?? NaN), 0);
  if (!Number.isFinite(cost)) { console.log(`SKIP ${g.title}: price unknown`); report.push(`${g.kind}: skipped (no price)`); continue; }
  if (spent + cost > CAP + 1e-9) { console.log(`SKIP ${g.title}: $${cost.toFixed(2)} would pass the cap ($${spent.toFixed(2)} spent of $${CAP.toFixed(2)})`); report.push(`${g.kind}: skipped (cap)`); continue; }
  console.log(`\nRUN ${g.title} ($${cost.toFixed(2)})`);
  for (const s of g.steps) {
    try {
      const { url, requestId } = await submitAndWait(s);
      spent += prices.get(s) ?? 0;
      const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
      writeFileSync(join(outDir, s.file), buf);
      console.log(`   done ${s.label} -> ${s.file} (${(buf.length / 1024).toFixed(0)} KB) request ${requestId}; spent so far $${spent.toFixed(2)}`);
      report.push(`${g.kind}/${s.label}: ok ${s.file}`);
    } catch (e) {
      // the call may or may not have been charged: count it as spent to stay safe
      spent += prices.get(s) ?? 0;
      console.log(`   FAILED ${s.label}: ${e instanceof Error ? e.message : e}; counted as spent ($${spent.toFixed(2)})`);
      report.push(`${g.kind}/${s.label}: FAILED ${e instanceof Error ? e.message : e}`);
      if (g.kind !== 'narrated') break;      // a failed video of a group stops that group; pictures of a narrated video each stand alone
    }
  }
}
console.log(`\nDONE. Estimated spend $${spent.toFixed(2)} (cap $${CAP.toFixed(2)}).\n${report.join('\n')}`);
writeFileSync(join(outDir, 'report.txt'), `Estimated spend $${spent.toFixed(2)}\n${report.join('\n')}\n`);
