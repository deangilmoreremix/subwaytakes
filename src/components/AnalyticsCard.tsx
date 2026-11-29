import { useState } from 'react';
import { pingEnabled, setPingEnabled } from '../lib/usage/ping';

/** Opt-in feature counts. Off by default; says exactly what is and is not sent. */
export function AnalyticsCard() {
  const [on, setOn] = useState(pingEnabled());
  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6" data-testid="analytics-card">
      <h2 className="text-lg font-semibold text-zinc-100">Help improve SubwayTakes (optional)</h2>
      <p className="mt-1 text-sm text-zinc-400">When this is on, the app counts which features get used (for example &ldquo;made a poll&rdquo;). It never sends your prompts, text, files, muapi key or any ID. It is off unless you turn it on, and you can turn it off at any time.</p>
      <label className="mt-4 flex items-center gap-3 text-sm text-zinc-200">
        <input type="checkbox" checked={on} onChange={e => { setPingEnabled(e.target.checked); setOn(e.target.checked); }} data-testid="analytics-toggle" className="h-4 w-4" />
        Count which features I use
      </label>
    </section>
  );
}
