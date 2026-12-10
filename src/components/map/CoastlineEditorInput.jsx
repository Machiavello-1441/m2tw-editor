import React, { useRef } from 'react';
import { useMap } from 'react-leaflet';
import useCoastlineInput from '@/components/map/useCoastlineInput';

export default function CoastlineEditorInput({ bbox, coast, width, height }) {
  const map = useMap(), canvas = useRef(null);
  const events = useCoastlineInput(map, bbox, coast, canvas, width || 1, height || 1);
  return <canvas ref={canvas} {...events} aria-label="Coastline node and polygon editor" className="absolute inset-0 z-[510] h-full w-full cursor-crosshair" />;
}