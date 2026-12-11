import { encodeHeightsExPng } from '@/components/map/heightsEx';
import { encodeGrey16Png } from '@/lib/pngGrey16';
import { isSeaPixel, colourAtHeight, parseTerrainHeights } from '@/components/map/coastlineSmoothing';
import { editorSessionStorage } from '@/lib/editorStorage';

/**
 * map_heights_ex.png for M2EX. A layer loaded with its 16-bit companion keeps
 * every untouched sample exactly as stored; otherwise the 8-bit heights are
 * widened to 16 bits (land from red, water from blue, as the TGA encodes them).
 */
export async function heightsExPngBlob(layer) {
  if (!layer?.data || !layer.width || !layer.height) return null;
  const preserved = await encodeHeightsExPng(layer);
  if (preserved) return new Blob([preserved], { type: 'image/png' });
  const pixels = layer.width * layer.height;
  const samples = new Uint16Array(pixels);
  const terrain = parseTerrainHeights(editorSessionStorage.getItem('m2tw_terrain_raw'));
  for (let i = 0; i < pixels; i++) {
    const r = layer.data[i * 4], g = layer.data[i * 4 + 1], b = layer.data[i * 4 + 2];
    samples[i] = (isSeaPixel(r, g, b) ? b : r) * 257;
    const exact = layer.heightValues?.[i];
    if (Number.isFinite(exact) && colourAtHeight(exact, terrain).every((c,k) => c === layer.data[i*4+k])) {
      const continuous = exact > 0 ? exact * 255 / terrain.maxLandHeight : 255 - exact * 255 / terrain.minSeaHeight;
      samples[i] = Math.max(0, Math.min(65535, Math.round(continuous * 257)));
    }
  }
  const bytes = await encodeGrey16Png(layer.width, layer.height, samples);
  return bytes ? new Blob([bytes], { type: 'image/png' }) : null;
}
