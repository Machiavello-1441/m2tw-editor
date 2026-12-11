/**
 * M2EX 16-bit heightmaps (`map_heights_ex.png`).
 *
 * M2EX saves campaign heights losslessly in a 16-bit greyscale PNG next to the
 * classic 8-bit map_heights.tga; the PNG wins in game, and the 8-bit TGA is what
 * produced terracing and the "coastal glitch" maps. This editor still works on
 * 8-bit layer pixels, so the 16-bit file is kept beside the layer:
 *
 *  - reading it gives the exact heights the game will use, and
 *  - writing it back keeps every pixel the user did not touch at full precision.
 *
 * The 8-bit ↔ 16-bit scale of a map is not fixed (it depends on the map's own
 * height range and on how sea depth is stored), so it is measured from the
 * imported file itself and only edited pixels are re-derived through it.
 */
import { decodeGrey16Png, encodeGrey16Png } from '@/lib/pngGrey16';

/** Keep deep-blue samples from wider coastline ramps classified as water. */
export { isSeaPixel } from '@/components/map/coastlineSmoothing';
import { isSeaPixel } from '@/components/map/coastlineSmoothing';
import { parseTerrainHeights } from '@/components/map/coastlineSmoothing';
import { colourAtHeight } from '@/components/map/coastlineSmoothing';
import { editorSessionStorage } from '@/lib/editorStorage';

const clamp8 = value => (value < 0 ? 0 : value > 255 ? 255 : value);
const clamp16 = value => (value < 0 ? 0 : value > 65535 ? 65535 : value);

function lineFit(count, sumX, sumY, sumXX, sumXY, fallbackSlope) {
  if (count < 32) return { a: fallbackSlope, c: 0 };
  const denom = count * sumXX - sumX * sumX;
  const meanY = sumY / count;
  const meanX = sumX / count;
  if (Math.abs(denom) < 1e-6) return { a: fallbackSlope, c: meanY - fallbackSlope * meanX };
  const slope = (count * sumXY - sumX * sumY) / denom;
  if (!Number.isFinite(slope) || slope <= 0.5) return { a: fallbackSlope, c: meanY - fallbackSlope * meanX };
  return { a: slope, c: meanY - slope * meanX };
}

/** Measures how this map's 8-bit TGA values map onto its 16-bit samples. */
function fitScale(samples, data) {
  let landN = 0, landX = 0, landY = 0, landXX = 0, landXY = 0;
  let seaN = 0, seaX = 0, seaY = 0, seaXX = 0, seaXY = 0;
  const pixels = Math.min(samples.length, data.length / 4);
  for (let i = 0; i < pixels; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const y = samples[i];
    if (isSeaPixel(r, g, b)) {
      seaN++; seaX += b; seaY += y; seaXX += b * b; seaXY += b * y;
    } else {
      landN++; landX += r; landY += y; landXX += r * r; landXY += r * y;
    }
  }
  const land = lineFit(landN, landX, landY, landXX, landXY, 257);
  const sea = seaN >= 32 ? lineFit(seaN, seaX, seaY, seaXX, seaXY, land.a) : { a: land.a, c: land.c };
  return { land, sea };
}

/** The 8-bit value a stored 16-bit sample corresponds to. */
function quantize(sample, fit) {
  return clamp8(Math.round((sample - fit.c) / fit.a));
}

/** The 16-bit sample for an 8-bit layer value. */
function toSample(value, fit) {
  return clamp16(Math.round(fit.a * value + fit.c));
}

/** Read map_heights_ex.png into { width, height, samples }. */
export async function readHeightsEx(buffer) {
  return decodeGrey16Png(buffer);
}

/** Attach a decoded 16-bit heightmap to an 8-bit heights layer. */
export function attachHeightsEx(layer, ex) {
  if (!layer?.data || !ex?.samples?.length) return layer;
  if (ex.width !== layer.width || ex.height !== layer.height) return layer;
  if (ex.samples.length !== layer.width * layer.height) return layer;
  return { ...layer, heightsEx: { samples: ex.samples, fit: fitScale(ex.samples, layer.data) } };
}

// A 16-bit file can arrive before its TGA (folder imports are not ordered).
let pending = null;

export function stashHeightsEx(ex) {
  pending = ex || null;
}

export function takePendingHeightsEx(width, height) {
  const ex = pending;
  if (!ex || ex.width !== width || ex.height !== height) return null;
  pending = null;
  return ex;
}

export function clearPendingHeightsEx() {
  pending = null;
}

/**
 * Rebuild the 16-bit PNG for a heights layer: untouched pixels keep their exact
 * stored sample, edited ones are re-derived from the 8-bit layer value.
 */
export async function encodeHeightsExPng(layer) {
  const ex = layer?.heightsEx;
  if (!ex?.samples || !layer.data) return null;
  const pixels = layer.width * layer.height;
  if (ex.samples.length !== pixels) return null;
  const out = new Uint16Array(pixels);
  const data = layer.data;
  const terrain = parseTerrainHeights(editorSessionStorage.getItem('m2tw_terrain_raw'));
  for (let i = 0; i < pixels; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const sea = isSeaPixel(r, g, b);
    const fit = sea ? ex.fit.sea : ex.fit.land;
    const value = sea ? b : r;
    const sample = ex.samples[i];
    out[i] = quantize(sample, fit) === value ? sample : toSample(value, fit);
    const exact = layer.heightValues?.[i];
    const decoded = sea ? (255 - b) * terrain.minSeaHeight / 255 : r * terrain.maxLandHeight / 255;
    if (Number.isFinite(exact) && Math.abs(exact - decoded) > 1e-7 && colourAtHeight(exact, terrain).every((c, k) => c === data[i * 4 + k])) {
      const continuous = sea ? 255 - exact * 255 / terrain.minSeaHeight : exact * 255 / terrain.maxLandHeight;
      out[i] = toSample(continuous, fit);
    }
  }
  return encodeGrey16Png(layer.width, layer.height, out);
}
