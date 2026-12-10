import React from 'react';
import { Button } from '@/components/ui/button';

export default function CoastlineNodeControls({ coast, heightsReady }) {
  return (
    <div className="space-y-2">
      <Button variant="outline" size="sm" className="h-7 w-full text-xs" disabled={!heightsReady || coast.loadingSource || !coast.paths.length} onClick={coast.generateNodes}>
        Generate nodes from coastline
      </Button>
      <Button variant="outline" size="sm" className="h-7 w-full text-xs" disabled={!heightsReady || coast.loadingSource || !coast.paths.length} onClick={coast.pickExisting}>
        {coast.picking ? 'Click a coastline on the map' : 'Pick another coastline'}
      </Button>
      <div className="grid grid-cols-2 gap-1">
        {['node', 'brush'].map(mode => <Button key={mode} size="sm" variant={coast.mode === mode ? 'secondary' : 'outline'} className="h-7 text-xs" onClick={() => coast.setMode(mode)}>{mode === 'node' ? 'Nodes' : 'Freehand'}</Button>)}
      </div>
      <Button variant={coast.drawing ? 'secondary' : 'outline'} size="sm" className="h-7 w-full text-xs" disabled={!heightsReady} onClick={() => coast.setDrawing(!coast.drawing)}>
        {coast.drawing ? 'Finish editing' : coast.closed ? 'Edit polygon' : 'Draw coastline'}
      </Button>
      <div className="grid grid-cols-2 gap-1">
        <Button variant="outline" size="sm" className="h-7 text-xs" disabled={coast.points.length < 3} onClick={coast.closed ? coast.openPath : coast.closePath}>{coast.closed ? 'Reopen polygon' : 'Close polygon'}</Button>
        <Button variant="outline" size="sm" className="h-7 text-xs" disabled={coast.selected == null} onClick={() => coast.deletePoint()}>Delete node</Button>
        <Button variant="outline" size="sm" className="h-7 text-xs" disabled={!coast.canUndo} onClick={coast.undoPoint}>Undo edit</Button>
        <Button variant="outline" size="sm" className="h-7 text-xs" disabled={!coast.points.length} onClick={coast.clear}>Clear path</Button>
      </div>
      <p className="text-[10px] leading-relaxed text-muted-foreground">
        {coast.mode === 'brush' ? (coast.closed ? 'Reopen the polygon before extending it freehand, or use Nodes to reshape it.' : 'Drag to trace a boundary. Switch to Nodes to refine or close it.') : 'Click to add nodes. Click the first node to close. Drag nodes to reshape; click a closed edge to insert. Shift-click an open edge to insert. Right-click a node to delete.'}
      </p>
      <p className="text-[10px] text-muted-foreground">{coast.closed ? 'Closed polygon' : 'Open coastline'}: {coast.points.length} nodes{coast.selected != null ? `, node ${coast.selected + 1} selected` : ''}. Drag a node and the coastline preview follows.</p>
    </div>
  );
}