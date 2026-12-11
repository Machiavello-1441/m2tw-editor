// Consolidated RMCE coastline engine, height serialization and local node deformation.
export const VANILLA_SEA_BLUE = 253;
export const VANILLA_MAX_LAND_HEIGHT = 7511.272;   // descr_terrain.txt max_land_height (vanilla)
export const VANILLA_MIN_SEA_HEIGHT = -3122.256;   // descr_terrain.txt min_sea_height (vanilla)

export const SHAPE_BAND = 1.5;      // points from the waterline that follow the slope
export const SHAPE_SLOPE = 118.0;   // metres a point, both sides of the waterline (4 vanilla grey steps)
export const SHAPE_RISE = 60.0;     // new land further in rises this much a point
export const INLAND_GREY = 16;      // vanilla's inland grey: the cap for new land

/** Sea pixels are blue-dominant; land pixels are greyscale. */
export function isSeaPixel(r, g, b) {
  // Heightmaps encode water in blue, including deep water with a low blue value.
  return b > r && b > g;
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


// Based on RMCE (Rome and Medieval Campaign Editor) by Pfadfinder (Adam) - https://github.com/Pfadfinder-Adam/Rome-and-Medieval-Campaign-Editor#rmce-origin-pfadfinder
// Height samples remain in metres until export; the TGA is only their colour representation.
export const roundEven = value => {
  const n = Math.floor(value), f = value - n;
  return f === 0.5 ? n + (n % 2) : Math.round(value);
};
export function colourAtHeight(m, terrain) {
  if (m > 0) { const g = Math.max(1, Math.min(255, roundEven(m * 255 / terrain.maxLandHeight))); return [g, g, g]; }
  return [0, 0, 255 - Math.max(1, Math.min(254, roundEven(m * 255 / terrain.minSeaHeight)))];
}
export function heightValues(layer, terrain) {
  const out = new Float64Array(layer.width * layer.height), { data } = layer;
  for (let i = 0; i < out.length; i++) {
    const j = i * 4, land = data[j] === data[j + 1] && data[j] === data[j + 2];
    const decoded = land ? Math.max(1, data[j] * terrain.maxLandHeight / 255) : (255 - data[j + 2]) * terrain.minSeaHeight / 255;
    const saved = layer.heightValues?.[i];
    const c = Number.isFinite(saved) ? colourAtHeight(saved, terrain) : null;
    out[i] = c && c.every((v, k) => v === data[j + k]) ? saved : decoded;
  }
  return out;
}
export function encodeHeightsHgt(layer, terrain) {
  const values = heightValues(layer, terrain), bytes = new ArrayBuffer(8 + values.length * 4), view = new DataView(bytes);
  view.setUint32(0, layer.width, true); view.setUint32(4, layer.height, true);
  for (let y = 0; y < layer.height; y++) for (let x = 0; x < layer.width; x++)
    view.setFloat32(8 + (y * layer.width + x) * 4, values[(layer.height - 1 - y) * layer.width + x], true);
  return new Blob([bytes], { type: 'application/octet-stream' });
}
export function decodeHeightsHgt(bytes, layer) {
  const v = new DataView(bytes), n = layer.width * layer.height;
  if (bytes.byteLength !== 8 + n * 4 || v.getUint32(0, true) !== layer.width || v.getUint32(4, true) !== layer.height)
    throw new Error('The HGT dimensions do not match the loaded heightmap.');
  const values = new Float64Array(n);
  for (let y = 0; y < layer.height; y++) for (let x = 0; x < layer.width; x++) {
    const m = v.getFloat32(8 + (y * layer.width + x) * 4, true);
    if (!Number.isFinite(m)) throw new Error('The HGT contains invalid heights.');
    values[(layer.height - 1 - y) * layer.width + x] = m;
  }
  return values;
}

// Required Notice: Copyright (C) 2026 Pfadfinder (Adam) - RMCE (Rome and Medieval Campaign Editor) - https://github.com/Pfadfinder-Adam/Rome-and-Medieval-Campaign-Editor#rmce-origin-pfadfinder
// Shape brush mathematics adapted from RMCE 0.35.5 terrain.ShapeCoast.
// License: https://polyformproject.org/licenses/perimeter/1.0.1/

const BAND = 1.5, SLOPE = 118, RISE = 60;
const distance = (p, a, b) => {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
};
const kernel = [];
for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) kernel.push([x, y, Math.exp(-(x * x + y * y) / 2)]);

/** Internal coordinates match RMCE: integer height samples, bottom-up rows. */
export class CoastlineShapeEngine {
  constructor(layer, terrain, settleTiles = null) {
    this.width = layer.width; this.height = layer.height;
    this.data = new Uint8ClampedArray(layer.data);
    this.values = heightValues(layer, terrain);
    this.terrain = terrain; this.settleTiles = settleTiles;
    this.changed = new Set(); this.landPixels = new Set(); this.seaPixels = new Set(); this.pinned = new Set();
  }
  index(x, y) { return x >= 0 && y >= 0 && x < this.width && y < this.height ? (this.height - 1 - y) * this.width + x : -1; }
  metres(x, y) { const i = this.index(x, y); return i < 0 ? null : this.values[i]; }
  segments(x0, y0, x1, y1) {
    const out = [];
    const triangle = points => {
      const hits = [];
      for (let i = 0; i < 3; i++) {
        const a = points[i], b = points[(i + 1) % 3];
        if ((a.m > 0) === (b.m > 0)) continue;
        const t = a.m / (a.m - b.m);
        hits.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
      if (hits.length === 2) out.push(hits);
    };
    for (let y = Math.max(0, y0); y < Math.min(this.height - 1, y1); y++) for (let x = Math.max(0, x0); x < Math.min(this.width - 1, x1); x++) {
      const a = { x, y, m: this.metres(x, y) }, b = { x: x + 1, y, m: this.metres(x + 1, y) };
      const c = { x, y: y + 1, m: this.metres(x, y + 1) }, d = { x: x + 1, y: y + 1, m: this.metres(x + 1, y + 1) };
      if ([b, c, d].every(p => (p.m > 0) === (a.m > 0))) continue;
      triangle([a, b, d]); triangle([a, d, c]);
    }
    return out;
  }
  field(cx, cy, reach, cap) {
    const x0 = Math.floor(cx - reach), x1 = Math.ceil(cx + reach), y0 = Math.floor(cy - reach), y1 = Math.ceil(cy + reach);
    const g = Math.ceil(cap + 0.75), cells = new Map(), out = new Map();
    for (const seg of this.segments(x0 - g, y0 - g, x1 + g, y1 + g)) {
      const key = `${Math.floor((seg[0].x + seg[1].x) / 2)},${Math.floor((seg[0].y + seg[1].y) / 2)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(seg);
    }
    for (let y = Math.max(0, y0); y <= Math.min(this.height - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(this.width - 1, x1); x++) {
      let best = cap;
      for (let a = x - g; a <= x + g; a++) for (let b = y - g; b <= y + g; b++)
        for (const seg of cells.get(`${a},${b}`) || []) best = Math.min(best, distance({ x, y }, ...seg));
      out.set(this.index(x, y), this.metres(x, y) > 0 ? best : -best);
    }
    return out;
  }
  point(index) { return { x: index % this.width, y: this.height - 1 - Math.floor(index / this.width) }; }
  fromFraction(p) {
    const stable = v => Math.abs(v - Math.round(v)) < 1e-12 ? Math.round(v) : v;
    return { x: stable(p.fx * this.width - 0.5), y: stable(this.height - 0.5 - p.fy * this.height) };
  }
  brush(stroke) {
    const a = this.fromFraction(stroke.a), b = this.fromFraction(stroke.b || stroke.a);
    const r = Math.max(stroke.mode === 'smooth' ? 1 : 0.5, stroke.radius);
    const old = stroke.mode === 'smooth' ? this.field(b.x, b.y, r + BAND + 3, BAND + 2.5)
      : this.field((a.x + b.x) / 2, (a.y + b.y) / 2, r + Math.hypot(b.x - a.x, b.y - a.y) / 2 + BAND + 1, BAND + 0.5);
    const next = new Map(old);
    for (const [index, s] of old) {
      const p = this.point(index);
      if (stroke.mode === 'smooth') {
        const d = Math.hypot(p.x - b.x, p.y - b.y);
        if (d > r + 0.5 || Math.abs(s) > BAND + 0.5) continue;
        let num = 0, den = 0;
        for (const [dx, dy, w] of kernel) {
          const q = old.get(this.index(p.x + dx, p.y + dy));
          if (q !== undefined) { num += w * q; den += w; }
        }
        next.set(index, s + 0.5 * Math.min(1, r + 0.5 - d) * (num / den - s));
      } else {
        const d = r - distance(p, a, b);
        next.set(index, stroke.mode === 'land' ? Math.max(s, d) : Math.min(s, -d));
      }
    }
    this.settle(old, next);
  }
  settle(old, next) {
    this.settleTiles?.(this, old, next);
    for (const [index, s] of next) {
      const o = old.get(index), flip = (s > 0) !== (o > 0);
      if (!flip && (Math.abs(s - o) < 0.02 || Math.abs(s) > BAND)) continue;
      const j = index * 4, was = [this.data[j], this.data[j + 1], this.data[j + 2]], land = was[0] === was[1] && was[1] === was[2];
      let c, m;
      if (s > BAND) {
        c = colourAtHeight(Math.min(SLOPE * BAND + RISE * (s - BAND), 16 * this.terrain.maxLandHeight / 255), this.terrain);
        if (land && was[0] >= c[0]) c = was;
        m = c[0] * this.terrain.maxLandHeight / 255;
      } else if (s < -BAND) {
        c = land ? [0, 0, 253] : was;
        m = (255 - c[2]) * this.terrain.minSeaHeight / 255;
      } else { m = s <= 0 ? SLOPE * s : Math.max(0.5, SLOPE * s); c = colourAtHeight(m, this.terrain); }
      if (c.every((v, k) => v === was[k]) && Math.abs(this.values[index] - m) < 1e-9) continue;
      if (land !== (s > 0)) (s > 0 ? this.landPixels : this.seaPixels).add(index);
      for (let k = 0; k < 3; k++) this.data[j + k] = c[k];
      this.values[index] = m; this.changed.add(index);
    }
  }
  result() { return { data: this.data, heightValues: this.values, stats: { ramped: this.changed.size, pinned: this.pinned.size, landPixels: this.landPixels.size, seaPixels: this.seaPixels.size } }; }
}

// Based on RMCE (Rome and Medieval Campaign Editor) by Pfadfinder (Adam) - https://github.com/Pfadfinder-Adam/Rome-and-Medieval-Campaign-Editor#rmce-origin-pfadfinder
// Deform only the changed outline. The baseline cancels tracing/simplification error.
const distSide = (p, path, closed, landOnLeft) => {
  let best = Infinity, sign = 1;
  for (let i = 0; i < path.length - (closed ? 0 : 1); i++) {
    const a = path[i], b = path[(i + 1) % path.length], dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
    if (d < best) { best = d; sign = (dx * (p.y - a.y) - dy * (p.x - a.x) >= 0) === landOnLeft ? 1 : -1; }
  }
  return Math.min(4, best) * sign;
};
export function deformCoastline(engine, edit) {
  const before = edit.before.points.map(p => engine.fromFraction(p)), after = edit.after.points.map(p => engine.fromFraction(p));
  // Insertion on an existing segment, selection and clicks never rewrite heights.
  if (!edit.bounds || before.length < 2 || after.length < 2) return;
  const pts = edit.bounds.map(p => engine.fromFraction(p));
  const minX = Math.min(...pts.map(p => p.x)) - 3, maxX = Math.max(...pts.map(p => p.x)) + 3;
  const minY = Math.min(...pts.map(p => p.y)) - 3, maxY = Math.max(...pts.map(p => p.y)) + 3;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const old = engine.field(cx, cy, Math.max(maxX - minX, maxY - minY) / 2, 4), next = new Map(old);
  // Browser paths are top-down; cross-product orientation flips in engine coordinates.
  for (const [index, value] of old) {
    const p = engine.point(index);
    if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
    const a = distSide(p, before, edit.before.closed, !edit.before.landOnLeft);
    const b = distSide(p, after, edit.after.closed, !edit.after.landOnLeft);
    // A nearby island or opposite bank belongs to another curve.
    if (Math.abs(value) + 0.35 < Math.abs(a)) continue;
    if (Math.abs(a - b) > 1e-8) next.set(index, value + b - a);
  }
  engine.settle(old, next);
}

// Based on RMCE (Rome and Medieval Campaign Editor) by Pfadfinder (Adam) - https://github.com/Pfadfinder-Adam/Rome-and-Medieval-Campaign-Editor#rmce-origin-pfadfinder
// Region centres determine tile changes; markers and occupied tiles retain their side.
const key = c => c.join(',');
const seaGround = c => c && ((c[1] === 0 && c[2] === 0 && [64, 128, 196].includes(c[0])) || key(c) === '0,0,64');
const read = (layer, x, y) => {
  if (!layer?.data || x < 0 || y < 0 || x >= layer.width || y >= layer.height) return null;
  const i = ((layer.height - 1 - y) * layer.width + x) * 4;
  return Array.from(layer.data.slice(i, i + 3));
};
const write = (layer, x, y, c) => { const i = ((layer.height - 1 - y) * layer.width + x) * 4; layer.data.set(c, i); };
export function coastlineMapSync(context = {}) {
  const clone = layer => layer?.data ? { width: layer.width, height: layer.height, data: new Uint8ClampedArray(layer.data) } : null;
  const regions = clone(context.regions), ground = clone(context.ground), features = context.features;
  const known = new Map((context.regionsData || []).map(r => [`${r.r},${r.g},${r.b}`, [r.r, r.g, r.b]]));
  const counts = new Map(), occupied = new Set((context.items || []).filter(p => Number.isFinite(p.x) && Number.isFinite(p.y)).map(p => `${p.x},${p.y}`));
  const seaCounts = new Map(), ports = [], changed = new Set();
  if (regions) for (let y = 0; y < regions.height; y++) for (let x = 0; x < regions.width; x++) {
    const c = read(regions, x, y), k = key(c);
    if (k === '0,0,0' || k === '255,255,255') { occupied.add(`${x},${y}`); if (k === '255,255,255') ports.push({ x, y }); continue; }
    if (known.has(k)) counts.set(k, (counts.get(k) || 0) + 1);
    else if (!(x % 2) && !(y % 2)) seaCounts.set(k, (seaCounts.get(k) || 0) + 1);
  }
  const sea = [...seaCounts].sort((a, b) => b[1] - a[1])[0]?.[0]?.split(',').map(Number) || [41, 140, 233];
  const atRegion = (x, y) => { const c = read(regions, x, y); return c && known.has(key(c)) ? key(c) : null; };
  for (const port of ports) {
    const item = (context.items || []).find(p => p.category === 'port' && p.x === port.x && p.y === port.y);
    const region = (context.regionsData || []).find(r => r.regionName === item?.region);
    if (region) port.region = `${region.r},${region.g},${region.b}`;
  }
  const nearest = (x, y) => {
    for (let r = 1; r <= 60; r++) {
      let result = null, best = Infinity;
      for (let dx = -r; dx <= r; dx++) {
        const ys = Math.abs(dx) === r ? Array.from({ length: r * 2 + 1 }, (_, i) => i - r) : [-r, r];
        for (const dy of ys) { const k = atRegion(x + dx, y + dy), d = Math.abs(dx) + Math.abs(dy); if (k && d < best) { result = k; best = d; } }
      }
      if (result) return result;
    }
    return null;
  };
  const settle = (engine, old, next) => {
    const regionWrites = [], groundWrites = [];
    const flips = [...next].filter(([i, s]) => { const p = engine.point(i); return regions && (p.x & 1) && (p.y & 1) && (s > 0) !== (old.get(i) > 0); })
      .sort((a, b) => { const p = engine.point(a[0]), q = engine.point(b[0]); return p.x - q.x || p.y - q.y; });
    for (const [index, s] of flips) {
      const p = engine.point(index), x = (p.x - 1) / 2, y = (p.y - 1) / 2, land = s > 0, was = atRegion(x, y);
      const c = read(regions, x, y);
      let refusal = !regions || !known.size || !ground || !c || occupied.has(`${x},${y}`);
      if (!refusal && Boolean(was) === land) continue;
      const feature = read(features, x, y);
      if (!land && ((was && counts.get(was) <= 1) || (feature && !['0,0,0', '0,255,0'].includes(key(feature))))) refusal = true;
      if (!land && was) for (const port of ports) {
        if (port.region && port.region !== was) continue;
        if (Math.max(Math.abs(port.x - x), Math.abs(port.y - y)) !== 1) continue;
        let neighbours = 0;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if ((dx || dy) && (port.x + dx !== x || port.y + dy !== y) && atRegion(port.x + dx, port.y + dy) === was) neighbours++;
        if (!neighbours) refusal = true;
      }
      const join = land && !refusal ? nearest(x, y) : null;
      if (land && !join) refusal = true;
      if (refusal) {
        engine.pinned.add(index);
        for (const [i, value] of next) { const q = engine.point(i), d = Math.hypot(q.x - p.x, q.y - p.y); if (d < 1.6) next.set(i, land ? Math.min(value, d - 0.75) : Math.max(value, 0.75 - d)); }
      } else {
        regionWrites.push([x, y, land ? known.get(join) : sea]); changed.add('regions');
        if (was) counts.set(was, counts.get(was) - 1);
        if (join) counts.set(join, (counts.get(join) || 0) + 1);
      }
    }
    if (ground) for (const [index, s] of next) {
      const o = old.get(index);
      if ((s > 0) === (o > 0) && (Math.abs(s - o) < 0.02 || Math.abs(s) > 1.5)) continue;
      const p = engine.point(index), now = read(ground, p.x, p.y);
      if (!now) continue;
      let c = null;
      if (s > 0 && seaGround(now)) {
        const near = new Map();
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const n = read(ground, p.x + dx, p.y + dy); if (n && !seaGround(n)) near.set(key(n), (near.get(key(n)) || 0) + 1); }
        c = [...near].sort((a, b) => b[1] - a[1])[0]?.[0]?.split(',').map(Number) || [96, 160, 64];
      } else if (s <= 0 && (!seaGround(now) || (s >= -3 && [64, 128].includes(now[0])))) c = [196, 0, 0];
      if (c && key(c) !== key(now)) { groundWrites.push([p.x, p.y, c]); changed.add('ground'); }
    }
    for (const args of regionWrites) write(regions, ...args);
    for (const args of groundWrites) write(ground, ...args);
  };
  return { settle, result: () => Object.fromEntries([...changed].map(id => [id, id === 'ground' ? ground : regions])) };
}
