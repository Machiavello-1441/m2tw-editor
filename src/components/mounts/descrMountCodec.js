/**
 * descr_mount.txt parser/serializer.
 *
 * Mount blocks are kept as an ORDERED list of entries so lines the editor does
 * not know about survive a round trip untouched:
 *   { kind: 'field', key, prefix, value, tail }   one `key <value>` line
 *   { kind: 'block', key: 'models', skeleton, ids } the REx model pool block
 *   { kind: 'raw', text }                         comments / blank / unknown lines
 */

export const MOUNT_CLASSES = ['horse', 'camel', 'elephant', 'chariot', 'scorpion cart'];

// Canonical line order (used to place a newly added line where the game expects it).
const KEY_ORDER = [
  'type', 'class', 'model', 'models', 'radius', 'height', 'mass',
  'min_width', 'max_width', 'min_height', 'max_height',
  'y_offset', 'x_radius', 'banner_height', 'banner_width',
  'bouyancy_offset', 'water_trail_effect', 'clamp_riders',
  'tusk_z', 'tusk_radius', 'driver_offset', 'general_offset',
  'riders', 'rider_offset', 'chariot_main_model', 'chariot_main_radius',
];

const KNOWN_FIELDS = new Set(KEY_ORDER.filter(key => key !== 'models'));

// A key may stand alone on its line (`models`, `clamp_riders`), so the value
// part is optional.
const LINE_RE = /^([ \t]*)([A-Za-z_][A-Za-z_0-9]*)([ \t]*)(.*)$/;

const defaultPrefix = key => `${key}\t\t\t\t`;

export function parseDescrMount(text) {
  const mounts = [];
  let current = null;
  let pending = [];   // header comments before the first mount
  const lines = String(text ?? '').split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const code = raw.replace(/;.*$/, '');
    if (!code.trim()) {
      if (current) current.entries.push({ kind: 'raw', text: raw });
      else pending.push({ kind: 'raw', text: raw });
      continue;
    }
    const match = code.match(LINE_RE);
    if (!match) {
      if (current) {
        // A bare flag line (`clamp_riders`) is a field with no value.
        const bare = code.trim().toLowerCase();
        if (bare === 'clamp_riders') current.entries.push({ kind: 'field', key: bare, prefix: code.trimEnd(), value: 'true', tail: '' });
        else current.entries.push({ kind: 'raw', text: raw });
      } else {
        pending.push({ kind: 'raw', text: raw });
      }
      continue;
    }
    const key = match[2].toLowerCase();
    const prefix = match[1] + match[2] + match[3];
    const rest = match[4];
    const parsed = rest.replace(/;.*$/, '').trim();
    // A bare `clamp_riders` means on; write it back in the explicit form.
    const value = key === 'clamp_riders' && !parsed ? 'true' : parsed;
    const tail = rest.slice(parsed.length);

    if (key === 'type') {
      current = { name: value, entries: [...pending, { kind: 'field', key: 'type', prefix, value, tail }] };
      pending = [];
      mounts.push(current);
      continue;
    }
    if (!current) continue;

    if (key === 'models') {
      const block = { kind: 'block', key: 'models', prefix, skeleton: '', ids: [] };
      let j = i;
      while (j < lines.length && !lines[j].replace(/;.*$/, '').includes('{')) j++;
      for (j++; j < lines.length; j++) {
        const body = lines[j].replace(/;.*$/, '').trim();
        if (body.startsWith('}')) break;
        const skeleton = body.match(/^skeleton[ \t]+(\S+)/i);
        if (skeleton) { block.skeleton = skeleton[1]; continue; }
        if (body) block.ids.push(...body.split(/[\s,]+/).filter(Boolean));
      }
      current.entries.push(block);
      i = Math.min(j, lines.length - 1);
      continue;
    }

    current.entries.push({ kind: 'field', key, prefix, value, tail });
  }

  return mounts.filter(mount => mount.name);
}

function entryText(entry) {
  if (entry.kind === 'raw') return entry.text;
  if (entry.kind === 'block') {
    const lines = [entry.prefix || defaultPrefix('models'), '{', `\tskeleton\t${entry.skeleton}`];
    const ids = entry.ids.filter(Boolean);
    for (let i = 0; i < ids.length; i += 8) lines.push(`\t${ids.slice(i, i + 8).join(' ')}`);
    lines.push('}');
    return lines.join('\n');
  }
  return entry.prefix + (/[ \t]$/.test(entry.prefix) || !entry.value ? '' : '\t') + entry.value + (entry.tail || '');
}

export function serializeDescrMount(mounts) {
  const blocks = (mounts || [])
    .map(mount => mount.entries.map(entryText).join('\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]+$/gm, '').trimEnd())
    .filter(Boolean);
  return `${blocks.join('\n\n')}\n`;
}

// ─── accessors ────────────────────────────────────────────────────────────────

export function getField(mount, key) {
  const entry = mount.entries.find(item => item.kind === 'field' && item.key === key);
  return entry ? entry.value : '';
}

export function getFields(mount, key) {
  return mount.entries.filter(item => item.kind === 'field' && item.key === key).map(item => item.value);
}

export function getBlock(mount, key = 'models') {
  return mount.entries.find(item => item.kind === 'block' && item.key === key) || null;
}

export function mountClass(mount) {
  return getField(mount, 'class').toLowerCase();
}

export function setField(mount, key, value) {
  const text = String(value ?? '').trim();
  const index = mount.entries.findIndex(item => item.kind === 'field' && item.key === key);
  if (index >= 0) {
    if (!text) { mount.entries.splice(index, 1); return mount; }
    mount.entries[index].value = text;
    return mount;
  }
  if (!text) return mount;

  const order = KEY_ORDER.indexOf(key);
  let insertAt = mount.entries.length;
  if (order >= 0) {
    const later = mount.entries.findIndex(item =>
      item.kind === 'field' && KEY_ORDER.indexOf(item.key) > order && KEY_ORDER.indexOf(item.key) >= 0);
    if (later >= 0) insertAt = later;
  }
  while (insertAt > 0 && mount.entries[insertAt - 1]?.kind === 'raw') insertAt--;
  mount.entries.splice(insertAt, 0, { kind: 'field', key, prefix: defaultPrefix(key), value: text, tail: '' });
  return mount;
}

export function setRiderOffsets(mount, offsets) {
  const values = offsets.map(value => String(value ?? '').trim()).filter(Boolean);
  const indexes = mount.entries
    .map((item, index) => (item.kind === 'field' && item.key === 'rider_offset' ? index : -1))
    .filter(index => index >= 0);
  const insertAt = indexes.length ? indexes[0] : mount.entries.length;
  for (let i = indexes.length - 1; i >= 0; i--) mount.entries.splice(indexes[i], 1);
  const entries = values.map(value => ({ kind: 'field', key: 'rider_offset', prefix: defaultPrefix('rider_offset'), value, tail: '' }));
  mount.entries.splice(insertAt, 0, ...entries);
  return mount;
}

/** Turn the model pool on (ids given) or off (null → plain `model` line). */
export function setModelPool(mount, pool) {
  const blockIndex = mount.entries.findIndex(item => item.kind === 'block' && item.key === 'models');
  const existing = blockIndex >= 0 ? mount.entries[blockIndex] : null;
  const ids = (pool?.ids || []).filter(Boolean);

  if (!ids.length) {
    if (existing) {
      mount.entries.splice(blockIndex, 1);
      if (!getField(mount, 'model') && existing.skeleton) setField(mount, 'model', existing.skeleton);
    }
    return mount;
  }

  const block = {
    kind: 'block', key: 'models', prefix: defaultPrefix('models'),
    skeleton: pool.skeleton || existing?.skeleton || '', ids,
  };
  if (blockIndex >= 0) { mount.entries[blockIndex] = block; return mount; }

  // The pool replaces the single `model` line.
  const modelIndex = mount.entries.findIndex(item => item.kind === 'field' && item.key === 'model');
  if (modelIndex >= 0) { mount.entries.splice(modelIndex, 1, block); return mount; }
  const classIndex = mount.entries.findIndex(item => item.kind === 'field' && item.key === 'class');
  mount.entries.splice(classIndex + 1, 0, block);
  return mount;
}

/** Lines the editor does not manage, shown read-only so nothing looks lost. */
export function unknownLines(mount) {
  const typeIndex = mount.entries.findIndex(item => item.kind === 'field' && item.key === 'type');
  return mount.entries
    .filter((item, index) => index > typeIndex)
    .filter(item => (item.kind === 'raw' && item.text.trim()) || (item.kind === 'field' && !KNOWN_FIELDS.has(item.key)))
    .map(item => (item.kind === 'raw' ? item.text.trim() : `${item.key} ${item.value}`.trim()));
}

// ─── creation + validation ───────────────────────────────────────────────────

export function emptyMount(name, mountClassValue = 'horse') {
  const mount = { name, entries: [{ kind: 'field', key: 'type', prefix: defaultPrefix('type'), value: name, tail: '' }] };
  setField(mount, 'class', mountClassValue);
  setField(mount, 'model', '');
  setField(mount, 'radius', '1.5');
  setField(mount, 'height', '2.0');
  setField(mount, 'mass', '1.0');
  setField(mount, 'min_width', '1.0');
  setField(mount, 'max_width', '1.0');
  setField(mount, 'min_height', '1.0');
  setField(mount, 'max_height', '1.0');
  setField(mount, 'bouyancy_offset', '1.0');
  if (mountClassValue === 'horse' || mountClassValue === 'camel') {
    setField(mount, 'y_offset', '0.0');
    setField(mount, 'x_radius', '0.0');
    setField(mount, 'banner_height', '1.0');
    setField(mount, 'banner_width', '0.5');
    setRiderOffsets(mount, ['0.0, 1.0, 0.0']);
  } else if (mountClassValue === 'elephant') {
    setField(mount, 'tusk_z', '2.5');
    setField(mount, 'tusk_radius', '0.75');
    setField(mount, 'riders', '1');
    setRiderOffsets(mount, ['0.0, 1.635, 1.45']);
  } else {
    setField(mount, 'riders', '1');
    setField(mount, 'chariot_main_model', '');
    setField(mount, 'chariot_main_radius', '1.0');
    setRiderOffsets(mount, ['0.0, 1.1, 0.0']);
  }
  return mount;
}

export function renameMount(mount, name) {
  mount.name = name;
  const typeEntry = mount.entries.find(item => item.kind === 'field' && item.key === 'type');
  if (typeEntry) typeEntry.value = name;
  return mount;
}

export function mountIssues(mount, modeldb) {
  const issues = [];
  const cls = mountClass(mount);
  const block = getBlock(mount);
  const model = getField(mount, 'model');
  const riders = parseInt(getField(mount, 'riders'), 10);
  const offsets = getFields(mount, 'rider_offset').filter(Boolean);
  const known = modeldb?.byName || null;

  if (!cls) issues.push({ level: 'error', text: 'No class. The game skips a mount without one.' });
  else if (!MOUNT_CLASSES.includes(cls)) issues.push({ level: 'error', text: `Unknown class "${cls}".` });

  if (!block && !model) issues.push({ level: 'error', text: 'No model and no models block, so nothing renders.' });
  if (block) {
    if (!block.skeleton) issues.push({ level: 'error', text: 'The models block needs a skeleton model.' });
    if (block.ids.length > 255) issues.push({ level: 'error', text: `${block.ids.length} models in the pool, the limit is 255.` });
    if (block.skeleton && known && !known[block.skeleton.toLowerCase()]) {
      issues.push({ level: 'warning', text: `Skeleton "${block.skeleton}" is not in battle_models.modeldb.` });
    }
    const missing = block.ids.filter(id => known && !known[id.toLowerCase()]);
    if (missing.length) issues.push({ level: 'warning', text: `Not in the modeldb: ${missing.slice(0, 4).join(', ')}${missing.length > 4 ? '…' : ''}` });
  } else if (model && known && !known[model.toLowerCase()]) {
    issues.push({ level: 'warning', text: `"${model}" is not in battle_models.modeldb.` });
  }

  if (cls === 'elephant') {
    const limit = getField(mount, 'driver_offset') ? 126 : 127;
    if (Number.isFinite(riders) && riders > limit) issues.push({ level: 'error', text: `riders is ${riders}, the limit is ${limit}.` });
  }
  if (Number.isFinite(riders) && riders > 0 && offsets.length !== riders) {
    issues.push({ level: 'warning', text: `${offsets.length} rider_offset line(s) for riders ${riders}.` });
  }
  if (getField(mount, 'general_offset') && cls !== 'elephant') {
    issues.push({ level: 'warning', text: 'general_offset only works on class elephant.' });
  }
  if (getField(mount, 'driver_offset') && !['elephant', 'chariot', 'scorpion cart'].includes(cls)) {
    issues.push({ level: 'warning', text: 'driver_offset only works on elephants and chariots.' });
  }
  return issues;
}