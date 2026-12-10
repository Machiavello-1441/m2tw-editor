import { useCallback, useEffect, useMemo, useState } from 'react';
import useCoastlineNodes from '@/components/map/useCoastlineNodes';
import useCoastlinePreview from '@/components/map/useCoastlinePreview';
import { closestCoastSegment } from '@/components/map/coastlineGeometry';

/**
 * State and actions for the vector coastline smoother on the campaign map.
 * Nodes are stored in fractional map coordinates so they survive layer
 * resolution differences (map_heights is 2 × map_regions + 1).
 * `active` is the right panel's Coast tab: leaving it ends drawing mode.
 */
export default function useCoastlineSmoothing({ active, layer, campaignId, layersRef, setLayers, setDirtyLayers, undoHistory, paintBitmaps }) {
  const nodes = useCoastlineNodes();
  const [drawing, setDrawingState] = useState(false), [picking, setPicking] = useState(false);
  const [mode, setModeState] = useState('node'), [brush, setBrush] = useState(3);
  const [status, setStatus] = useState(null);
  const [options, setOptions] = useState({ slope: 118, reach: 12, curve: true, keepTileCentres: true, flipSide: false, polygonLand: true });
  const previewOptions = useMemo(() => ({ ...options, band: brush / 2 }), [options, brush]);
  const preview = useCoastlinePreview({ active, layer, points: nodes.points, closed: nodes.closed, options: previewOptions });
  useEffect(() => { if (!active) { setDrawingState(false); setPicking(false); } }, [active]);
  useEffect(() => { nodes.reset(); setDrawingState(false); setPicking(false); setStatus(null); }, [campaignId]);
  useEffect(() => setStatus(null), [nodes.points, nodes.closed, options, brush]);
  const setDrawing = value => { setDrawingState(value); setPicking(false); };
  const setMode = value => { setModeState(value); setPicking(false); };
  const paintPoint = point => {
    const last = nodes.points[nodes.points.length - 1];
    if (!last || Math.hypot((point.fx - last.fx) * (layer?.width || 1), (point.fy - last.fy) * (layer?.height || 1)) >= 0.35) nodes.addPoint(point);
  };
  const pickPoint = (point, scaleX, scaleY) => {
    let nearest = null, distance = 12;
    for (const path of preview.paths) {
      const hit = closestCoastSegment(path.points, point, path.closed, scaleX, scaleY);
      if (hit.distance < distance) { distance = hit.distance; nearest = path; }
    }
    if (!nearest) { setStatus({ tone: 'error', text: 'Click closer to the visible coastline.' }); return; }
    nodes.loadPath(nearest); setModeState('node'); setPicking(false);
    setOptions(previous => ({ ...previous, curve: false, polygonLand: nearest.polygonLand ?? true }));
    setStatus(null);
  };
  const apply = useCallback(() => {
    const current = layersRef.current?.heights, result = preview.result;
    if (!result || preview.busy || current?.data !== layer?.data) return;
    if (!result.stats.ramped) { setStatus({ tone: 'done', text: 'The heightmap already matches this preview.' }); return; }
    undoHistory.begin();
    setLayers(previous => previous.heights?.data === current.data ? { ...previous, heights: { ...previous.heights, data: result.data } } : previous);
    paintBitmaps.schedule('heights', result.data);
    setDirtyLayers(previous => new Set([...previous, 'heights']));
    undoHistory.end();
    const { ramped, pinned, seaPixels, landPixels } = result.stats;
    setStatus({ tone: 'done', text: `Applied the preview: ${ramped} height points changed, ${landPixels} became land, ${seaPixels} became sea.${pinned ? ` ${pinned} tile centres were protected.` : ''} Toolbar Undo restores the previous heights.` });
  }, [layer, layersRef, preview.result, preview.busy, undoHistory, paintBitmaps, setLayers, setDirtyLayers]);
  return {
    ...nodes, ...preview, drawing, setDrawing, picking, mode, setMode, brush, setBrush, options, setOptions,
    paintPoint, pickPoint, apply, status,
    pickExisting: () => { setPicking(true); setDrawingState(true); setModeState('node'); setStatus(null); },
    clear: () => { nodes.clear(); setPicking(false); },
  };
}