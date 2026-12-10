import { useEffect, useMemo, useRef, useState } from 'react';
import CoastlineWorker from '@/components/map/coastlinePreviewWorker.js?worker';
import { parseTerrainHeights } from '@/components/map/coastlineSmoothing';
import { editorSessionStorage } from '@/lib/editorStorage';

export default function useCoastlinePreview({ active, layer, points, options, closed }) {
  const worker = useRef(null), version = useRef(0), request = useRef(0);
  const [source, setSource] = useState(null), [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const inputKey = useMemo(() => ({}), [active, layer?.data, layer?.width, layer?.height, points, options, closed]);
  const inFlight = useRef(null);
  const raw = editorSessionStorage.getItem('m2tw_terrain_raw');
  const terrain = useMemo(() => parseTerrainHeights(raw), [raw]);
  useEffect(() => {
    if (!active) return;
    const instance = new CoastlineWorker();
    worker.current = instance;
    instance.onmessage = ({ data }) => {
      if (data.sourceId !== version.current) return;
      if (data.type === 'source') setSource(data);
      else if (data.requestId === request.current) { setPreview({ ...data, inputKey: inFlight.current?.inputKey }); setBusy(false); }
    };
    return () => { instance.terminate(); worker.current = null; };
  }, [active]);
  useEffect(() => {
    version.current++; request.current++;
    setSource(null); setPreview(null);
    if (!active || !layer?.data) return;
    worker.current.postMessage({ type: 'source', sourceId: version.current, data: layer.data, width: layer.width, height: layer.height, terrain });
  }, [active, layer?.data, layer?.width, layer?.height, terrain]);
  useEffect(() => {
    const requestId = ++request.current;
    inFlight.current = { requestId, inputKey };
    if (!active || !layer?.data || points.length < (closed ? 3 : 2)) { setPreview(null); setBusy(false); return; }
    setBusy(true);
    const timer = setTimeout(() => worker.current?.postMessage({ type: 'preview', sourceId: version.current, requestId, points, options, closed }), 120);
    return () => clearTimeout(timer);
  }, [active, layer?.data, layer?.width, layer?.height, points, options, closed, terrain]);
  return {
    sourceContour: active ? source?.segments : null,
    paths: source?.paths || [],
    contour: active && points.length >= (closed ? 3 : 2) ? preview?.contour : null,
    result: !busy && active && preview?.inputKey === inputKey ? preview.result : null,
    busy: busy || Boolean(active && points.length >= (closed ? 3 : 2) && preview?.inputKey !== inputKey),
    loadingSource: Boolean(active && layer?.data && !source),
  };
}