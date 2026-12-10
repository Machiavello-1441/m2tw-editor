import React, { useMemo } from 'react';
import { Pane, Polyline, Polygon, CircleMarker, useMap } from 'react-leaflet';
import { coastlinePath } from '@/components/map/coastlineGeometry';

export default function CoastlineVectorOverlay({ points = [], bbox, mode, closed, curve, selected, width = 1, height = 1 }) {
  const map = useMap();
  const path = useMemo(() => coastlinePath(points.map(p => ({ x: p.fx * width, y: p.fy * height })), curve, closed), [points, curve, closed, width, height]);
  if (!bbox || !points.length) return null;
  const sw = map.project([bbox.south, bbox.west]), ne = map.project([bbox.north, bbox.east]);
  const position = (fx, fy) => map.unproject([sw.x + fx * (ne.x - sw.x), ne.y + fy * (sw.y - ne.y)]);
  const latlngs = path.map(p => position(p.x / width, p.y / height));
  const markerStep = Math.max(1, Math.ceil(points.length / 400));
  return (
    <Pane name="coastlineVector" style={{ zIndex: 470 }}>
      {closed && <Polygon positions={latlngs} pathOptions={{ color: 'hsl(var(--chart-1))', fillOpacity: 0.05, weight: 0, interactive: false }} />}
      {latlngs.length > 1 && <Polyline positions={latlngs} smoothFactor={0} pathOptions={{ color: 'hsl(var(--chart-1))', weight: 1.5, dashArray: '5 4', interactive: false }} />}
      {mode !== 'brush' && points.map((p, index) => index % markerStep && index !== selected && index !== 0 ? null : <CircleMarker key={index} center={position(p.fx, p.fy)} radius={selected === index ? 6 : index === 0 ? 5 : 4} pathOptions={{ color: 'hsl(var(--chart-1))', weight: selected === index ? 3 : 2, fillColor: index === 0 || selected === index ? 'hsl(var(--chart-1))' : 'hsl(var(--background))', fillOpacity: 1, interactive: false }} />)}
    </Pane>
  );
}