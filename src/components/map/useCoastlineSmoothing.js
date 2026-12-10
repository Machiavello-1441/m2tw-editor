import { useCallback, useEffect, useState } from 'react';
import { editorSessionStorage } from '@/lib/editorStorage';
import { applyCoastlineSmoothing, parseTerrainHeights } from '@/components/map/coastlineSmoothing';

/**
 * State and actions for the vector coastline smoother on the campaign map.
 * Nodes are stored in fractional map coordinates so they survive layer
 * resolution differences (map_heights is 2 × map_regions + 1).
 * `active` is the right panel's Coast tab: leaving it ends drawing mode.
 */
export default function useCoastlineSmoothing({ active, layersRef, setLayers, setDirtyLayers, undoHistory, paintBitmaps }) {
  const [drawing, setDrawing] = useState(false);
  // Painter: 'node' places points one click at a time, 'brush' paints the coast
  // by dragging. `brush` is the brush width in height points and also sets the
  // shore band the smoothing reshapes.
  const [mode, setMode] = useState('brush');
  const [brush, setBrush] = useState(3);
  const [points, setPoints] = useState([]);
  const [status, setStatus] = useState(null);

  useEffect(() => {
    if (!active) setDrawing(false);
  }, [active]);

  const addPoint = useCallback((point) => {
    setPoints(prev => [...prev, point]);
    setStatus(null);
  }, []);

  // A brush stroke fires many times a second; only a real move adds a node.
  const paintPoint = useCallback((point) => {
    setPoints(prev => {
      const last = prev[prev.length - 1];
      if (last && Math.hypot(point.fx - last.fx, point.fy - last.fy) < 0.0015) return prev;
      return [...prev, point];
    });
    setStatus(null);
  }, []);

  const movePoint = useCallback((index, point) => {
    setPoints(prev => prev.map((p, i) => (i === index ? point : p)));
  }, []);

  const undoPoint = useCallback(() => setPoints(prev => prev.slice(0, -1)), []);

  const clear = useCallback(() => {
    setPoints([]);
    setStatus(null);
  }, []);

  const apply = useCallback((options) => {
    const layer = layersRef.current?.heights;
    if (!layer?.data) {
      setStatus({ tone: 'error', text: 'Load map_heights.tga first.' });
      return;
    }
    if (points.length < 2) {
      setStatus({ tone: 'error', text: 'Draw at least two nodes along the coast.' });
      return;
    }
    const terrain = parseTerrainHeights(editorSessionStorage.getItem('m2tw_terrain_raw'));
    const result = applyCoastlineSmoothing({
      data: layer.data,
      width: layer.width,
      height: layer.height,
      points: points.map(p => ({ x: p.fx * layer.width, y: p.fy * layer.height })),
      ...options,
      maxLandHeight: terrain.maxLandHeight,
      minSeaHeight: terrain.minSeaHeight,
    });
    if (!result) {
      setStatus({ tone: 'error', text: 'Nothing to smooth along these nodes.' });
      return;
    }
    undoHistory.begin();
    paintBitmaps.schedule('heights', result.data);
    setLayers(prev => (prev.heights?.data === layer.data
      ? { ...prev, heights: { ...prev.heights, data: result.data } }
      : prev));
    setDirtyLayers(prev => new Set([...prev, 'heights']));
    undoHistory.end();

    const { seaPixels, landPixels, ramped, pinned, segments } = result.stats;
    setStatus({
      tone: 'done',
      text: `Drew the coast over ${segments} segments: ${ramped} points follow the new shore, ${seaPixels} turned to sea, ${landPixels} to land`
        + (pinned ? `, ${pinned} tile centres kept as they were` : '') + '. Undo in the toolbar reverts it.',
    });
  }, [layersRef, points, setLayers, setDirtyLayers, undoHistory, paintBitmaps]);

  return {
    drawing, setDrawing,
    mode, setMode, brush, setBrush,
    points, addPoint, paintPoint, movePoint, undoPoint, clear,
    apply, status,
  };
}