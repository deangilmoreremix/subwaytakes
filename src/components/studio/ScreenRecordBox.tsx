import { useEffect, useRef, useState } from 'react';
import { Loader2, MonitorUp, Square } from 'lucide-react';
import { clock } from '../../lib/audio/record';
import { screenCaptureSupported, screenErrorText, screenProblem, startScreenCapture, type ScreenSession } from '../../lib/video/screen';
import { uploadMedia } from '../../lib/storage';
import { ping } from '../../lib/usage/ping';

/**
 * Record a screen, window or tab (free) and add it to the timeline as a clip: a demo, a reaction, a screen share. The browser asks what to share
 * every time. Hidden where the browser cannot do it. The recording stays in this browser until it is uploaded to your own media folder.
 */
export function ScreenRecordBox({ onAdd, busy }: { onAdd: (r: { url: string; seconds: number }) => void | Promise<void>; busy: boolean }) {
  const [phase, setPhase] = useState<'idle' | 'recording' | 'saving'>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const session = useRef<ScreenSession | null>(null);
  const timer = useRef(0);
  useEffect(() => () => { clearInterval(timer.current); session.current?.stream.getTracks().forEach(t => t.stop()); }, []);
  if (!screenCaptureSupported()) return null;

  async function start() {
    setError('');
    try {
      const s = await startScreenCapture(() => { void finish(); });
      session.current = s; setPhase('recording'); setElapsed(0);
      const t0 = Date.now(); timer.current = window.setInterval(() => setElapsed((Date.now() - t0) / 1000), 250);
    } catch (e) { setError(screenErrorText(e)); setPhase('idle'); }
  }
  async function finish() {
    const s = session.current; if (!s) return;
    session.current = null; clearInterval(timer.current); setPhase('saving');
    try {
      const rec = await s.stop();
      const problem = screenProblem(rec.seconds, rec.blob.size);
      if (problem) { setError(problem); return; }
      const url = await uploadMedia(rec.blob, `screen.${rec.ext}`);
      await onAdd({ url, seconds: rec.seconds }); ping('screen_record');
    } catch (e) { setError(screenErrorText(e)); } finally { setPhase('idle'); }
  }

  return (
    <div className="rounded-xl border border-line bg-ink-950 p-3" data-testid="screen-box">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-[11px] font-medium text-zinc-400"><MonitorUp className="h-3.5 w-3.5" />Record your screen (free)</p>
        {phase === 'idle' && <button type="button" onClick={() => void start()} disabled={busy} data-testid="screen-start" className="rounded-md border border-accent/50 px-2 py-0.5 text-[11px] font-semibold text-accent disabled:opacity-40">Record</button>}
        {phase === 'recording' && <button type="button" onClick={() => void finish()} data-testid="screen-stop" className="flex items-center gap-1.5 rounded-md bg-red-500 px-2 py-0.5 text-[11px] font-semibold text-white"><Square className="h-3 w-3" />Stop · <span className="tnum" data-testid="screen-clock">{clock(elapsed)}</span></button>}
        {phase === 'saving' && <span className="flex items-center gap-1.5 text-[11px] text-zinc-400"><Loader2 className="h-3 w-3 animate-spin" />Saving…</span>}
      </div>
      <p className="mt-1 text-[11px] text-zinc-600">Share a screen, window or tab (up to 2 minutes). The clip is added to the end of your timeline. Your browser asks what to share each time.</p>
      {error && <p className="mt-1 text-[11px] text-amber-300/90" role="alert" data-testid="screen-error">{error}</p>}
    </div>
  );
}
