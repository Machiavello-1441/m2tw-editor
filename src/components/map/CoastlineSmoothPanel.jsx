import React, { useState } from 'react';
import { Waves, PenLine, Undo2, Trash2, Check, Brush, MapPin } from 'lucide-react';

const DEFAULTS = {
  slope: 118,
  reach: 12,
  curve: true,
  keepTileCentres: true,
  flipSide: false,
};

function Slider({ label, value, min, max, step = 1, suffix, onChange }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[9px] text-slate-500 w-16 shrink-0">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="flex-1 h-1 accent-cyan-500" />
      <span className="text-[9px] font-mono text-amber-300 w-8 text-right">{value}</span>
      {suffix && <span className="text-[8px] text-slate-600 w-6">{suffix}</span>}
    </div>
  );
}

/**
 * Vector coastline smoother: paint the coast you want on the map, then redraw
 * the heights layer along it. The painted line becomes the shoreline: the points
 * near it take one constant slope on both sides, so the game's waterline
 * (height 0) falls on the curve and the coast renders smooth instead of stepping.
 *
 * Two painters: nodes (click to add, drag to move) and a brush (hold and drag to
 * paint the coast), with an adjustable brush width that also sets the shore band.
 */
export default function CoastlineSmoothPanel({
  drawing, onToggleDrawing, points = [], onUndoPoint, onClear, onApply, status, heightsReady,
  mode = 'node', onModeChange, brush = 3, onBrushChange,
}) {
  const [opts, setOpts] = useState(DEFAULTS);
  const set = (patch) => setOpts(o => ({ ...o, ...patch }));
  const canApply = points.length >= 2 && heightsReady;
  const band = Math.max(1, brush / 2);

  return (
    <div className="border border-slate-700 rounded overflow-hidden bg-slate-900">
      <div className="flex items-center gap-2 px-2.5 py-1.5 bg-slate-800 border-b border-slate-700">
        <Waves className="w-3 h-3 text-cyan-400 shrink-0" />
        <span className="text-[10px] font-semibold text-slate-200 flex-1">Coastline Smoother</span>
        <span className="text-[9px] font-mono text-slate-500">{points.length} node{points.length === 1 ? '' : 's'}</span>
      </div>

      <div className="p-2.5 space-y-2">
        <p className="text-[9px] text-slate-500 leading-snug">
          Paint the coast you want, then apply. The painted line becomes the shoreline: the heights take one
          constant slope on both sides of it, so the game's waterline falls on the curve instead of stepping
          from point to point — the way the games' own coasts are made.
        </p>

        {/* Painter mode */}
        <div className="grid grid-cols-2 gap-1">
          {[
            { id: 'brush', label: 'Brush', Icon: Brush },
            { id: 'node', label: 'Nodes', Icon: MapPin },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              onClick={() => onModeChange?.(id)}
              className={`flex items-center justify-center gap-1.5 px-2 py-1 rounded text-[10px] font-semibold border transition-colors ${
                mode === id
                  ? 'bg-cyan-600/25 border-cyan-500/60 text-cyan-200'
                  : 'bg-slate-800 border-slate-600/50 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3 h-3" /> {label}
            </button>
          ))}
        </div>

        <button
          onClick={onToggleDrawing}
          className={`w-full flex items-center justify-center gap-1.5 px-2 py-1.5 rounded text-[10px] font-semibold border transition-colors ${
            drawing
              ? 'bg-cyan-600/30 border-cyan-500/60 text-cyan-200'
              : 'bg-slate-800 border-slate-600/60 text-slate-300 hover:text-slate-100'
          }`}
        >
          <PenLine className="w-3 h-3" />
          {drawing ? 'Stop painting' : mode === 'brush' ? 'Paint coastline' : 'Place coastline nodes'}
        </button>

        {drawing && (
          <p className="text-[9px] text-cyan-400/80 leading-snug">
            {mode === 'brush'
              ? 'Hold and drag on the map to paint the coast. The brush width sets how wide a strip of heights follows the new shore.'
              : 'Click the map to add nodes, drag a node to move it.'}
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
          <Slider label="Brush" value={brush} min={2} max={16} step={1} suffix="pts"
            onChange={(v) => onBrushChange?.(v)} />
          <Slider label="Slope" value={opts.slope} min={60} max={200} step={5} suffix="m"
            onChange={(v) => set({ slope: v })} />
          <Slider label="Reach" value={opts.reach} min={4} max={40} step={1} suffix="pts"
            onChange={(v) => set({ reach: v })} />
          <p className="text-[8px] text-slate-600 leading-snug">
            Brush: painter width, and the strip of heights reshaped along the coast (shore band {band.toFixed(1)} pts).
            Slope: metres a point, the same on land and sea. Reach: how far the painted line's verdict carries —
            land it cuts off becomes sea, water it takes in becomes low land.
          </p>
        </div>

        <div className="space-y-1 border-t border-slate-700/50 pt-1.5">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={opts.curve} onChange={(e) => set({ curve: e.target.checked })}
              className="w-3 h-3 accent-cyan-500" />
            <span className="text-[10px] text-slate-400">Smooth curve through nodes</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={opts.keepTileCentres} onChange={(e) => set({ keepTileCentres: e.target.checked })}
              className="w-3 h-3 accent-cyan-500" />
            <span className="text-[10px] text-slate-400">Keep tile centres (regions, towns, ports)</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={opts.flipSide} onChange={(e) => set({ flipSide: e.target.checked })}
              className="w-3 h-3 accent-cyan-500" />
            <span className="text-[10px] text-slate-400">Flip sea side</span>
          </label>
        </div>

        <button
          onClick={() => onApply({ ...opts, band })}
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

        <p className="text-[8px] text-slate-600 leading-snug">
          Coast method after RMCE (Rome and Medieval Campaign Editor) by Pfadfinder.
        </p>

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