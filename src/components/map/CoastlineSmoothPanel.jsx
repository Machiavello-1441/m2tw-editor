import React from 'react';
import { Waves } from 'lucide-react';
import { Button } from '@/components/ui/button';
import CoastlineNodeControls from '@/components/map/CoastlineNodeControls';
import CoastlineSmoothSettings from '@/components/map/CoastlineSmoothSettings';

export default function CoastlineSmoothPanel({ coast, heightsReady }) {
  return (
    <section className="overflow-hidden rounded border border-border bg-card text-card-foreground">
      <div className="flex items-center gap-2 border-b border-border bg-muted px-3 py-2">
        <Waves className="h-3 w-3" /><h3 className="text-xs font-semibold">Coastline Smoother</h3>
      </div>
      <div className="space-y-3 p-3">
        <p className="text-[10px] leading-relaxed text-muted-foreground">Edit the existing heightmap shoreline or draw a new boundary. The interpolated waterline updates as the smoothing settings change, before you apply anything.</p>
        <div className="space-y-1 text-[10px]">
          <p className="text-chart-2">Solid: resulting waterline</p>
          <p className="text-chart-1">Dashed: target boundary</p>
          <p className="text-muted-foreground">Faint: current heightmap shoreline</p>
        </div>
        {heightsReady && !coast.loadingSource && !coast.paths.length && <p className="text-[10px] text-muted-foreground">No shoreline found in these heights. Draw a boundary to create one.</p>}
        <CoastlineNodeControls coast={coast} heightsReady={heightsReady} />
        <CoastlineSmoothSettings coast={coast} />
        {(coast.busy || coast.loadingSource) && <p role="status" className="text-[10px] text-muted-foreground">{coast.loadingSource ? 'Tracing the heightmap waterline…' : 'Updating smoothing preview…'}</p>}
        {coast.result && <p className="text-[10px] text-muted-foreground">Preview: {coast.result.stats.ramped} changed points{coast.result.stats.pinned ? `, ${coast.result.stats.pinned} protected tile centres` : ''}. No changes saved yet.</p>}
        <Button size="sm" className="h-8 w-full text-xs" disabled={!coast.result || coast.busy || !heightsReady} onClick={coast.apply}>Apply preview to heights</Button>
        <Button variant="outline" size="sm" className="h-8 w-full text-xs" disabled={!heightsReady || coast.savingPng} onClick={coast.savePng}>
          {coast.savingPng ? 'Writing PNG…' : 'Save map_heights_ex.png (M2EX)'}
        </Button>
        <p className="text-[10px] text-muted-foreground">Saves the current heights as a 16-bit PNG for M2EX mods. Untouched points keep their original 16-bit samples when the map has them.</p>
        {coast.status && <p role={coast.status.tone === 'error' ? 'alert' : 'status'} className={coast.status.tone === 'error' ? 'text-[10px] text-destructive' : 'text-[10px] text-foreground'}>{coast.status.text}</p>}
        <p className="text-[9px] text-muted-foreground">Workflow inspired by RMCE (Rome and Medieval Campaign Editor), Pfadfinder.</p>
      </div>
    </section>
  );
}