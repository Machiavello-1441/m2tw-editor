import React, { useState } from 'react';
import { Plus, X, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getBlock, getField, setField, setModelPool } from '@/components/mounts/descrMountCodec';

/** REx model pool: `models { skeleton <model> \n <model> <model> … }`. */
export default function MountModelPool({ mount, modeldb, onChange }) {
  const [draft, setDraft] = useState('');
  const block = getBlock(mount);
  const single = getField(mount, 'model');
  const known = modeldb?.byName || {};
  const skeletonEntry = block?.skeleton ? known[block.skeleton.toLowerCase()] : null;

  const setPool = pool => onChange(draftMount => setModelPool(draftMount, pool));
  const togglePool = () => setPool(block
    ? null
    : { skeleton: single || '', ids: single ? [single] : [] });

  const addModel = () => {
    const name = draft.trim();
    if (!name || !block) return;
    setPool({ ...block, ids: [...block.ids, name] });
    setDraft('');
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Model</h4>
        <Button size="sm" variant={block ? 'default' : 'outline'} className="h-6 text-[10px]" onClick={togglePool}>
          {block ? 'Use a single model' : 'Use a model pool'}
        </Button>
      </div>

      {!block && (
        <>
          <input
            list="mount-model-names"
            value={single}
            onChange={event => onChange(draftMount => setField(draftMount, 'model', event.target.value))}
            placeholder="horse_heavy"
            className="w-full bg-muted/40 border border-border rounded px-2 py-1.5 text-xs font-mono text-foreground focus:outline-none focus:border-primary/60"
          />
          {single && modeldb && !known[single.toLowerCase()] && (
            <p className="text-[10px] text-amber-500">Not in battle_models.modeldb.</p>
          )}
        </>
      )}

      {block && (
        <div className="space-y-2 rounded border border-border bg-muted/20 p-2">
          <label className="block">
            <span className="text-[10px] text-muted-foreground">Skeleton model (animations, rider seat, collision scale)</span>
            <input
              list="mount-model-names"
              value={block.skeleton}
              onChange={event => setPool({ ...block, skeleton: event.target.value })}
              placeholder="horse_heavy"
              className="mt-0.5 w-full bg-background border border-border rounded px-2 py-1 text-xs font-mono text-foreground focus:outline-none focus:border-primary/60"
            />
          </label>
          {block.skeleton && modeldb && !known[block.skeleton.toLowerCase()] && (
            <p className="text-[10px] text-amber-500">No modeldb entry named {block.skeleton}.</p>
          )}

          <div className="space-y-1">
            <span className="text-[10px] text-muted-foreground">Models in the pool ({block.ids.length}/255, a repeated id doubles its odds)</span>
            <div className="max-h-40 overflow-y-auto space-y-1">
              {block.ids.map((id, index) => {
                const missing = modeldb && !known[id.toLowerCase()];
                return (
                  <div key={`${id}-${index}`} className="flex items-center gap-1">
                    <input
                      list="mount-model-names"
                      value={id}
                      onChange={event => {
                        const ids = [...block.ids];
                        ids[index] = event.target.value;
                        setPool({ ...block, ids });
                      }}
                      className={`flex-1 bg-background border rounded px-2 py-1 text-[11px] font-mono text-foreground focus:outline-none ${missing ? 'border-amber-500/60' : 'border-border'}`}
                    />
                    {missing && <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0" />}
                    <button
                      onClick={() => setPool({ ...block, ids: block.ids.filter((_, i) => i !== index) })}
                      className="text-muted-foreground hover:text-destructive"
                      aria-label={`Remove ${id}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="flex gap-1">
              <input
                list="mount-model-names"
                value={draft}
                onChange={event => setDraft(event.target.value)}
                onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addModel(); } }}
                placeholder="Add a model id"
                className="flex-1 bg-background border border-border rounded px-2 py-1 text-[11px] font-mono text-foreground focus:outline-none focus:border-primary/60"
              />
              <Button size="sm" className="h-7 px-2" onClick={addModel}>
                <Plus className="w-3 h-3" />
              </Button>
            </div>
          </div>

          <p className="text-[10px] text-muted-foreground">
            Every pool model must be rigged to the same bones as the skeleton model. At sprite distance the first model's sprite is used.
            {skeletonEntry ? ` Skeleton scale ${skeletonEntry.scale}.` : ''}
          </p>
        </div>
      )}

      <datalist id="mount-model-names">
        {Object.values(known).map(entry => <option key={entry.name} value={entry.name} />)}
      </datalist>
    </div>
  );
}