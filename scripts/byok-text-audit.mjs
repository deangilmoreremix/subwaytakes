// Audit: in the default (BYOK) mode no page may show credits, billing, Stripe, referral, unlock or upgrade wording (network stubbed). Prints every hit.
// Run the dev server in the default mode. Usage: node scripts/byok-text-audit.mjs <portrait.png> <outDir> [baseUrl]
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const [img, out, base = 'http://localhost:5173'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const SB = 'https://stub.supabase.test';
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = `${b64({ alg: 'HS256' })}.${b64({ sub: 'u-1', role: 'authenticated', aud: 'authenticated', exp })}.sig`;
const json = (r, b, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
let failures = 0;
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) failures++; };
const user = { id: 'u-1', aud: 'authenticated', role: 'authenticated', email: 'd@example.com', is_anonymous: false, app_metadata: {}, user_metadata: {}, email_confirmed_at: new Date().toISOString(), created_at: new Date().toISOString() };
const session = { access_token: jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: exp, user };
const PORTRAIT = readFileSync(img);
const CHAR = { id: 'c1', user_id: 'u-1', name: 'Dee', role: 'guest', age_range: '', gender: '', ethnicity: '', clothing_style: '', hair_description: '', distinguishing_features: null, energy_persona: '', voice_style: '', is_default: false, created_at: new Date().toISOString(), portrait_url: 'https://stub.media.test/portrait.png', voice_provider: 'elevenlabs', voice_id: 'UgBBYS2sOqTuMpoF3BR0', voice_speed: 1 };

const browser = await chromium.launch({ args: ['--disable-dev-shm-usage'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 1 });
await ctx.addInitScript(([s]) => { localStorage.setItem('sb-stub-auth-token', JSON.stringify(s)); localStorage.setItem('subwaytakes.muapi.key', 'mk_live_CASTPRICEKEY0123456789abcdef'); }, [session]);
const page = await ctx.newPage();
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 200)));
const uploads = []; const patches = []; const calls = [];
const pngSize = b => { const i = b ? b.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47])) : -1; return i < 0 ? null : { w: b.readUInt32BE(i + 16), h: b.readUInt32BE(i + 20) }; };
await page.route('https://stub.media.test/**', r => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PORTRAIT }));
await page.route(`${SB}/**`, async r => {
  const req = r.request(); const u = req.url(); const m = req.method();
  if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (u.includes('/auth/v1/user')) return json(r, user);
  if (u.includes('/auth/v1/')) return json(r, { ...session, user });
  if (u.includes('/storage/v1/object/subwaytakes-media/')) { const b = req.postDataBuffer(); uploads.push({ path: decodeURIComponent(u.split('/object/subwaytakes-media/')[1].split('?')[0]), size: pngSize(b) }); return json(r, { Key: 'x' }); }
  if (u.includes('/functions/v1/subwaytakes-byok')) {
    const { method, path } = JSON.parse(req.postData() || '{}'); calls.push({ method, path });
    if (path === '/api/v1/account/balance') return json(r, { balance: 20 });
    if (path.endsWith('/estimate-cost')) return json(r, { cost: path.includes('image') ? 7 : 2, unit: 'cents' });
    return json(r, {});
  }
  if (u.includes('/rest/v1/consents')) return json(r, { version: '1' });
  if (u.includes('/rest/v1/character_bibles')) { if (m === 'PATCH') { patches.push(JSON.parse(req.postData() || '{}')); return json(r, { ...CHAR, ...patches[patches.length - 1] }); } return json(r, m === 'GET' ? [CHAR] : CHAR); }
  if (u.includes('user_profiles')) return json(r, { id: 'u-1', credits_balance: 0, subscription_tier: 'free' });
  return json(r, []);
});

const WORDS = /\bcredits?\b|billing|stripe|referral|invite a friend|buy |unlock|upgrade|subscription|checkout|pack\b|admin/i;
const routes = ['/create', '/cast', '/recast', '/library', '/settings'];
for (const route of routes) {
  await page.goto(`${base}${route}`); await page.waitForTimeout(2500);
  const tabs = route === '/create' ? ['Take', 'Model', 'Output'] : [null];
  for (const tab of tabs) {
    if (tab) { const b = page.getByRole('button', { name: tab, exact: true }); if (await b.count()) { await b.first().click(); await page.waitForTimeout(500); } }
    // open every closed <details> and the collapsible boxes so their text counts too
    await page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
    // the app's own prompt preview is content, and "muapi credits" is muapi's own wallet unit (the key card shows it): neither is this app's billing
    const text = (await page.locator('body').innerText()).replace(/\bmuapi credits\b/gi, 'muapi wallet').split('\n').filter(l => !/^Handheld vertical|^Final prompt/.test(l)).join('\n');
    const hits = [...new Set((text.match(new RegExp(WORDS.source, 'gi')) ?? []).map(x => x.toLowerCase()))];
    const lines = text.split('\n').filter(l => WORDS.test(l)).map(l => l.slice(0, 160)).slice(0, 6);
    check(`${route}${tab ? ' / ' + tab : ''} has no credits or billing wording`, hits.length === 0, hits.length ? JSON.stringify({ hits, lines }) : '');
  }
}
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED (stubbed network)');
process.exit(failures ? 1 : 0);
