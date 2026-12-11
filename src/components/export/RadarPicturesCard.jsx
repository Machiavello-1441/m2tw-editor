import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Radar, Download } from 'lucide-react';
import { exportTGA, downloadBlob } from '@/components/map/tgaExporter';
import { buildRadarPixels, getRadarSettings, radarSources, saveRadarSettings } from '@/components/map/radarPictures';
import { loadWonders } from '@/components/map/wonders';

function RadarPreview({ slot, pixels }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !pixels) return;
    canvas.width = slot.width;
    canvas.height = slot.height;
    canvas.getContext('2d').putImageData(new ImageData(pixels, slot.width, slot.height), 0, 0);
  }, [pixels, slot.width, slot.height]);
  return <canvas ref={ref} className="w-full rounded border border-border bg-slate-900" style={{ imageRendering: 'pixelated' }} />;
}

/** Radar art for the campaign minimap, written next to the map files on export. */
export default function RadarPicturesCard() {
  const [settings, setSettings] = useState(() => getRadarSettings());
  const [sources, setSources] = useState(null);
  const [wonders] = useState(() => loadWonders());

  useEffect(() => { setSources(radarSources()); }, []);

  const previews = useMemo(
    () => settings.slots.map(slot => buildRadarPixels(slot.width, slot.height, sources || radarSources(), wonders, slot.id)),
    [settings.slots, sources, wonders],
  );

  const update = next => { setSettings(next); saveRadarSettings(next); };
  const setSize = (index, key, value) => {
    const slots = settings.slots.map((slot, i) => (i === index ? { ...slot, [key]: Math.max(16, Math.round(Number(value) || slot[key])) } : slot));
    update({ ...settings, slots });
  };
  const download = index => {
    const slot = settings.slots[index];
    downloadBlob(exportTGA(previews[index], slot.width, slot.height), `${slot.id}.tga`);
  };

  return (
    <Card>
      <CardHeader className="p-4 pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <Radar className="w-4 h-4 text-primary" /> Radar pictures
          <label className="ml-auto flex items-center gap-1.5 text-[10px] font-normal text-muted-foreground">
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={event => update({ ...settings, enabled: event.target.checked })}
              className="accent-primary"
            />
            Write into the export
          </label>
        </CardTitle>
      </CardHeader>
      <CardContent className="p-4 pt-0 space-y-3">
        <p className="text-[11px] text-muted-foreground">
          radar_map1.tga and radar_map2.tga are the campaign minimap art. They are generated from the regions layer,
          each province in its owner's colour, and written into the campaign folder next to the map files.
          {wonders.length > 0 && ` ${wonders.length} campaign wonder${wonders.length === 1 ? '' : 's'} stamped in their own colours.`}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {settings.slots.map((slot, index) => (
            <div key={slot.id} className="space-y-1.5">
              <RadarPreview slot={slot} pixels={previews[index]} />
              <div className="flex items-center gap-1">
                <span className="text-[10px] font-mono text-foreground flex-1 truncate">{slot.id}.tga</span>
                <input
                  value={slot.width}
                  onChange={event => setSize(index, 'width', event.target.value)}
                  className="w-12 bg-muted/40 border border-border rounded px-1 py-0.5 text-[10px] font-mono text-foreground"
                  aria-label={`${slot.id} width`}
                />
                <span className="text-[10px] text-muted-foreground">×</span>
                <input
                  value={slot.height}
                  onChange={event => setSize(index, 'height', event.target.value)}
                  className="w-12 bg-muted/40 border border-border rounded px-1 py-0.5 text-[10px] font-mono text-foreground"
                  aria-label={`${slot.id} height`}
                />
                <Button size="sm" variant="outline" className="h-6 px-1.5" onClick={() => download(index)} aria-label={`Download ${slot.id}`}>
                  <Download className="w-3 h-3" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}