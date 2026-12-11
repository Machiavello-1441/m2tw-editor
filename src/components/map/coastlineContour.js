import { isSeaPixel } from '@/components/map/coastlineSmoothing';
import { simplifyCoastline, coastlineContainsPoint } from '@/components/map/coastlineGeometry';

/** Water-level intersections of the two triangles between height samples.
 * Coordinates use sample centres, exactly like the smoothing distance field.
 * Edge identities, rather than rounded coordinates, join islands without gaps.
 */
export default function coastlineContour(data, width, height, terrain, includePaths = false, precise = null) {
  const values = new Float64Array(width * height);
  for (let i = 0; i < values.length; i++) {
    const j = i * 4;
    values[i] = isSeaPixel(data[j], data[j + 1], data[j + 2])
      ? Math.min(-0.0001, (255 - data[j + 2]) * terrain.minSeaHeight / 255)
      : Math.max(0.0001, data[j] * terrain.maxLandHeight / 255);
    if (precise && Number.isFinite(precise[i])) values[i] = precise[i];
  }
  const segments = [], edges = [], vertices = new Map();
  const crossing = (a, b) => {
    if (a > b) [a, b] = [b, a];
    const key = `${a}:${b}`;
    if (includePaths && vertices.has(key)) return vertices.get(key);
    const t = values[a] / (values[a] - values[b]);
    const ax = a % width, ay = Math.floor(a / width), bx = b % width, by = Math.floor(b / width);
    const vertex = { key, fx: (ax + 0.5 + t * (bx - ax)) / width, fy: (ay + 0.5 + t * (by - ay)) / height, links: [] };
    if (includePaths) vertices.set(key, vertex);
    return vertex;
  };
  const triangle = (a, b, c) => {
    if ((values[a] > 0) === (values[b] > 0) && (values[a] > 0) === (values[c] > 0)) return;
    const hits = [];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) if ((values[u] > 0) !== (values[v] > 0)) hits.push(crossing(u, v));
    if (hits.length !== 2) return;
    segments.push(hits[0].fx, hits[0].fy, hits[1].fx, hits[1].fy);
    if (includePaths) {
      const land = values[a] > 0 ? a : values[b] > 0 ? b : c;
      const edge = { a: hits[0], b: hits[1], used: false, landPoint: { fx: (land % width + 0.5) / width, fy: (Math.floor(land / width) + 0.5) / height } };
      edges.push(edge); hits[0].links.push(edge); hits[1].links.push(edge);
    }
  };
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const a = y * width + x, b = a + 1, c = a + width, d = c + 1;
      if ((values[a] > 0) === (values[b] > 0) && (values[a] > 0) === (values[c] > 0) && (values[a] > 0) === (values[d] > 0)) continue;
      triangle(a, c, b); triangle(b, c, d);
    }
  }
  const paths = [];
  const walk = start => {
    const points = [], first = start, landPoint = start.links.find(link => !link.used).landPoint;
    let current = start, edge;
    do {
      points.push({ fx: current.fx, fy: current.fy });
      edge = current.links.find(link => !link.used);
      if (!edge) break;
      edge.used = true; current = edge.a === current ? edge.b : edge.a;
    } while (current !== first);
    const closed = current === first;
    if (points.length >= (closed ? 3 : 2)) {
      const a = points[0], b = points[1];
      const landOnLeft = (b.fx - a.fx) * (landPoint.fy - a.fy) - (b.fy - a.fy) * (landPoint.fx - a.fx) >= 0;
      paths.push({ id: paths.length, closed, landOnLeft, polygonLand: closed ? coastlineContainsPoint(points, landPoint) : true, points: simplifyCoastline(points, closed, width, height, 0.3) });
    }
  };
  if (includePaths) {
    for (const vertex of vertices.values()) if (vertex.links.length === 1 && !vertex.links[0].used) walk(vertex);
    for (const edge of edges) if (!edge.used) walk(edge.a);
  }
  return { segments: new Float32Array(segments), paths };
}
