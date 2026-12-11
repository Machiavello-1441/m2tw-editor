/**
 * Side panel for campaign wonders: place them, set their coordinates and
 * choose how they appear on the campaign radar pictures.
 */
import React from 'react';
import { Plus, Trash2, Crosshair, MapPin, X } from 'lucide-react';
import { WONDER_COLORS } from './wonders';

const field = 'w-full rounded border border-slate-700 bg-slate-800 px-1.5 py-1 text-[11px] text-slate-200';

export default function WondersPanel({
  wonders = [], selectedId, mapW, mapH,
  onSelect, onAdd, onUpdate, onDelete,
  onDragStartWonder, onDragEndWonder, onLocate,
  onPlaceOnMap, pendingPlace, onCancelPlace,
}) {
  const selected = wonders.find(wonder => wonder.id === selectedId) || null;
  const setRadar = patch => selected && onUpdate(selected.id, { radar: { ...selected.radar, ...patch } });
  const setCoord = (axis, raw, limit) => {
    if (!selected) return;
    const max = Number(limit) > 0 ? Number(limit) - 1 : Infinity;
    const value = Math.max(0, Math.min(max, Math.round(Number(raw) || 0)));
    onUpdate(selected.id, { [axis]: value });
  };

  return (
    <div className="h-full overflow-y-auto p-2 space-y-2 text-[11px]">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-slate-200">🏛️ Campaign wonders</span>
        <span className="text-[10px] text-slate-500">{wonders.length}</span>
        <button
          onClick={onAdd}
          className="ml-auto flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/20"
        >
          <Plus className="w-3 h-3" /> New
        </button>
      </div>

      <p className="text-[10px] leading-relaxed text-slate-500">
        Drag a marker on the map, or drag a wonder from this list onto the map, to set its position.
      </p>

      {pendingPlace && (
        <div className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/20 px-2 py-1 text-[10px] font-semibold text-amber-300">
          <MapPin className="w-3 h-3" /> Click the map to place a wonder
          <button onClick={onCancelPlace} className="ml-auto text-amber-500 hover:text-amber-300" aria-label="Cancel placement">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      <div className="space-y-1">
        {wonders.length === 0 && (
          <p className="rounded border border-dashed border-slate-700 px-2 py-3 text-center text-[10px] text-slate-500">
            No wonders placed yet.
          </p>
        )}
        {wonders.map(wonder => (
          <div
            key={wonder.id}
            draggable
            onDragStart={event => {
              event.dataTransfer.setData('text/plain', wonder.id);
              event.dataTransfer.effectAllowed = 'copy';
              onDragStartWonder?.(wonder.id);
            }}
            onDragEnd={() => onDragEndWonder?.()}
            onClick={() => onSelect(wonder)}
            className={`flex cursor-grab items-center gap-1.5 rounded border px-1.5 py-1 ${
              wonder.id === selectedId
                ? 'border-amber-500/60 bg-amber-500/10'
                : 'border-slate-700 bg-slate-900/60 hover:border-slate-600'
            }`}
          >
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: wonder.radar.color }} />
            <span className="flex-1 truncate text-slate-200">{wonder.name || 'Unnamed wonder'}</span>
            <span className="font-mono text-[9px] text-slate-500">{wonder.x},{wonder.y}</span>
            <button
              onClick={event => { event.stopPropagation(); onLocate(wonder); }}
              className="text-slate-500 hover:text-slate-200" title="Centre the map on this wonder"
            >
              <Crosshair className="w-3 h-3" />
            </button>
            <button
              onClick={event => { event.stopPropagation(); onDelete(wonder.id); }}
              className="text-slate-500 hover:text-red-400" title="Delete this wonder"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        ))}
      </div>

      {selected && (
        <div className="space-y-2 rounded border border-slate-700 bg-slate-900/60 p-2">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Wonder</div>
          <label className="block space-y-0.5">
            <span className="text-[10px] text-slate-500">Name</span>
            <input value={selected.name} onChange={event => onUpdate(selected.id, { name: event.target.value })} className={field} />
          </label>
          <label className="block space-y-0.5">
            <span className="text-[10px] text-slate-500">Model (wonder model name)</span>
            <input value={selected.model} onChange={event => onUpdate(selected.id, { model: event.target.value })} className={field} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-0.5">
              <span className="text-[10px] text-slate-500">X</span>
              <input type="number" value={selected.x} onChange={event => setCoord('x', event.target.value, mapW)} className={field} />
            </label>
            <label className="block space-y-0.5">
              <span className="text-[10px] text-slate-500">Y (from bottom)</span>
              <input type="number" value={selected.y} onChange={event => setCoord('y', event.target.value, mapH)} className={field} />
            </label>
          </div>
          <button
            onClick={onPlaceOnMap}
            className="flex w-full items-center justify-center gap-1 rounded border border-slate-600 px-2 py-1 text-[10px] text-slate-300 hover:bg-slate-800"
          >
            <MapPin className="w-3 h-3" /> Pick a new position on the map
          </button>

          <div className="space-y-1.5 border-t border-slate-700 pt-2">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Radar picture</div>
            <label className="flex items-center gap-1.5 text-slate-300">
              <input type="checkbox" checked={selected.radar.map1} onChange={event => setRadar({ map1: event.target.checked })} className="accent-amber-500" />
              Show on radar_map1 (250×125)
            </label>
            <label className="flex items-center gap-1.5 text-slate-300">
              <input type="checkbox" checked={selected.radar.map2} onChange={event => setRadar({ map2: event.target.checked })} className="accent-amber-500" />
              Show on radar_map2 (500×250)
            </label>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-slate-500">Colour</span>
              <input
                type="color"
                value={selected.radar.color}
                onChange={event => setRadar({ color: event.target.value })}
                className="h-6 w-8 rounded border border-slate-700 bg-slate-800"
                aria-label="Radar colour"
              />
              {WONDER_COLORS.map(color => (
                <button
                  key={color}
                  onClick={() => setRadar({ color })}
                  className={`h-4 w-4 rounded-full border ${selected.radar.color === color ? 'border-white' : 'border-slate-700'}`}
                  style={{ background: color }}
                  aria-label={`Use ${color}`}
                />
              ))}
            </div>
            <label className="flex items-center gap-2">
              <span className="text-[10px] text-slate-500">Size</span>
              <input
                type="range" min={1} max={12} value={selected.radar.size}
                onChange={event => setRadar({ size: Number(event.target.value) })}
                className="flex-1 accent-amber-500"
              />
              <span
                className="shrink-0 rounded-sm"
                style={{ width: selected.radar.size * 2, height: selected.radar.size * 2, background: selected.radar.color }}
                aria-hidden
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}