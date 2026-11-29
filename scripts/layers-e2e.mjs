// Browser test of the layer editor: add text, a sticker and a picture, drag one in the preview, reload (network stubbed; a REAL png for the picture).
// <mediaDir> holds img0.png.. and voice.wav. Saves <outDir>/layers-project.json so it can be exported for real: node scripts/export-project.mjs <mediaDir> <outDir>/layers-project.json out.mp4
// Run the dev server in the default mode. Usage: node scripts/layers-e2e.mjs <video.mp4> <outDir> [baseUrl]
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
await ctx.addInitScript(() => { if (!localStorage.getItem('subwaytakes.project.v1')) localStorage.setItem('subwaytakes.project.v1', JSON.stringify({ fps: 30, tracks: [{ id: 'v1', kind: 'video', name: 'Video' }, { id: 'c1', kind: 'caption', name: 'Captions' }, { id: 'a1', kind: 'audio', name: 'Sound' }, { id: 'e1', kind: 'effect', name: 'Effects' }], clips: [{ id: 's1', trackId: 'v1', kind: 'video', label: 'base', start: 0, duration: 90, trimStart: 0, src: 'https://stub.media.test/img0.png', still: { motion: 'in' }, volume: 0 }] })); });
const page = await ctx.newPage();
page.on('pageerror', e => { if (!/MediaPlaybackError/.test(String(e))) console.log('[pageerror]', String(e).slice(0, 200)); });
page.on('dialog', d => { console.log('  CONFIRM:', d.message()); d.accept(); });
const uploads = []; const proxy = []; let n = 0; let imgs = 0; const outputs = {};
await page.route('https://stub.media.test/**', r => {
  const f = new URL(r.request().url()).pathname.split('/').pop();
  let buf; try { buf = readFileSync(`${media}/${f}`); } catch { return r.fulfill({ status: 404, body: 'nope' }); }
  return r.fulfill({ status: 200, contentType: f.endsWith('.wav') ? 'audio/wav' : 'image/png', headers: { 'access-control-allow-origin': '*' }, body: buf });
});
await page.route(`${SB}/**`, async r => {
  const req = r.request(); const u = req.url(); const m = req.method();
  if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (u.includes('/storage/v1/object/subwaytakes-media/')) { uploads.push(decodeURIComponent(u.split('/object/subwaytakes-media/')[1].split('?')[0])); return json(r, { Key: 'x' }); }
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

const readLayers = async () => JSON.parse(await page.evaluate(() => localStorage.getItem('subwaytakes.project.v1'))).style?.layers ?? [];
await page.goto(`${base}/create`);
await page.getByRole('button', { name: 'Take', exact: true }).click();
await page.getByTestId('layer-panel').waitFor({ timeout: 20000 });
// text
await page.getByTestId('layer-add-text').click();
await page.getByTestId('layer-text').fill('SO WHAT IS UR TAKE');
await page.getByTestId('layer-controls').waitFor();
await page.waitForTimeout(500);
let ls = await readLayers();
check('a text layer is added with the words typed', ls.length === 1 && ls[0].type === 'text' && ls[0].text === 'SO WHAT IS UR TAKE', JSON.stringify(ls));
// drag it to about 20% across and 70% down
const handle = page.getByTestId('layer-handle').first();
const frame = await page.getByTestId('layer-handles').boundingBox();
const hb = await handle.boundingBox();
await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
await page.mouse.down();
await page.mouse.move(frame.x + frame.width * 0.2, frame.y + frame.height * 0.7, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(500);
ls = await readLayers();
check('dragging in the preview moves the layer (about 20% across, 70% down)', Math.abs(ls[0].x - 20) <= 3 && Math.abs(ls[0].y - 70) <= 3, JSON.stringify([ls[0].x, ls[0].y]));
await page.screenshot({ path: `${out}/01-text.png` });
// a sticker
await page.getByTestId('layer-add-sticker').click();
await page.locator('[data-sticker="🔥"]').click();
await page.waitForTimeout(400);
ls = await readLayers();
check('a sticker is added', ls.length === 2 && ls[1].type === 'sticker' && ls[1].text === '🔥');
await page.getByTestId('layer-size').fill('2.5');
await page.waitForTimeout(400);
check('the size slider changes the selected layer only', (await readLayers())[1].scale === 2.5 && (await readLayers())[0].scale === 1);
// a picture (a real png)
await page.getByTestId('layer-file').setInputFiles(`${media}/img1.png`);
await page.waitForFunction(() => JSON.parse(localStorage.getItem('subwaytakes.project.v1')).style?.layers?.some(l => l.type === 'image'), null, { timeout: 15000 });
ls = await readLayers();
check('a picture is uploaded to the customer\'s own media folder and added', uploads.length === 1 && /^u-1\//.test(uploads[0]) && /^https:\/\/.*subwaytakes-media\/u-1\//.test(ls[2].src), JSON.stringify([uploads, ls[2]?.src]));
// a picture that is not allowed
await page.getByTestId('layer-file').setInputFiles({ name: 'x.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
check('an SVG is refused with a reason', /PNG, JPEG or WebP/.test(await page.getByTestId('layer-error').innerText()), await page.getByTestId('layer-error').innerText());
// survive a reload; remove one
await page.reload();
await page.getByRole('button', { name: 'Take', exact: true }).click();
await page.getByTestId('layer-panel').waitFor();
check('after a reload all three layers are still there', (await page.getByTestId('layer-row').count()) === 3);
await page.getByTestId('layer-row').nth(1).click();
await page.getByTestId('layer-remove').click();
await page.waitForTimeout(500);
check('removing one leaves the other two', (await readLayers()).length === 2);
writeFileSync(`${out}/layers-project.json`, JSON.stringify(JSON.parse(await page.evaluate(() => localStorage.getItem('subwaytakes.project.v1')))));
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED (stubbed network, real png)');
process.exit(failures ? 1 : 0);
