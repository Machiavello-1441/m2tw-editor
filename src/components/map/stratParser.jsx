/**
 * Parser and serializer for M2TW descr_strat.txt, descr_regions.txt,
 * *_regions_and_settlement_names.txt, and descr_sm_factions.txt
 */

import settlementOwnershipTransfers from '@/components/map/settlementOwnershipTransfers';
import { insertFactionIntoStrat } from '@/components/map/factionBlockOps';
import patchStratDiplomacy from '@/components/map/patchStratDiplomacy';
import synchronizeDiplomacyRelationships from '@/components/map/diplomacyRelationships';

export const SETTLEMENT_LEVELS = ['village', 'town', 'large_town', 'city', 'large_city', 'huge_city'];
export const SETTLEMENT_LEVEL_ICONS = {
  village: '🏘️', town: '🏚️', large_town: '🏠',
  city: '🏛️', large_city: '🏰', huge_city: '👑',
};

// ─── Utility ──────────────────────────────────────────────────────────────────
function cleanLine(l) { return l.replace(/;.*$/, '').trim(); }

// Net brace change of one line. Counted per character so a block whose opening
// brace shares its line with the keyword ("settlement {", "building { type X }")
// is tracked correctly instead of leaking its contents to the top level.
function braceDelta(line) {
  let d = 0;
  for (const ch of line) { if (ch === '{') d++; else if (ch === '}') d--; }
  return d;
}

// A faction block ends at the next TOP-LEVEL faction/diplomacy/region/script
// keyword. `region X` is a settlement field when it sits inside { }, so it must
// never end the block — otherwise family/character lines get written into a city.
function findFactionEnd(lines, start) {
  let depth = 0;
  for (let fi = start + 1; fi < lines.length; fi++) {
    const fl = lines[fi].replace(/;.*$/, '').trim();
    if (!fl) continue;
    if (depth === 0 && (/^faction\s+\w/i.test(fl) || /^(faction_standings|action_relationships|faction_relationships)\b/i.test(fl) || /^region\s+\S/i.test(fl) || /^script\s*$/i.test(fl))) return fi;
    depth += braceDelta(fl);
    if (depth < 0) depth = 0;
  }
  return lines.length;
}

// ─── Building block parser { type tree level } ────────────────────────────────
function parseBuildingBlock(lines, i) {
  // Skip to the opening brace — it may share its line with the "building" keyword.
  while (i < lines.length && !cleanLine(lines[i]).includes('{')) i++;
  const buildings = [];
  let depth = 0;
  for (; i < lines.length; i++) {
    const line = cleanLine(lines[i]);
    // Text sitting on a brace line ("building { type wooden_wall }") still counts.
    const body = line.replace(/[{}]/g, ' ').replace(/^building\b/i, '').trim();
    const m = body.match(/^type\s+(.+)/);
    if (m) buildings.push(m[1].trim());
    depth += braceDelta(line);
    if (depth <= 0) break;
  }
  return { buildings, endIndex: i };
}

// ─── Settlement block parser ───────────────────────────────────────────────────
// Called when we are at the line AFTER "settlement" or "settlement castle"
function parseSettlementBlock(lines, startI, lineStartOverride) {
  // skip to opening brace
  let i = startI;
  while (i < lines.length && !cleanLine(lines[i]).includes('{')) i++;
  const lineStart = lineStartOverride ?? (startI - 1);
  i++; // skip {

  const settlement = {
    level: 'village', region: '', population: 0,
    yearFounded: 0, planSet: 'default_set', factionCreator: '',
    buildings: [], upgrades: [], x: null, y: null,
    _lineStart: lineStart,
  };

  let depth = 1;
  while (i < lines.length && depth > 0) {
    const line = cleanLine(lines[i]);
    // Consume inline/open-on-keyword building braces as one complete block.
    if (/^building\b/i.test(line)) {
      const { buildings: blds, endIndex } = parseBuildingBlock(lines, line.includes('{') ? i : i + 1);
      settlement.buildings.push(...blds);
      i = endIndex + 1;
      continue;
    }
    // Braces counted per character so nested blocks opened on their own keyword
    // line ("building {") neither close nor escape this settlement block.
    const braceChange = braceDelta(line);
    if (braceChange !== 0) {
      depth += braceChange;
      if (depth <= 0) break;
      i++; continue;
    }

    let m;
    if ((m = line.match(/^level\s+(\S+)/)))           settlement.level          = m[1];
    else if ((m = line.match(/^region\s+(\S+)/)))      settlement.region         = m[1];
    else if ((m = line.match(/^population\s+(\d+)/)))  settlement.population     = parseInt(m[1]);
    else if ((m = line.match(/^year_founded\s+(-?\d+)/))) settlement.yearFounded = parseInt(m[1]);
    else if ((m = line.match(/^plan_set\s+(\S+)/)))    settlement.planSet        = m[1];
    else if ((m = line.match(/^faction_creator\s+(\S+)/))) settlement.factionCreator = m[1];
    else if (/^building\b/i.test(line)) {
      const { buildings: blds, endIndex } = parseBuildingBlock(lines, line.includes('{') ? i : i + 1);
      settlement.buildings.push(...blds);
      i = endIndex + 1;
      continue;
    }
    else if (line === 'upgrades') {
      // legacy upgrades block
      let ui = i + 1;
      while (ui < lines.length && !cleanLine(lines[ui]).includes('{')) ui++;
      ui++; let ud = 1;
      while (ui < lines.length && ud > 0) {
        const ul = cleanLine(lines[ui]);
        if (ul === '{') { ud++; ui++; continue; }
        if (ul === '}') { ud--; if (ud === 0) break; ui++; continue; }
        if (ul) settlement.upgrades.push(ul);
        ui++;
      }
      i = ui + 1; continue;
    }
    i++;
  }

  settlement._lineEnd = i;
  return { settlement, endIndex: i };
}

// ─── Character / Agent inline parser ──────────────────────────────────────────
// Parses: "character [sub_faction F,] Name, type, sex, [leader|heir], age N, x X, y Y[, portrait P][, label L][, battle_model B][, hero_ability H][, direction D]"
// followed optionally by traits/ancillaries/army lines
function parseCharacterLine(line, lineIndex) {
  // Extract optional sub_faction prefix
  let subFaction = '';
  let coreLine = line;
  const sfm = line.match(/^character\s+sub_faction\s+(\S+)\s*,\s*/i);
  if (sfm) {
    subFaction = sfm[1];
    coreLine = 'character ' + line.slice(sfm[0].length);
  }

  const m = coreLine.match(/^character\s+(.+?),\s*(named character|general|admiral|spy|merchant|diplomat|priest|assassin|princess|heretic|witch|inquisitor)\s*,?\s*(male|female)?,?\s*(leader|heir)?,?\s*age\s+(\d+),\s*x\s+(\d+),\s*y\s+(\d+)(.*)/i);
  if (!m) return null;

  const fullName = m[1].trim();
  const spaceIdx = fullName.indexOf(' ');
  const firstName = spaceIdx >= 0 ? fullName.slice(0, spaceIdx) : fullName;
  const surname = spaceIdx >= 0 ? fullName.slice(spaceIdx + 1) : '';

  // Parse optional trailing fields: portrait P, label L, battle_model B, hero_ability H, direction D
  const tail = m[8] || '';
  // Strip trailing comma from values (comma is a separator, not part of the value)
  const stripComma = s => s ? s.replace(/,$/, '') : '';
  const portrait     = stripComma((tail.match(/,\s*portrait\s+(\S+)/i)     || [])[1] || '');
  const label        = stripComma((tail.match(/,\s*label\s+(\S+)/i)        || [])[1] || '');
  const battleModel  = stripComma((tail.match(/,\s*battle_model\s+(\S+)/i) || [])[1] || '');
  const heroAbility  = stripComma((tail.match(/,\s*hero_ability\s+(\S+)/i) || [])[1] || '');
  const direction    = stripComma((tail.match(/,\s*direction\s+(\S+)/i)    || [])[1] || '');

  return {
    name: firstName,
    surname,
    charType: m[2].toLowerCase().trim(),
    sex: (m[3] || 'male').toLowerCase(),
    role: (m[4] || '').toLowerCase(),
    age: parseInt(m[5]),
    x: parseInt(m[6]),
    y: parseInt(m[7]),
    subFaction,
    portrait,
    label,
    battleModel,
    heroAbility,
    direction,
    traits: [],
    ancillaries: [],
    army: [],
    _lineNum: lineIndex,
  };
}

// Build a character line string from a char object
function serializeCharLine(char) {
  // family type → character_record
  if (char.charType === 'family') {
    const fullName = [char.name, char.surname].filter(Boolean).join(' ');
    const isDead = char.status === 'dead';
    const recordRole = char.recordRole || 'never_a_leader';
    // Format: character_record\t\tName, \tsex, age N, dead N, role  OR  alive, role
    if (isDead) {
      return `character_record\t\t${fullName}, \t${char.sex || 'male'}, age ${char.age ?? 0}, dead ${char.deadYears ?? 0}, ${recordRole}`;
    }
    return `character_record\t\t${fullName}, \t${char.sex || 'male'}, age ${char.age ?? 0}, alive, ${recordRole}`;
  }
  // Normal characters — no leading indent (game format)
  const fullName = [char.name, char.surname].filter(Boolean).join(' ');
  let line = `character\t`;
  if (char.subFaction) line += `sub_faction ${char.subFaction}, `;
  line += `${fullName}, ${char.charType}, ${char.sex}`;
  if (char.role) line += `, ${char.role}`;
  line += `, age ${char.age ?? 30}, x ${char.x ?? 0}, y ${char.y ?? 0}`;
  if (char.portrait)    line += `, portrait ${char.portrait}`;
  if (char.label)       line += `, label ${char.label}`;
  if (char.battleModel) line += `, battle_model ${char.battleModel}`;
  if (char.heroAbility) line += `, hero_ability ${char.heroAbility}`;
  if (char.direction)   line += `, direction ${char.direction}`;
  line += ' ';
  return line;
}

// ─── descr_strat.txt ─────────────────────────────────────────────────────────
export function parseDescrStrat(text) {
  const lines = text.split('\n');
  const items = [];
  const factions = [];
  let itemId = 0;

  // Global campaign settings
  let campaignName = '';
  let playable = [];
  let unlockable = [];
  let nonplayable = [];
  let startDate = '', endDate = '', timescale = '';
  let scriptFile = '';

  // Global flags (boolean or string value)
  const flags = {};

  // Diplomacy
  const factionStandings = []; // { faction, targets: [{name, value}] }
  const factionRelationships = []; // { faction, relation, targets }

  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const line = cleanLine(raw);
    if (!line) { i++; continue; }

    let m;

    // Campaign name
    if ((m = line.match(/^campaign\s+(\S+)/))) {
      campaignName = m[1]; i++; continue;
    }

    // Playable / unlockable / nonplayable blocks
    if (/^playable$/i.test(line)) {
      i++;
      while (i < lines.length) {
        const fl = cleanLine(lines[i]);
        if (/^end$/i.test(fl)) { i++; break; }
        if (fl) playable.push(fl);
        i++;
      }
      continue;
    }
    if (/^unlockable$/i.test(line)) {
      i++;
      while (i < lines.length) {
        const fl = cleanLine(lines[i]);
        if (/^end$/i.test(fl)) { i++; break; }
        if (fl) unlockable.push(fl);
        i++;
      }
      continue;
    }
    if (/^nonplayable$/i.test(line)) {
      i++;
      while (i < lines.length) {
        const fl = cleanLine(lines[i]);
        if (/^end$/i.test(fl)) { i++; break; }
        if (fl) nonplayable.push(fl);
        i++;
      }
      continue;
    }

    // Dates & timescale
    if ((m = line.match(/^start_date\s+(.+)/)))   { startDate = m[1].trim(); i++; continue; }
    if ((m = line.match(/^end_date\s+(.+)/)))      { endDate   = m[1].trim(); i++; continue; }
    if ((m = line.match(/^timescale\s+([\d.]+)/))) { timescale = m[1];        i++; continue; }

    // Script file
    if ((m = line.match(/^script$/i))) {
      const nextLine = cleanLine(lines[i + 1] || '');
      if (nextLine) { scriptFile = nextLine; i += 2; } else i++;
      continue;
    }

    // Flags (key value? or just key)
    if (/^(marian_reforms_(disabled|activated)|rebelling_characters_(active|inactive)|gladiator_uprising_(disabled)|night_battles_(enabled|disabled)|show_date_as_turns)$/i.test(line)) {
      flags[line] = true; i++; continue;
    }
    if ((m = line.match(/^(brigand_spawn_value|pirate_spawn_value)\s+(\d+)/))) {
      flags[m[1]] = parseInt(m[2]); i++; continue;
    }
    // REX / M2EX campaign-wide price scaling.
    if ((m = line.match(/^(unit_cost_multiplier|unit_upkeep_multiplier|building_cost_multiplier)\s+([\d.]+)/i))) {
      flags[m[1].toLowerCase()] = m[2]; i++; continue;
    }

    // Resources
    if ((m = line.match(/^resource\s+(\w+)\s*,\s*(\d+)\s*,\s*(\d+)/i))) {
      items.push({ id: itemId++, category: 'resource', type: m[1], x: parseInt(m[2]), y: parseInt(m[3]), _lineNum: i });
      i++; continue;
    }

    // Faction block
    if ((m = line.match(/^faction\s+(\w+)(?:\s*,\s*(\w+)\s+(\w+))?(?:\s*,\s*(\w+))?/))) {
      const faction = {
        name: m[1],
        economicAI: m[2] || '',
        militaryAI: m[3] || '',
        shadowing: m[4] === 'shadowing' ? '' : (m[4] === 'shadowed_by' ? undefined : undefined), // resolved below
        aiLabel: '',
        treasury: 0,
        kingsPurse: 0,
        deadUntilResurrected: false,
        deadUntilEmerged: false,
        reEmergent: false,
        undiscovered: false,
        settlements: [],
        characters: [],
        characterRecords: [],
        relatives: [],
      };
      // Parse shadowing/shadowed_by from the raw line
      const shadowM = line.match(/,\s*(shadowing|shadowed_by)\s+(\w+)/);
      if (shadowM) {
        if (shadowM[1] === 'shadowing') faction.shadowing = shadowM[2];
        if (shadowM[1] === 'shadowed_by') faction.shadowedBy = shadowM[2];
      }
      i++;

      // Brace depth of blocks opened while scanning this faction. Keywords inside
      // a block (a `region X` field of a settlement written as "settlement {")
      // must never end the faction — that truncated the block and pushed the
      // family lines into the city's settlement block on re-export.
      let braceDepth = 0;
      while (i < lines.length) {
        const rawLine = lines[i];
        const fl = cleanLine(rawLine);
        if (!fl) { i++; continue; }

        // End of faction: next top-level keyword
        if (
          braceDepth === 0 && (
            /^faction\s+\w/i.test(fl) ||
            /^(faction_standings|action_relationships|faction_relationships)\b/i.test(fl) ||
            /^region\s+\S/i.test(fl) ||
            /^script\s*$/i.test(fl) ||
            /^(playable|unlockable|nonplayable|start_date|end_date|timescale|campaign)\b/i.test(fl)
          )
        ) {
          break;
        }

        let fm;
        if ((fm = fl.match(/^ai_label\s+(\S+)/)))       { faction.aiLabel     = fm[1]; i++; continue; }
        if ((fm = fl.match(/^denari_kings_purse\s+(\d+)/))) { faction.kingsPurse = parseInt(fm[1]); i++; continue; }
        if ((fm = fl.match(/^denari\s+(\d+)/)))          { faction.treasury    = parseInt(fm[1]); i++; continue; }
        if (/^dead_until_resurrected$/i.test(fl))  { faction.deadUntilResurrected = true; i++; continue; }
        if (/^dead_until_emerged$/i.test(fl))      { faction.deadUntilEmerged = true; i++; continue; }
        if (/^re_emergent$/i.test(fl))             { faction.reEmergent = true; i++; continue; }
        if (/^undiscovered$/i.test(fl))            { faction.undiscovered = true; i++; continue; }

        // Settlement block: "settlement", "settlement castle", or with the
        // opening brace on the same line.
        if (/^settlement(\s+castle)?\s*\{?\s*$/i.test(fl)) {
          const isCastle = /castle/i.test(fl);
          const { settlement, endIndex } = parseSettlementBlock(lines, fl.includes('{') ? i : i + 1, i);
          settlement.id       = itemId++;
          settlement.faction  = faction.name;
          settlement.category = 'settlement';
          settlement.castle   = isCastle;
          faction.settlements.push(settlement);
          items.push(settlement);
          i = endIndex + 1;
          continue;
        }

        // Inline character line: character Name, type, sex, role, age N, x X, y Y
        // sub_faction prefix is handled inside parseCharacterLine
        if (/^character\s+/i.test(fl)) {
          const char = parseCharacterLine(fl, i);
          if (char) {
            char.id = itemId++;
            char.faction = faction.name;
            char.category = 'character';
            // Parse subsequent trait/ancillary/army lines
            i++;
            while (i < lines.length) {
              const cl = cleanLine(lines[i]);
              if (!cl) { i++; break; }
              // Stop if new character, settlement, character_record, relative, or next faction keyword
              if (/^(character|character_record|relative|settlement|faction|region|faction_standings|action_relationships|faction_relationships)\b/i.test(cl)) break;
              let tm;
              if ((tm = cl.match(/^traits\s+(.+)/i))) {
                // "traits TraitA N , TraitB N"
                const parts = tm[1].split(',').map(s => s.trim()).filter(Boolean);
                char.traits = parts.map(p => {
                  const pm = p.match(/(\S+)\s+(-?\d+)/);
                  return pm ? { name: pm[1], level: parseInt(pm[2]) } : { name: p, level: 1 };
                });
              } else if ((tm = cl.match(/^ancillaries\s+(.+)/i))) {
                char.ancillaries = tm[1].split(',').map(s => s.trim()).filter(Boolean);
              } else if (/^army$/i.test(cl)) {
                // parse units until next non-unit line
                i++;
                while (i < lines.length) {
                  const ul = cleanLine(lines[i]);
                  if (!ul) { i++; break; }
                  if (!/^unit\b/i.test(ul)) break;
                  // unit <name> exp N armour N weapon_lvl N
                  const um = ul.match(/^unit\s+(.+?)\s+exp\s+(\d+)\s+armour\s+(\d+)\s+weapon_lvl\s+(\d+)/i);
                  if (um) char.army.push({ unit: um[1].trim(), exp: parseInt(um[2]), armour: parseInt(um[3]), weaponLvl: parseInt(um[4]) });
                  i++;
                }
                continue;
              }
              i++;
            }
            faction.characters.push(char);
            items.push(char);
            continue;
          }
        }

        // character_record
        if ((fm = fl.match(/^character_record\s+(.+?),\s*(male|female)\s*,\s*age\s+(\d+)\s*,\s*(dead\s+\d+|never_a_leader|past_leader|leader|heir|\w+)/i))) {
          const statusRaw = fm[4].trim();
          const deadMatch = statusRaw.match(/^dead\s+(\d+)/i);
          faction.characterRecords.push({
            name: fm[1].trim(), sex: fm[2], age: parseInt(fm[3]),
            status: deadMatch ? 'dead' : statusRaw,
            deadYears: deadMatch ? parseInt(deadMatch[1]) : 0,
            recordRole: fl.split(',').slice(3).map(part => part.trim()).find(part => /^(never_a_leader|past_leader|past_heir|leader|heir)$/i.test(part)) || 'never_a_leader',
            _lineNum: i,
          });
          i++; continue;
        }

        // relative
        if (/^relative\s+/i.test(fl)) {
          // relative\tWilliam,\tMatilda,\t\tRufus,\t...end
          // Keep positions: father, wife (may be empty), children — split on commas only
          const body = fl.replace(/^relative\s+/i, '').replace(/[\s,]*\bend\s*$/i, '');
          const rel = body.split(',').map(s => s.trim());
          while (rel.length && !rel[rel.length - 1]) rel.pop();
          if (rel.length) faction.relatives.push(rel);
          i++; continue;
        }

        braceDepth += braceDelta(fl);
        if (braceDepth < 0) braceDepth = 0;
        i++;
      }

      factions.push(faction);
      continue;
    }

    // Diplomacy: faction_standings
    if ((m = line.match(/^(faction_standings)\s+(\w+)\s*,\s*([-\d.]+)\s+([\w\s,]+)/i))) {
      const targets = m[4].split(',').map(s => s.trim()).filter(Boolean);
      // Preserve the original value string to avoid 0.20 → 0.2 rounding
      factionStandings.push({ faction: m[2], value: parseFloat(m[3]), valueStr: m[3], targets });
      i++; continue;
    }

    // Diplomacy: action_relationships / faction_relationships
    if ((m = line.match(/^(action_relationships|faction_relationships)\s+(\w+)\s*,\s*(\w+)\s+([\w\s,]+)/i))) {
      const targets = m[4].split(',').map(s => s.trim()).filter(Boolean);
      factionRelationships.push({ faction: m[2], relation: m[3], targets });
      i++; continue;
    }

    // Regions section (forts/watchtowers)
    if ((m = line.match(/^region\s+(\S+)/i))) {
      // just skip the region header, parse forts and watchtowers inside
      i++;
      while (i < lines.length) {
        const rl = cleanLine(lines[i]);
        if (!rl) { i++; continue; }
        if (/^region\s+/i.test(rl) || /^(faction_standings|faction_relationships|action_relationships|script)/i.test(rl)) break;

        let wm;
        if ((wm = rl.match(/^(watchtower)\s+(\d+)\s+(\d+)/i))) {
          // Capture comment from the preceding raw line (new format: ";;; comment")
          const prevRaw = lines[i - 1] || '';
          const cmtMatch = prevRaw.match(/^;;;\s+(.+)/);
          items.push({ id: itemId++, category: 'fortification', type: 'watchtower', x: parseInt(wm[2]), y: parseInt(wm[3]), region: m[1], _lineNum: i, comment: cmtMatch ? cmtMatch[1].trim() : '' });
        } else if ((wm = rl.match(/^(fort)\s+(\d+)\s+(\d+)(.*)/i))) {
          const rest = wm[4].trim();
          // Capture comment: prefer preceding-line format (";;; comment"),
          // fall back to old inline format (";;;;; comment" on the same line)
          const prevRaw = lines[i - 1] || '';
          const cmtMatch = prevRaw.match(/^;;;\s+(.+)/);
          const oldCmtMatch = rest.match(/;;;;;\s+(.+)/);
          const comment = (cmtMatch?.[1] || oldCmtMatch?.[1] || '').trim();
          items.push({
            id: itemId++, category: 'fortification', type: 'fort',
            x: parseInt(wm[2]), y: parseInt(wm[3]),
            ...parseFortArgs(rest.replace(/;+.*$/, '')),
            region: m[1], _lineNum: i,
            comment,
          });
        }
        i++;
      }
      continue;
    }

    i++;
  }

  return {
    raw: text, items, factions, factionStandings,
    factionRelationships: synchronizeDiplomacyRelationships(factionRelationships),
    campaignName, playable, unlockable, nonplayable,
    startDate, endDate, timescale, scriptFile, flags,
  };
}

// ─── Settlement position computation ─────────────────────────────────────────
export function computeSettlementPositions(settlements, regionsData, regionsLayer) {
  if (!settlements?.length || !regionsData?.length || !regionsLayer?.data) return settlements;
  const { data, width, height } = regionsLayer;

  // Build a set of known region colors for quick lookup
  const knownColors = new Set();
  const colorMap = {};
  for (const reg of regionsData) {
    if (reg.regionName) {
      colorMap[reg.regionName.toLowerCase()] = { r: reg.r, g: reg.g, b: reg.b };
      knownColors.add(`${reg.r},${reg.g},${reg.b}`);
    }
  }

  // For each black pixel, find the best adjacent region color.
  // Prefer neighbors whose color matches a known region (avoids sea/border colors).
  const cityPx = {};
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const idx = (py * width + px) * 4;
      if (data[idx] > 5 || data[idx+1] > 5 || data[idx+2] > 5) continue;

      let bestKey = null;
      for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const nx = px + dx, ny = py + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const ni = (ny * width + nx) * 4;
        const nr = data[ni], ng = data[ni+1], nb = data[ni+2];
        if (nr < 5 && ng < 5 && nb < 5) continue;
        if (nr > 245 && ng > 245 && nb > 245) continue;
        const key = `${nr},${ng},${nb}`;
        // If this neighbor matches a known region, use it immediately
        if (knownColors.has(key)) { bestKey = key; break; }
        // Otherwise remember as fallback
        if (!bestKey) bestKey = key;
      }
      if (bestKey && !cityPx[bestKey]) {
        cityPx[bestKey] = { x: px, y: height - 1 - py };
      }
    }
  }

  return settlements.map(s => {
    const color = colorMap[s.region?.toLowerCase()];
    if (!color) return s;
    const pos = cityPx[`${color.r},${color.g},${color.b}`];
    return pos ? { ...s, x: pos.x, y: pos.y } : s;
  });
}

// ─── Serializer ───────────────────────────────────────────────────────────────
function generateSettlementBlock(s, indent = '') {
  const ind2 = indent + '\t';
  const ind3 = indent + '\t\t';
  // NOTE: opening brace is on the SAME line as settlement to avoid any stray
  // lines being inserted between "settlement" and "{" during splice operations.
  const lines = [
    `${indent}${s.castle ? 'settlement castle' : 'settlement'}`,
    `${indent}{`,
    `${ind2}level ${s.level}`,
    `${ind2}region ${s.region}`,
    ``,
    `${ind2}year_founded ${s.yearFounded ?? 0}`,
    `${ind2}population ${s.population ?? 0}`,
    `${ind2}plan_set ${s.planSet || 'default_set'}`,
    `${ind2}faction_creator ${s.factionCreator || s.faction}`,
    ...(s.buildings || []).flatMap(b => [`${ind2}building`, `${ind2}{`, `${ind3}type ${b}`, `${ind2}}`]),
    `${indent}}`,
  ];
  return lines;
}

// ─── Fort lines (vanilla + M2EX) ──────────────────────────────────────────────
// Vanilla:  fort <x> <y> <fort_model> culture <culture>
// M2EX:     fort <x> <y> <faction> <culture> [<variant>] [permanent] [name <name>]
export function parseFortArgs(rest = '') {
  const out = { faction: '', culture: '', fortType: '', permanent: false, name: '' };
  let tokens = String(rest).split(/\s+/).filter(Boolean);

  // "name <text>" swallows the remainder of the line (names may contain spaces).
  const nameIdx = tokens.findIndex(t => t.toLowerCase() === 'name');
  if (nameIdx >= 0) {
    out.name = tokens.slice(nameIdx + 1).join(' ');
    tokens = tokens.slice(0, nameIdx);
  }
  if (tokens.some(t => t.toLowerCase() === 'permanent')) {
    out.permanent = true;
    tokens = tokens.filter(t => t.toLowerCase() !== 'permanent');
  }
  // Vanilla keyword form: "culture <name>"
  const cultureIdx = tokens.findIndex(t => t.toLowerCase() === 'culture');
  if (cultureIdx >= 0) {
    if (tokens[cultureIdx + 1]) out.culture = tokens[cultureIdx + 1];
    tokens.splice(cultureIdx, 2);
  }
  if (tokens.length) {
    if (/fort/i.test(tokens[0])) {
      // Vanilla positional form: <fort_model> [<culture>]
      out.fortType = tokens[0];
      if (tokens[1]) out.culture = out.culture || tokens[1];
    } else {
      // M2EX positional form: <faction> <culture> [<variant>]
      out.faction = tokens[0];
      if (tokens[1]) out.culture = out.culture || tokens[1];
      if (tokens[2]) out.fortType = tokens[2];
    }
  }
  return out;
}

export function serializeFortLine(item) {
  if (item.type === 'watchtower') return `watchtower\t${item.x} ${item.y}`;
  let line = `fort\t${item.x} ${item.y}`;
  // A faction is only written in the M2EX form, which requires a culture after it.
  if (item.faction && item.culture) {
    line += ` ${item.faction} ${item.culture}`;
    if (item.fortType) line += ` ${item.fortType}`;
  } else {
    if (item.faction && !item.fortType) line += ` ${item.faction}`;
    if (item.fortType) line += ` ${item.fortType}`;
    if (item.culture) line += ` culture ${item.culture}`;
  }
  if (item.permanent) line += ' permanent';
  if (item.name) line += ` name ${item.name}`;
  return line;
}

export function serializeDescrStrat(stratData, overlayItems, editedSettlements = {}) {
  if (!stratData?.raw) return '';
  const lines = stratData.raw.split('\n');
  const replacements = [];

  // ── Patch existing characters/resources/forts FIRST — before ANY splice
  // (ai_label insertion, dead flags, relatives, diplomacy, playable blocks)
  // shifts line numbers. Patching later with stale _lineNum values wrote fort
  // lines onto the wrong lines, leaving duplicated/corrupted entries at the
  // end of the file.
  const fortCommentChanges = [];
  for (const item of overlayItems) {
    if (item.id < 0) continue; // new items handled below
    const orig = stratData.items?.find(o => o.id === item.id);
    if (!orig) continue;

    if (item.category === 'character' && orig._lineNum !== undefined) {
      lines[orig._lineNum] = serializeCharLine(item);
    }

    if (item.category === 'resource' && orig._lineNum !== undefined) {
      lines[orig._lineNum] = `resource\t${item.type},\t${item.x},\t${item.y}`;
    }

    if (item.category === 'fortification' && orig._lineNum !== undefined) {
      lines[orig._lineNum] = serializeFortLine(item);
      // Handle the comment line that sits just before the fort line.
      const prevRaw = lines[orig._lineNum - 1] || '';
      const hadComment = /^;;;\s+/.test(prevRaw);
      if (item.comment && hadComment) {
        lines[orig._lineNum - 1] = `;;; ${item.comment}`;
      } else if (item.comment && !hadComment) {
        fortCommentChanges.push({ lineNum: orig._lineNum, action: 'insert', text: `;;; ${item.comment}` });
      } else if (!item.comment && hadComment) {
        fortCommentChanges.push({ lineNum: orig._lineNum - 1, action: 'remove' });
      }
    }
  }
  // Settlement and fort-comment edits use ORIGINAL coordinates. Apply them
  // together before faction/global insertions shift any of those coordinates.
  const campaignFactions = [...(stratData.factions || []).map(faction => faction.name), ...(stratData.playable || []), ...(stratData.unlockable || []), ...(stratData.nonplayable || [])];
  const transferredSettlements = settlementOwnershipTransfers(lines, stratData.items || [], overlayItems, editedSettlements, campaignFactions);
  const settlementIds = new Set([...Object.keys(editedSettlements), ...transferredSettlements.keys()]);
  for (const id of settlementIds) {
    const orig = stratData.items?.find(it => it.id == id && it.category === 'settlement');
    if (!orig || orig.id < 0 || orig._lineStart === undefined) continue;
    const edits = editedSettlements[id] || {};
    const indent = (lines[orig._lineStart] || '').match(/^(\s*)/)?.[1] || '';
    // A transfer must remove the old block before inserting it under the new
    // faction. Rewriting it in place would restore the old owner on reparse.
    replacements.push({ start: orig._lineStart, end: orig._lineEnd, newLines: transferredSettlements.has(id) ? [] : generateSettlementBlock({ ...orig, ...edits }, indent) });
  }
  for (const change of fortCommentChanges) {
    replacements.push({ start: change.lineNum, end: change.action === 'insert' ? change.lineNum - 1 : change.lineNum, newLines: change.action === 'insert' ? [change.text] : [] });
  }
  // Deleted resources / fortifications: drop their original lines. Without this
  // the rewrite left them in the file and the reparse after saving recreated them.
  const removedLines = new Set();
  for (const gone of stratData.removedItems || []) {
    if (gone._lineNum === undefined || removedLines.has(gone._lineNum)) continue;
    removedLines.add(gone._lineNum);
    const hasComment = gone.category === 'fortification' && /^;;;\s+/.test(lines[gone._lineNum - 1] || '');
    replacements.push({ start: hasComment ? gone._lineNum - 1 : gone._lineNum, end: gone._lineNum, newLines: [] });
  }
  replacements.sort((a, b) => b.start - a.start);
  for (const { start, end, newLines } of replacements) lines.splice(start, end - start + 1, ...newLines);

  // ── Patch global campaign settings ──────────────────────────────────────
  const pl = (regex, newLine) => {
    const idx = lines.findIndex(l => regex.test(l.replace(/;.*$/, '').trim()));
    if (idx >= 0) lines[idx] = newLine;
  };
  if (stratData.campaignName) pl(/^campaign\b/i, `campaign\t\t${stratData.campaignName}`);
  if (stratData.startDate)    pl(/^start_date\b/i, `start_date\t${stratData.startDate}`);
  if (stratData.endDate)      pl(/^end_date\b/i, `end_date\t${stratData.endDate}`);
  if (stratData.timescale)    pl(/^timescale\b/i, `timescale\t${stratData.timescale}`);
  if (stratData.scriptFile) {
    const si = lines.findIndex(l => /^script\s*$/.test(l.replace(/;.*$/, '').trim()));
    if (si >= 0 && si + 1 < lines.length) lines[si + 1] = stratData.scriptFile;
  }
  // Boolean flags
  const BOOL_FLAGS = ['marian_reforms_disabled','marian_reforms_activated','rebelling_characters_active','rebelling_characters_inactive','gladiator_uprising_disabled','night_battles_enabled','night_battles_disabled','show_date_as_turns'];
  for (const key of BOOL_FLAGS) {
    const enabled = stratData.flags?.[key] === true;
    const idx = lines.findIndex(l => l.replace(/;.*$/, '').trim() === key);
    if (!enabled && idx >= 0) lines[idx] = `; ${key}`;
  }
  if (stratData.flags?.brigand_spawn_value !== undefined)
    pl(/^brigand_spawn_value\b/i, `brigand_spawn_value ${stratData.flags.brigand_spawn_value}`);
  if (stratData.flags?.pirate_spawn_value !== undefined)
    pl(/^pirate_spawn_value\b/i, `pirate_spawn_value ${stratData.flags.pirate_spawn_value}`);
  // Cost multipliers: patch in place, or add after timescale / end_date when new.
  const MULTIPLIERS = ['unit_cost_multiplier', 'unit_upkeep_multiplier', 'building_cost_multiplier'];
  const absent = [];
  for (const key of MULTIPLIERS) {
    const value = stratData.flags?.[key];
    const idx = lines.findIndex(l => new RegExp(`^\\s*${key}\\b`, 'i').test(l.replace(/;.*$/, '').trim()));
    if (value === undefined || value === '') { if (idx >= 0) lines[idx] = `; ${key}`; continue; }
    if (idx >= 0) lines[idx] = `${key}\t${value}`;
    else absent.push(`${key}\t${value}`);
  }
  if (absent.length) {
    const anchor = lines.findIndex(l => /^timescale\b/i.test(l.replace(/;.*$/, '').trim()));
    const endDate = anchor < 0 ? lines.findIndex(l => /^end_date\b/i.test(l.replace(/;.*$/, '').trim())) : -1;
    const insertAt = anchor >= 0 ? anchor + 1 : endDate >= 0 ? endDate + 1 : lines.length;
    lines.splice(insertAt, 0, ...absent);
  }
  // Playable / unlockable / nonplayable blocks
  const repBlock = (keyword, values) => {
    if (!values) return;
    const si = lines.findIndex(l => l.replace(/;.*$/, '').trim().toLowerCase() === keyword);
    if (si < 0) return;
    const ei = lines.findIndex((l, i) => i > si && l.replace(/;.*$/, '').trim().toLowerCase() === 'end');
    if (ei < 0) return;
    lines.splice(si, ei - si + 1, keyword, ...values.map(v => `\t${v}`), 'end');
  };
  repBlock('playable', stratData.playable);
  repBlock('unlockable', stratData.unlockable);
  repBlock('nonplayable', stratData.nonplayable);

  // ── Patch faction blocks (ai_label, denari, treasury, dead flags) ──────────
  if (stratData.factions?.length) {
    for (const faction of stratData.factions) {
      // Find the faction line in the file
      const factionLineIdx = lines.findIndex(l => {
        const cl = l.replace(/;.*$/, '').trim();
        return cl.match(/^faction\s+([^,\s]+)/i)?.[1] === faction.name;
      });
      if (factionLineIdx < 0) continue;

      let factionEnd = findFactionEnd(lines, factionLineIdx);

      // Rewrite faction header line with correct economicAI/militaryAI
      const headerParts = [`faction\t${faction.name}`];
      if (faction.economicAI && faction.militaryAI) headerParts[0] += `, ${faction.economicAI} ${faction.militaryAI}`;
      if (faction.shadowing) headerParts[0] += `, shadowing ${faction.shadowing}`;
      if (faction.shadowedBy) headerParts[0] += `, shadowed_by ${faction.shadowedBy}`;
      lines[factionLineIdx] = headerParts[0];

      // Patch or add ai_label
      const aiIdx = lines.findIndex((l, i) => i > factionLineIdx && i < factionEnd && /^\s*ai_label\b/i.test(l.replace(/;.*$/, '')));
      const aiLine = `\tai_label\t${faction.aiLabel || 'default'}`;
      if (aiIdx >= 0) lines[aiIdx] = aiLine;
      else if (faction.aiLabel && faction.aiLabel !== 'default') lines.splice(factionLineIdx + 1, 0, aiLine);

      factionEnd = findFactionEnd(lines, factionLineIdx);
      // Remove/add dead flags
      const deadFlags = ['dead_until_resurrected','dead_until_emerged','re_emergent','undiscovered'];
      for (const flag of deadFlags) {
        const idx = lines.findIndex((l, i) => i > factionLineIdx && i < factionEnd && l.replace(/;.*$/, '').trim() === flag);
        if (idx >= 0) lines.splice(idx, 1);
      }
      factionEnd = findFactionEnd(lines, factionLineIdx);
      // Insert new dead flags after ai_label line
      const insertFlagAfter = Math.max(factionLineIdx, lines.findIndex((l, i) => i > factionLineIdx && i < factionEnd && /^\s*ai_label\b/i.test(l.replace(/;.*$/, ''))));
      const flagsToInsert = [];
      if (faction.deadUntilResurrected) flagsToInsert.push('\tdead_until_resurrected');
      if (faction.deadUntilEmerged) flagsToInsert.push('\tdead_until_emerged');
      if (faction.reEmergent) flagsToInsert.push('\tre_emergent');
      if (faction.undiscovered) flagsToInsert.push('\tundiscovered');
      if (flagsToInsert.length && insertFlagAfter >= 0) {
        lines.splice(insertFlagAfter + 1, 0, ...flagsToInsert);
      }

      factionEnd = findFactionEnd(lines, factionLineIdx);
      // Patch denari
      const denariIdx = lines.findIndex((l, i) => i > factionLineIdx && i < factionEnd && /^\s*denari\b(?!_kings)/i.test(l.replace(/;.*$/, '')));
      const denariLine = `\tdenari\t${faction.treasury || 0}`;
      if (denariIdx >= 0) lines[denariIdx] = denariLine;

      // Patch denari_kings_purse
      const kpIdx = lines.findIndex((l, i) => i > factionLineIdx && i < factionEnd && /^\s*denari_kings_purse\b/i.test(l.replace(/;.*$/, '')));
      const kpLine = `\tdenari_kings_purse\t${faction.kingsPurse || 0}`;
      if (kpIdx >= 0) lines[kpIdx] = kpLine;

      // Patch edited family records in place; faction-local order also supports older cached parses.
      const recordLines = [];
      for (let ri = factionLineIdx + 1; ri < factionEnd; ri++) {
        if (/^\s*character_record\s+/i.test(lines[ri])) recordLines.push(ri);
      }
      (faction.characterRecords || []).forEach((rec, index) => {
        if (!rec._edited || recordLines[index] == null) return;
        const lineIndex = recordLines[index];
        const comment = lines[lineIndex].match(/;.*$/)?.[0];
        lines[lineIndex] = serializeCharLine({ ...rec, charType: 'family' }) + (comment ? ` ${comment}` : '');
      });

      // Rewrite relative lines if faction.relatives is defined (from family tree editor)
      if (faction.relatives !== undefined) {
        factionEnd = findFactionEnd(lines, factionLineIdx);
        // Remove all existing relative lines in this faction block
        for (let fi = factionEnd - 1; fi > factionLineIdx; fi--) {
          if (/^\s*relative\s+/i.test(lines[fi].replace(/;.*$/, ''))) {
            lines.splice(fi, 1);
            factionEnd--;
          }
        }
        // Insert new relative lines before factionEnd
        const relLines = (faction.relatives || [])
          .filter(rel => rel && rel.some(n => n))
          .map(rel => `\trelative\t${rel.join(',\t')},\tend`);
        if (relLines.length > 0) {
          lines.splice(factionEnd, 0, ...relLines);
        }
      }
    }
  }

  // Relationships must also save when the campaign has no standings entries.
  patchStratDiplomacy(lines, stratData);

  // (Existing characters/resources/forts are patched at the TOP of this
  // function, before any line-shifting splices.)

  // origIds: IDs that existed in the ORIGINAL file (positive IDs from parsing).
  // New items added by the user have negative IDs (id: -(Date.now())).
  // We detect "new" items as those with negative IDs — they need to be appended.
  const origIds = new Set((stratData.items || []).filter(i => i.id >= 0).map(i => i.id));
  const newSettlements = [
    ...overlayItems.filter(i => i.id < 0 && i.category === 'settlement'),
    ...transferredSettlements.values(),
  ];
  // Listed factions may have no starting possessions or raw campaign block.
  // Create their header only after all original-coordinate patches are done.
  for (const factionName of new Set([...transferredSettlements.values()].map(item => item.faction))) {
    if (!lines.some(line => cleanLine(line).match(/^faction\s+([^,\s]+)/i)?.[1] === factionName)) {
      const expanded = insertFactionIntoStrat(lines.join('\n'), factionName);
      lines.splice(0, lines.length, ...expanded.split('\n'));
    }
  }
  if (newSettlements.length > 0) {
    for (const s of newSettlements) {
      const factionName = s.faction || 'slave';
      // Find the faction block — handle both space and tab separators
      const factionLineIdx = lines.findIndex(l => {
        const cl = l.replace(/;.*$/, '').trim();
        // "faction <name>" or "faction <name>, ..." or "faction <name> ..."
        return /^faction[\s\t]+/.test(cl) && cl.replace(/^faction[\s\t]+/, '').split(/[\s\t,]/)[0] === factionName;
      });
      const block = generateSettlementBlock(s, '');
      if (factionLineIdx >= 0) {
        // Strategy: find the line index of the closing '}' of the LAST settlement
        // block inside this faction, then insert right after it.
        // If no settlement blocks exist, insert after the denari_kings_purse line
        // (or after the faction header line as a fallback).
        // We track brace depth to correctly find the end of each settlement block.
        let lastSettlementEndIdx = -1;
        let afterHeaderIdx = factionLineIdx; // fallback insertion point
        let braceDepth = 0;
        let insideSettlement = false;

        for (let fi = factionLineIdx + 1; fi < lines.length; fi++) {
          const raw = lines[fi];
          const fl = raw.replace(/;.*$/, '').trim();

          // Comment braces are not part of the settlement structure.
          for (const ch of fl) {
            if (ch === '{') braceDepth++;
            else if (ch === '}') braceDepth--;
          }

          // Outside any braces — check for top-level keywords
          if (braceDepth === 0) {
            // Record position of lines useful as fallback insertion (after header fields)
            if (/^denari_kings_purse\b/i.test(fl) || /^denari\b(?!_kings)/i.test(fl) || /^ai_label\b/i.test(fl)) {
              afterHeaderIdx = fi;
            }
            // A closing brace at depth 0 means we just closed a top-level block
            if (fl === '}') {
              lastSettlementEndIdx = fi;
            }
            // Hard stop: next faction, diplomacy section, region section, or script
            if (
              /^faction[\s\t]+\w/i.test(fl) ||
              /^(faction_standings|action_relationships|faction_relationships)\b/i.test(fl) ||
              /^region[\s\t]+\S/i.test(fl) ||
              /^script\s*$/i.test(fl)
            ) {
              break;
            }
            // Stop at first character-level keyword (characters come after settlements)
            // But only when NOT inside a brace block
            if (
              /^character[\s\t]+/i.test(fl) ||
              /^character_record\b/i.test(fl) ||
              /^relative\b/i.test(fl)
            ) {
              break;
            }
          }
        }

        // Determine insertion index: right after last settlement closing brace,
        // or after the last header field if no settlements found yet
        const insertIdx = lastSettlementEndIdx >= 0
          ? lastSettlementEndIdx + 1
          : afterHeaderIdx + 1;

        lines.splice(insertIdx, 0, '', ...block);
      } else {
        // No faction block found — append at end under a slave faction stub
        lines.push('', `faction\t${factionName}`, ...block);
      }
    }
  }

  // Append newly added characters (negative ID = user-created)
  // Only insert chars that have been confirmed (no _isNew flag)
  const newChars = overlayItems.filter(i => i.id < 0 && i.category === 'character' && !i._isNew);
  if (newChars.length > 0) {
    for (const char of newChars) {
      if (!char.name || !char.faction) continue;
      const factionName = char.faction;
      const factionLineIdx = lines.findIndex(l => {
        const cl = l.replace(/;.*$/, '').trim();
        return /^faction[\s\t]+/.test(cl) && cl.replace(/^faction[\s\t]+/, '').split(/[\s\t,]/)[0] === factionName;
      });

      // Build the block for this character
      const blockLines = [];
      if (char.comment) blockLines.push(`;;;;; ${char.comment}`);
      blockLines.push(serializeCharLine(char));
      if (char.charType !== 'family') {
        // M2TW correct indentation: no leading tabs on traits/ancillaries/army/unit
        if (char.traits?.length) blockLines.push(`traits\t${char.traits.map(t => `${t.name} ${t.level}`).join(' , ')}`);
        if (char.ancillaries?.length) blockLines.push(`ancillaries\t${char.ancillaries.join(', ')}`);
        if (char.army?.length) {
        blockLines.push('army');
        for (const u of char.army) {
          if (u.unit) blockLines.push(`unit\t\t${u.unit}\t\t\texp ${u.exp ?? 0} armour ${u.armour ?? 0} weapon_lvl ${u.weaponLvl ?? 0}`);
        }
        }
        blockLines.push(''); // blank line after character
      }

      if (factionLineIdx >= 0) {
        // family chars → insert after last character_record (or at factionEnd)
        // normal chars → insert before first character_record (or at factionEnd)
        const isFamily = char.charType === 'family';
        let firstRecordIdx = -1;
        let lastRecordIdx = -1;
        let braceDepth = 0;
        let factionEnd = lines.length;
        for (let fi = factionLineIdx + 1; fi < lines.length; fi++) {
          const raw = lines[fi];
          const fl = raw.replace(/;.*$/, '').trim();
          for (const ch of raw) { if (ch === '{') braceDepth++; else if (ch === '}') braceDepth--; }
          if (braceDepth > 0) continue;
          if (/^character_record\b/i.test(fl)) {
            if (firstRecordIdx < 0) firstRecordIdx = fi;
            lastRecordIdx = fi;
          }
          if (
            /^faction[\s\t]+\w/i.test(fl) ||
            /^(faction_standings|action_relationships|faction_relationships)\b/i.test(fl) ||
            /^region[\s\t]+\S/i.test(fl) ||
            /^script\s*$/i.test(fl)
          ) { factionEnd = fi; break; }
        }
        const insertIdx = isFamily
          ? (lastRecordIdx >= 0 ? lastRecordIdx + 1 : factionEnd)
          : (firstRecordIdx >= 0 ? firstRecordIdx : factionEnd);
        lines.splice(insertIdx, 0, ...blockLines);
      } else {
        lines.push('', `faction\t${factionName}`, ...blockLines);
      }
    }
  }

  // Append newly added resources (negative ID = user-created).
  // Resources are top-level entries in descr_strat.txt, placed before the
  // faction blocks (after the campaign header / playable lists / dates).
  const newResources = overlayItems.filter(i => i.id < 0 && i.category === 'resource');
  if (newResources.length > 0) {
    // Find the last existing resource line, or the first faction line as fallback
    let lastResourceIdx = -1;
    let firstFactionIdx = -1;
    for (let li = 0; li < lines.length; li++) {
      const cl = lines[li].replace(/;.*$/, '').trim();
      if (/^resource\s+\w/i.test(cl)) lastResourceIdx = li;
      if (firstFactionIdx < 0 && /^faction[\s\t]+\w/i.test(cl)) firstFactionIdx = li;
    }
    const insertIdx = lastResourceIdx >= 0
      ? lastResourceIdx + 1
      : firstFactionIdx >= 0 ? firstFactionIdx : lines.length;
    const resLines = newResources.map(r => `resource\t${r.type},\t${r.x},\t${r.y}`);
    lines.splice(insertIdx, 0, ...resLines);
  }

  // Append newly added forts and watchtowers (negative ID = user-created).
  // Forts/watchtowers MUST appear in the regions section of descr_strat.txt —
  // between the "; >>>> start of regions section <<<<" comment and the
  // "script\ncampaign_script.txt" line — inside a `region <name>` block.
  // The insertion mirrors how resources are appended: find the last
  // fort/watchtower in the target region block and insert right after it
  // (or before the block's end if none exist yet).
  const newForts = overlayItems.filter(i => i.id < 0 && i.category === 'fortification');
  if (newForts.length > 0) {
    for (const fort of newForts) {
      // Build the fort line(s). A comment, if present, goes on its OWN line
      // just before the fort line, prefixed with ";;; " (three semicolons + space).
      const fortLines = [];
      if (fort.comment) fortLines.push(`;;; ${fort.comment}`);
      fortLines.push(serializeFortLine(fort));

      // Resolve the region name: explicit property, or lookup from regions layer
      let regionName = fort.region;
      if (!regionName && stratData._regionsLookup && stratData._regionsLayer) {
        const { data, width, height } = stratData._regionsLayer;
        const px = Math.round(fort.x);
        const py = height - 1 - Math.round(fort.y);
        if (px >= 0 && py >= 0 && px < width && py < height) {
          const idx = (py * width + px) * 4;
          const r = data[idx], g = data[idx + 1], b = data[idx + 2];
          const match = stratData._regionsLookup.find(reg => reg.r === r && reg.g === g && reg.b === b);
          if (match) regionName = match.regionName;
        }
      }

      if (regionName) {
        // Find the matching `region <name>` block at TOP LEVEL (brace depth 0).
        // This skips `region <name>` fields inside settlement blocks (which are
        // inside braces) — otherwise the fort would be inserted into a settlement
        // block instead of the regions section, corrupting the file on re-parse.
        let regionIdx = -1;
        let _bd = 0;
        for (let li = 0; li < lines.length; li++) {
          const raw = lines[li];
          for (const ch of raw) {
            if (ch === '{') _bd++;
            else if (ch === '}') _bd--;
          }
          if (_bd > 0) continue;
          const cl = raw.replace(/;.*$/, '').trim();
          if (new RegExp(`^region[\\s\\t]+${regionName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(cl)) {
            regionIdx = li;
            break;
          }
        }
        if (regionIdx >= 0) {
          // Find the end of this region block AND the last fort/watchtower in it.
          // Insert after the last fort/watchtower (like resource insertion),
          // or before the block's closing line if none exist yet.
          let blockEndIdx = -1;
          let lastFortIdx = -1;
          let braceDepth = 0;
          let sawBrace = false;
          for (let fi = regionIdx + 1; fi < lines.length; fi++) {
            const raw = lines[fi];
            const fl = raw.replace(/;.*$/, '').trim();
            for (const ch of raw) {
              if (ch === '{') { braceDepth++; sawBrace = true; }
              else if (ch === '}') braceDepth--;
            }
            // Track the last fort/watchtower line inside this block
            if (/^(fort|watchtower)\s+/i.test(fl)) lastFortIdx = fi;
            // Braced format: block ends at the closing '}' line
            if (sawBrace && braceDepth === 0) { blockEndIdx = fi; break; }
            // Unbraced format: block ends at the next region/diplomacy/script line
            if (!sawBrace && (/^region[\s\t]+\S/i.test(fl) || /^(faction_standings|faction_relationships|action_relationships|script)\b/i.test(fl))) {
              blockEndIdx = fi; break;
            }
          }
          // Insert after the last fort/watchtower if there is one (like resources),
          // otherwise insert just before the block's closing line.
          const insertIdx = lastFortIdx >= 0 ? lastFortIdx + 1 : blockEndIdx;
          if (insertIdx >= 0) lines.splice(insertIdx, 0, ...fortLines);
        } else {
          // Region block not found — create a new one with a blank line ("a capo")
          // before the "region <name>" header, then default farming/famine fields.
          lines.push('', `region ${regionName}`, '', 'farming_level 0', 'famine_threat 0', '', ...fortLines);
        }
      } else {
        // No region assignable — create a generic region block with a blank line before it
        lines.push('', `region unknown_region_${fort.x}_${fort.y}`, '', 'farming_level 0', 'famine_threat 0', '', ...fortLines);
      }
    }
  }

  const result = [...lines];

  // ── Tail cleanup ──────────────────────────────────────────────────────────
  // 1. Remove every "script" + filename pair wherever it sits (it must only
  //    appear once, at the very end of the file).
  const scriptFileName = stratData.scriptFile;
  for (let i = result.length - 1; i >= 0; i--) {
    const c = result[i].replace(/;.*$/, '').trim();
    if (/^script$/i.test(c)) {
      let j = i + 1;
      while (j < result.length && !result[j].replace(/;.*$/, '').trim()) j++;
      if (j < result.length) result.splice(j, 1);
      result.splice(i, 1);
    }
  }
  // 2. Deduplicate fort/watchtower lines (same type + coordinates) — stale
  //    duplicates at the end of the regions section crash the game. Keep the
  //    first occurrence, drop the rest (with their ";;; comment" line).
  const seenForts = new Set();
  for (let i = 0; i < result.length; i++) {
    const c = result[i].replace(/;.*$/, '').trim();
    const m = c.match(/^(fort|watchtower)\s+(\d+)\s+(\d+)/i);
    if (!m) continue;
    const key = `${m[1].toLowerCase()} ${m[2]} ${m[3]}`;
    if (seenForts.has(key)) {
      result.splice(i, 1);
      if (i - 1 >= 0 && /^;;;\s+/.test(result[i - 1])) { result.splice(i - 1, 1); i--; }
      i--;
    } else {
      seenForts.add(key);
    }
  }
  // 3. Preserve the absence of a script; never invent a reference to a missing file.
  while (result.length && !result[result.length - 1].trim()) result.pop();
  if (scriptFileName) result.push('', 'script', scriptFileName);

  return result.join('\n');
}

// ─── descr_regions.txt ────────────────────────────────────────────────────────
// Format per block (9 non-blank, non-comment lines, plus an optional legion line):
//   (province name)
//   legion: (name)   — optional, must exist in regions_and_settlement_names.txt
//   (settlement name)
//   (faction creator)
//   (rebel faction)
//   R G B
//   resource1, resource2, ...  (may be blank)
//   triumph_points              (integer, default 5)
//   farm_level                  (integer, default 5)
//   religions { name val name val ... }
export function parseDescrRegions(text) {
  const regions = [];
  // Strip inline comments but preserve blank lines to separate blocks
  const lines = text.split('\n').map(l => l.replace(/;.*$/, '').trimEnd());

  // Collect non-blank stripped lines per region block
  const stripped = [];
  for (const raw of lines) {
    const t = raw.trim();
    // Skip empty lines and any residual comment-only lines (e.g. lines that were purely semicolons)
    if (!t || /^[;\s]+$/.test(t)) continue;
    stripped.push(t);
  }

  let i = 0;
  while (i < stripped.length) {
    // Optional `legion: <name>` line sits between the province name and the
    // settlement name, shifting the rest of the block down by one line.
    // See https://www.twcenter.net/threads/legion-names-for-mtw2.352256/
    const legionOffset = /^legion\s*:/i.test(stripped[i + 1] || '') ? 1 : 0;
    const legionName = legionOffset
      ? (stripped[i + 1].match(/^legion\s*:\s*(\S+)/i)?.[1] || '')
      : '';

    // ── M2EX wasteland short form ───────────────────────────────────────────
    // <regionName>\nwasteland\nR G B (3 lines, no settlement/owner/economy).
    // See https://github.com/Pannoniae/rex/blob/master/modding/wasteland_regions.md
    if (
      i + 2 + legionOffset <= stripped.length - 1 &&
      /^wasteland$/i.test(stripped[i + 1 + legionOffset]) &&
      /^\d+\s+\d+\s+\d+$/.test(stripped[i + 2 + legionOffset])
    ) {
      const regionName = stripped[i++];
      if (legionOffset) i++; // skip the legion line
      i++; // skip the 'wasteland' keyword (where the settlement name normally sits)
      const rgbParts = stripped[i++].split(/\s+/);
      const r = parseInt(rgbParts[0]) || 0;
      const g = parseInt(rgbParts[1]) || 0;
      const b = parseInt(rgbParts[2]) || 0;
      regions.push({
        regionName, legionName, settlementName: 'wasteland', wasteland: true,
        factionCreator: '', rebelFaction: '', r, g, b,
        resources: [], val1: 0, val2: 0, religions: {},
      });
      continue;
    }

    // ── Standard 9-line form ───────────────────────────────────────────────
    // The 5th line in a block must be RGB values (3 numbers). If not, skip this
    // line to re-sync (handles stray comment remnants or section headers).
    if (i + 8 + legionOffset > stripped.length - 1) { i++; continue; }
    const rgbCandidate = stripped[i + 4 + legionOffset];
    if (!rgbCandidate || !/^\d+\s+\d+\s+\d+$/.test(rgbCandidate)) { i++; continue; }

    const regionName     = stripped[i++];
    if (legionOffset) i++; // skip the legion line (captured above)
    const settlementName = stripped[i++];
    const factionCreator = stripped[i++];
    const rebelFaction   = stripped[i++];
    const rgbParts       = stripped[i++].split(/\s+/);
    const r = parseInt(rgbParts[0]) || 0;
    const g = parseInt(rgbParts[1]) || 0;
    const b = parseInt(rgbParts[2]) || 0;
    const resourcesLine  = stripped[i++] || '';
    const resources      = resourcesLine.split(',').map(s => s.trim()).filter(Boolean);
    const val1           = parseInt(stripped[i++]) || 0;
    const val2           = parseInt(stripped[i++]) || 0;
    const relLine        = stripped[i++] || '';
    const relMatch       = relLine.match(/religions\s*\{([^}]*)\}/);
    const religions      = {};
    if (relMatch) {
      const parts = relMatch[1].trim().split(/\s+/);
      for (let j = 0; j < parts.length; j += 2) {
        if (parts[j] && parts[j + 1] !== undefined) religions[parts[j]] = parseInt(parts[j + 1]);
      }
    }
    // Long-form wasteland: settlement-name line already holds the 'wasteland'
    // keyword but the rest of the body is still present (still read, ignored).
    const isWasteland = /^wasteland$/i.test(settlementName);
    regions.push({
      regionName,
      legionName,
      settlementName: isWasteland ? 'wasteland' : settlementName,
      wasteland: isWasteland,
      factionCreator, rebelFaction, r, g, b, resources, val1, val2, religions,
    });
  }
  return regions;
}

// ─── Regions serializer ───────────────────────────────────────────────────────
export function serializeDescrRegions(regions, allReligions) {
  // A wasteland province MUST always be the LAST entry in descr_regions.txt, so
  // sort all wasteland regions to the end while preserving the relative order of
  // the non-wasteland regions at the head of the file.
  const sorted = [...regions].sort((a, b) =>
    (a.wasteland ? 1 : 0) - (b.wasteland ? 1 : 0)
  );
  return sorted.map(reg => {
    // Optional legion line, directly under the province name.
    const legionLine = reg.legionName?.trim() ? `legion: ${reg.legionName.trim()}` : null;
    // Wasteland short form: <regionName>\nwasteland\nR G B
    if (reg.wasteland) {
      return [reg.regionName, ...(legionLine ? [legionLine] : []), 'wasteland', `${reg.r} ${reg.g} ${reg.b}`].join('\n');
    }
    // Standard 9-line form
    let relEntries;
    const relObj = reg.religions || {};
    if (allReligions?.length > 0) {
      relEntries = allReligions.map(name => `${name} ${relObj[name] ?? 0}`).join(' ');
    } else {
      relEntries = Object.entries(relObj).map(([k, v]) => `${k} ${v}`).join(' ');
    }
    const resourcesLine = (reg.resources || []).length > 0 ? (reg.resources || []).join(', ') : 'none';
    return [
      reg.regionName,
      ...(legionLine ? [legionLine] : []),
      reg.settlementName,
      reg.factionCreator,
      reg.rebelFaction || 'slave',
      `${reg.r} ${reg.g} ${reg.b}`,
      resourcesLine,
      String(reg.val1 ?? 0),
      String(reg.val2 ?? 0),
      relEntries ? `religions { ${relEntries} }` : 'religions {  }',
    ].join('\n');
  }).join('\n\n');
}

// ─── regions_and_settlement_names.txt ─────────────────────────────────────────
export function parseSettlementNames(text) {
  const names = {};
  // Two accepted layouts per entry:
  //   1. {key}value         — the engine / extract-from-strings.bin format
  //   2. {key}\nvalue       — the hand-edited two-line format
  // Lines beginning with `;` are M2TW comments (usually deactivated regions
  // removed from the mod) — skipping them keeps those stale entries out of
  // the rebuilt file. Line endings may be LF or CRLF; a leading `¬`/BOM is
  // trimmed off each line so the first key still matches.
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/^[\s\u00AC\uFEFF]+/, '').replace(/\s+$/, ''));
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line.startsWith(';')) continue;
    let m = line.match(/^\{([^}]+)\}(.+)$/);
    if (m) { const k = m[1].trim(); if (k) names[k] = m[2].trim(); continue; }
    m = line.match(/^\{([^}]+)\}$/);
    if (m) {
      const key = m[1].trim();
      let j = i + 1;
      while (j < lines.length && (!lines[j] || lines[j].startsWith(';'))) j++;
      if (key) { names[key] = j < lines.length ? lines[j] : ''; i = j; }
    }
  }
  return names;
}

// ─── descr_win_conditions.txt ─────────────────────────────────────────────────
// Format: faction_name\n  hold_regions ...\n  take_regions N\n  outlive ...\n  short_campaign ...
export function parseWinConditions(text) {
  const factions = {};
  const lines = text.split('\n');
  let current = null;
  let inShort = false;

  for (const raw of lines) {
    let line = raw.replace(/;.*$/, '').trim();
    if (!line) continue;

    let m;
    // New faction entry: a line with a single word that is a faction name
    if (/^\w+$/.test(line) && !['hold_regions','take_regions','outlive','short_campaign'].includes(line)) {
      current = line;
      inShort = false;
      factions[current] = {
        holdRegions: [], takeRegions: 0, outlive: [],
        short: { holdRegions: [], takeRegions: 0, outlive: [] }
      };
      continue;
    }
    if (!current) continue;

    if ((m = line.match(/^short_campaign(?:\s+(.*))?$/))) {
      inShort = true;
      line = m[1] || '';
      if (!line) continue;
    }

    if ((m = line.match(/^hold_regions\s*(.*)/))) {
      const regs = m[1].trim().split(/\s+/).filter(Boolean);
      if (inShort) factions[current].short.holdRegions = regs;
      else factions[current].holdRegions = regs;
    } else if ((m = line.match(/^take_regions\s+(\d+)/))) {
      if (inShort) factions[current].short.takeRegions = parseInt(m[1]);
      else factions[current].takeRegions = parseInt(m[1]);
    } else if ((m = line.match(/^outlive\s*(.*)/))) {
      const facs = m[1].trim().split(/\s+/).filter(Boolean);
      if (inShort) factions[current].short.outlive = facs;
      else factions[current].outlive = facs;
    }
  }
  return factions;
}

export function serializeWinConditions(winConditions) {
  const lines = [];
  for (const [faction, cond] of Object.entries(winConditions)) {
    lines.push(faction);
    lines.push(`hold_regions ${cond.holdRegions.join(' ')}`);
    lines.push(`take_regions ${cond.takeRegions}`);
    if (cond.outlive.length) lines.push(`outlive ${cond.outlive.join(' ')}`);
    else lines.push('outlive');
    lines.push('short_campaign hold_regions ' + (cond.short.holdRegions.join(' ')));
    lines.push(`take_regions ${cond.short.takeRegions}`);
    if (cond.short.outlive.length) lines.push(`outlive ${cond.short.outlive.join(' ')}`);
    else lines.push('outlive');
    lines.push('');
  }
  return lines.join('\n');
}

// ─── descr_sm_factions.txt ───────────────────────────────────────────────────
export function parseDescrSmFactions(text) {
  const factions = {};
  let currentFaction = null;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/;.*$/, '').trim();
    if (!line) continue;
    let m;
    if ((m = line.match(/^faction\s+(\w+)/))) { currentFaction = m[1]; factions[currentFaction] = {}; continue; }
    if (!currentFaction) continue;
    if ((m = line.match(/^primary_colour\s+red\s+(\d+),?\s*green\s+(\d+),?\s*blue\s+(\d+)/))) {
      factions[currentFaction].primaryColor = { r: parseInt(m[1]), g: parseInt(m[2]), b: parseInt(m[3]) };
    }
    if ((m = line.match(/^secondary_colour\s+red\s+(\d+),?\s*green\s+(\d+),?\s*blue\s+(\d+)/))) {
      factions[currentFaction].secondaryColor = { r: parseInt(m[1]), g: parseInt(m[2]), b: parseInt(m[3]) };
    }
    if ((m = line.match(/^logo_filename\s+(.+)/))) {
      factions[currentFaction].logo = m[1].trim();
    }
  }
  return factions;
}