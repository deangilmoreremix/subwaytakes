import { AbsoluteFill, Img, useVideoConfig } from 'remotion';
import { layerCss, type Layer } from '../../lib/layers/model';

/** The text, stickers and pictures placed on top of the video. Plain 2D CSS only (absolute position, one translate, one rotate, one scale), so the web exporter draws them. */
export function LayersLayer({ layers, fontFamily, fontWeight }: { layers: readonly Layer[]; fontFamily: string; fontWeight: number }) {
  const { width } = useVideoConfig();
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      {layers.map(l => {
        const css = layerCss(l, width);
        if (l.type === 'image') return <div key={l.id} data-testid="layer" style={{ ...css.box, width: `${30}%` }}><Img src={l.src!} style={{ width: '100%', height: 'auto', display: 'block' }} /></div>;
        if (l.type === 'sticker') return <div key={l.id} data-testid="layer" style={{ ...css.box, fontSize: css.fontSize, lineHeight: 1 }}>{l.text}</div>;
        return (
          <div key={l.id} data-testid="layer" style={{ ...css.box, fontFamily, fontWeight, fontSize: css.fontSize, lineHeight: 1.1, color: l.color ?? '#fff', textAlign: 'center', maxWidth: '86%', textShadow: '0 2px 6px rgba(0,0,0,0.75)', textTransform: 'uppercase', whiteSpace: 'pre-wrap' }}>{l.text}</div>
        );
      })}
    </AbsoluteFill>
  );
}
