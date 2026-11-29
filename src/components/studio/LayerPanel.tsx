import { useRef, useState } from 'react';
import { ImagePlus, Loader2, Smile, Trash2, Type } from 'lucide-react';
import { clsx } from '../../lib/format';
import { COLORS, MAX_LAYERS, MAX_TEXT, SCALE_RANGE, STICKERS, makeLayer, type Layer } from '../../lib/layers/model';
import { logoProblem } from '../../lib/brand/model';
import { uploadMedia } from '../../lib/storage';
import { inputCls, Label } from './ui';

/** Add text, an emoji sticker or a picture on top of the video, then drag it in the preview. Pictures are PNG, JPEG or WebP up to 2 MB, hosted in your own media folder. */
export function LayerPanel({ layers, selectedId, onSelect, onAdd, onChange, onRemove, onCheckpoint }: {
  layers: readonly Layer[]; selectedId: string | null; onSelect: (id: string | null) => void;
  onAdd: (l: Layer) => void; onChange: (id: string, patch: Partial<Omit<Layer, 'id' | 'type'>>) => void; onRemove: (id: string) => void; onCheckpoint: () => void;
}) {
  const [stickers, setStickers] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const sel = layers.find(l => l.id === selectedId) ?? null;
  const full = layers.length >= MAX_LAYERS;

  async function pick(f: File | undefined) {
    if (!f) return;
    const problem = logoProblem({ type: f.type, size: f.size });
    if (problem) { setError(problem); return; }
    setError(''); setBusy(true);
    try { const src = await uploadMedia(f, f.name); const l = makeLayer('image', { src }); onAdd(l); onSelect(l.id); }
    catch (e) { setError(e instanceof Error ? e.message : 'Upload failed'); } finally { setBusy(false); if (file.current) file.current.value = ''; }
  }
  const label = (l: Layer) => (l.type === 'image' ? 'Picture' : l.type === 'sticker' ? `Sticker ${l.text}` : `Text “${(l.text ?? '').slice(0, 18)}”`);

  return (
    <div className="rounded-xl border border-line bg-ink-950 p-3" data-testid="layer-panel">
      <p className="text-[11px] font-medium text-zinc-400">Text, stickers and pictures</p>
      <p className="mt-0.5 text-[11px] text-zinc-600">Add one, then drag it in the preview. {layers.length}/{MAX_LAYERS}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" disabled={full} onClick={() => { onCheckpoint(); const l = makeLayer('text'); onAdd(l); onSelect(l.id); }} data-testid="layer-add-text" className="flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-zinc-300 hover:border-zinc-500 disabled:opacity-40"><Type className="h-3 w-3" />Text</button>
        <button type="button" disabled={full} onClick={() => setStickers(s => !s)} aria-expanded={stickers} data-testid="layer-add-sticker" className="flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-zinc-300 hover:border-zinc-500 disabled:opacity-40"><Smile className="h-3 w-3" />Sticker</button>
        <button type="button" disabled={full || busy} onClick={() => file.current?.click()} data-testid="layer-add-image" className="flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-zinc-300 hover:border-zinc-500 disabled:opacity-40">{busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <ImagePlus className="h-3 w-3" />}Picture</button>
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Add a picture" data-testid="layer-file" onChange={e => void pick(e.target.files?.[0])} />
      </div>
      {stickers && <div className="mt-2 flex flex-wrap gap-1" data-testid="sticker-grid">{STICKERS.map(s => <button key={s} type="button" onClick={() => { onCheckpoint(); const l = makeLayer('sticker', { text: s }); onAdd(l); onSelect(l.id); setStickers(false); }} className="grid h-8 w-8 place-items-center rounded-md border border-line text-lg hover:border-zinc-500" data-sticker={s}>{s}</button>)}</div>}
      {error && <p className="mt-1 text-[11px] text-amber-300/90" role="alert" data-testid="layer-error">{error}</p>}
      {layers.length > 0 && (
        <ul className="mt-2 space-y-1" aria-label="Layers">
          {layers.map(l => <li key={l.id}><button type="button" onClick={() => onSelect(l.id === selectedId ? null : l.id)} data-testid="layer-row" className={clsx('w-full truncate rounded-md border px-2 py-1 text-left text-[11px]', l.id === selectedId ? 'border-accent bg-accent-soft text-white' : 'border-line text-zinc-400 hover:border-zinc-500')}>{label(l)}</button></li>)}
        </ul>
      )}
      {sel && (
        <div className="mt-2 space-y-2 border-t border-line pt-2" data-testid="layer-controls">
          {sel.type === 'text' && <>
            <div><Label>Words</Label><input className={inputCls} value={sel.text ?? ''} maxLength={MAX_TEXT} onChange={e => onChange(sel.id, { text: e.target.value })} aria-label="Layer text" data-testid="layer-text" /></div>
            <div className="flex gap-1.5" role="radiogroup" aria-label="Colour">{COLORS.map(c => <button key={c} type="button" role="radio" aria-checked={sel.color === c} onClick={() => onChange(sel.id, { color: c })} className={clsx('h-5 w-5 rounded-full border', sel.color === c ? 'border-accent ring-1 ring-accent' : 'border-white/30')} style={{ background: c }} aria-label={c} />)}</div>
          </>}
          <div><Label hint={`${sel.scale.toFixed(1)}×`}>Size</Label><input type="range" className="w-full" min={SCALE_RANGE.min} max={SCALE_RANGE.max} step={0.1} value={sel.scale} onPointerDown={onCheckpoint} onChange={e => onChange(sel.id, { scale: Number(e.target.value) })} aria-label="Layer size" data-testid="layer-size" /></div>
          <div><Label hint={`${Math.round(sel.rotate)}°`}>Turn</Label><input type="range" className="w-full" min={-180} max={180} step={1} value={sel.rotate} onPointerDown={onCheckpoint} onChange={e => onChange(sel.id, { rotate: Number(e.target.value) })} aria-label="Layer rotation" /></div>
          <button type="button" onClick={() => { onCheckpoint(); onRemove(sel.id); onSelect(null); }} data-testid="layer-remove" className="flex items-center gap-1 text-[11px] text-red-300 hover:text-red-200"><Trash2 className="h-3 w-3" />Remove</button>
        </div>
      )}
    </div>
  );
}
