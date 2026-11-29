// Browser test of the offline-safe draft: the timeline is mirrored to IndexedDB, and a newer mirrored draft comes back when localStorage lost it (network stubbed).
// <mediaDir> holds img0.png.. and voice.wav. Saves <outDir>/draft-project.json so it can be exported for real: node scripts/export-project.mjs <mediaDir> <outDir>/draft-project.json out.mp4
// Run the dev server in the default mode. Usage: node scripts/draft-e2e.mjs <video.mp4> <outDir> [baseUrl]
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const [media, out, base = 'http://localhost:5173'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const SB = 'https://stub.supabase.test';
const GOOD = 'mk_live_NARRTESTKEY0123456789abcdef';
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = `${b64({ alg: 'HS256' })}.${b64({ sub: 'u-1', role: 'authenticated', aud: 'authenticated', exp })}.sig`;
const json = (r, b, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
let failures = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) failures++; };
const user = { id: 'u-1', aud: 'authenticated', role: 'authenticated', email: 'd@example.com', is_anonymous: false, app_metadata: {}, user_metadata: {}, email_confirmed_at: new Date().toISOString(), created_at: new Date().toISOString() };
const session = { access_token: jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: exp, user };

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
await ctx.addInitScript(([s, k]) => { localStorage.setItem('sb-stub-auth-token', JSON.stringify(s)); localStorage.setItem('subwaytakes.muapi.key', k); }, [session, GOOD]);
const page = await ctx.newPage();
page.on('pageerror', e => { if (!/MediaPlaybackError/.test(String(e))) console.log('[pageerror]', String(e).slice(0, 200)); });
page.on('dialog', d => { console.log('  CONFIRM:', d.message()); d.accept(); });
const proxy = []; let n = 0; let imgs = 0; const outputs = {};
await page.route('https://stub.media.test/**', r => {
  const f = new URL(r.request().url()).pathname.split('/').pop();
  let buf; try { buf = readFileSync(`${media}/${f}`); } catch { return r.fulfill({ status: 404, body: 'nope' }); }
  return r.fulfill({ status: 200, contentType: f.endsWith('.wav') ? 'audio/wav' : 'image/png', headers: { 'access-control-allow-origin': '*' }, body: buf });
});
await page.route(`${SB}/**`, async r => {
  const req = r.request(); const u = req.url(); const m = req.method();
  if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (u.includes('/auth/v1/user')) return json(r, user);
  if (u.includes('/auth/v1/')) return json(r, { ...session, user });
  if (u.includes('/functions/v1/subwaytakes-byok')) {
    const { method, path, body } = JSON.parse(req.postData() || '{}'); proxy.push({ method, path, body });
    if (path === '/api/v1/account/balance') return json(r, { balance: 20 });
    if (path.endsWith('/estimate-cost')) return json(r, { cost: 60, unit: 'cents' });
    if (method === 'POST' && /^\/api\/v1\/[\w.\-]+$/.test(path)) { const id = 'req-' + (++n); outputs[id] = path.includes('tts') ? 'https://stub.media.test/voice.wav' : `https://stub.media.test/img${imgs++ % 6}.png`; return json(r, { request_id: id, status: 'processing' }); }
    { const m = /predictions\/(req-\d+)\/result/.exec(path); if (m) return json(r, { status: 'completed', outputs: [outputs[m[1]]] }); }
    return json(r, {});
  }
  if (u.includes('/rest/v1/clip_jobs')) return m === 'GET' ? json(r, []) : json(r, { id: 'j' + Date.now(), created_at: new Date().toISOString(), error: null, output_url: null, request_id: null }, 201);
  if (u.includes('user_profiles')) return json(r, { id: 'u-1', credits_balance: 0, subscription_tier: 'free' });
  return json(r, []);
});

const MARK = 'RESTORED-FROM-INDEXEDDB';
const idbRead = () => page.evaluate(() => new Promise((res) => { const r = indexedDB.open('subwaytakes', 1); r.onerror = () => res(null); r.onupgradeneeded = () => { r.result.createObjectStore('draft'); }; r.onsuccess = () => { const g = r.result.transaction('draft').objectStore('draft').get('project'); g.onsuccess = () => { r.result.close(); res(g.result ?? null); }; g.onerror = () => res(null); }; }));
await page.goto(`${base}/create`);
await page.getByRole('button', { name: 'Take', exact: true }).click();
// 1. normal use writes the mirror: add a narrated video (stubbed) and look inside IndexedDB
await page.getByTestId('narrated-toggle').click();
await page.getByTestId('narrated-run').click();
await page.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('subwaytakes.project.v1') || '{}').clips?.some(c => c.still); } catch { return false; } }, null, { timeout: 90000 });
await page.waitForTimeout(1200);
const mirrored = await idbRead();
check('the project is mirrored to IndexedDB with a write time', !!mirrored && typeof mirrored.savedAt === 'number' && mirrored.project.clips.some(c => c.still), mirrored ? String(mirrored.project.clips.length) : 'null');
const local = JSON.parse(await page.evaluate(() => localStorage.getItem('subwaytakes.project.v1')));
check('both copies hold the same clips', mirrored && mirrored.project.clips.length === local.clips.length);
// 2. a NEWER mirrored draft wins when localStorage lost its copy (cleared / private window / quota)
await page.evaluate(([mark]) => new Promise((res) => { const r = indexedDB.open('subwaytakes', 1); r.onsuccess = () => { const tx = r.result.transaction('draft', 'readwrite'); const st = tx.objectStore('draft'); const g = st.get('project'); g.onsuccess = () => { const rec = g.result; rec.savedAt = Date.now() + 60000; rec.project.clips = [{ id: 'm1', trackId: 'v1', kind: 'video', label: mark, start: 0, duration: 90, trimStart: 0, src: 'https://stub.media.test/img0.png', still: { motion: 'in' }, volume: 0 }]; st.put(rec, 'project'); tx.oncomplete = () => { r.result.close(); res(true); }; }; }; }), [MARK]);
await page.evaluate(() => { localStorage.removeItem('subwaytakes.project.v1'); localStorage.removeItem('subwaytakes.project.v1.at'); });
await page.reload();
await page.waitForFunction(m => { try { return JSON.parse(localStorage.getItem('subwaytakes.project.v1') || '{}').clips?.some(c => c.label === m); } catch { return false; } }, MARK, { timeout: 20000 });
check('after a reload with no localStorage copy, the mirrored draft is back on the timeline', true);
// 3. an OLDER mirror never overwrites a newer local copy
await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('subwaytakes', 1); r.onsuccess = () => { const tx = r.result.transaction('draft', 'readwrite'); const st = tx.objectStore('draft'); const g = st.get('project'); g.onsuccess = () => { const rec = g.result; rec.savedAt = 1; rec.project.clips = []; st.put(rec, 'project'); tx.oncomplete = () => { r.result.close(); res(true); }; }; }; }));
await page.evaluate(() => localStorage.setItem('subwaytakes.project.v1.at', String(Date.now() + 120000)));
await page.reload(); await page.waitForTimeout(2500);
const after = JSON.parse(await page.evaluate(() => localStorage.getItem('subwaytakes.project.v1')));
check('an older mirror does not overwrite newer local work', after.clips.some(c => c.label === MARK), JSON.stringify(after.clips.map(c => c.label)));
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED (real IndexedDB, stubbed network)');
process.exit(failures ? 1 : 0);
