import React from 'react';
import { Pane, Polyline, CircleMarker, useMap } from 'react-leaflet';

/**
 * Renders the drawn coastline (fractional map coordinates) on top of the
 * campaign map layers: the polyline plus one draggable-looking node per click.
 */
function fracToLatLng(map, bbox, fx, fy) {
  const sw = map.project([bbox.south, bbox.west]);
  const ne = map.project([bbox.north, bbox.east]);
  return map.unproject([sw.x + fx * (ne.x - sw.x), ne.y + fy * (sw.y - ne.y)]);
}

export default function CoastlineVectorOverlay({ points, bbox, mode }) {
  const map = useMap();
  if (!bbox || !points?.length) return null;
  const latlngs = points.map(p => fracToLatLng(map, bbox, p.fx, p.fy));
  // A brush stroke holds many points; only the node painter marks them.
  const showNodes = mode !== 'brush';
  return (
    <Pane name="coastlineVector" style={{ zIndex: 470 }}>
      {latlngs.length > 1 && (
        <Polyline positions={latlngs} pathOptions={{ color: '#22d3ee', weight: 2, dashArray: '6 4', interactive: false }} />
      )}
      {showNodes && latlngs.map((ll, i) => (
        <CircleMarker
          key={i}
          center={ll}
          radius={4}
          pathOptions={{ color: '#f59e0b', weight: 2, fillColor: '#0f172a', fillOpacity: 1, interactive: false }}
        />
      ))}
    </Pane>
  );
}