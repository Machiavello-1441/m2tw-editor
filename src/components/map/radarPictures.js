/**
 * Campaign radar pictures (radar_map1.tga / radar_map2.tga).
 *
 * The minimap art is built from the regions layer coloured by the owning
 * faction, with everything that is not a province painted as sea.
 */
import { getFile } from '@/lib/bigFileStore';
import { editorStorage as localStorage } from '@/lib/editorStorage';
import { getAllLayers } from '@/lib/mapLayerStore';
import { buildPoliticalStyles } from '@/components/map/politicalMapPixels';
import { parseDescrRegions, parseDescrSmFactions } from '@/components/map/stratParser';
import { getCampaignExportDraft } from '@/components/export/campaignExportDraft';

const SETTINGS_KEY = 'm2tw_radar_settings';
const SEA = [26, 48, 76];

export const RADAR_SLOTS = [
  { id: 'radar_map1', width: 250, height: 125 },
  { id: 'radar_map2', width: 500, height: 250 },
];

export function getRadarSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    if (!saved) return { enabled: true, slots: RADAR_SLOTS };
    return {
      enabled: saved.enabled !== false,
      slots: RADAR_SLOTS.map((slot, index) => {
        const stored = saved.slots?.[index] || {};
        return {
          ...slot,
          width: Math.max(16, Math.round(Number(stored.width) || slot.width)),
          height: Math.max(16, Math.round(Number(stored.height) || slot.height)),
        };
      }),
    };
  } catch {
    return { enabled: true, slots: RADAR_SLOTS };
  }
}

export function saveRadarSettings(settings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
}

/** Everything the radar needs: the regions layer, who owns each province, faction colours. */
export function radarSources() {
  const draft = getCampaignExportDraft();
  const layers = draft?.layers?.regions?.data ? draft.layers : getAllLayers();
  return {
    layer: layers?.regions || null,
    regionsData: draft?.regionsData || parseDescrRegions(getFile('m2tw_regions_raw') || ''),
    overlayItems: draft?.overlayItems || draft?.stratData?.items || [],
    factionColors: parseDescrSmFactions(getFile('m2tw_factions_file') || ''),
  };
}

export function buildRadarPixels(width, height, sources = radarSources()) {
  const out = new Uint8ClampedArray(width * height * 4);
  const { layer, regionsData, overlayItems, factionColors } = sources;

  if (!layer?.data) {
    for (let i = 0; i < width * height; i++) {
      out[i * 4] = SEA[0]; out[i * 4 + 1] = SEA[1]; out[i * 4 + 2] = SEA[2]; out[i * 4 + 3] = 255;
    }
    return out;
  }

  const styles = buildPoliticalStyles(regionsData, overlayItems, factionColors);
  const { data, width: sourceWidth, height: sourceHeight } = layer;

  for (let y = 0; y < height; y++) {
    const sourceY = Math.min(sourceHeight - 1, Math.floor(((y + 0.5) * sourceHeight) / height));
    for (let x = 0; x < width; x++) {
      const sourceX = Math.min(sourceWidth - 1, Math.floor(((x + 0.5) * sourceWidth) / width));
      const index = (sourceY * sourceWidth + sourceX) * 4;
      const key = (data[index] << 16) | (data[index + 1] << 8) | data[index + 2];
      const fill = styles.get(key)?.fill || SEA;
      const target = (y * width + x) * 4;
      out[target] = fill[0];
      out[target + 1] = fill[1];
      out[target + 2] = fill[2];
      out[target + 3] = 255;
    }
  }
  return out;
}