import React from 'react';
import { Plus, Copy, Trash2, Search, Swords } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getBlock, getField, mountClass } from '@/components/mounts/descrMountCodec';

const CLASS_COLORS = {
  horse: 'bg-amber-500/15 text-amber-400',
  camel: 'bg-orange-500/15 text-orange-400',
  elephant: 'bg-rose-500/15 text-rose-400',
  chariot: 'bg-violet-500/15 text-violet-400',
  'scorpion cart': 'bg-cyan-500/15 text-cyan-400',
};

export default function MountList({ mounts, selected, search, onSearch, onSelect, onAdd, onDuplicate, onDelete }) {
  const needle = search.trim().toLowerCase();
  const visible = needle
    ? mounts.filter(mount => mount.name.toLowerCase().includes(needle) || mountClass(mount).includes(needle))
    : mounts;

  return (
    <div className="w-64 shrink-0 border-r border-border flex flex-col min-h-0">
      <div className="p-2 border-b border-border space-y-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={event => onSearch(event.target.value)}
            placeholder="Search mounts"
            className="w-full bg-muted/40 border border-border rounded pl-7 pr-2 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary/60"
          />
        </div>
        <Button size="sm" className="w-full h-7 text-[11px]" onClick={onAdd}>
          <Plus className="w-3.5 h-3.5 mr-1" /> New mount
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
        {visible.length === 0 && (
          <p className="text-[11px] text-muted-foreground px-2 py-3">
            {mounts.length ? 'No mount matches that search.' : 'No mounts loaded yet.'}
          </p>
        )}
        {visible.map(mount => {
          const cls = mountClass(mount);
          const block = getBlock(mount);
          const active = mount.name === selected;
          return (
            <button
              key={mount.name}
              onClick={() => onSelect(mount.name)}
              className={`w-full text-left rounded px-2 py-1.5 border transition-colors ${
                active ? 'bg-primary/15 border-primary/40' : 'border-transparent hover:bg-accent/50'
              }`}
            >
              <div className="flex items-center gap-1.5">
                <Swords className="w-3 h-3 shrink-0 text-muted-foreground" />
                <span className="text-xs font-medium text-foreground truncate flex-1">{mount.name}</span>
                {block && <span className="text-[9px] px-1 rounded bg-emerald-500/15 text-emerald-400 shrink-0">{block.ids.length}</span>}
              </div>
              <div className="flex items-center gap-1 mt-1">
                <span className={`text-[9px] px-1 rounded ${CLASS_COLORS[cls] || 'bg-slate-500/15 text-slate-400'}`}>{cls || 'no class'}</span>
                <span className="text-[9px] text-muted-foreground truncate">{block ? block.skeleton : getField(mount, 'model')}</span>
              </div>
            </button>
          );
        })}
      </div>

      {selected && (
        <div className="p-2 border-t border-border flex gap-1">
          <Button size="sm" variant="outline" className="flex-1 h-7 text-[11px]" onClick={onDuplicate}>
            <Copy className="w-3 h-3 mr-1" /> Duplicate
          </Button>
          <Button size="sm" variant="outline" className="h-7 px-2 text-destructive" onClick={onDelete}>
            <Trash2 className="w-3 h-3" />
          </Button>
        </div>
      )}
    </div>
  );
}