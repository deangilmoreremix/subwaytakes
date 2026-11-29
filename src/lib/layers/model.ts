/**
 * Layers: text, emoji stickers and pictures you place on top of the video and drag into position. Pure model and maths, shared by the editor and
 * the renderer. A layer is plain data on `project.style.layers`; the composition draws it with ordinary 2D CSS (absolute position in percent,
 * one translate, one rotate, one scale), which the web exporter supports. Everything that comes from a file is validated again here.
 */
export type LayerType = 'text' | 'sticker' | 'image';

export interface Layer {
  id: string;
  type: LayerType;
  /** centre of the layer, as a percent of the frame (0 to 100) */
  x: number;
  y: number;
  /** 0.3 to 4 */
  scale: number;
  /** degrees, -180 to 180 */
  rotate: number;
  /** text: the words (up to 80 characters); sticker: one emoji; image: unused */
  text?: string;
  /** text colour, #rrggbb */
  color?: string;
  /** image: a hosted https picture (PNG, JPEG or WebP) */
  src?: string;
}

export const MAX_LAYERS = 12;
export const MAX_TEXT = 80;
export const SCALE_RANGE = { min: 0.3, max: 4 } as const;
export const STICKERS = ['🔥', '😂', '💯', '👀', '❤️', '👍', '😮', '🎉', '⭐', '🚇'] as const;
export const COLORS = ['#ffffff', '#ffb000', '#ff4d4d', '#4dd2ff', '#7dff7d', '#000000'] as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const round = (v: number, p = 100) => Math.round(v * p) / p;
const HEX = /^#[0-9a-f]{6}$/i;
/** A hosted picture link: https, a real host, no user:password, no spaces, a sane length. Uses the URL parser so malformed links are refused, not just pattern-matched. */
export function isHostedHttpsUrl(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > 2000 || /\s/.test(v)) return false;
  try { const u = new URL(v); return u.protocol === 'https:' && u.hostname.length > 0 && !u.username && !u.password; } catch { return false; }
}
const EMOJI = /^(?:\p{Extended_Pictographic}(?:️|‍|\p{Emoji_Modifier})*){1,8}$/u;

/** Keep a layer inside the frame and inside its ranges. */
export function clampLayer(l: Layer): Layer {
  return { ...l, x: round(clamp(num(l.x, 50), 0, 100), 10), y: round(clamp(num(l.y, 50), 0, 100), 10), scale: round(clamp(num(l.scale, 1), SCALE_RANGE.min, SCALE_RANGE.max)), rotate: round(clamp(num(l.rotate, 0), -180, 180), 10) };
}

/** One layer from anything (a file, an old save): a valid layer or null. Text is trimmed and capped; a picture must be an https link. */
export function normalizeLayer(raw: unknown): Layer | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<Layer>;
  if (typeof r.id !== 'string' || !r.id || r.id.length > 60) return null;
  const base = { id: r.id, x: num(r.x, 50), y: num(r.y, 50), scale: num(r.scale, 1), rotate: num(r.rotate, 0) };
  if (r.type === 'text') {
    const text = typeof r.text === 'string' ? r.text.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) : '';
    if (!text) return null;
    return clampLayer({ ...base, type: 'text', text, color: typeof r.color === 'string' && HEX.test(r.color) ? r.color.toLowerCase() : '#ffffff' });
  }
  if (r.type === 'sticker') {
    if (typeof r.text !== 'string' || !EMOJI.test(r.text.trim())) return null;
    return clampLayer({ ...base, type: 'sticker', text: r.text.trim() });
  }
  if (r.type === 'image') {
    if (!isHostedHttpsUrl(r.src)) return null;
    return clampLayer({ ...base, type: 'image', src: r.src });
  }
  return null;
}

/** The whole list from anything: valid layers only, in order, capped. */
export function normalizeLayers(raw: unknown): Layer[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Layer[] = [];
  for (const item of raw) {
    const l = normalizeLayer(item);
    if (l && !seen.has(l.id)) { seen.add(l.id); out.push(l); }
    if (out.length >= MAX_LAYERS) break;
  }
  return out;
}

let counter = 0;
export const newLayerId = () => `layer_${Date.now().toString(36)}_${(counter++).toString(36)}`;

/** A new layer in the middle of the frame (a little lower for text so it sits where captions do not). */
export function makeLayer(type: LayerType, o: { text?: string; src?: string } = {}): Layer {
  const base = { id: newLayerId(), x: 50, y: type === 'text' ? 28 : 40, scale: type === 'sticker' ? 1.4 : 1, rotate: 0 };
  if (type === 'text') return clampLayer({ ...base, type, text: (o.text ?? 'Your text').slice(0, MAX_TEXT), color: '#ffffff' });
  if (type === 'sticker') return clampLayer({ ...base, type, text: o.text ?? STICKERS[0] });
  return clampLayer({ ...base, type, src: o.src });
}

/** Add a layer; refuses past the cap (returns the same list). */
export const addLayer = (ls: readonly Layer[], l: Layer): Layer[] => (ls.length >= MAX_LAYERS ? [...ls] : [...ls, l]);
export const removeLayer = (ls: readonly Layer[], id: string): Layer[] => ls.filter(l => l.id !== id);
export const updateLayer = (ls: readonly Layer[], id: string, patch: Partial<Omit<Layer, 'id' | 'type'>>): Layer[] => ls.map(l => (l.id === id ? clampLayer({ ...l, ...patch }) : l));

/** Where a pointer is, as a percent of the frame box (clamped to the frame). */
export function pointerToPercent(clientX: number, clientY: number, box: { left: number; top: number; width: number; height: number }): { x: number; y: number } {
  if (!(box.width > 0) || !(box.height > 0)) return { x: 50, y: 50 };
  return { x: round(clamp(((clientX - box.left) / box.width) * 100, 0, 100), 10), y: round(clamp(((clientY - box.top) / box.height) * 100, 0, 100), 10) };
}

/**
 * The CSS for one layer inside a frame of `frameWidth` pixels. Font size scales with the frame so a layer looks the same in the preview and in a
 * 1080-wide export. 2D only: position in percent, one translate, one rotate, one scale.
 */
export function layerCss(l: Layer, frameWidth: number): { box: Record<string, string | number>; fontSize: number } {
  const base = l.type === 'sticker' ? 0.12 : l.type === 'text' ? 0.06 : 0.3;     // fraction of the frame width at scale 1
  return {
    box: { position: 'absolute', left: `${l.x}%`, top: `${l.y}%`, transform: `translate(-50%, -50%) rotate(${l.rotate}deg) scale(${l.scale})`, transformOrigin: '50% 50%' },
    fontSize: Math.round(frameWidth * base),
  };
}
