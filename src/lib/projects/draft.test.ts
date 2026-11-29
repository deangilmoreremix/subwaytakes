import { describe, expect, it } from 'vitest';
import { loadDraft, pickNewer, readDraft, saveDraft, shouldRestore, type DraftRecord, type DraftStore } from './draft';
import { DEFAULT_PROJECT } from '../timeline/types';

const rec = (savedAt: number, label = 'a'): DraftRecord => ({ savedAt, project: { ...DEFAULT_PROJECT, clips: [{ id: label, trackId: 'v1', kind: 'video', label, start: 0, duration: 30, trimStart: 0, src: 'https://cdn.example/a.mp4' } as never] } });
const memory = (initial?: unknown): DraftStore & { value: unknown } => { const s = { value: initial, get: async () => s.value, put: async (v: DraftRecord) => { s.value = v; } }; return s; };

describe('draft mirror', () => {
  it('reads only well-formed drafts and fills in missing tracks', () => {
    for (const bad of [null, undefined, 5, 'x', {}, { savedAt: 'now', project: DEFAULT_PROJECT }, { savedAt: 1, project: { clips: 'x', tracks: [], fps: 30 } }, { savedAt: NaN, project: DEFAULT_PROJECT }, { savedAt: 1, project: { clips: [], tracks: [], fps: 'x' } }]) expect(readDraft(bad), JSON.stringify(bad)).toBeNull();
    const ok = readDraft({ savedAt: 5, project: { fps: 30, clips: [], tracks: [] } });
    expect(ok?.savedAt).toBe(5); expect(ok?.project.tracks.length).toBeGreaterThan(0);
  });
  it('picks the newer copy and keeps the first on a tie', () => {
    expect(pickNewer(rec(1), rec(2))?.savedAt).toBe(2);
    expect(pickNewer(rec(3, 'x'), rec(3, 'y'))?.project.clips[0].id).toBe('x');
    expect(pickNewer(null, rec(2))?.savedAt).toBe(2); expect(pickNewer(rec(2), null)?.savedAt).toBe(2); expect(pickNewer(null, null)).toBeNull();
  });
  it('restores only a strictly newer copy and only before the person has edited anything', () => {
    expect(shouldRestore(rec(1), rec(2), true)).toBe(true);
    expect(shouldRestore(rec(2), rec(2), true)).toBe(false);
    expect(shouldRestore(rec(3), rec(2), true)).toBe(false);
    expect(shouldRestore(rec(1), rec(2), false)).toBe(false);     // never overwrite work in progress
    expect(shouldRestore(null, rec(2), true)).toBe(true);        // localStorage lost it
    expect(shouldRestore(rec(1), null, true)).toBe(false);
  });
  it('round trips through a store and survives a missing or failing store', async () => {
    const s = memory();
    expect(await saveDraft(s, rec(0).project, 42)).toBe(true);
    expect((await loadDraft(s))?.savedAt).toBe(42);
    expect(await saveDraft(null, rec(0).project)).toBe(false); expect(await loadDraft(null)).toBeNull();
    const broken: DraftStore = { get: async () => { throw new Error('blocked'); }, put: async () => { throw new Error('quota'); } };
    expect(await saveDraft(broken, rec(0).project)).toBe(false); expect(await loadDraft(broken)).toBeNull();
    expect(await loadDraft(memory({ junk: true }))).toBeNull();
  });
});
