/**
 * M2TW coastline smoothing — the way the games' own coasts are made.
 *
 * map_heights.tga is what the engine turns into the campaign terrain: sea pixels
 * are blue (vanilla 0,0,253), land pixels are grey. The engine cuts each square
 * of four height points into two triangles and lays the water at height 0, so
 * the shore runs where the interpolated height crosses 0 — at
 * h_land / (h_land - h_water) of the way from a land point to a water point.
 * Equal heights everywhere put every crossing in the same place, which is why a
 * pixel coast can only run along the point grid and its diagonals: the staircase.
 *
 * The fix, measured on both games' own maps and done the same way by RMCE
 * (Rome and Medieval Campaign Editor), is to keep the coast as a SHAPE: each
 * height point's signed distance from the intended shore. The points near the
 * waterline follow one constant slope on both sides, so the crossing falls
 * exactly on the drawn curve and the shore follows it as a smooth line instead
 * of a staircase of tile-sized steps.
 *
 * Beyond that band: existing land keeps its height (never lowered), water stays
 * water, land the line cuts off becomes open sea, and water the line takes in
 * becomes low land that rises away from the shore. A tile's centre point never
 * changes side, so the map_regions pixel under it (region, town, port) stays
 * right.
 *
 * Based on RMCE (Rome and Medieval Campaign Editor) by Pfadfinder (Adam) -
 * https://github.com/Pfadfinder-Adam/Rome-and-Medieval-Campaign-Editor#rmce-origin-pfadfinder
 */

export const VANILLA_SEA_BLUE = 253;
export const VANILLA_MAX_LAND_HEIGHT = 7511.272;   // descr_terrain.txt max_land_height (vanilla)
export const VANILLA_MIN_SEA_HEIGHT = -3122.256;   // descr_terrain.txt min_sea_height (vanilla)

export const SHAPE_BAND = 1.5;      // points from the waterline that follow the slope
export const SHAPE_SLOPE = 118.0;   // metres a point, both sides of the waterline (4 vanilla grey steps)
export const SHAPE_RISE = 60.0;     // new land further in rises this much a point
export const INLAND_GREY = 16;      // vanilla's inland grey: the cap for new land

/** Sea pixels are blue-dominant; land pixels are greyscale. */
export function isSeaPixel(r, g, b) {
  return b > r + 40 && b > g + 40 && b > 100;
}

/** descr_terrain.txt's height scale, or the vanilla one when it is not loaded. */
export function parseTerrainHeights(text) {
  const pick = (re, fallback) => {
    const m = String(text || '').match(re);
    const v = m ? Number(m[1]) : NaN;
    return Number.isFinite(v) ? v : fallback;
  };
  return {
    maxLandHeight: pick(/max_land_height\s+(-?[\d.]+)/i, VANILLA_MAX_LAND_HEIGHT),
    minSeaHeight: pick(/min_sea_height\s+(-?[\d.]+)/i, VANILLA_MIN_SEA_HEIGHT),
  };
}

/**
 * Catmull-Rom resample of the drawn nodes into a dense curve, so the result
 * follows a smooth arc rather than the straight segments between clicks.
 */
export function smoothCurve(points, samplesPerSegment = 10) {
  if (points.length < 3) return points.slice();
  const out = [];
  const p = [points[0], ...points, points[points.length - 1]];
  for (let i = 1; i < p.length - 2; i++) {
    const p0 = p[i - 1], p1 = p[i], p2 = p[i + 1], p3 = p[i + 2];
    for (let s = 0; s < samplesPerSegment; s++) {
      const t = s / samplesPerSegment;
      const t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/** Per-pixel distance to the polyline and which side of it the pixel is on. */
function buildField(nodes, width, height, reach) {
  const dist = new Float32Array(width * height).fill(Infinity);
  const side = new Int8Array(width * height);
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i], b = nodes[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-9) continue;
    const minX = Math.max(0, Math.floor(Math.min(a.x, b.x) - reach));
    const maxX = Math.min(width - 1, Math.ceil(Math.max(a.x, b.x) + reach));
    const minY = Math.max(0, Math.floor(Math.min(a.y, b.y) - reach));
    const maxY = Math.min(height - 1, Math.ceil(Math.max(a.y, b.y) + reach));
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        let t = ((px - a.x) * dx + (py - a.y) * dy) / len2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = px - (a.x + t * dx), ey = py - (a.y + t * dy);
        const d = Math.sqrt(ex * ex + ey * ey);
        if (d > reach) continue;
        const idx = y * width + x;
        if (d < dist[idx]) {
          dist[idx] = d;
          side[idx] = dx * (py - a.y) - dy * (px - a.x) >= 0 ? 1 : -1;
        }
      }
    }
  }
  return { dist, side };
}

/**
 * Which side of the line is water, decided by sampling the existing layer on
 * both sides of the curve. +1 matches the normal (-dy, dx).
 */
function detectSeaSide(data, width, height, nodes, reach) {
  let votes = 0;
  const step = Math.max(1, Math.floor((nodes.length - 1) / 64));
  const offsets = [Math.max(SHAPE_BAND + 1, reach * 0.45), Math.max(SHAPE_BAND + 2, reach * 0.85)];
  for (let i = 0; i < nodes.length - 1; i += step) {
    const a = nodes[i], b = nodes[Math.min(nodes.length - 1, i + step)];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const nx = -dy / len, ny = dx / len;
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const sample = (off, sign) => {
      const sx = Math.round(mx + nx * off * sign), sy = Math.round(my + ny * off * sign);
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) return null;
      const j = (sy * width + sx) * 4;
      return isSeaPixel(data[j], data[j + 1], data[j + 2]);
    };
    // Only samples that find water on one side and land on the other decide.
    for (const off of offsets) {
      const plus = sample(off, 1), minus = sample(off, -1);
      if (plus === null || minus === null || plus === minus) continue;
      votes += plus ? 1 : -1;
      break;
    }
  }
  return votes >= 0 ? 1 : -1;
}

/** map_heights.tga colour nearest to a height in metres (land grey 1+, water blue 254 or less). */
export function heightColour(metres, maxLandHeight, minSeaHeight) {
  if (metres > 0) {
    const g = Math.max(1, Math.min(255, Math.round((metres * 255) / maxLandHeight)));
    return { r: g, g, b: g, land: true, grey: g };
  }
  const b = Math.max(1, Math.min(254, Math.round((metres * 255) / minSeaHeight)));
  return { r: 0, g: 0, b: 255 - b, land: false };
}

/**
 * The colour a point takes at signed distance `s` from the drawn coast
 * (land +, water -), or null when it keeps what it has.
 */
function shoreColour(s, { maxLandHeight, minSeaHeight, band, slope, wasLand, wasGrey }) {
  if (s > band) {
    // Further inland: new land rises from the shore up to vanilla's inland grey.
    const inland = (INLAND_GREY * maxLandHeight) / 255;
    const c = heightColour(Math.min(slope * band + SHAPE_RISE * (s - band), inland), maxLandHeight, minSeaHeight);
    return wasLand && wasGrey >= c.grey ? null : c;      // land already this high is never lowered
  }
  if (s < -band) {
    // Further out: water stays water, land the line cuts off becomes open sea.
    return wasLand ? { r: 0, g: 0, b: VANILLA_SEA_BLUE, land: false } : null;
  }
  // The band: one constant slope on both sides of the waterline, so the game's
  // crossing (height 0) falls exactly on the drawn coast. Land is never 0.
  const metres = s <= 0 ? slope * s : Math.max(0.5, slope * s);
  return heightColour(metres, maxLandHeight, minSeaHeight);
}

/**
 * Redraw the coast along the drawn curve.
 * Returns { data, stats } with a new pixel buffer, or null when there is
 * nothing to draw.
 */
export function applyCoastlineSmoothing({
  data, width, height, points,
  curve = true,
  band = SHAPE_BAND,
  slope = SHAPE_SLOPE,
  reach = 12,
  keepTileCentres = true,
  flipSide = false,
  maxLandHeight = VANILLA_MAX_LAND_HEIGHT,
  minSeaHeight = VANILLA_MIN_SEA_HEIGHT,
}) {
  if (!data || !width || !height || !points || points.length < 2) return null;
  const B = Math.max(0.5, Number(band) || SHAPE_BAND);
  const R = Math.max(Math.ceil(B) + 2, Math.round(Number(reach) || 12));
  const top = maxLandHeight > 0 ? maxLandHeight : VANILLA_MAX_LAND_HEIGHT;
  const low = minSeaHeight < 0 ? minSeaHeight : VANILLA_MIN_SEA_HEIGHT;

  const nodes = curve ? smoothCurve(points) : points.slice();
  const { dist, side } = buildField(nodes, width, height, R);
  const seaSign = detectSeaSide(data, width, height, nodes, R) * (flipSide ? -1 : 1);

  // Signed distance in points, positive on the land side, for the points the
  // drawn coast can reach.
  const signed = new Float32Array(width * height);
  const inside = [];
  for (let idx = 0; idx < dist.length; idx++) {
    if (!(dist[idx] <= R)) continue;
    inside.push(idx);
    signed[idx] = side[idx] === seaSign ? -dist[idx] : dist[idx];
  }
  if (!inside.length) return null;

  // A tile's centre point (the odd point of its 3 x 3 block) never changes side:
  // its map_regions pixel, town and port stay as they are, so the points round
  // it are held on the side it already has.
  let pinned = 0;
  if (keepTileCentres) {
    const pins = [];
    for (const idx of inside) {
      const x = idx % width, y = (idx / width) | 0;
      if ((x & 1) && (y & 1)) {
        const i = idx * 4;
        const wasLand = !isSeaPixel(data[i], data[i + 1], data[i + 2]);
        if ((signed[idx] > 0) !== wasLand) pins.push([x, y, wasLand]);
      }
    }
    for (const [mx, my, wasLand] of pins) {
      pinned++;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (Math.hypot(dx, dy) > 1.6) continue;
          const x = mx + dx, y = my + dy;
          if (x < 0 || y < 0 || x >= width || y >= height) continue;
          const idx = y * width + x;
          if (!(dist[idx] <= R)) continue;
          signed[idx] = wasLand ? Math.max(signed[idx], 1) : Math.min(signed[idx], -1);
        }
      }
    }
  }

  const out = new Uint8ClampedArray(data);
  let seaPixels = 0, landPixels = 0, ramped = 0;

  for (const idx of inside) {
    const s = signed[idx];
    const i = idx * 4;
    const wasLand = !isSeaPixel(data[i], data[i + 1], data[i + 2]);
    const flipped = (s > 0) !== wasLand;
    // Already on the right side and past the band: left exactly as it is.
    if (!flipped && Math.abs(s) > B) continue;
    const next = shoreColour(s, {
      maxLandHeight: top, minSeaHeight: low, band: B, slope: Number(slope) || SHAPE_SLOPE,
      wasLand, wasGrey: wasLand ? data[i] : 0,
    });
    if (!next) continue;
    if (next.r === data[i] && next.g === data[i + 1] && next.b === data[i + 2]) continue;
    out[i] = next.r; out[i + 1] = next.g; out[i + 2] = next.b; out[i + 3] = 255;
    if (wasLand && !next.land) seaPixels++;
    if (!wasLand && next.land) landPixels++;
    ramped++;
  }

  return {
    data: out,
    stats: { seaPixels, landPixels, ramped, pinned, segments: nodes.length - 1, band: B, reach: R },
  };
}