import React from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getField, getFields, setField } from '@/components/mounts/descrMountCodec';

/** rider_offset rows plus the REx driver_offset / general_offset seats. */
export default function MountSeats({ mount, mountClassValue, onChange }) {
  const offsets = getFields(mount, 'rider_offset');
  const riders = parseInt(getField(mount, 'riders'), 10);
  const supportsDriver = ['elephant', 'chariot', 'scorpion cart'].includes(mountClassValue);
  const supportsGeneral = mountClassValue === 'elephant';

  const setOffsets = next => onChange(draftMount => {
    const indexes = draftMount.entries
      .map((item, index) => (item.kind === 'field' && item.key === 'rider_offset' ? index : -1))
      .filter(index => index >= 0);
    const insertAt = indexes.length ? indexes[0] : draftMount.entries.length;
    for (let i = indexes.length - 1; i >= 0; i--) draftMount.entries.splice(indexes[i], 1);
    const rows = next.filter(Boolean).map(value => ({ kind: 'field', key: 'rider_offset', prefix: 'rider_offset\t\t', value, tail: '' }));
    draftMount.entries.splice(insertAt, 0, ...rows);
  });

  const update = (index, value) => {
    const next = [...offsets];
    next[index] = value;
    setOffsets(next);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Rider seats {Number.isFinite(riders) && <span className="text-muted-foreground/70">({offsets.length} of {riders})</span>}
        </h4>
        <Button
          size="sm"
          variant="outline"
          className="h-6 text-[10px]"
          onClick={() => setOffsets([...offsets, '0.0, 1.0, 0.0'])}
        >
          <Plus className="w-3 h-3 mr-1" /> Seat
        </Button>
      </div>

      {offsets.length === 0 && <p className="text-[10px] text-muted-foreground">No rider_offset lines.</p>}
      {offsets.map((value, index) => (
        <div key={index} className="flex items-center gap-1">
          <span className="text-[10px] text-muted-foreground w-4">{index + 1}</span>
          <input
            value={value}
            onChange={event => update(index, event.target.value)}
            placeholder="0.0, 1.0, 0.0"
            className="flex-1 bg-muted/40 border border-border rounded px-2 py-1 text-[11px] font-mono text-foreground focus:outline-none focus:border-primary/60"
          />
          <button
            onClick={() => setOffsets(offsets.filter((_, i) => i !== index))}
            className="text-muted-foreground hover:text-destructive"
            aria-label="Remove seat"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      ))}

      {(supportsDriver || supportsGeneral) && (
        <div className="space-y-1.5 pt-1 border-t border-border">
          {supportsDriver && (
            <label className="block">
              <span className="text-[10px] text-muted-foreground">driver_offset (x, y, z[, model &lt;entry&gt;]) — adds one man per mount</span>
              <input
                value={getField(mount, 'driver_offset')}
                onChange={event => onChange(draftMount => setField(draftMount, 'driver_offset', event.target.value))}
                placeholder="0.0, 1.635, 1.45, model barb_peasant"
                className="mt-0.5 w-full bg-muted/40 border border-border rounded px-2 py-1 text-[11px] font-mono text-foreground focus:outline-none focus:border-primary/60"
              />
            </label>
          )}
          {supportsGeneral && (
            <label className="block">
              <span className="text-[10px] text-muted-foreground">general_offset (elephants only, written directly before riders)</span>
              <input
                value={getField(mount, 'general_offset')}
                onChange={event => onChange(draftMount => setField(draftMount, 'general_offset', event.target.value))}
                placeholder="0.0, 1.335, 2.25"
                className="mt-0.5 w-full bg-muted/40 border border-border rounded px-2 py-1 text-[11px] font-mono text-foreground focus:outline-none focus:border-primary/60"
              />
            </label>
          )}
        </div>
      )}
    </div>
  );
}