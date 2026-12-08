import React, { useState } from 'react';
import { Waves, PenLine, Undo2, Trash2, Check } from 'lucide-react';

const DEFAULTS = {
  bandWidth: 6,
  coastBlue: 255,
  deepBlue: 235,
  fillLand: false,
  landValue: 1,
  curve: true,
  flipSide: false,
};

function Swatch({ blue }) {
  return (
    <span
      className="inline-block w-3.5 h-3.5 rounded border border-white/20 shrink-0"
      style={{ background: `rgb(0,0,${blue})` }}
    />
  );
}

function Slider({ label, value, min, max, onChange, swatch }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[9px] text-slate-500 w-16 shrink-0">{label}</span>
      <input type="range" min={min} max={max} value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="flex-1 h-1 accent-cyan-500" />
      {swatch && <Swatch blue={value} />}
      <span className="text-[9px] font-mono text-amber-300 w-6 text-right">{value}</span>
    </div>
  );
}

/**
 * Vector coastline smoother: draw the coast you want on the map, then repaint
 * the heights layer along it with a blue depth ramp (and optionally low land on
 * the other side) so the engine renders a smooth coastline.
 */
export default function CoastlineSmoothPanel({
  drawing, onToggleDrawing, points = [], onUndoPoint, onClear, onApply, status, heightsReady,
}) {
  const [opts, setOpts] = useState(DEFAULTS);
  const set = (patch) => setOpts(o => ({ ...o, ...patch }));
  const canApply = points.length >= 2 && heightsReady;

  return (
    <div className="border border-slate-700 rounded overflow-hidden bg-slate-900">
      <div className="flex items-center gap-2 px-2.5 py-1.5 bg-slate-800 border-b border-slate-700">
        <Waves className="w-3 h-3 text-cyan-400 shrink-0" />
        <span className="text-[10px] font-semibold text-slate-200 flex-1">Coastline Smoother</span>
        <span className="text-[9px] font-mono text-slate-500">{points.length} node{points.length === 1 ? '' : 's'}</span>
      </div>

      <div className="p-2.5 space-y-2">
        <p className="text-[9px] text-slate-500 leading-snug">
          Draw the coast you want, then apply. The drawn line becomes the shoreline and a band of blue
          sea pixels ramps from the coast tone to the open-sea tone, pulling the terrain down so the
          coast renders as a smooth curve instead of a pixel staircase.
        </p>

        <button
          onClick={onToggleDrawing}
          className={`w-full flex items-center justify-center gap-1.5 px-2 py-1.5 rounded text-[10px] font-semibold border transition-colors ${
            drawing
              ? 'bg-cyan-600/30 border-cyan-500/60 text-cyan-200'
              : 'bg-slate-800 border-slate-600/60 text-slate-300 hover:text-slate-100'
          }`}
        >
          <PenLine className="w-3 h-3" />
          {drawing ? 'Stop drawing' : 'Draw coastline'}
        </button>

        {drawing && (
          <p className="text-[9px] text-cyan-400/80 leading-snug">
            Click the map to add nodes, drag a node to move it.
          </p>
        )}

        <div className="flex gap-1.5">
          <button onClick={onUndoPoint} disabled={!points.length}
            className="flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded text-[10px] border border-slate-600/50 text-slate-400 hover:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed">
            <Undo2 className="w-3 h-3" /> Undo node
          </button>
          <button onClick={onClear} disabled={!points.length}
            className="flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded text-[10px] border border-slate-600/50 text-slate-400 hover:text-red-400 disabled:opacity-40 disabled:cursor-not-allowed">
            <Trash2 className="w-3 h-3" /> Clear
          </button>
        </div>

        <div className="space-y-1.5 border-t border-slate-700/50 pt-1.5">
          <Slider label="Band (px)" value={opts.bandWidth} min={1} max={24}
            onChange={(v) => set({ bandWidth: v })} />
          <Slider label="Coast tone" value={opts.coastBlue} min={180} max={255} swatch
            onChange={(v) => set({ coastBlue: v })} />
          <Slider label="Open-sea" value={opts.deepBlue} min={180} max={255} swatch
            onChange={(v) => set({ deepBlue: v })} />
          <p className="text-[8px] text-slate-600 leading-snug">
            Vanilla sea is <span className="font-mono">0,0,253</span>; keep the open-sea tone near it and the
            coast tone brighter for the strongest smoothing.
          </p>
        </div>

        <div className="space-y-1 border-t border-slate-700/50 pt-1.5">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={opts.curve} onChange={(e) => set({ curve: e.target.checked })}
              className="w-3 h-3 accent-cyan-500" />
            <span className="text-[10px] text-slate-400">Smooth curve through nodes</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={opts.fillLand} onChange={(e) => set({ fillLand: e.target.checked })}
              className="w-3 h-3 accent-cyan-500" />
            <span className="text-[10px] text-slate-400">Fill land side (push the coast outward)</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={opts.flipSide} onChange={(e) => set({ flipSide: e.target.checked })}
              className="w-3 h-3 accent-cyan-500" />
            <span className="text-[10px] text-slate-400">Flip sea side</span>
          </label>
        </div>

        <button
          onClick={() => onApply(opts)}
          disabled={!canApply}
          className={`w-full flex items-center justify-center gap-1.5 px-2 py-1.5 rounded text-[10px] font-semibold border transition-colors ${
            canApply
              ? 'bg-green-700/80 border-green-500/60 text-green-100 hover:bg-green-700'
              : 'border-slate-700/40 text-slate-600 cursor-not-allowed opacity-50'
          }`}
        >
          <Check className="w-3 h-3" /> Apply to heights
        </button>

        {!heightsReady && (
          <p className="text-[9px] text-amber-400/80">Load map_heights.tga to smooth its coast.</p>
        )}

        {status && (
          <p
            role={status.tone === 'error' ? 'alert' : 'status'}
            className={`text-[9px] leading-snug px-2 py-1 rounded border ${
              status.tone === 'error'
                ? 'bg-red-900/20 border-red-600/30 text-red-400'
                : 'bg-green-900/20 border-green-600/30 text-green-400'
            }`}
          >
            {status.text}
          </p>
        )}
      </div>
    </div>
  );
}