import React from 'react';

export default function CoastlineSmoothSettings({ coast }) {
  const { options, setOptions, brush, setBrush, closed } = coast;
  const set = patch => setOptions(previous => ({ ...previous, ...patch }));
  const sliders = [
    { label: 'Shore width', value: brush, min: 1, max: 32, step: 0.5, unit: 'pts', change: setBrush },
    { label: 'Slope', value: options.slope, min: 20, max: 200, step: 1, unit: 'm/pt', change: slope => set({ slope }) },
    { label: 'Reach', value: options.reach, min: 4, max: 80, step: 1, unit: 'pts', change: reach => set({ reach }) },
  ];
  return (
    <div className="space-y-2 border-t border-border pt-2">
      {sliders.map(slider => <label key={slider.label} className="flex items-center gap-2 text-[10px] text-muted-foreground">
        <span className="w-16 shrink-0">{slider.label}</span>
        <input className="min-w-0 flex-1 accent-current" type="range" min={slider.min} max={slider.max} step={slider.step} value={slider.value} onChange={e => slider.change(Number(e.target.value))} />
        <span className="w-16 text-right font-mono text-foreground">{slider.value} {slider.unit}</span>
      </label>)}
      <p className="text-[10px] text-muted-foreground">Width controls the sloped strip, not the coastline position. {closed ? 'Reach limits edits outside the polygon; its interior is filled.' : 'Reach limits how far nearby height points can change.'}</p>
      {[
        ['curve', 'Smooth curve through nodes'],
        ['keepTileCentres', 'Preserve tile-centre land/sea'],
        [closed ? 'polygonLand' : 'flipSide', closed ? 'Polygon interior is land (off: lake)' : 'Flip sea side'],
      ].map(([key, label]) => <label key={key} className="flex items-center gap-2 text-[10px] text-muted-foreground">
        <input className="accent-current" type="checkbox" checked={options[key]} onChange={e => set({ [key]: e.target.checked })} />{label}
      </label>)}
      <p className="text-[10px] text-muted-foreground">Protected tile centres may prevent the shore from reaching the target. The preview shows these deviations.</p>
    </div>
  );
}