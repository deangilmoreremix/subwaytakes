// Browser test of the opt-in feature counts: nothing is sent by default; after switching it on in Settings only the event name is sent (network stubbed).
// <mediaDir> holds img0.png.. and voice.wav. Saves <outDir>/analytics-project.json so it can be exported for real: node scripts/export-project.mjs <mediaDir> <outDir>/analytics-project.json out.mp4
// Run the dev server in the default mode. Usage: node scripts/analytics-e2e.mjs <video.mp4> <outDir> [baseUrl]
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
await ctx.addInitScript(() => { window.__notif = { asked: 0, shown: 0 }; window.Notification = Object.assign(function () { window.__notif.shown++; }, { permission: 'default', requestPermission: async () => { window.__notif.asked++; return 'granted'; } }); });
const page = await ctx.newPage();
page.on('pageerror', e => { if (!/MediaPlaybackError/.test(String(e))) console.log('[pageerror]', String(e).slice(0, 200)); });
page.on('dialog', d => { console.log('  CONFIRM:', d.message()); d.accept(); });
const proxy = []; const rpcs = []; let n = 0; let imgs = 0; const outputs = {};
await page.route('https://stub.media.test/**', r => {
  const f = new URL(r.request().url()).pathname.split('/').pop();
  let buf; try { buf = readFileSync(`${media}/${f}`); } catch { return r.fulfill({ status: 404, body: 'nope' }); }
  return r.fulfill({ status: 200, contentType: f.endsWith('.wav') ? 'audio/wav' : 'image/png', headers: { 'access-control-allow-origin': '*' }, body: buf });
});
await page.route(`${SB}/**`, async r => {
  const req = r.request(); const u = req.url(); const m = req.method();
  if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (u.includes('/rest/v1/rpc/usage_ping')) { rpcs.push({ body: JSON.parse(req.postData() || '{}'), profile: req.headers()['content-profile'] }); return json(r, true); }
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

const STORY = 'The train was late again. Maya checked her phone and sighed. Then a stranger offered her a seat, and the whole morning changed. It taught her to look up more often.';
const runNarrated = async () => {
  await page.goto(`${base}/create`);
  await page.getByRole('button', { name: 'Take', exact: true }).click();
  await page.getByTestId('narrated-toggle').click();
  await page.getByTestId('narrated-story').fill(STORY);
  await page.getByTestId('narrated-run').click();
  await page.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('subwaytakes.project.v1') || '{}').clips?.some(c => c.still); } catch { return false; } }, null, { timeout: 90000 });
  await page.waitForTimeout(800);
};
await runNarrated();
check('by default NOTHING is sent', rpcs.length === 0, JSON.stringify(rpcs));
await page.goto(`${base}/settings`);
await page.getByTestId('analytics-card').waitFor({ timeout: 20000 });
check('the Settings card says what is and is not sent', /never sends your prompts, text, files, muapi key or any ID/.test(await page.getByTestId('analytics-card').innerText()));
check('the switch starts off', !(await page.getByTestId('analytics-toggle').isChecked()));
await page.getByTestId('analytics-toggle').check();
await page.evaluate(() => localStorage.removeItem('subwaytakes.project.v1'));
await runNarrated();
check('after switching it on, one count is sent with ONLY the event name', rpcs.length === 1 && JSON.stringify(rpcs[0].body) === JSON.stringify({ p_event: 'narrated' }), JSON.stringify(rpcs));
check('the key never travels with it', !JSON.stringify(rpcs).includes(GOOD));
await page.goto(`${base}/settings`);
check('the switch is remembered', await page.getByTestId('analytics-toggle').isChecked());
await page.getByTestId('analytics-toggle').uncheck();
check('turning it off removes the setting', (await page.evaluate(() => localStorage.getItem('subwaytakes.analytics'))) === null);
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED (stubbed network)');
process.exit(failures ? 1 : 0);
