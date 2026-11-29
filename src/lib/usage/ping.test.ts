import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
const rpc = vi.fn(async () => ({ error: null }));
vi.mock('../supabase', () => ({ supabase: { rpc: (...a: unknown[]) => (rpc as (...x: unknown[]) => unknown)(...a) } }));
import { USAGE_EVENTS, isUsageEvent, ping, pingEnabled, resetPing, setPingEnabled, shouldPing } from './ping';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear(); rpc.mockClear(); resetPing();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } });
});

describe('usage counts', () => {
  it('are OFF by default and send nothing', () => {
    expect(pingEnabled()).toBe(false);
    ping('poll'); expect(rpc).not.toHaveBeenCalled();
  });
  it('send only the event name once switched on, and at most once a minute per event', () => {
    setPingEnabled(true); expect(pingEnabled()).toBe(true);
    ping('poll', 1000); ping('poll', 2000); ping('tour', 2000);
    expect(rpc.mock.calls).toEqual([['usage_ping', { p_event: 'poll' }], ['usage_ping', { p_event: 'tour' }]]);
    ping('poll', 1000 + 60_000); expect(rpc).toHaveBeenCalledTimes(3);
    setPingEnabled(false); ping('narrated', 999_999); expect(rpc).toHaveBeenCalledTimes(3);
  });
  it('refuse unknown event names and never throw', () => {
    expect(shouldPing({ enabled: true, event: 'my prompt', lastAt: undefined, now: 1 })).toBe(false);
    expect(shouldPing({ enabled: true, event: 'poll', lastAt: undefined, now: 1 })).toBe(true);
    expect(shouldPing({ enabled: false, event: 'poll', lastAt: undefined, now: 1 })).toBe(false);
    expect(isUsageEvent('poll')).toBe(true); expect(isUsageEvent(5)).toBe(false);
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } });
    expect(pingEnabled()).toBe(false); expect(() => setPingEnabled(true)).not.toThrow(); expect(() => ping('poll')).not.toThrow();
  });
  it('matches the allow list in the migration exactly', () => {
    const sql = readFileSync('supabase/migrations/20261127000000_subwaytakes_usage_ping.sql', 'utf8');
    const list = /p_event NOT IN \(([^)]*)\)/.exec(sql)![1].split(',').map(s => s.trim().replace(/'/g, ''));
    expect(list.sort()).toEqual([...USAGE_EVENTS].sort());
  });
});
