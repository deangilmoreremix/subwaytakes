// Browser test of a narrated video read in the customer's OWN voice (fake microphone): no paid voice call, the recording becomes the voice (network stubbed; REAL pictures).
// <mediaDir> holds img0.png.. and voice.wav. Saves <outDir>/narr-voice-project.json so it can be exported for real: node scripts/export-project.mjs <mediaDir> <outDir>/narr-voice-project.json out.mp4
// Run the dev server in the default mode. Usage: node scripts/narrated-voice-e2e.mjs <video.mp4> <outDir> [baseUrl]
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
const page = await ctx.newPage();
page.on('pageerror', e => { if (!/MediaPlaybackError/.test(String(e))) console.log('[pageerror]', String(e).slice(0, 200)); });
page.on('dialog', d => { console.log('  CONFIRM:', d.message()); d.accept(); });
const proxy = []; let n = 0; let imgs = 0; const outputs = {};
await page.route('https://stub.media.test/**', r => {
  const f = new URL(r.request().url()).pathname.split('/').pop();
  let buf; try { buf = readFileSync(`${media}/${f}`); } catch { return r.fulfill({ status: 404, body: 'nope' }); }
  return r.fulfill({ status: 200, contentType: f.endsWith('.wav') ? 'audio/wav' : 'image/png', headers: { 'access-control-allow-origin': '*' }, body: buf });
});
const stored = new Map();
await page.route(`${SB}/**`, async r => {
  const req = r.request(); const u = req.url(); const m = req.method();
  if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (u.includes('/storage/v1/object/subwaytakes-media/')) {
    const body = req.postDataBuffer(); const k = decodeURIComponent(u.split('/object/subwaytakes-media/')[1].split('?')[0]);
    if (body) { const a = body.indexOf('RIFF'), z = body.lastIndexOf('\r\n--'); stored.set(k, body.subarray(a, z > a ? z : body.length)); }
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
await page.getByTestId('narrated-toggle').click();
await page.getByTestId('narrated-box').waitFor();
const STORY = 'The train was late again. Maya checked her phone and sighed. Then a stranger offered her a seat, and the whole morning changed. It taught her to look up more often.';
await page.getByTestId('narrated-story').fill(STORY);
check('the box offers to read it yourself', /read it yourself/.test(await page.getByTestId('narrated-own-voice').innerText()));
await page.getByTestId('narrated-record').click();
await page.getByTestId('record-modal').waitFor();
check('the teleprompter shows the story', (await page.getByTestId('teleprompter').innerText()).includes('The train was late again'));
await page.getByTestId('record-start').click();
await page.getByTestId('record-stop').waitFor({ timeout: 10000 });
await page.waitForTimeout(2500);
await page.getByTestId('record-stop').click();
await page.getByTestId('record-review').waitFor({ timeout: 10000 });
await page.getByTestId('record-use').click();
await page.getByTestId('record-modal').waitFor({ state: 'detached', timeout: 15000 });
check('the box now says it uses the recording and the voice list is off', /Using your recording/.test(await page.getByTestId('narrated-own-voice').innerText()) && await page.getByTestId('narrated-voice').isDisabled());
await page.screenshot({ path: `${out}/01-own-voice.png` });
proxy.length = 0;
await page.getByTestId('narrated-run').click();
await page.waitForFunction(() => { try { const p = JSON.parse(localStorage.getItem('subwaytakes.project.v1') || '{}'); return p.clips?.some(c => c.still) && p.clips?.some(c => c.kind === 'audio' && c.label === 'Narration'); } catch { return false; } }, null, { timeout: 90000 });
const posts = proxy.filter(p => p.method === 'POST' && !p.path.endsWith('/estimate-cost'));
check('NO paid voice call was made', posts.every(p => !p.path.includes('tts')), posts.map(p => p.path).join(','));
check('one picture per scene was made', posts.filter(p => p.path.includes('image')).length >= 3);
check('no voice price was asked for', proxy.filter(p => p.path.endsWith('/estimate-cost')).every(p => !p.path.includes('tts')));
await page.waitForTimeout(800);
const project = JSON.parse(await page.evaluate(() => localStorage.getItem('subwaytakes.project.v1')));
const audio = project.clips.find(c => c.kind === 'audio' && c.label === 'Narration'); const stills = project.clips.filter(c => c.still);
check('the voice clip is the customer\'s own recording in their media folder', /^https:\/\/.*subwaytakes-media\/u-1\//.test(audio.src), audio.src);
check('the pictures cover the recording (a very short one is stretched to 1.5 s per picture)', stills.reduce((n, c) => n + c.duration, 0) === Math.max(audio.duration, 45 * stills.length) && audio.duration > 60, JSON.stringify([stills.map(c => c.duration), audio.duration]));
check('the key is sent in the header, never in a body', !JSON.stringify(proxy.map(p => p.body)).includes(GOOD));
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED (fake microphone, real pictures, stubbed network)');
process.exit(failures ? 1 : 0);
