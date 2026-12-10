import { useEffect } from 'react';
import { useMap } from 'react-leaflet';

export default function CoastlineContourOverlay({ bbox, source, preview }) {
  const map = useMap();
  useEffect(() => {
    if (!bbox || !source) return;
    const canvas = document.createElement('canvas');
    Object.assign(canvas.style, { position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: 465 });
    map.getContainer().appendChild(canvas);
    const draw = () => {
      const size = map.getSize(), ratio = window.devicePixelRatio || 1;
      canvas.width = size.x * ratio; canvas.height = size.y * ratio;
      canvas.style.width = `${size.x}px`; canvas.style.height = `${size.y}px`;
      const ctx = canvas.getContext('2d');
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const sw = map.latLngToContainerPoint([bbox.south, bbox.west]);
      const ne = map.latLngToContainerPoint([bbox.north, bbox.east]);
      const width = ne.x - sw.x, height = sw.y - ne.y;
      const theme = window.getComputedStyle(map.getContainer());
      const stroke = (segments, token, opacity, weight) => {
        if (!segments) return;
        ctx.strokeStyle = `hsl(${theme.getPropertyValue(token)})`; ctx.globalAlpha = opacity; ctx.lineWidth = weight; ctx.beginPath();
        for (let i = 0; i < segments.length; i += 4) {
          const ax = sw.x + segments[i] * width, ay = ne.y + segments[i + 1] * height;
          const bx = sw.x + segments[i + 2] * width, by = ne.y + segments[i + 3] * height;
          if (Math.max(ax, bx) < 0 || Math.min(ax, bx) > size.x || Math.max(ay, by) < 0 || Math.min(ay, by) > size.y) continue;
          ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
        }
        ctx.stroke();
      };
      stroke(source, preview ? '--muted-foreground' : '--chart-2', preview ? 0.55 : 1, preview ? 1 : 1.8);
      stroke(preview, '--chart-2', 1, 1.8);
    };
    draw(); map.on('move zoom resize', draw);
    return () => { map.off('move zoom resize', draw); canvas.remove(); };
  }, [map, bbox, source, preview]);
  return null;
}