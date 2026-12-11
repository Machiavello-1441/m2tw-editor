import { useEffect, useMemo, useRef, useState } from 'react';
import CoastlineWorker from '@/components/map/coastlinePreviewWorker.js?worker';
import { parseTerrainHeights } from '@/components/map/coastlineSmoothing';
import { editorSessionStorage } from '@/lib/editorStorage';

/**
 * Preview worker: one request in flight, newest inputs coalesced while dragging,
 * so the drawn coastline follows the nodes continuously instead of only after
 * the pointer stops.
 */
export default function useCoastlinePreview({ active, layer, points, options, closed }) {
  const worker = useRef(null), version = useRef(0), request = useRef(0);
  const pending = useRef(null), timer = useRef(null), inFlight = useRef(false), sent = useRef(null);
  const handler = useRef(null);
  const [source, setSource] = useState(null), [preview, setPreview] = useState(null);
  const raw = editorSessionStorage.getItem('m2tw_terrain_raw');
  const terrain = useMemo(() => parseTerrainHeights(raw), [raw]);
  const inputKey = useMemo(() => ({}), [active, layer?.data, layer?.width, layer?.height, points, options, closed, terrain]);
  const flush = () => {
    if (inFlight.current || !pending.current || !worker.current) return;
    const payload = pending.current;
    pending.current = null;
    inFlight.current = true;
    sent.current = payload;
    // Keep the identity in this thread: structured cloning cannot preserve it.
    worker.current.postMessage(payload.message);
  };
  handler.current = ({ data }) => {
    if (data.sourceId !== version.current) return;
    if (data.type === 'source') { setSource(data); return; }
    if (data.type !== 'preview' || data.requestId !== sent.current?.message.requestId) return;
    inFlight.current = false;
    setPreview({ ...data, inputKey: sent.current.inputKey });
    sent.current = null;
    flush();
  };
  useEffect(() => {
    if (!active) return;
    const instance = new CoastlineWorker();
    worker.current = instance;
    instance.onmessage = message => handler.current?.(message);
    return () => {
      instance.terminate();
      worker.current = null; pending.current = null; inFlight.current = false;
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    };
  }, [active]);
  useEffect(() => {
    version.current++; request.current++;
    pending.current = null; inFlight.current = false; sent.current = null;
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    setSource(null); setPreview(null);
    if (!active || !layer?.data) return;
    worker.current?.postMessage({ type: 'source', sourceId: version.current, data: layer.data, width: layer.width, height: layer.height, terrain });
  }, [active, layer?.data, layer?.width, layer?.height, terrain]);
  useEffect(() => {
    if (!active || !layer?.data || points.length < (closed ? 3 : 2)) {
      pending.current = null;
      setPreview(null);
      return;
    }
    const payload = { type: 'preview', sourceId: version.current, requestId: ++request.current, points, options, closed };
    pending.current = { message: payload, inputKey };
    if (!timer.current) {
      timer.current = setTimeout(() => { timer.current = null; flush(); }, 90);
    }
  }, [active, layer?.data, layer?.width, layer?.height, points, options, closed, terrain, inputKey]);
  return {
    sourceContour: active ? source?.segments : null,
    paths: source?.paths || [],
    contour: active && points.length >= (closed ? 3 : 2) ? preview?.contour : null,
    result: active && preview?.inputKey === inputKey ? preview.result : null,
    busy: Boolean(active && points.length >= (closed ? 3 : 2) && preview?.inputKey !== inputKey),
    loadingSource: Boolean(active && layer?.data && !source),
  };
}
