/**
 * Draggable wonder markers drawn over the campaign map.
 * Same coordinate handling as StratOverlay, but every marker can be grabbed
 * and dropped anywhere on the map to set its position.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useMap, useMapEvents } from 'react-leaflet';
import { mapCoordToScreen, screenToMapCoord } from './StratOverlay';

function WonderOverlayInner({ wonders, selectedId, onSelect, onMove, osmBbox, mapW, mapH }) {
  const map = useMap();
  const svgRef = useRef(null);
  const draggingRef = useRef(null);
  const [tick, setTick] = useState(0);

  useMapEvents({
    move() { setTick(t => t + 1); },
    zoom() { setTick(t => t + 1); },
  });

  const startDrag = useCallback((event, wonder) => {
    event.preventDefault();
    event.stopPropagation();
    draggingRef.current = wonder;
    onSelect?.(wonder);
    map.dragging.disable();
  }, [map, onSelect]);

  useEffect(() => {
    const pointTo = event => {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return null;
      return screenToMapCoord(event.clientX - rect.left, event.clientY - rect.top, osmBbox, mapW, mapH, map);
    };
    const handleMove = event => {
      const wonder = draggingRef.current;
      if (!wonder) return;
      const coords = pointTo(event);
      if (coords) onMove?.(wonder.id, coords.mx, coords.my, false);
    };
    const handleUp = event => {
      const wonder = draggingRef.current;
      if (!wonder) return;
      draggingRef.current = null;
      map.dragging.enable();
      const coords = pointTo(event);
      if (coords) onMove?.(wonder.id, coords.mx, coords.my, true);
    };
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [map, osmBbox, mapW, mapH, onMove]);

  if (!osmBbox || !wonders.length) return null;
  const showLabels = map.getZoom() >= 6;

  return (
    <svg
      ref={svgRef}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 610, pointerEvents: 'none' }}
    >
      {wonders.map(wonder => {
        const pos = mapCoordToScreen(wonder.x, wonder.y, osmBbox, mapW, mapH, map);
        if (!pos) return null;
        const selected = wonder.id === selectedId;
        const color = wonder.radar?.color || '#f59e0b';
        return (
          <g
            key={wonder.id}
            transform={`translate(${pos.sx}, ${pos.sy})`}
            style={{ pointerEvents: 'auto', cursor: 'grab' }}
            onMouseDown={event => startDrag(event, wonder)}
            onClick={event => { event.stopPropagation(); onSelect?.(wonder); }}
            onDoubleClick={event => event.stopPropagation()}
          >
            {selected && <circle r={17} fill="rgba(245,158,11,0.22)" stroke={color} strokeWidth={1.5} />}
            <path d="M0,-14 L11,0 L0,11 L-11,0 Z" fill="rgba(15,23,42,0.85)" stroke={color} strokeWidth={selected ? 2 : 1.2} />
            <text textAnchor="middle" dominantBaseline="central" fontSize={10} y={-1} style={{ userSelect: 'none' }}>🏛️</text>
            {(selected || showLabels) && wonder.name && (
              <text
                y={20} textAnchor="middle" fontSize={9} fill="white" stroke="black" strokeWidth={2.5} paintOrder="stroke"
                style={{ userSelect: 'none' }}
              >
                {wonder.name}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export default function WonderOverlay(props) {
  if (!props.osmBbox || !props.mapW || !props.mapH) return null;
  return <WonderOverlayInner {...props} />;
}