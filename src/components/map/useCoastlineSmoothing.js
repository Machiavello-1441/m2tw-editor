import { useEffect, useMemo, useRef, useState } from 'react';
import useCoastlinePreview from '@/components/map/useCoastlinePreview';
import { encodeHeightsHgt, decodeHeightsHgt, colourAtHeight } from '@/components/map/coastlineSmoothing';
import { downloadBlob } from '@/components/map/tgaExporter';
import { heightsExPngBlob } from '@/components/map/coastlinePngExport';
const EMPTY = [];
const blank = () => ({ paths: [], operations: [], selected: null, history: [] });
const neighbourhood = (path, index) => [-1, 0, 1].map(d => path.points[path.closed ? (index + d + path.points.length) % path.points.length : Math.max(0, Math.min(path.points.length - 1, index + d))]);
export default function useCoastlineSmoothing({ active, layer, campaignId, layersRef, setLayers, setDirtyLayers, undoHistory, paintBitmaps, regionsData = EMPTY, overlayItems = EMPTY }) {
  const [model, setModel] = useState(blank), current = useRef(model), gesture = useRef(null);
  current.current = model;
  const [mode, setMode] = useState('node'), [brush, setBrush] = useState(4), [drawing, setDrawing] = useState(true), [status, setStatus] = useState(null);
  const sourceLayers = layersRef.current || {};
  const context = useMemo(() => ({ regions: sourceLayers.regions, ground: sourceLayers.ground, features: sourceLayers.features, regionsData, items: overlayItems }),
    [sourceLayers.regions?.data, sourceLayers.ground?.data, sourceLayers.features?.data, regionsData, overlayItems]);
  const preview = useCoastlinePreview({ active, layer, operations: model.operations, context });
  const set = value => { current.current = value; setModel(value); };
  useEffect(() => { set(blank()); gesture.current = null; }, [campaignId, layer?.data, layer?.heightValues, context]);
  useEffect(() => { if (preview.paths.length || !preview.loadingSource) set({ ...current.current, paths: preview.paths }); }, [preview.paths]);
  useEffect(() => { if (!active) gesture.current = null; }, [active]);
  const beginEdit = () => { gesture.current = { base: current.current, captured: false }; setStatus(null); };
  const history = () => {
    const g = gesture.current;
    if (g?.captured) return current.current.history;
    if (g) g.captured = true;
    const base = g?.base || current.current;
    const { history: _ignored, ...snapshot } = base;
    return [...base.history.slice(-49), snapshot];
  };
  const selectPoint = (path, index) => set({ ...current.current, selected: { path, index } });
  const movePoint = (path, index, point) => {
    const base = gesture.current?.base || current.current, before = base.paths[path];
    if (!before) return;
    const after = { ...before, points: before.points.map((p, i) => i === index ? point : p) };
    const paths = base.paths.map((p, i) => i === path ? after : p);
    const operation = { type: 'nodes', before, after, bounds: [...neighbourhood(before, index), ...neighbourhood(after, index)] };
    set({ ...current.current, paths, selected: { path, index }, operations: [...base.operations, operation], history: history() });
  };
  const insertPoint = (path, index, point) => {
    const before = current.current.paths[path], after = { ...before, points: [...before.points.slice(0, index), point, ...before.points.slice(index)] };
    const next = { ...current.current, paths: current.current.paths.map((p, i) => i === path ? after : p), selected: { path, index }, history: history() };
    set(next);
    if (gesture.current) gesture.current.base = { ...next, history: gesture.current.base.history };
  };
  const deletePoint = () => {
    const selected = current.current.selected;
    if (!selected) return;
    const { path, index } = selected, before = current.current.paths[path];
    if (before.points.length <= (before.closed ? 3 : 2)) { setStatus({ tone: 'error', text: 'This shoreline needs its remaining nodes. Use the land or sea brush to remove it.' }); return; }
    beginEdit();
    const after = { ...before, points: before.points.filter((_, i) => i !== index) };
    set({ ...current.current, paths: current.current.paths.map((p, i) => i === path ? after : p), selected: null,
      operations: [...current.current.operations, { type: 'nodes', before, after, bounds: neighbourhood(before, index) }], history: history() });
    gesture.current = null;
  };
  const paintStroke = (a, b) => {
    set({ ...current.current, operations: [...current.current.operations, { type: 'brush', mode, radius: brush, a, b }], history: history() });
  };
  const undoPoint = () => {
    const h = current.current.history;
    if (h.length) set({ ...h[h.length - 1], history: h.slice(0, -1) });
    gesture.current = null;
  };
  const apply = () => {
    const result = preview.result, now = layersRef.current?.heights;
    if (!result || preview.busy || now?.data !== layer?.data) return;
    if (!result.stats.ramped && !Object.keys(result.layers).length) { setStatus({ tone: 'done', text: 'No terrain changes in this preview.' }); return; }
    undoHistory.begin();
    const changed = { ...result.layers, heights: { data: result.data, heightValues: result.heightValues } };
    setLayers(previous => Object.fromEntries(Object.entries(previous).map(([id, value]) => [id, changed[id] ? { ...value, ...changed[id] } : value])));
    for (const [id, value] of Object.entries(changed)) paintBitmaps.schedule(id, value.data);
    setDirtyLayers(previous => new Set([...previous, ...Object.keys(changed)]));
    undoHistory.end();
    set({ ...blank(), paths: current.current.paths });
    setStatus({ tone: 'done', text: `Applied ${result.stats.ramped} height changes${result.stats.pinned ? `; ${result.stats.pinned} protected tiles kept their side` : ''}. Toolbar Undo restores this edit.` });
  };
  const saveHgt = () => { const l = layersRef.current?.heights; if (l?.data) downloadBlob(encodeHeightsHgt(l, preview.terrain), 'map_heights.hgt'); };
  const savePng = async () => { try { const blob = await heightsExPngBlob(layersRef.current?.heights); if (blob) downloadBlob(blob, 'map_heights_ex.png'); } catch (error) { setStatus({ tone: 'error', text: error.message }); } };
  const loadHgt = async file => {
    if (!file || !layer?.data) return;
    try {
      const values = decodeHeightsHgt(await file.arrayBuffer(), layer);
      const data = new Uint8ClampedArray(layer.data);
      for (let i = 0; i < values.length; i++) data.set(colourAtHeight(values[i], preview.terrain), i * 4);
      undoHistory.begin();
      setLayers(previous => ({ ...previous, heights: { ...previous.heights, data, heightValues: values } }));
      paintBitmaps.schedule('heights', data);
      setDirtyLayers(previous => new Set([...previous, 'heights'])); undoHistory.end();
      setStatus({ tone: 'done', text: 'Replaced heights from HGT. Toolbar Undo restores the previous heights.' });
    } catch (error) { setStatus({ tone: 'error', text: error.message }); }
  };
  return { ...preview, ...model, mode, setMode, brush, setBrush, drawing: active && drawing, setDrawing, status, heightOnly: !context.regions?.data,
    points: model.selected ? model.paths[model.selected.path]?.points || EMPTY : EMPTY,
    canUndo: Boolean(model.history.length), hasChanges: Boolean(model.operations.length),
    beginEdit, endEdit: () => { gesture.current = null; }, selectPoint, insertPoint, movePoint, deletePoint, paintStroke, undoPoint, apply, saveHgt, savePng, loadHgt,
    clear: () => { set({ ...blank(), paths: preview.paths }); gesture.current = null; setStatus(null); } };
}
