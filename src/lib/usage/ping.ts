/**
 * Opt-in feature counts. OFF unless the person switches it on in Settings. When on, the app tells the server WHICH feature was used (for
 * example "poll") and nothing else: no prompt, text, file, key or id is ever sent. Signed-in users only (the server enforces it too), from a
 * fixed list of event names that must match the allow list in migration 20261127000000_subwaytakes_usage_ping.sql (a test checks).
 * Fire and forget: a failure is ignored, it must never get in the way of the app.
 */
import { supabase } from '../supabase';

export const USAGE_EVENTS = ['two_shot', 'cuts', 'solo', 'poll', 'tour', 'narrated', 'recast', 'dub', 'batch', 'export', 'captions', 'screen_record', 'own_voice'] as const;
export type UsageEvent = (typeof USAGE_EVENTS)[number];

const FLAG = 'subwaytakes.analytics';
/** At most one count per event per minute from this browser. */
const GAP_MS = 60_000;
const lastSent = new Map<string, number>();

export function pingEnabled(): boolean {
  try { return localStorage.getItem(FLAG) === 'on'; } catch { return false; }
}
export function setPingEnabled(on: boolean): void {
  try { if (on) localStorage.setItem(FLAG, 'on'); else localStorage.removeItem(FLAG); } catch { /* storage blocked: stays off */ }
}
export const isUsageEvent = (v: unknown): v is UsageEvent => typeof v === 'string' && (USAGE_EVENTS as readonly string[]).includes(v);

/** Pure: should this count be sent now? */
export function shouldPing(o: { enabled: boolean; event: unknown; lastAt: number | undefined; now: number }): boolean {
  return o.enabled && isUsageEvent(o.event) && (o.lastAt === undefined || o.now - o.lastAt >= GAP_MS);
}

export function ping(event: UsageEvent, now = Date.now()): void {
  try {
    if (!shouldPing({ enabled: pingEnabled(), event, lastAt: lastSent.get(event), now })) return;
    lastSent.set(event, now);
    void Promise.resolve(supabase.rpc('usage_ping', { p_event: event })).then(() => undefined, () => undefined);
  } catch { /* counting must never throw */ }
}
export function resetPing(): void { lastSent.clear(); }
