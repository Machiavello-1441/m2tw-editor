// Shared geometry for the editable outline, preview, and committed heightmap.
export function smoothCurve(points, samplesPerSegment = 10, closed = false) {
  if (points.length < 3) return points.slice();
  const out = [], count = points.length;
  const at = i => closed ? points[(i + count) % count] : points[Math.max(0, Math.min(count - 1, i))];
  for (let i = 0; i < count - (closed ? 0 : 1); i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    for (let s = 0; s < samplesPerSegment; s++) {
      const t = s / samplesPerSegment, t2 = t * t, t3 = t2 * t;
      const value = key => 0.5 * (2 * p1[key] + (-p0[key] + p2[key]) * t + (2 * p0[key] - 5 * p1[key] + 4 * p2[key] - p3[key]) * t2 + (-p0[key] + 3 * p1[key] - 3 * p2[key] + p3[key]) * t3);
      out.push({ x: value('x'), y: value('y') });
    }
  }
  out.push(closed ? { ...out[0] } : { ...points[count - 1] });
  return out;
}

export function coastlinePath(points, curve, closed) {
  if (curve && points.length >= 3) return smoothCurve(points, 10, closed);
  return closed && points.length >= 3 ? [...points, points[0]] : points.slice();
}

// Even/odd scan conversion makes the inside independent of node winding.
export function coastlineInterior(nodes, width, height) {
  const mask = new Uint8Array(width * height);
  const minY = Math.max(0, Math.floor(Math.min(...nodes.map(p => p.y))));
  const maxY = Math.min(height - 1, Math.ceil(Math.max(...nodes.map(p => p.y))));
  for (let y = minY; y <= maxY; y++) {
    const scan = y + 0.5, crossings = [];
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i], b = nodes[i + 1];
      if ((a.y > scan) !== (b.y > scan)) crossings.push(a.x + (scan - a.y) * (b.x - a.x) / (b.y - a.y));
    }
    crossings.sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const start = Math.max(0, Math.ceil(crossings[i] - 0.5));
      const end = Math.min(width, Math.ceil(crossings[i + 1] - 0.5));
      if (end > start) mask.fill(1, y * width + start, y * width + end);
    }
  }
  return mask;
}

export function closestCoastSegment(points, point, closed = false, scaleX = 1, scaleY = 1) {
  let best = { distance: Infinity, index: -1, point: null };
  for (let i = 0; i < points.length - (closed ? 0 : 1); i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const dx = (b.fx - a.fx) * scaleX, dy = (b.fy - a.fy) * scaleY;
    const px = (point.fx - a.fx) * scaleX, py = (point.fy - a.fy) * scaleY;
    const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
    const distance = Math.hypot(px - t * dx, py - t * dy);
    if (distance < best.distance) best = { distance, index: i, point: { fx: a.fx + t * (b.fx - a.fx), fy: a.fy + t * (b.fy - a.fy) } };
  }
  return best;
}

// Iterative Douglas-Peucker, measured in heightmap points, including the seam.
export function simplifyCoastline(points, closed, width, height, tolerance = 0.2) {
  if (points.length < 4) return points;
  const input = closed ? [...points, points[0]] : points;
  const keep = new Uint8Array(input.length), stack = [[0, input.length - 1]];
  keep[0] = 1; keep[input.length - 1] = 1;
  while (stack.length) {
    const [start, end] = stack.pop();
    let index = -1, distance = tolerance;
    for (let i = start + 1; i < end; i++) {
      const hit = closestCoastSegment([input[start], input[end]], input[i], false, width, height);
      if (hit.distance > distance) { distance = hit.distance; index = i; }
    }
    if (index >= 0) { keep[index] = 1; stack.push([start, index], [index, end]); }
  }
  const result = input.filter((_, i) => keep[i]);
  if (closed) result.pop();
  return result.length >= (closed ? 3 : 2) ? result : points;
}