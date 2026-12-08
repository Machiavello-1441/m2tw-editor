import { useCallback, useState } from 'react';
import { applyCoastlineSmoothing } from '@/components/map/coastlineSmoothing';

/**
 * State and actions for the vector coastline smoother on the campaign map.
 * Nodes are stored in fractional map coordinates so they survive layer
 * resolution differences (map_heights is 2 × map_regions + 1).
 */
export default function useCoastlineSmoothing({ layersRef, setLayers, setDirtyLayers, undoHistory, paintBitmaps }) {
  const [showPanel, setShowPanel] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [points, setPoints] = useState([]);
  const [status, setStatus] = useState(null);

  const togglePanel = useCallback(() => {
    setShowPanel(prev => {
      if (prev) setDrawing(false);
      return !prev;
    });
  }, []);

  const addPoint = useCallback((point) => {
    setPoints(prev => [...prev, point]);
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
    const result = applyCoastlineSmoothing({
      data: layer.data,
      width: layer.width,
      height: layer.height,
      points: points.map(p => ({ x: p.fx * layer.width, y: p.fy * layer.height })),
      ...options,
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

    const { seaPixels, landPixels, segments } = result.stats;
    setStatus({
      tone: 'done',
      text: `Smoothed ${segments} segments: ${seaPixels} land px turned to sea, ${landPixels} sea px turned to land. Use Undo in the toolbar to revert.`,
    });
  }, [layersRef, points, setLayers, setDirtyLayers, undoHistory, paintBitmaps]);

  return {
    showPanel, togglePanel,
    drawing, setDrawing,
    points, addPoint, movePoint, undoPoint, clear,
    apply, status,
  };
}