// Browser test of screen recording with a FAKE shared screen (a canvas stream): record, stop, upload, the clip lands on the timeline (network stubbed).
// <mediaDir> holds img0.png.. and voice.wav. Saves <outDir>/screen-project.json so it can be exported for real: node scripts/export-project.mjs <mediaDir> <outDir>/screen-project.json out.mp4
// Run the dev server in the default mode. Usage: node scripts/screen-e2e.mjs <video.mp4> <outDir> [baseUrl]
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

const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 }, permissions: ['microphone'] });
await ctx.addInitScript(([s, k]) => { localStorage.setItem('sb-stub-auth-token', JSON.stringify(s)); localStorage.setItem('subwaytakes.muapi.key', k); }, [session, GOOD]);
await ctx.addInitScript(() => {
  navigator.mediaDevices.getDisplayMedia = async () => { const c = document.createElement('canvas'); c.width = 320; c.height = 180; const x = c.getContext('2d'); let i = 0; setInterval(() => { x.fillStyle = `hsl(${(i++ * 12) % 360},80%,50%)`; x.fillRect(0, 0, 320, 180); }, 50); return c.captureStream(30); };
});
const page = await ctx.newPage();
page.on('pageerror', e => { if (!/MediaPlaybackError/.test(String(e))) console.log('[pageerror]', String(e).slice(0, 200)); });
page.on('dialog', d => { console.log('  CONFIRM:', d.message()); d.accept(); });
const proxy = []; let n = 0; let imgs = 0; const outputs = {};
await page.route('https://stub.media.test/**', r => {
  const f = new URL(r.request().url()).pathname.split('/').pop();
  let buf; try { buf = readFileSync(`${media}/${f}`); } catch { return r.fulfill({ status: 404, body: 'nope' }); }
  return r.fulfill({ status: 200, contentType: f.endsWith('.wav') ? 'audio/wav' : 'image/png', headers: { 'access-control-allow-origin': '*' }, body: buf });
});
const stored = new Map(); const uploads = []; let failures500 = 1;   // the FIRST upload fails, to test the retry
await page.route(`${SB}/**`, async r => {
  const req = r.request(); const u = req.url(); const m = req.method();
  if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (u.includes('/storage/v1/object/subwaytakes-media/')) {
    if (failures500 > 0) { failures500--; return r.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ message: 'storage is down' }) }); }
    const body = req.postDataBuffer(); const k = decodeURIComponent(u.split('/object/subwaytakes-media/')[1].split('?')[0]);
    uploads.push({ path: k, bytes: body?.length ?? 0, ebml: !!body && body.includes(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) });
    return json(r, { Key: 'subwaytakes-media/x' });
  }
  if (u.includes('/storage/v1/object/public/subwaytakes-media/')) {
    const b = stored.get(decodeURIComponent(u.split('/public/subwaytakes-media/')[1]));
    return b ? r.fulfill({ status: 200, contentType: 'audio/wav', headers: { 'access-control-allow-origin': '*' }, body: b }) : r.fulfill({ status: 404 });
  }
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

await page.goto(`${base}/create`);
await page.getByRole('button', { name: 'Take', exact: true }).click();
await page.getByTestId('screen-box').waitFor({ timeout: 20000 });
check('the screen recorder is offered (this browser can do it)', await page.getByTestId('screen-start').isEnabled());
await page.getByTestId('screen-start').click();
await page.getByTestId('screen-stop').waitFor({ timeout: 10000 });
await page.waitForTimeout(3200);
check('while recording a running clock is shown', /^0:0[2-9]$/.test(await page.getByTestId('screen-clock').innerText()), await page.getByTestId('screen-clock').innerText());
await page.getByTestId('screen-stop').click();
await page.getByTestId('screen-retry').waitFor({ timeout: 15000 });
check('a failed upload keeps the recording and offers Retry upload and Discard', /kept/.test(await page.getByTestId('screen-error').innerText()) && await page.getByTestId('screen-discard').isVisible(), await page.getByTestId('screen-error').innerText());
check('nothing was added to the timeline yet', !(await page.evaluate(() => (localStorage.getItem('subwaytakes.project.v1') || '').includes('Screen recording'))));
await page.getByTestId('screen-retry').click();
await page.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('subwaytakes.project.v1') || '{}').clips?.some(c => c.label === 'Screen recording'); } catch { return false; } }, null, { timeout: 30000 });
await page.waitForTimeout(500);
const project = JSON.parse(await page.evaluate(() => localStorage.getItem('subwaytakes.project.v1')));
const clip = project.clips.find(c => c.label === 'Screen recording');
check('a webm was uploaded to the customer\'s own media folder', uploads.length === 1 && /^u-1\/.*screen\.webm$/.test(uploads[0].path) && uploads[0].bytes > 1000 && uploads[0].ebml, JSON.stringify(uploads));
check('the clip is on the video track, starting at 0, with sound on', clip.kind === 'video' && clip.start === 0 && clip.volume === 1 && /^https:\/\/.*subwaytakes-media\/u-1\//.test(clip.src), JSON.stringify(clip));
check('its length is the measured recording time (about 3 to 5 seconds)', clip.duration >= 80 && clip.duration <= 160, String(clip.duration));
await page.getByRole('button', { name: 'Take', exact: true }).click();
check('back on the Take tab the button is ready for another recording', await page.getByTestId('screen-start').isEnabled());
await page.screenshot({ path: `${out}/screen.png` });
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED (fake shared screen, stubbed network)');
process.exit(failures ? 1 : 0);
