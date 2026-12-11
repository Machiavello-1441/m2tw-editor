import React from 'react';
import { Button } from '@/components/ui/button';
export default function CoastlineSmoothPanel({ coast, heightsReady }) {
  return <section className="space-y-3 rounded border border-border bg-card p-3 text-card-foreground">
    <h3 className="text-xs font-semibold">Coastline editor</h3>
    <div className="grid grid-cols-2 gap-1">{[['node','Edit nodes'],['land','Add land'],['sea','Add sea'],['smooth','Smooth only']].map(([mode,label]) =>
      <Button key={mode} size="sm" variant={coast.mode === mode ? 'secondary' : 'outline'} disabled={!heightsReady} onClick={() => coast.setMode(mode)}>{label}</Button>)}</div>
    {coast.mode === 'node' ? <>
      <p className="text-xs text-muted-foreground">Each existing shoreline has its own nodes. Drag a node to push or pull the coast. Click between nodes to insert one. Select a node and press Delete to remove it.</p>
      <p className="text-xs text-muted-foreground">{coast.paths.length} shorelines. Clicking or inserting a node does not change the map.</p>
      <Button variant="outline" size="sm" disabled={!coast.selected} onClick={coast.deletePoint}>Delete selected node</Button>
    </> : <>
      <label className="flex items-center gap-2 text-xs">Radius <input aria-label="Coast brush radius" type="range" min="1" max="24" value={coast.brush} onChange={e => coast.setBrush(Number(e.target.value))}/>{coast.brush} points</label>
      <p className="text-xs text-muted-foreground">{coast.mode === 'smooth' ? 'Hold or drag over the coast to ease corners and small bays. Longer strokes smooth more.' : `Drag to add ${coast.mode}. The opposite side of the coast is retained outside the brush.`}</p>
    </>}
    <Button variant="outline" size="sm" onClick={() => coast.setDrawing(!coast.drawing)}>{coast.drawing ? 'Pan map' : 'Resume editing'}</Button>
    <div className="flex gap-1"><Button size="sm" variant="outline" disabled={!coast.canUndo} onClick={coast.undoPoint}>Undo edit</Button><Button size="sm" variant="outline" disabled={!coast.hasChanges && !coast.canUndo} onClick={coast.clear}>Discard preview</Button></div>
    {(coast.loadingSource || coast.busy) && <p role="status" className="text-xs">{coast.loadingSource ? 'Finding shorelines…' : 'Updating preview…'}</p>}
    {coast.result && <p className="text-xs text-muted-foreground">Preview: {coast.result.stats.ramped} height changes{coast.result.stats.pinned ? `, ${coast.result.stats.pinned} protected tiles` : ''}.</p>}
    <Button className="w-full" size="sm" disabled={!coast.result || coast.busy || !heightsReady} onClick={coast.apply}>Apply coastline changes</Button>
    <div className="space-y-2 border-t border-border pt-2">
      <label className="block text-xs">Replace heights from map_heights.hgt<input className="block w-full text-xs" type="file" accept=".hgt" disabled={!heightsReady} onChange={e => { coast.loadHgt(e.target.files?.[0]); e.target.value = ''; }}/></label>
      <Button variant="outline" size="sm" className="w-full" disabled={!heightsReady} onClick={coast.saveHgt}>Save precise map_heights.hgt</Button>
      <Button variant="outline" size="sm" className="w-full" disabled={!heightsReady} onClick={coast.savePng}>Save map_heights_ex.png (M2EX)</Button>
      <p className="text-[10px] text-muted-foreground">Apply first. Keep the HGT beside the exported map_heights.tga.</p>
      <p className="text-[10px] text-muted-foreground">{coast.heightOnly ? 'Height-only editing: load regions, ground and campaign objects to synchronize terrain tiles and protect occupied locations.' : 'Region tiles and ground follow the coast. Occupied tiles and river features are protected.'}</p>
    </div>
    {(coast.error || coast.status) && <p role={coast.error || coast.status?.tone === 'error' ? 'alert' : 'status'} className="text-xs">{coast.error || coast.status.text}</p>}
    <p className="text-[9px] text-muted-foreground">Based on RMCE (Rome and Medieval Campaign Editor) by Pfadfinder (Adam).</p>
  </section>;
}
