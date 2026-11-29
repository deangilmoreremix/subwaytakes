/**
 * Offline-safe draft: the timeline is also mirrored to IndexedDB, so a full or blocked localStorage (private windows, quota) or a cleared key never
 * loses work. The newer copy wins on load. Pure decisions here; the browser store is a thin wrapper, feature-detected and wrapped in try/catch
 * everywhere: if IndexedDB is missing the app behaves exactly as before. The cloud save (project_save) is separate and is never overwritten from here.
 */
import { ensureTracks, type Project } from '../timeline/types';

export interface DraftRecord { savedAt: number; project: Project }

/** A stored value that is shaped like a project draft, or null. Never throws. */
export function readDraft(raw: unknown): DraftRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<DraftRecord>;
  const p = r.project as Partial<Project> | undefined;
  if (typeof r.savedAt !== 'number' || !Number.isFinite(r.savedAt) || !p || typeof p !== 'object' || !Array.isArray(p.clips) || !Array.isArray(p.tracks) || typeof p.fps !== 'number') return null;
  return { savedAt: r.savedAt, project: ensureTracks(p as Project) };
}

/** The newer of two drafts; a tie goes to the first (the one already on screen). */
export function pickNewer(a: DraftRecord | null, b: DraftRecord | null): DraftRecord | null {
  if (!a) return b;
  if (!b) return a;
  return b.savedAt > a.savedAt ? b : a;
}

/** Should the mirrored copy replace what is on screen? Only when it is strictly newer and the person has not changed anything yet. */
export function shouldRestore(onScreen: DraftRecord | null, mirrored: DraftRecord | null, untouched: boolean): boolean {
  return !!mirrored && untouched && (!onScreen || mirrored.savedAt > onScreen.savedAt);
}

export interface DraftStore { get(): Promise<unknown>; put(value: DraftRecord): Promise<void> }

const DB = 'subwaytakes';
const STORE = 'draft';
const ID = 'project';

/** IndexedDB-backed store, or null where IndexedDB does not exist. */
export function indexedDbStore(): DraftStore | null {
  if (typeof indexedDB === 'undefined') return null;
  const open = (): Promise<IDBDatabase> => new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const run = async <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
  };
  return { get: () => run('readonly', s => s.get(ID)), put: v => run('readwrite', s => s.put(v, ID)).then(() => undefined) };
}

/** Save a draft; resolves false (never throws) when the store is missing or refuses. */
export async function saveDraft(store: DraftStore | null, project: Project, now = Date.now()): Promise<boolean> {
  if (!store) return false;
  try { await store.put({ savedAt: now, project }); return true; } catch { return false; }
}

/** Load the mirrored draft, or null. */
export async function loadDraft(store: DraftStore | null): Promise<DraftRecord | null> {
  if (!store) return null;
  try { return readDraft(await store.get()); } catch { return null; }
}
