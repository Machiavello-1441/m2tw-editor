/**
 * Minimal PNG codec for greyscale height maps.
 *
 * M2EX stores lossless heights in `map_heights_ex.png`: a 16-bit greyscale PNG
 * next to the classic 8-bit `map_heights.tga`. This module reads that file
 * (8- or 16-bit greyscale; the first channel of an RGB/RGBA file also works)
 * and writes it back as a true 16-bit greyscale PNG.
 *
 * Compression goes through the browser's CompressionStream/DecompressionStream,
 * so no third-party encoder is needed.
 */

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function hasCodec(name) {
  return typeof window !== 'undefined' && typeof window[name] === 'function';
}

async function inflateBytes(bytes) {
  if (!hasCodec('DecompressionStream')) return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

async function deflateBytes(bytes) {
  if (!hasCodec('CompressionStream')) return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

function unfilterRow(filter, line, prev, out, bpp) {
  for (let i = 0; i < out.length; i++) {
    const raw = line[i];
    const left = i >= bpp ? out[i - bpp] : 0;
    const up = prev[i];
    const upLeft = i >= bpp ? prev[i - bpp] : 0;
    let value;
    switch (filter) {
      case 0: value = raw; break;
      case 1: value = raw + left; break;
      case 2: value = raw + up; break;
      case 3: value = raw + ((left + up) >> 1); break;
      case 4: value = raw + paeth(left, up, upLeft); break;
      default: value = raw;
    }
    out[i] = value & 0xff;
  }
}

const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 };

/**
 * Decode a PNG into 16-bit greyscale samples (0–65535).
 * Returns { width, height, samples, bitDepth } or null when the file is not a
 * plain, non-interlaced greyscale/RGB PNG.
 */
export async function decodeGrey16Png(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 8 || SIGNATURE.some((b, i) => bytes[i] !== b)) return null;

  let width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat = [];
  let pos = 8;
  while (pos + 8 <= bytes.length) {
    const length = ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
    const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
    const start = pos + 8;
    if (type === 'IHDR') {
      width = ((bytes[start] << 24) | (bytes[start + 1] << 16) | (bytes[start + 2] << 8) | bytes[start + 3]) >>> 0;
      height = ((bytes[start + 4] << 24) | (bytes[start + 5] << 16) | (bytes[start + 6] << 8) | bytes[start + 7]) >>> 0;
      bitDepth = bytes[start + 8];
      colorType = bytes[start + 9];
      if (bytes[start + 10] !== 0) return null;
      interlace = bytes[start + 12];
    } else if (type === 'IDAT') {
      idat.push(bytes.subarray(start, start + length));
    } else if (type === 'IEND') {
      break;
    }
    pos = start + length + 4;
  }

  const channels = CHANNELS[colorType];
  if (!channels || !width || !height || interlace !== 0) return null;
  if (bitDepth !== 8 && bitDepth !== 16) return null;

  const parts = idat;
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const packed = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { packed.set(part, offset); offset += part.length; }

  const raw = await inflateBytes(packed);
  if (!raw) return null;

  const bytesPerPixel = channels * (bitDepth / 8);
  const rowBytes = width * bytesPerPixel;
  const stride = rowBytes + 1;
  if (raw.length < stride * height) return null;

  const samples = new Uint16Array(width * height);
  const current = new Uint8Array(rowBytes);
  const previous = new Uint8Array(rowBytes);

  for (let y = 0; y < height; y++) {
    const base = y * stride;
    unfilterRow(raw[base], raw.subarray(base + 1, base + 1 + rowBytes), previous, current, bytesPerPixel);
    for (let x = 0; x < width; x++) {
      const i = x * bytesPerPixel;
      samples[y * width + x] = bitDepth === 16 ? ((current[i] << 8) | current[i + 1]) : current[i] * 257;
    }
    previous.set(current);
  }

  return { width, height, samples, bitDepth };
}

let crcTable = null;
function crc32(bytes, start, end) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = start; i < end; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function buildChunk(type, data) {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) chunk[4 + i] = type.charCodeAt(i);
  chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(chunk, 4, 8 + data.length));
  return chunk;
}

/** Encode 16-bit greyscale samples as PNG bytes (null when deflate is unavailable). */
export async function encodeGrey16Png(width, height, samples) {
  if (!width || !height || !samples?.length) return null;
  const stride = width * 2 + 1;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    raw[row] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const sample = samples[y * width + x] & 0xffff;
      raw[row + 1 + x * 2] = sample >> 8;
      raw[row + 2 + x * 2] = sample & 0xff;
    }
  }
  const deflated = await deflateBytes(raw);
  if (!deflated) return null;

  const header = new Uint8Array(13);
  const headerView = new DataView(header.buffer);
  headerView.setUint32(0, width);
  headerView.setUint32(4, height);
  header[8] = 16;  // bit depth
  header[9] = 0;   // greyscale
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;

  const chunks = [
    new Uint8Array(SIGNATURE),
    buildChunk('IHDR', header),
    buildChunk('IDAT', deflated),
    buildChunk('IEND', new Uint8Array(0)),
  ];
  const size = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; }
  return out;
}