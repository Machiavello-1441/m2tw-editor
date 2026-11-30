import React from 'react';
import { victorySettlementChecks } from '@/components/map/victorySettlementCounts';

export default function VictorySettlementCheck({ winConditions, counts, includeDependents }) {
  const rows = victorySettlementChecks(winConditions, counts);
  const warnings = rows.filter(row => row.campaigns.length);
  const ordered = [...rows].sort((a, b) => Number(!!b.campaigns.length) - Number(!!a.campaigns.length) || a.faction.localeCompare(b.faction));
  return (
    <div className="space-y-1 text-[10px]" aria-live="polite">
      {warnings.length > 0 ? (
        <p role="status" className="text-destructive">
          {warnings.length} faction{warnings.length === 1 ? ' already meets' : 's already meet'} a settlement target at campaign start.
          {' '}Raise the marked targets above their starting count.
        </p>
      ) : <p className="text-muted-foreground">{rows.length ? 'All settlement targets exceed their starting counts.' : 'Load victory conditions to check the targets.'}</p>}
      <p className="text-[9px] text-muted-foreground">This checks settlement numbers; required regions and outlive conditions can still prevent victory.</p>
      <details>
        <summary className="cursor-pointer font-semibold text-foreground">Starting settlement counts ({rows.length})</summary>
        <div className="mt-1 max-h-60 space-y-1 overflow-y-auto">
          {ordered.map(row => (
            <div key={row.faction} className="rounded border border-border p-1.5">
              <div className="break-words font-semibold text-foreground">{row.faction}: {row.total} counted</div>
              <div className="text-muted-foreground">{row.owned} owned + {row.clients} client + {row.protectorates} protectorate{!includeDependents && ' (dependents excluded)'}</div>
              <div className={row.campaigns.length ? 'text-destructive' : 'text-muted-foreground'}>
                Long: {row.longTarget ?? '—'} · Short: {row.shortTarget ?? '—'}
                {row.campaigns.length > 0 && ` · ${row.campaigns.join(' and ')} target already met`}
              </div>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
