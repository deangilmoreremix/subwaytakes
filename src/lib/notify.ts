/**
 * "Your video is ready" browser notifications for long runs (a recast, a poll, a world tour, a narrated video). Free and local: the Notifications
 * API only, no service worker and no server. Permission is asked ONLY when a long run starts (a click), never on page load; a notification
 * is shown ONLY when the run took a while AND the tab is in the background, so nobody is pinged about something they are watching.
 */
export const MIN_SECONDS = 20;

export type Permission = 'granted' | 'denied' | 'default';

/** Pure: should a finished run show a notification? */
export function shouldNotify(o: { supported: boolean; permission: Permission; hidden: boolean; seconds: number; minSeconds?: number }): boolean {
  return o.supported && o.permission === 'granted' && o.hidden && o.seconds >= (o.minSeconds ?? MIN_SECONDS);
}

export const notifySupported = (): boolean => typeof Notification !== 'undefined';

/** Ask once, at the start of a long run. Never throws; returns the resulting permission ('denied' when unsupported). */
export async function askPermission(): Promise<Permission> {
  if (!notifySupported()) return 'denied';
  try {
    if (Notification.permission !== 'default') return Notification.permission;
    return await Notification.requestPermission();
  } catch { return 'denied'; }
}

/** Show the notification if the rules allow it. Returns whether one was shown. Never throws. */
export function notifyDone(title: string, body: string, startedAt: number, now = Date.now()): boolean {
  try {
    const ok = shouldNotify({ supported: notifySupported(), permission: notifySupported() ? Notification.permission : 'denied', hidden: typeof document !== 'undefined' && document.visibilityState === 'hidden', seconds: (now - startedAt) / 1000 });
    if (!ok) return false;
    const n = new Notification(title, { body, tag: 'subwaytakes-done' });
    n.onclick = () => { try { window.focus(); n.close(); } catch { /* ignore */ } };
    return true;
  } catch { return false; }
}
