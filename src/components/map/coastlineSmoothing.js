/**
 * M2TW coastline smoothing.
 *
 * map_heights.tga is what the engine uses for both the coastline and the
 * campaign terrain heights: sea pixels are blue (vanilla 0,0,253), land pixels
 * are greyscale. Because the terrain mesh is built from those pixels, a hard
 * blue/grey boundary produces the staircase of "triangular projections" the
 * campaign map shows along every coast.
 *
 * The fix mappers use is to soften that boundary with a band of blue pixels
 * whose value ramps between the coast tone and the open-sea tone: the terrain
 * then has a gradual slope, which pulls the coast down and lets the engine
 * draw it as a smooth curve instead of a pixel staircase.
 *
 * This module turns a drawn vector coastline (points in heights-layer pixels)
 * into that band: everything on the sea side of the line becomes shallow blue,
 * ramping from `coastBlue` right on the line to `deepBlue` at `bandWidth`
 * pixels out. Optionally the land side of the band is filled with low land so
 * the vector can also push the coast outward.
 */

export const VANILLA_SEA_BLUE = 253;

/** Sea pixels are blue-dominant; land pixels are greyscale. */
export function isSeaPixel(r, g, b) {
  return b > r + 40 && b > g + 40 && b > 100;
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
function buildField(nodes, width, height, band) {
  const dist = new Float32Array(width * height).fill(Infinity);
  const side = new Int8Array(width * height);
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i], b = nodes[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-9) continue;
    const minX = Math.max(0, Math.floor(Math.min(a.x, b.x) - band));
    const maxX = Math.min(width - 1, Math.ceil(Math.max(a.x, b.x) + band));
    const minY = Math.max(0, Math.floor(Math.min(a.y, b.y) - band));
    const maxY = Math.min(height - 1, Math.ceil(Math.max(a.y, b.y) + band));
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        let t = ((px - a.x) * dx + (py - a.y) * dy) / len2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = px - (a.x + t * dx), ey = py - (a.y + t * dy);
        const d = Math.sqrt(ex * ex + ey * ey);
        if (d > band) continue;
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
 * Which side of the line is water, decided by sampling the existing layer just
 * off the line on both sides. +1 matches the normal (-dy, dx).
 */
function detectSeaSide(data, width, height, nodes, band) {
  let votes = 0;
  const step = Math.max(1, Math.floor((nodes.length - 1) / 64));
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
    for (const off of [band + 2, band + 4, band + 8]) {
      const plus = sample(off, 1), minus = sample(off, -1);
      if (plus === null || minus === null || plus === minus) continue;
      votes += plus ? 1 : -1;
      break;
    }
  }
  return votes >= 0 ? 1 : -1;
}

/**
 * Paint the smoothing band along the drawn coastline.
 * Returns { data, stats } with a new pixel buffer, or null when there is
 * nothing to draw.
 */
export function applyCoastlineSmoothing({
  data, width, height, points,
  bandWidth = 6,
  coastBlue = 255,
  deepBlue = 235,
  fillLand = false,
  landValue = 1,
  curve = true,
  flipSide = false,
}) {
  if (!data || !width || !height || !points || points.length < 2) return null;
  const band = Math.max(1, Math.round(bandWidth));
  const nodes = curve ? smoothCurve(points) : points.slice();
  const { dist, side } = buildField(nodes, width, height, band);
  const seaSign = detectSeaSide(data, width, height, nodes, band) * (flipSide ? -1 : 1);

  const coast = Math.max(0, Math.min(255, Math.round(coastBlue)));
  const deep = Math.max(0, Math.min(255, Math.round(deepBlue)));
  const land = Math.max(0, Math.min(255, Math.round(landValue)));
  const out = new Uint8ClampedArray(data);
  let seaPixels = 0, landPixels = 0;

  for (let idx = 0; idx < dist.length; idx++) {
    const d = dist[idx];
    if (!(d <= band)) continue;
    const i = idx * 4;
    const wasSea = isSeaPixel(data[i], data[i + 1], data[i + 2]);
    if (side[idx] === seaSign) {
      const blue = Math.round(coast + (deep - coast) * (d / band));
      if (!wasSea) seaPixels++;
      out[i] = 0; out[i + 1] = 0; out[i + 2] = blue; out[i + 3] = 255;
    } else if (fillLand) {
      if (!wasSea && data[i] === land && data[i + 1] === land && data[i + 2] === land) continue;
      if (wasSea) landPixels++;
      out[i] = land; out[i + 1] = land; out[i + 2] = land; out[i + 3] = 255;
    }
  }

  return { data: out, stats: { seaPixels, landPixels, segments: nodes.length - 1, band } };
}