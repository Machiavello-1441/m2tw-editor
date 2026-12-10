import { useEffect, useRef } from 'react';
import { closestCoastSegment, coastlinePath } from '@/components/map/coastlineGeometry';

/**
 * Pointer input for the coastline editor. Node dragging is always live while
 * nodes exist; adding nodes and brushing need the coasting drawing mode.
 * The handler is a capture handler, so grabbing a node never starts a map pan.
 */
export default function useCoastlineInput(map, bbox, coast, canvasRef, width, height) {
  const gesture = useRef(null), cursor = useRef(null), latest = useRef(coast);
  latest.current = coast;
  const position = event => {
    const rect = map.getContainer().getBoundingClientRect();
    const sw = map.latLngToContainerPoint([bbox.south, bbox.west]), ne = map.latLngToContainerPoint([bbox.north, bbox.east]);
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    const w = ne.x - sw.x, h = sw.y - ne.y;
    return { x, y, w, h, left: sw.x, top: ne.y, fx: (x - sw.x) / w, fy: (y - ne.y) / h };
  };
  const valid = p => p && p.fx >= 0 && p.fy >= 0 && p.fx <= 1 && p.fy <= 1;
  const point = p => ({ fx: Math.max(0, Math.min(1, p.fx)), fy: Math.max(0, Math.min(1, p.fy)) });
  const nodeAt = p => {
    let index = -1, distance = 12;
    latest.current.points.forEach((node, i) => {
      const d = Math.hypot((node.fx - p.fx) * p.w, (node.fy - p.fy) * p.h);
      if (d < distance) { distance = d; index = i; }
    });
    return index;
  };
  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const size = map.getSize(), ratio = window.devicePixelRatio || 1;
    canvas.width = size.x * ratio; canvas.height = size.y * ratio;
    const ctx = canvas.getContext('2d'), c = latest.current, p = cursor.current;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (!valid(p) || c.picking) return;
    const theme = window.getComputedStyle(map.getContainer());
    ctx.strokeStyle = `hsl(${theme.getPropertyValue('--chart-1')})`; ctx.lineWidth = 1;
    if (c.mode === 'brush' && c.drawing && !c.closed) {
      ctx.beginPath(); ctx.ellipse(p.x, p.y, c.brush * p.w / (2 * width), c.brush * p.h / (2 * height), 0, 0, Math.PI * 2); ctx.stroke();
    } else if (!c.closed && c.points.length && !gesture.current) {
      const last = c.points[c.points.length - 1];
      ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(p.left + last.fx * p.w, p.top + last.fy * p.h); ctx.lineTo(p.x, p.y); ctx.stroke();
      if (c.points.length >= 3 && nodeAt(p) === 0) { ctx.setLineDash([]); ctx.beginPath(); ctx.arc(p.left + c.points[0].fx * p.w, p.top + c.points[0].fy * p.h, 10, 0, Math.PI * 2); ctx.stroke(); }
    }
  };
  const release = () => {
    if (gesture.current?.restoreDragging) map.dragging.enable();
    if (gesture.current?.editing) latest.current.endEdit();
    gesture.current = null;
  };
  useEffect(() => {
    const doubleClick = map.doubleClickZoom.enabled();
    map.doubleClickZoom.disable();
    const keydown = event => {
      if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if ((event.key === 'Delete' || event.key === 'Backspace') && latest.current.selected != null) { event.preventDefault(); latest.current.deletePoint(); }
      if (event.key === 'Enter' && latest.current.points.length >= 3) { event.preventDefault(); latest.current.closePath(); }
      if (event.key === 'Escape') latest.current.setDrawing(false);
    };
    window.addEventListener('keydown', keydown);
    return () => { window.removeEventListener('keydown', keydown); if (doubleClick) map.doubleClickZoom.enable(); release(); };
  }, [map]);
  useEffect(() => { draw(); }, [coast.points, coast.mode, coast.brush, coast.closed, coast.selected]);
  return {
    onMouseDownCapture: event => {
      if (event.button !== 0) return;
      const p = position(event), c = latest.current;
      if (!valid(p)) return;
      gesture.current = { type: c.picking ? 'pick' : 'add', x: event.clientX, y: event.clientY, moved: false };
      const lock = () => {
        event.preventDefault(); event.stopPropagation();
        gesture.current.restoreDragging = map.dragging.enabled(); map.dragging.disable();
        gesture.current.editing = true; c.beginEdit();
      };
      if (c.picking) return;
      if (c.mode === 'brush') {
        if (!c.closed && c.drawing) { lock(); gesture.current.type = 'brush'; c.paintPoint(point(p)); }
        return;
      }
      const index = nodeAt(p);
      if (index >= 0) {
        lock(); gesture.current.type = 'node'; gesture.current.index = index;
        gesture.current.close = index === 0 && !c.closed && c.points.length >= 3;
        c.selectPoint(index); return;
      }
      if (!c.closed && !event.shiftKey) return;
      const path = coastlinePath(c.points.map(n => ({ x: n.fx, y: n.fy })), c.options.curve, c.closed).map(n => ({ fx: n.x, fy: n.y }));
      const hit = closestCoastSegment(path, p, false, p.w, p.h);
      if (hit.distance <= 8) {
        lock();
        const index = (c.options.curve && c.points.length >= 3 ? Math.floor(hit.index / 10) : hit.index) + 1;
        c.insertPoint(index, hit.point); gesture.current.type = 'node'; gesture.current.index = index;
      } else if (c.closed) gesture.current.type = 'none';
    },
    onMouseMove: event => {
      const p = position(event), action = gesture.current;
      cursor.current = p;
      if (action) {
        action.moved ||= Math.hypot(event.clientX - action.x, event.clientY - action.y) > 3;
        if (action.type === 'brush' && valid(p)) latest.current.paintPoint(point(p));
        if (action.type === 'node' && action.moved) latest.current.movePoint(action.index, point(p));
      }
      draw();
    },
    onMouseUp: event => {
      const action = gesture.current, p = position(event), c = latest.current;
      if (action && !action.moved && valid(p)) {
        if (action.type === 'pick') c.pickPoint(point(p), p.w, p.h);
        if (action.type === 'add' && !c.closed && c.drawing) c.addPoint(point(p));
        if (action.type === 'node' && action.close) c.closePath();
      }
      release(); draw();
    },
    onMouseLeave: () => { release(); cursor.current = null; draw(); },
    onContextMenu: event => {
      event.preventDefault(); event.stopPropagation();
      const index = nodeAt(position(event));
      if (index >= 0) latest.current.deletePoint(index);
    },
  };
}