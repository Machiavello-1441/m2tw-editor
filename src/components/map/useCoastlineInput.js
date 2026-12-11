import { useEffect, useRef } from 'react';
import { closestCoastSegment } from '@/components/map/coastlineGeometry';
export default function useCoastlineInput(map, bbox, coast, canvasRef, width, height) {
  const gesture = useRef(null), cursor = useRef(null), latest = useRef(coast), timer = useRef(null);
  latest.current = coast;
  const position = event => {
    const rect = map.getContainer().getBoundingClientRect();
    const sw = map.latLngToContainerPoint([bbox.south, bbox.west]), ne = map.latLngToContainerPoint([bbox.north, bbox.east]);
    const x = event.clientX - rect.left, y = event.clientY - rect.top, w = ne.x - sw.x, h = sw.y - ne.y;
    return { x, y, w, h, fx: (x - sw.x) / w, fy: (y - ne.y) / h };
  };
  const valid = p => p && p.fx >= 0 && p.fy >= 0 && p.fx <= 1 && p.fy <= 1;
  const hitNode = p => {
    let hit = null, distance = 9;
    latest.current.paths.forEach((path, pathIndex) => path.points.forEach((node, index) => {
      const d = Math.hypot((node.fx - p.fx) * p.w, (node.fy - p.fy) * p.h);
      if (d < distance) { distance = d; hit = { path: pathIndex, index }; }
    }));
    return hit;
  };
  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const size = map.getSize(), ratio = window.devicePixelRatio || 1;
    canvas.width = size.x * ratio; canvas.height = size.y * ratio;
    const ctx = canvas.getContext('2d'), p = cursor.current, c = latest.current;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (!valid(p) || !c.drawing || c.mode === 'node') return;
    ctx.strokeStyle = '#ffbd45'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(p.x, p.y, c.brush * p.w / width, c.brush * p.h / height, 0, 0, Math.PI * 2); ctx.stroke();
  };
  const release = () => {
    if (timer.current) clearInterval(timer.current); timer.current = null;
    if (gesture.current?.restoreDragging) map.dragging.enable();
    if (gesture.current) latest.current.endEdit();
    gesture.current = null;
  };
  useEffect(() => {
    const keydown = event => {
      if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if ((event.key === 'Delete' || event.key === 'Backspace') && latest.current.selected) { event.preventDefault(); latest.current.deletePoint(); }
      if (event.key === 'Escape') { release(); latest.current.setDrawing(false); }
    };
    window.addEventListener('keydown', keydown); window.addEventListener('mouseup', release); window.addEventListener('blur', release);
    return () => { window.removeEventListener('keydown', keydown); window.removeEventListener('mouseup', release); window.removeEventListener('blur', release); release(); };
  }, [map]);
  useEffect(() => { release(); draw(); }, [coast.mode, coast.drawing]);
  return {
    onMouseDownCapture: event => {
      const c = latest.current, p = position(event);
      if (event.button !== 0 || !c.drawing || !valid(p)) return;
      let action = c.mode === 'node' ? hitNode(p) : { brush: true };
      if (!action && c.mode === 'node') {
        let nearest = null, distance = 7;
        c.paths.forEach((path, pathIndex) => {
          const hit = closestCoastSegment(path.points, p, path.closed, p.w, p.h);
          if (hit.distance < distance) { distance = hit.distance; nearest = { path: pathIndex, index: hit.index + 1, point: hit.point, insert: true }; }
        });
        action = nearest;
      }
      if (!action) return;
      event.preventDefault(); event.stopPropagation();
      gesture.current = { ...action, restoreDragging: map.dragging.enabled(), x: event.clientX, y: event.clientY, last: p };
      map.dragging.disable(); c.beginEdit();
      if (action.brush) {
        c.paintStroke(p, p);
        timer.current = setInterval(() => { const g = gesture.current; if (g?.brush && latest.current.mode === 'smooth') latest.current.paintStroke(g.last, g.last); }, 80);
      } else if (action.insert) c.insertPoint(action.path, action.index, action.point);
      else c.selectPoint(action.path, action.index);
    },
    onMouseMove: event => {
      const p = position(event), action = gesture.current; cursor.current = p;
      if (action && valid(p)) {
        const travelled = Math.hypot((p.fx - action.last.fx) * width, (p.fy - action.last.fy) * height);
        if (action.brush && travelled >= 0.3) { latest.current.paintStroke(action.last, p); action.last = p; }
        else if (!action.brush && Math.hypot(event.clientX - action.x, event.clientY - action.y) > 2) latest.current.movePoint(action.path, action.index, { fx: p.fx, fy: p.fy });
      }
      draw();
    },
    onMouseUp: release,
    onMouseLeave: () => { release(); cursor.current = null; draw(); },
  };
}
