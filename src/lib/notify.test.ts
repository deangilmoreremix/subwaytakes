import { afterEach, describe, expect, it, vi } from 'vitest';
import { MIN_SECONDS, askPermission, notifyDone, shouldNotify } from './notify';

afterEach(() => { vi.unstubAllGlobals(); });
const base = { supported: true, permission: 'granted' as const, hidden: true, seconds: 60 };

describe('shouldNotify', () => {
  it('only for a long run, in a background tab, with permission', () => {
    expect(shouldNotify(base)).toBe(true);
    expect(shouldNotify({ ...base, supported: false })).toBe(false);
    expect(shouldNotify({ ...base, permission: 'denied' })).toBe(false);
    expect(shouldNotify({ ...base, permission: 'default' })).toBe(false);
    expect(shouldNotify({ ...base, hidden: false })).toBe(false);
    expect(shouldNotify({ ...base, seconds: MIN_SECONDS - 1 })).toBe(false);
    expect(shouldNotify({ ...base, seconds: MIN_SECONDS })).toBe(true);
  });
});

describe('with a stubbed Notification', () => {
  it('asks permission only when it is still undecided, and never throws', async () => {
    const ask = vi.fn(async () => 'granted');
    vi.stubGlobal('Notification', Object.assign(function () { /* ctor */ }, { permission: 'default', requestPermission: ask }));
    expect(await askPermission()).toBe('granted'); expect(ask).toHaveBeenCalledTimes(1);
    vi.stubGlobal('Notification', Object.assign(function () { /* ctor */ }, { permission: 'denied', requestPermission: ask }));
    expect(await askPermission()).toBe('denied'); expect(ask).toHaveBeenCalledTimes(1);   // not asked again
    vi.stubGlobal('Notification', Object.assign(function () { /* ctor */ }, { permission: 'default', requestPermission: async () => { throw new Error('blocked'); } }));
    expect(await askPermission()).toBe('denied');
  });
  it('shows one only for a long run in a hidden tab', () => {
    const made: Array<[string, unknown]> = [];
    class N { static permission = 'granted'; onclick: (() => void) | null = null; constructor(t: string, o: unknown) { made.push([t, o]); } close() { /* ignore */ } }
    vi.stubGlobal('Notification', N);
    vi.stubGlobal('document', { visibilityState: 'hidden' });
    expect(notifyDone('Ready', 'Your tour', 0, 5_000)).toBe(false);            // 5 s: you were probably watching
    expect(notifyDone('Ready', 'Your tour', 0, 90_000)).toBe(true);
    vi.stubGlobal('document', { visibilityState: 'visible' });
    expect(notifyDone('Ready', 'Your tour', 0, 90_000)).toBe(false);           // the tab is in front
    expect(made).toHaveLength(1); expect(made[0][0]).toBe('Ready');
  });
  it('is a no-op where Notification does not exist', async () => {
    vi.stubGlobal('Notification', undefined);
    expect(await askPermission()).toBe('denied'); expect(notifyDone('x', 'y', 0, 99_000)).toBe(false);
  });
});
