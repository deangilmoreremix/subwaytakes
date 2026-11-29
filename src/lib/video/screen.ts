/**
 * Screen or tab recording (free, in the browser): bring a demo or a reaction in as a clip. Uses getDisplayMedia + MediaRecorder, so the browser
 * itself asks which screen, window or tab to share every time; nothing is captured silently. Pure helpers here (limits, formats, error text)
 * and a thin wrapper below. Feature-detected: where the browser cannot do it the button is simply not shown.
 */
export const MIN_SCREEN_SEC = 1;
export const MAX_SCREEN_SEC = 120;
/** The media bucket's per-file limit is 100 MB; stay clear of it. */
export const MAX_SCREEN_BYTES = 90 * 1024 * 1024;

export function screenProblem(seconds: number, bytes: number): string | null {
  if (!Number.isFinite(seconds) || seconds < MIN_SCREEN_SEC) return 'That was too short. Record at least a second.';
  if (seconds > MAX_SCREEN_SEC) return `That is longer than ${MAX_SCREEN_SEC} seconds. Record a shorter clip.`;
  if (!Number.isFinite(bytes) || bytes <= 0) return 'The recording is empty. Try again and share a screen, window or tab.';
  if (bytes > MAX_SCREEN_BYTES) return 'That recording is too big to upload (over 90 MB). Record a shorter clip.';
  return null;
}

/** First container this browser can record: webm (Chrome, Firefox, Edge) or mp4 (Safari). */
export function pickScreenMime(isSupported: (t: string) => boolean): { mime: string; ext: 'webm' | 'mp4' } | null {
  for (const t of ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']) if (isSupported(t)) return { mime: t, ext: t.startsWith('video/mp4') ? 'mp4' : 'webm' };
  return null;
}

export const screenCaptureSupported = (): boolean =>
  typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function' && typeof MediaRecorder !== 'undefined';

/** Friendly text for the ways getDisplayMedia fails. */
export function screenErrorText(e: unknown): string {
  const name = e && typeof e === 'object' && 'name' in e ? String((e as { name: unknown }).name) : '';
  if (name === 'NotAllowedError') return 'Sharing was cancelled or blocked. Click Record again and choose a screen, window or tab.';
  if (name === 'NotFoundError') return 'There was nothing to share.';
  if (name === 'NotReadableError') return 'The browser could not read that screen. Try another window or tab.';
  if (name === 'AbortError') return 'The recording was interrupted. Try again.';
  return e instanceof Error && e.message ? e.message : 'Screen recording failed.';
}

export interface ScreenRecording { blob: Blob; seconds: number; ext: 'webm' | 'mp4'; mime: string }
export interface ScreenSession { stream: MediaStream; stop: () => Promise<ScreenRecording> }

/** Ask the browser to share a screen and start recording it. The returned session ends when `stop()` is called or the person stops sharing from the browser's own bar. */
export async function startScreenCapture(onEnded?: () => void): Promise<ScreenSession> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
  const picked = pickScreenMime(t => MediaRecorder.isTypeSupported(t));
  if (!picked) { stream.getTracks().forEach(t => t.stop()); throw new Error('This browser cannot record the screen to a video file.'); }
  const rec = new MediaRecorder(stream, { mimeType: picked.mime });
  const chunks: Blob[] = [];
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const startedAt = Date.now();
  const finished = new Promise<ScreenRecording>(resolve => {
    rec.onstop = () => { stream.getTracks().forEach(t => t.stop()); resolve({ blob: new Blob(chunks, { type: picked.mime.split(';')[0] }), seconds: (Date.now() - startedAt) / 1000, ext: picked.ext, mime: picked.mime }); };
  });
  stream.getVideoTracks()[0]?.addEventListener('ended', () => { if (rec.state !== 'inactive') rec.stop(); onEnded?.(); });
  rec.start(1000);
  return { stream, stop: () => { if (rec.state !== 'inactive') rec.stop(); return finished; } };
}
