/** Reverse pixel and exact-height patches. Small strokes retain only changed samples. */
function difference(before, after, Type) {
  if (!before && !after) return null;
  if (!before || !after || before.length !== after.length) return { full: true, data: before ? new Type(before) : null };
  const changed = [];
  for (let i = 0; i < before.length; i++) if (!Object.is(before[i], after[i])) changed.push(i);
  if (!changed.length) return null;
  if (changed.length * (4 + Type.BYTES_PER_ELEMENT) >= before.byteLength) return { full: true, data: new Type(before) };
  return { indices: Uint32Array.from(changed), values: Type.from(changed, i => before[i]) };
}
const applyArray = (current, patch, Type) => {
  if (patch.full) return patch.data ? new Type(patch.data) : null;
  const result = new Type(current);
  for (let i = 0; i < patch.indices.length; i++) result[patch.indices[i]] = patch.values[i];
  return result;
};
const inverseArray = (current, patch, Type) => patch.full ? { full: true, data: current ? new Type(current) : null }
  : { indices: patch.indices, values: Type.from(patch.indices, i => current[i]) };
export function captureUndoLayers(layers) {
  return Object.fromEntries(Object.entries(layers).map(([id, layer]) => [id, {
    width: layer.width, height: layer.height,
    data: layer.data ? new Uint8ClampedArray(layer.data) : null,
    heightValues: layer.heightValues ? new Float64Array(layer.heightValues) : null,
  }]));
}
export function diffUndoLayers(previous, layers, input, scanPixels) {
  const changes = {}, next = { ...previous };
  for (const id of new Set([...Object.keys(previous), ...Object.keys(layers)])) {
    const old = previous[id], layer = layers[id];
    if (!scanPixels && input?.[id]?.data === layer?.data && input?.[id]?.heightValues === layer?.heightValues && old?.width === layer?.width && old?.height === layer?.height) continue;
    const hp = difference(old?.heightValues, layer?.heightValues, Float64Array);
    let patch = difference(old?.data, layer?.data, Uint8ClampedArray);
    if (old?.width !== layer?.width || old?.height !== layer?.height) patch = { full: true, data: old?.data || null };
    if (!patch && !hp) continue;
    patch ||= { indices: new Uint32Array(), values: new Uint8ClampedArray() };
    if (patch.full) { patch.width = old?.width; patch.height = old?.height; }
    if (hp) patch.heightPatch = hp;
    changes[id] = patch;
    next[id] = { width: layer?.width, height: layer?.height, data: layer?.data ? new Uint8ClampedArray(layer.data) : null,
      heightValues: layer?.heightValues ? new Float64Array(layer.heightValues) : null };
  }
  return { changes, next };
}
export async function restoreUndoLayers(layers, entries, dirtyLayers = new Set(), inverses) {
  const restored = { ...layers }, changed = new Set();
  for (const entry of entries) {
    const inverse = {};
    for (const [id, patch] of Object.entries(entry.layers)) {
      const layer = restored[id];
      if (inverses) {
        inverse[id] = inverseArray(layer?.data, patch, Uint8ClampedArray);
        if (patch.full) { inverse[id].width = layer?.width; inverse[id].height = layer?.height; }
        if (patch.heightPatch) inverse[id].heightPatch = inverseArray(layer?.heightValues, patch.heightPatch, Float64Array);
      }
      restored[id] = { ...layer, data: applyArray(layer?.data, patch, Uint8ClampedArray) };
      if (patch.full) { restored[id].width = patch.width; restored[id].height = patch.height; }
      if (patch.heightPatch) restored[id].heightValues = applyArray(layer?.heightValues, patch.heightPatch, Float64Array);
      changed.add(id);
    }
    inverses?.push(inverse);
  }
  for (const id of dirtyLayers) if (!changed.has(id) && restored[id]?.data) { restored[id] = { ...restored[id], data: new Uint8ClampedArray(restored[id].data) }; changed.add(id); }
  const bitmaps = await Promise.all([...changed].map(async id => {
    const layer = restored[id];
    return [id, layer.data ? await createImageBitmap(new ImageData(layer.data, layer.width, layer.height)) : null];
  }));
  for (const [id, bitmap] of bitmaps) restored[id].bitmap = bitmap;
  return restored;
}
