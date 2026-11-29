import { describe, expect, it } from 'vitest';
import { isHostedHttpsUrl, MAX_LAYERS, MAX_TEXT, STICKERS, addLayer, clampLayer, layerCss, makeLayer, normalizeLayer, normalizeLayers, pointerToPercent, removeLayer, updateLayer } from './model';

describe('layers', () => {
  it('keeps a valid text layer, trims it, caps it and defaults the colour', () => {
    const l = normalizeLayer({ id: 'a', type: 'text', text: '  Hello   world  ', x: 30, y: 20, scale: 1, rotate: 0 });
    expect(l).toMatchObject({ type: 'text', text: 'Hello world', color: '#ffffff', x: 30, y: 20 });
    expect(normalizeLayer({ id: 'a', type: 'text', text: 'x'.repeat(500) })!.text).toHaveLength(MAX_TEXT);
    expect(normalizeLayer({ id: 'a', type: 'text', text: 'hi', color: 'red' })!.color).toBe('#ffffff');
    expect(normalizeLayer({ id: 'a', type: 'text', text: 'hi', color: '#FFB000' })!.color).toBe('#ffb000');
  });
  it('drops junk: empty text, missing id, wrong type, non-emoji stickers, non-https pictures', () => {
    for (const bad of [null, 5, 'x', {}, { id: 'a', type: 'text', text: '   ' }, { type: 'text', text: 'hi' }, { id: '', type: 'text', text: 'hi' }, { id: 'a', type: 'banana', text: 'hi' },
      { id: 'a', type: 'sticker', text: 'hello' }, { id: 'a', type: 'sticker', text: '<script>' }, { id: 'a', type: 'sticker' },
      { id: 'a', type: 'image', src: 'http://x/a.png' }, { id: 'a', type: 'image', src: 'javascript:alert(1)' }, { id: 'a', type: 'image', src: 'data:image/png;base64,AAAA' }, { id: 'a', type: 'image' }]) {
      expect(normalizeLayer(bad), JSON.stringify(bad)).toBeNull();
    }
  });
  it('accepts every built-in sticker and a hosted https picture', () => {
    for (const s of STICKERS) expect(normalizeLayer({ id: 'a', type: 'sticker', text: s }), s).not.toBeNull();
    expect(normalizeLayer({ id: 'a', type: 'image', src: 'https://cdn.example/a.png' })).toMatchObject({ type: 'image', src: 'https://cdn.example/a.png' });
  });
  it('clamps position, scale and rotation into range, and survives non-numbers', () => {
    expect(clampLayer({ id: 'a', type: 'sticker', text: '🔥', x: -50, y: 900, scale: 99, rotate: 500 })).toMatchObject({ x: 0, y: 100, scale: 4, rotate: 180 });
    expect(clampLayer({ id: 'a', type: 'sticker', text: '🔥', x: 50, y: 50, scale: 0, rotate: -500 })).toMatchObject({ scale: 0.3, rotate: -180 });
    expect(normalizeLayer({ id: 'a', type: 'sticker', text: '🔥', x: 'left', y: NaN, scale: null })).toMatchObject({ x: 50, y: 50, scale: 1, rotate: 0 });
  });
  it('a list keeps valid layers in order, drops duplicates and junk, and is capped', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ id: `l${i}`, type: 'sticker', text: '🔥' }));
    expect(normalizeLayers(many)).toHaveLength(MAX_LAYERS);
    expect(normalizeLayers([{ id: 'a', type: 'sticker', text: '🔥' }, { id: 'a', type: 'sticker', text: '😂' }, 5, { id: 'b', type: 'text', text: 'hi' }]).map(l => l.id)).toEqual(['a', 'b']);
    expect(normalizeLayers('nope')).toEqual([]); expect(normalizeLayers(undefined)).toEqual([]);
  });
  it('adds, updates and removes without touching the others, and refuses past the cap', () => {
    let ls = addLayer([], makeLayer('text', { text: 'Hi' }));
    ls = addLayer(ls, makeLayer('sticker'));
    expect(ls).toHaveLength(2);
    const id = ls[0].id;
    expect(updateLayer(ls, id, { x: 999, scale: 2 })[0]).toMatchObject({ x: 100, scale: 2 });
    expect(updateLayer(ls, id, { x: 10 })[1]).toEqual(ls[1]);
    expect(removeLayer(ls, id)).toHaveLength(1);
    let full: ReturnType<typeof addLayer> = [];
    for (let i = 0; i < MAX_LAYERS + 3; i++) full = addLayer(full, makeLayer('sticker'));
    expect(full).toHaveLength(MAX_LAYERS);
  });
  it('turns a pointer position into a percent of the frame, clamped, and tolerates an empty box', () => {
    const box = { left: 100, top: 50, width: 200, height: 400 };
    expect(pointerToPercent(200, 250, box)).toEqual({ x: 50, y: 50 });
    expect(pointerToPercent(0, 0, box)).toEqual({ x: 0, y: 0 });
    expect(pointerToPercent(9999, 9999, box)).toEqual({ x: 100, y: 100 });
    expect(pointerToPercent(5, 5, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ x: 50, y: 50 });
  });
  it('draws with plain 2D CSS only, and sizes text with the frame', () => {
    const l = makeLayer('text', { text: 'Hi' });
    const css = layerCss({ ...l, x: 25, y: 75, scale: 2, rotate: -10 }, 1080);
    expect(css.box.left).toBe('25%'); expect(css.box.top).toBe('75%');
    expect(String(css.box.transform)).toBe('translate(-50%, -50%) rotate(-10deg) scale(2)');
    expect(JSON.stringify(css)).not.toMatch(/3d|perspective|backdrop|inset/i);
    expect(layerCss(l, 1080).fontSize).toBe(65); expect(layerCss(l, 540).fontSize).toBe(32);
  });
  it('a picture link must be a real https URL: no empty host, spaces, user:password, other schemes or huge links', () => {
    for (const bad of ['https://', 'https:// ', 'https://not a valid url', 'https://u:p@host.example/a.png', 'http://x.example/a.png', 'javascript:alert(1)', 'data:image/png;base64,AAAA', 'ftp://x.example/a.png', '', 'https://x.example/' + 'a'.repeat(2100), 5, null]) expect(isHostedHttpsUrl(bad), String(bad)).toBe(false);
    for (const ok of ['https://cdn.example/a.png', 'https://x.supabase.co/storage/v1/object/public/subwaytakes-media/u/a.png?x=1']) expect(isHostedHttpsUrl(ok), ok).toBe(true);
    expect(normalizeLayer({ id: 'a', type: 'image', src: 'https://' })).toBeNull();
    expect(normalizeLayer({ id: 'a', type: 'image', src: 'https://u:p@host.example/a.png' })).toBeNull();
  });
});
