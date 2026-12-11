import { useEffect } from 'react';
import { useMap } from 'react-leaflet';
export default function CoastlineVectorOverlay({ paths = [], bbox, mode, selected, drawing }) {
  const map = useMap();
  useEffect(() => {
    if (!bbox || mode !== 'node' || !drawing) return;
    const canvas = document.createElement('canvas');
    Object.assign(canvas.style, { position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: 470 });
    map.getContainer().appendChild(canvas);
    const draw = () => {
      const size = map.getSize(), ratio = window.devicePixelRatio || 1;
      canvas.width = size.x * ratio; canvas.height = size.y * ratio; canvas.style.width = `${size.x}px`; canvas.style.height = `${size.y}px`;
      const ctx = canvas.getContext('2d'); ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const sw = map.latLngToContainerPoint([bbox.south, bbox.west]), ne = map.latLngToContainerPoint([bbox.north, bbox.east]);
      const xy = p => [sw.x + p.fx * (ne.x - sw.x), ne.y + p.fy * (sw.y - ne.y)];
      for (let pi = 0; pi < paths.length; pi++) {
        const path = paths[pi];
        if (selected?.path === pi && path.points.length) {
          ctx.strokeStyle = '#ffbd45'; ctx.lineWidth = 1; ctx.setLineDash([4, 3]); ctx.beginPath();
          path.points.forEach((p, i) => { const [x, y] = xy(p); if (!i) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
          if (path.closed) ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
        }
        path.points.forEach((p, index) => {
          const [x, y] = xy(p);
          if (x < -8 || y < -8 || x > size.x + 8 || y > size.y + 8) return;
          const active = selected?.path === pi && selected.index === index;
          ctx.beginPath(); ctx.arc(x, y, active ? 5 : 3, 0, Math.PI * 2);
          ctx.fillStyle = active ? '#ffbd45' : '#ffffff'; ctx.strokeStyle = '#a96b00'; ctx.lineWidth = active ? 2 : 1;
          ctx.fill(); ctx.stroke();
        });
      }
    };
    draw(); map.on('move zoom resize', draw);
    return () => { map.off('move zoom resize', draw); canvas.remove(); };
  }, [map, bbox, paths, mode, selected, drawing]);
  return null;
}
