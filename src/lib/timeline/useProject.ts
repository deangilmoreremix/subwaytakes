import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_PROJECT, ensureTracks, type Project } from './types';
import { indexedDbStore, loadDraft, readDraft, saveDraft, shouldRestore, type DraftRecord } from '../projects/draft';

const KEY = 'subwaytakes.project.v1';
const AT_KEY = 'subwaytakes.project.v1.at';   // when the localStorage copy was written, so it can be compared with the IndexedDB mirror
const mirror = indexedDbStore();

/** Write the draft to localStorage AND the IndexedDB mirror (either may be unavailable; neither failure is fatal). */
function persist(p: Project): void {
  const now = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(p)); localStorage.setItem(AT_KEY, String(now)); } catch { /* storage full or blocked: the mirror may still hold it */ }
  void saveDraft(mirror, p, now);
}

/** What localStorage holds right now, with its write time (0 when it has none). */
function localDraft(): DraftRecord | null {
  try { const raw = localStorage.getItem(KEY); return raw ? readDraft({ savedAt: Number(localStorage.getItem(AT_KEY)) || 0, project: JSON.parse(raw) }) : null; } catch { return null; }
}

/** Read the saved project (or a fresh one). */
export function loadProject(): Project {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Project;
      if (p && Array.isArray(p.clips) && Array.isArray(p.tracks)) return ensureTracks(p);
    }
  } catch { /* unavailable or corrupt: start fresh */ }
  return DEFAULT_PROJECT;
}

/** Save immediately (used when navigating away right after a change, where the debounced save would be cancelled). */
export function saveProject(p: Project): void {
  persist(p);
}

/** Project state with undo/redo. `set(next, false)` updates without recording history (use during drags after `checkpoint`). */
export function useProject() {
  const [project, setProject] = useState<Project>(loadProject);
  const past = useRef<Project[]>([]);
  const future = useRef<Project[]>([]);
  const latest = useRef(project);
  latest.current = project;
  const touched = useRef(false);   // true once anything changed this session: a restored mirror never overwrites work in progress

  // if the IndexedDB mirror holds a newer draft than localStorage (cleared, blocked or full), bring it back before anything is edited
  useEffect(() => {
    let live = true;
    void loadDraft(mirror).then(m => { if (live && m && shouldRestore(localDraft(), m, !touched.current)) { latest.current = m.project; setProject(m.project); } });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => persist(project), 300);
    return () => clearTimeout(t);
  }, [project]);

  // the draft is saved 300 ms after the last change; leaving or reloading the page inside that window must not lose it
  useEffect(() => {
    const flush = () => persist(latest.current);
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush); document.addEventListener('visibilitychange', onHide);
    return () => { window.removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', onHide); };
  }, []);

  const checkpoint = useCallback(() => { past.current.push(latest.current); if (past.current.length > 100) past.current.shift(); future.current = []; }, []);
  const set = useCallback((next: Project, record = true) => { touched.current = true; if (record) checkpoint(); latest.current = next; setProject(next); }, [checkpoint]);
  const undo = useCallback(() => { const p = past.current.pop(); if (p) { future.current.push(latest.current); setProject(p); } }, []);
  const redo = useCallback(() => { const p = future.current.pop(); if (p) { past.current.push(latest.current); setProject(p); } }, []);
  /** The newest project, even when called from a callback created before the last update. */
  const getProject = useCallback(() => latest.current, []);
  return { project, set, checkpoint, undo, redo, getProject };
}
