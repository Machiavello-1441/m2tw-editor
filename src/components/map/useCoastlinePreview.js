import { useEffect, useMemo, useRef, useState } from 'react';
import CoastlineWorker from '@/components/map/coastlinePreviewWorker.js?worker';
import { parseTerrainHeights } from '@/components/map/coastlineSmoothing';
import { editorSessionStorage } from '@/lib/editorStorage';
const EMPTY = [];
export default function useCoastlinePreview({ active, layer, operations, context }) {
  const worker = useRef(null), version = useRef(0), request = useRef(0), pending = useRef(null), sent = useRef(null), handler = useRef(null);
  const [source, setSource] = useState(null), [preview, setPreview] = useState(null);
  const raw = editorSessionStorage.getItem('m2tw_terrain_raw');
  const terrain = useMemo(() => parseTerrainHeights(raw), [raw]);
  const inputKey = useMemo(() => ({}), [active, layer?.data, layer?.heightValues, layer?.width, layer?.height, context, operations, terrain]);
  const flush = () => {
    if (sent.current || !pending.current || !worker.current) return;
    sent.current = pending.current; pending.current = null;
    worker.current.postMessage(sent.current.message);
  };
  handler.current = ({ data }) => {
    if (data.sourceId !== version.current) return;
    if (data.type === 'source') { setSource(data); return; }
    if (data.requestId !== sent.current?.message.requestId) return;
    setPreview({ ...data, inputKey: sent.current.inputKey }); sent.current = null; flush();
  };
  useEffect(() => {
    if (!active) return;
    const instance = new CoastlineWorker(); worker.current = instance;
    instance.onmessage = event => handler.current?.(event);
    instance.onerror = event => handler.current?.({ data: { type: 'error', sourceId: version.current, requestId: sent.current?.message.requestId, error: event.message || 'Coastline preview failed.' } });
    return () => { instance.terminate(); worker.current = null; pending.current = null; sent.current = null; };
  }, [active]);
  useEffect(() => {
    version.current++; pending.current = null; sent.current = null; setSource(null); setPreview(null);
    if (!active || !layer?.data) return;
    worker.current?.postMessage({ type: 'source', sourceId: version.current, data: layer.data, heightValues: layer.heightValues, width: layer.width, height: layer.height, terrain, context });
  }, [active, layer?.data, layer?.heightValues, layer?.width, layer?.height, terrain, context]);
  useEffect(() => {
    if (!active || !layer?.data || !operations.length) { pending.current = null; setPreview(null); return; }
    pending.current = { inputKey, message: { type: 'preview', sourceId: version.current, requestId: ++request.current, operations } };
    const timer = setTimeout(flush, 45); return () => clearTimeout(timer);
  }, [active, layer?.data, operations, inputKey]);
  const current = active && preview?.inputKey === inputKey;
  return { sourceContour: active ? source?.segments : null, paths: source?.paths || EMPTY,
    contour: active && operations.length ? preview?.contour : null,
    result: current ? preview.result : null, error: current ? preview.error : null,
    busy: Boolean(active && operations.length && !current), loadingSource: Boolean(active && layer?.data && !source), terrain };
}
