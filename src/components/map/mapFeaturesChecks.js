import { analyzeRivers } from '@/components/map/rivers/riverAnalysis';

const VALID = new Set([0x000000, 0x0000ff, 0x00ffff, 0xffffff, 0xffff00, 0xff0000, 0x00ff00]);

/**
 * M2EX land bridges are groups of touching green pixels. The game ignores a
 * group under 3 pixels, over 256 pixels, or one that reaches the map edge.
 */
function checkLandBridges(features, push) {
  const { data, width } = features, height = data.length / 4 / width;
  const seen = new Uint8Array(width * height);
  const isGreen = index => data[index * 4] === 0 && data[index * 4 + 1] === 255 && data[index * 4 + 2] === 0 && data[index * 4 + 3];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !isGreen(start)) continue;
    const stack = [start];
    seen[start] = 1;
    let count = 0, edge = false, minX = width, maxX = 0, minY = height, maxY = 0;
    while (stack.length) {
      const index = stack.pop(), x = index % width, y = Math.floor(index / width);
      count++;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) edge = true;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (!seen[next] && isGreen(next)) { seen[next] = 1; stack.push(next); }
      }
    }
    const x = Math.round((minX + maxX) / 2), y = Math.round((minY + maxY) / 2);
    if (count < 3) push('warning', 'features', `Land bridge with ${count} green pixel${count === 1 ? '' : 's'}: the game needs at least 3 and ignores it`, x, y);
    else if (count > 256) push('error', 'features', `Land bridge of ${count} touching green pixels: the game's limit is 256, split it up`, x, y);
    else if (edge) push('warning', 'features', 'Land bridge touches the map edge: the game leaves it out', x, y);
  }
}
export function checkMapFeatures(features, push, heights = null) {
  const { data, width } = features, invalid = new Map();
  for (let n = 0; n < data.length / 4; n++) {
    const i = n * 4;
    if (!data[i + 3]) continue;
    const colour = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    if (VALID.has(colour)) continue;
    const count = (invalid.get(colour) || 0) + 1; invalid.set(colour, count);
    if (count <= 5) push('error', 'features', `Invalid colour rgb(${data[i]},${data[i + 1]},${data[i + 2]})`, n % width, Math.floor(n / width));
  }
  for (const [colour, count] of invalid) if (count > 5) push('error', 'features', `Invalid colour rgb(${colour >> 16},${(colour >> 8) & 255},${colour & 255}): ${count} pixels total`, null, null);
  const result = analyzeRivers(features, { heights }), displayed = {};
  for (const issue of result.issues) {
    displayed[issue.type] = (displayed[issue.type] || 0) + 1;
    if (displayed[issue.type] <= 150) push(issue.severity, 'features', issue.desc, issue.x, issue.y);
  }
  for (const [type, count] of Object.entries(result.counts)) {
    const shown = Math.min(150, displayed[type] || 0);
    if (shown >= 150 && count > shown) push('warning', 'features', `${type}: ${count} issues in total; first ${shown} locations shown`, null, null);
  }
  checkLandBridges(features, push);
}