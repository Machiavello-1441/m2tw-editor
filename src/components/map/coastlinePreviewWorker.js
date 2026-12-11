import { CoastlineShapeEngine } from '@/components/map/coastlineSmoothing';
import { coastlineMapSync } from '@/components/map/coastlineSmoothing';
import { deformCoastline } from '@/components/map/coastlineSmoothing';
import coastlineContour from '@/components/map/coastlineContour';
import { heightValues } from '@/components/map/coastlineSmoothing';
let source = null;
self.onmessage = ({ data: message }) => {
  try {
    if (message.type === 'source') {
      source = message;
      const precise = heightValues(source, source.terrain);
      const contour = coastlineContour(source.data, source.width, source.height, source.terrain, true, precise);
      self.postMessage({ type: 'source', sourceId: source.sourceId, ...contour }, [contour.segments.buffer]);
      return;
    }
    if (!source || source.sourceId !== message.sourceId) return;
    const sync = coastlineMapSync(source.context), engine = new CoastlineShapeEngine(source, source.terrain, sync.settle);
    for (const operation of message.operations) {
      if (operation.type === 'nodes') deformCoastline(engine, operation);
      else engine.brush(operation);
    }
    const result = { ...engine.result(), layers: sync.result() };
    const contour = coastlineContour(result.data, source.width, source.height, source.terrain, false, result.heightValues).segments;
    self.postMessage({ type: 'preview', sourceId: source.sourceId, requestId: message.requestId, result, contour }, [result.data.buffer, result.heightValues.buffer, contour.buffer, ...Object.values(result.layers).map(l => l.data.buffer)]);
  } catch (error) {
    self.postMessage({ type: 'error', sourceId: message.sourceId, requestId: message.requestId, error: error.message || String(error) });
  }
};
