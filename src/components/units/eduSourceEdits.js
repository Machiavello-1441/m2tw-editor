/** Source-preserving output for explicit Unit Editor edits (not faction copying). */
export function eduLines(text) {
  const lines = [];
  for (const match of text.matchAll(/([^\r\n]*)(\r\n|\r|\n|$)/g)) {
    if (!match[0]) continue;
    lines.push({ body: match[1], ending: match[2], offset: match.index });
  }
  return lines;
}

function directive(body, occurrences) {
  const match = body.match(/^([ \t\uFEFF]*)([a-z_][a-z_0-9]*)([ \t]+)(.*)$/i);
  if (!match) return null;
  let key = match[2].toLowerCase();
  let prefix = match[1] + match[2] + match[3];
  let rest = match[4];
  if (key === 'banner' || key === 'era') {
    const sub = rest.match(/^(\S+)([ \t]+)(.*)$/);
    if (!sub) return null;
    key += ` ${sub[1].toLowerCase()}`;
    prefix += sub[1] + sub[2];
    rest = sub[3];
  }
  if (key === 'officer') {
    const occurrence = occurrences.officer || 0;
    occurrences.officer = occurrence + 1;
    key += ` ${occurrence}`;
  }
  const semicolon = rest.indexOf(';');
  const code = semicolon < 0 ? rest : rest.slice(0, semicolon);
  const value = code.trimEnd();
  const tail = rest.slice(value.length);
  return { key, prefix, value, tail, indent: match[1],
    comment: semicolon < 0 ? '' : rest.slice(semicolon), body };
}

/**
 * The M2EX `soldiers` block spans lines with braces, pool headers and bare model
 * ids, none of which are directives. Mask them so the line patcher never
 * rewrites or duplicates them; the block is patched as a whole instead.
 */
function soldiersMask(lines) {
  const mask = new Array(lines.length).fill(false);
  let depth = 0, active = false, opened = false;
  for (let i = 0; i < lines.length; i++) {
    const { body } = lines[i];
    if (!active) {
      if (/^[ \t]*soldiers[ \t]/i.test(body) && !/^[ \t]*;/.test(body)) {
        active = true; opened = false; depth = 0; mask[i] = true;
      }
      continue;
    }
    mask[i] = true;
    const open = (body.match(/{/g) || []).length, close = (body.match(/}/g) || []).length;
    depth += open - close;
    if (open) opened = true;
    if (opened && depth <= 0) active = false;
  }
  return mask;
}

function soldiersBlockOf(text) {
  const lines = eduLines(text), mask = soldiersMask(lines);
  const first = mask.indexOf(true);
  if (first < 0) return null;
  const last = mask.lastIndexOf(true);
  const end = lines[last].offset + lines[last].body.length + lines[last].ending.length;
  return { start: lines[first].offset, end, text: text.slice(lines[first].offset, end) };
}

/** Swap the whole `soldiers` block, before any line-level edit is applied. */
function patchSoldiersBlock(source, beforeGenerated, afterGenerated) {
  const before = soldiersBlockOf(beforeGenerated), after = soldiersBlockOf(afterGenerated);
  if (!before && !after) return source;
  if (before?.text === after?.text) return source;
  const newline = source.match(/\r\n|\r|\n/)?.[0] || '\n';
  const block = after ? after.text.replace(/\n/g, newline) : '';
  const target = soldiersBlockOf(source);
  if (target) return source.slice(0, target.start) + block + source.slice(target.end);
  if (!block) return source;
  // A new block takes the place of the classic soldier line it replaces.
  const soldierLine = eduLines(source).find(line => /^[ \t]*soldier[ \t]/i.test(line.body));
  if (soldierLine) return source.slice(0, soldierLine.offset) + block + newline + source.slice(soldierLine.offset);
  return source + (source.endsWith(newline) ? '' : newline) + block + newline;
}

function generatedDirectives(text) {
  const result = new Map(), occurrences = {};
  const lines = eduLines(text), mask = soldiersMask(lines);
  lines.forEach(({ body }, index) => {
    if (mask[index]) return;
    const item = directive(body, occurrences);
    if (item) result.set(item.key, item);
  });
  return result;
}

/**
 * Compare the editor's old/new *supported fields* to identify deliberate edits.
 * Apply only those edits to the original block; never emit the template itself.
 * Unknown directives, untouched fields, comments and line endings stay verbatim.
 */
export function patchEditedUnit(source, beforeGenerated, afterGenerated) {
  if (beforeGenerated === afterGenerated) return source;
  const patched = patchSoldiersBlock(source, beforeGenerated, afterGenerated);
  const before = generatedDirectives(beforeGenerated);
  const after = generatedDirectives(afterGenerated);
  const changed = new Set([...before.keys(), ...after.keys()].filter(key => {
    const a = before.get(key), b = after.get(key);
    return a?.value !== b?.value || (key === 'dictionary' && a?.comment !== b?.comment);
  }));
  const occurrences = {}, found = new Set();
  const lines = eduLines(patched), mask = soldiersMask(lines);
  const newline = lines.find(line => line.ending)?.ending || '\n';
  let lastDirective = -1;
  const result = lines.map(({ body, ending }, index) => {
    if (mask[index]) return body + ending;
    const item = directive(body, occurrences);
    if (!item) return body + ending;
    lastDirective = index;
    if (!changed.has(item.key)) return body + ending;
    if (found.has(item.key)) throw new Error(`Cannot safely edit repeated EDU directive ${item.key}. Original source has not been rewritten.`);
    found.add(item.key);
    const next = after.get(item.key);
    // Keep a removed optional directive's comment as a comment-only line.
    if (!next) return item.comment ? item.indent + item.comment + ending : '';
    let tail = item.tail;
    if (item.key === 'dictionary' && before.get(item.key)?.comment !== next.comment) {
      const gap = tail.match(/^[ \t]*/)?.[0] || ' ';
      tail = next.comment ? gap + next.comment : (tail.match(/^[ \t]*/)?.[0] || '');
    }
    return item.prefix + next.value + tail + ending;
  });
  const additions = [...changed].filter(key => !found.has(key) && after.has(key));
  if (additions.length) {
    // Some directives must sit next to a specific line (M2EX reads the crowd
    // spacing lines straight after stat_mental), so anchor those first.
    const ANCHORS = {
      spacing_factor: 'stat_mental', status_spacing: 'stat_mental', fatigue_spacing: 'stat_mental', morale_spacing: 'stat_mental',
      armour_ug_card: 'armour_ug_models', armour_ug_info: 'armour_ug_models',
    };
    const cursor = new Map(), leftover = [];
    for (const key of additions) {
      const item = after.get(key);
      const anchor = ANCHORS[key] || (key.startsWith('dismount_') ? 'stat_cost' : null);
      if (!anchor) { leftover.push(item.body); continue; }
      let at = cursor.get(anchor);
      if (at === undefined) {
        const base = result.findIndex(body => directive(body.replace(/[\r\n]+$/, ''), {})?.key === anchor);
        if (base < 0) { leftover.push(item.body); continue; }
        at = base + 1;
      }
      result.splice(at, 0, item.body + newline);
      cursor.set(anchor, at + 1);
    }
    if (leftover.length) {
      // Insert after the last active directive, before trailing comment/blank lines.
      const current = result.map(text => ({ body: text.replace(/[\r\n]+$/, ''), ending: '' }));
      const maskNow = soldiersMask(current);
      let insertion = result.length;
      for (let i = result.length - 1; i >= 0; i--) {
        if (!maskNow[i] && directive(current[i].body, {})) { insertion = i + 1; break; }
      }
      if (insertion > 0 && result[insertion - 1] && !/[\r\n]$/.test(result[insertion - 1])) result[insertion - 1] += newline;
      result.splice(insertion, 0, leftover.join(newline) + newline);
    }
  }
  return result.join('');
}