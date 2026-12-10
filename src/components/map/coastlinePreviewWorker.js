import { applyCoastlineSmoothing } from '@/components/map/coastlineSmoothing';
import coastlineContour from '@/components/map/coastlineContour';

let source = null;
self.onmessage = ({ data: message }) => {
  if (message.type === 'source') {
    source = message;
    const contour = coastlineContour(source.data, source.width, source.height, source.terrain, true);
    self.postMessage({ type: 'source', sourceId: source.sourceId, ...contour }, [contour.segments.buffer]);
    return;
  }
  if (!source || source.sourceId !== message.sourceId) return;
  const result = applyCoastlineSmoothing({
    data: source.data, width: source.width, height: source.height,
    points: message.points.map(p => ({ x: p.fx * source.width, y: p.fy * source.height })),
    ...message.options, ...source.terrain, closed: message.closed,
  });
  const contour = result ? coastlineContour(result.data, source.width, source.height, source.terrain).segments : null;
  self.postMessage({ type: 'preview', sourceId: source.sourceId, requestId: message.requestId, result, contour }, result ? [result.data.buffer, contour.buffer] : []);
};