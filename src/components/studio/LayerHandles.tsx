import { useRef } from 'react';
import { clsx } from '../../lib/format';
import { pointerToPercent, type Layer } from '../../lib/layers/model';

/** Invisible drag handles laid over the preview, one per layer. Drag to move; the layer itself is drawn by the composition. Pointer events, so it works with a mouse, a pen and a finger. */
export function LayerHandles({ layers, selectedId, onSelect, onMove, onDragStart }: {
  layers: readonly Layer[]; selectedId: string | null; onSelect: (id: string) => void; onMove: (id: string, x: number, y: number) => void; onDragStart: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef<string | null>(null);
  const move = (e: React.PointerEvent, id: string) => {
    if (dragging.current !== id || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const p = pointerToPercent(e.clientX, e.clientY, { left: r.left, top: r.top, width: r.width, height: r.height });
    onMove(id, p.x, p.y);
  };
  return (
    <div ref={box} className="pointer-events-none absolute inset-0 z-10" data-testid="layer-handles">
      {layers.map(l => (
        <div key={l.id} data-testid="layer-handle" data-layer={l.id}
          className={clsx('pointer-events-auto absolute h-[12%] w-[26%] -translate-x-1/2 -translate-y-1/2 cursor-move touch-none rounded-md border border-dashed', l.id === selectedId ? 'border-accent bg-accent/10' : 'border-white/30 hover:border-white/60')}
          style={{ left: `${l.x}%`, top: `${l.y}%` }}
          onPointerDown={e => { e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); dragging.current = l.id; onSelect(l.id); onDragStart(); }}
          onPointerMove={e => move(e, l.id)}
          onPointerUp={e => { dragging.current = null; try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* already released */ } }}
          onPointerCancel={() => { dragging.current = null; }} />
      ))}
    </div>
  );
}
