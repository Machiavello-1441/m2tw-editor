import React from 'react';
import { Button } from '@/components/ui/button';
import { Field, TextInput, NumberInput, Section } from './UnitStatRow';

const EMPTY_POOL = { level: 'default', models: [] };

export default function SoldierVariantsPanel({ unit, onChange, modeldb }) {
  const soldiers = unit.soldiers;
  const known = modeldb?.byName || {};
  const exists = name => Boolean(name) && Boolean(known[String(name).toLowerCase()]);

  const enable = () => onChange({
    ...unit,
    soldiers: {
      count: unit.soldier_num, extras: unit.soldier_extras, mass: unit.soldier_mass,
      radius: '', height: '', skeleton: unit.soldier_model,
      pools: [{ level: 'default', models: unit.soldier_model ? [unit.soldier_model] : [] }],
    },
  });
  if (!soldiers) {
    return (
      <Section title="Soldier model pool">
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          M2EX and REX can give each soldier in a unit one of several models. The <code className="font-mono">soldiers</code> block
          replaces the <code className="font-mono">soldier</code> line and the armour upgrade lines, and adds an
          <code className="font-mono"> armour N</code> pool per upgrade level.
        </p>
        <Button size="sm" className="h-8 w-full text-xs" onClick={enable}>Use a soldier pool</Button>
      </Section>
    );
  }

  const setSoldiers = changes => onChange({ ...unit, soldiers: { ...soldiers, ...changes } });
  const pools = soldiers.pools || [];
  const setPool = (index, changes) => setSoldiers({
    pools: soldiers.pools.map((pool, i) => (i === index ? { ...pool, ...changes } : pool)),
  });
  const addPool = () => {
    const levels = pools.map(pool => Number(String(pool.level).replace(/[^\d]/g, '')) || 0);
    setSoldiers({ pools: [...pools, { ...EMPTY_POOL, level: `armour ${Math.max(0, ...levels) + 1}` }] });
  };
  const missing = [
    ...(soldiers.skeleton && !exists(soldiers.skeleton) ? [`skeleton ${soldiers.skeleton}`] : []),
    ...pools.flatMap(pool => pool.models.filter(model => !exists(model))),
  ];

  return (
    <>
      <Section title="Soldier model pool">
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Every mesh must be rigged to the same bone layout as the skeleton model, or the unit's animation breaks.
        </p>
        <div className="grid grid-cols-3 gap-2">
          <Field label="unit size"><NumberInput value={soldiers.count} onChange={v => setSoldiers({ count: v })} min={4} max={100} /></Field>
          <Field label="extras"><NumberInput value={soldiers.extras} onChange={v => setSoldiers({ extras: v })} min={0} max={10} /></Field>
          <Field label="mass"><NumberInput value={soldiers.mass} onChange={v => setSoldiers({ mass: v })} min={0.1} max={5} step={0.1} /></Field>
        </div>
        <Field label="skeleton model" tooltip="Battle model whose skeleton, scale and collision the whole unit uses. It does not have to appear in a pool.">
          <TextInput value={soldiers.skeleton} onChange={v => setSoldiers({ skeleton: v })} mono placeholder="e.g. legionary" />
        </Field>
        {!soldiers.skeleton && (
          <p className="text-[10px] text-amber-500">A skeleton model is required. Until one is named the unit is written as a plain soldier line.</p>
        )}
        {soldiers.skeleton && !exists(soldiers.skeleton) && (
          <p className="text-[10px] text-amber-500">No modeldb entry named {soldiers.skeleton}. M2EX fails the unit at load.</p>
        )}
      </Section>

      {pools.map((pool, index) => (
        <Section key={index} title={`Pool: ${pool.level}`}>
          <div className="flex items-end gap-2">
            <Field label="armour level">
              <TextInput value={pool.level} onChange={v => setPool(index, { level: v })} mono placeholder="default or armour 1" />
            </Field>
            <Button
              variant="outline" size="sm" className="h-7 text-[10px]"
              disabled={pools.length <= 1}
              onClick={() => setSoldiers({ pools: pools.filter((_, i) => i !== index) })}
            >
              Remove
            </Button>
          </div>
          <Field label="models" tooltip="One modeldb entry per line. Listing a model twice gives it double the odds.">
            <textarea
              value={pool.models.join('\n')}
              onChange={e => setPool(index, { models: e.target.value.split(/[\s,]+/).filter(Boolean) })}
              rows={Math.max(3, Math.min(8, pool.models.length + 1))}
              spellCheck={false}
              className="w-full px-2 py-1 text-xs font-mono bg-background border border-border rounded focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </Field>
          {pool.models.filter(model => !exists(model)).length > 0 && (
            <p className="text-[10px] text-amber-500">
              Not in the modeldb: {pool.models.filter(model => !exists(model)).join(', ')}
            </p>
          )}
        </Section>
      ))}

      <div className="flex gap-2">
        <Button variant="outline" size="sm" className="h-8 flex-1 text-xs" onClick={addPool}>Add armour pool</Button>
        <Button
          variant="outline" size="sm" className="h-8 flex-1 text-xs"
          onClick={() => onChange({
            ...unit, soldiers: null,
            soldier_model: unit.soldier_model || soldiers.skeleton,
            soldier_num: Number(soldiers.count) || unit.soldier_num,
            soldier_extras: Number(soldiers.extras) || 0,
            soldier_mass: Number(soldiers.mass) || 1,
          })}
        >
          Back to one model
        </Button>
      </div>
      {missing.length > 0 && !modeldb && (
        <p className="text-[10px] text-muted-foreground">Load battle_models.modeldb to check the pool names.</p>
      )}
    </>
  );
}