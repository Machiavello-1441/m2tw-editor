// Parser and source-preserving serializer for export_descr_unit.txt (EDU)
import { patchEditedUnit } from './eduSourceEdits';

export const CATEGORIES = ['infantry', 'cavalry', 'siege', 'ship'];
export const CLASSES = ['light', 'heavy', 'missile', 'spearmen'];
export const VOICE_TYPES = ['Heavy', 'Light', 'General'];
export const ACCENTS = ['English', 'Scottish', 'French', 'German', 'Mediterranean', 'East_European', 'Arabic', 'Mongolian', 'Chinese', 'Japanese', 'Dutch', 'Portuguese', 'Spanish'];
export const BANNER_FACTIONS = ['main_spear', 'main_infantry', 'main_cavalry', 'main_missile'];
export const BANNER_HOLY = ['crusade', 'jihad', 'none'];
export const UNIT_ATTRIBUTES = [
  'sea_faring','hide_forest','hide_improved_forest','hide_anywhere','frighten_foot',
  'frighten_mounted','can_run_amok','general_unit','general_unit_upgrade','cantabrian_circle',
  'no_custom','not_horde','very_hardy','hardy','can_withdraw','can_sap',
  'free_upkeep_unit','is_peasant','slave','power_charge','mercenary_unit',
  'pike','spear','warcry','drilled','legionary_name','screeching_women',
  'rapid_reload','thrown','javelin','ghost_unit',
  // M2EX / REX additions
  'can_dismount','immune_arrows','immune_fire','resistance_projectiles','shielded',
  'enduring_fortitude','stun_immune','unstoppable',
];
export const WEAPON_TYPES = ['melee','missile'];
export const WEAPON_TECH = ['melee_simple','melee_blade','melee_blade_slash','melee_blade_thrust','missile','missile_mechanical','missile_gunpowder','siege_missile'];
export const DAMAGE_TYPES = ['piercing','slashing','blunt','fire'];
export const WEAPON_NAMES = ['none','spear','sword','axe','mace','hammer','pike','lance','halberd','club','bow','crossbow','catapult_shot','ballista_bolt','trebuchet_shot','fire_bolt','carbine_bullet','pistol_bullet','arquebus_bullet'];
export const PROJECTILE_TYPES = ['no','arrow','bolt','rock','heavy_rock','quicklime','fire_pot','carbine_bullet','pistol_bullet','arquebus_bullet'];
export const ARMOUR_MATERIALS = ['flesh','leather','metal','plate'];
export const MENTAL_TYPES = ['impetuous','normal','calm','steady'];
export const MENTAL_TRAINING = ['untrained','trained','highly_trained','disciplined'];
export const FORMATIONS = ['square','wedge','phalanx','horde','testudo','schiltron','shield_wall','column','line'];
export const OWNERSHIP_FACTIONS = [
  'slave','aztecs','england','france','hre','denmark','spain','portugal','milan','venice',
  'papal_states','sicily','byzantium','russia','moors','turks','mongols','timurids',
  'poland','hungary','scotland','rebels','aztec_rebels','seljuk_rebels','norway',
];

function parseKV(line) {
  const match = line.match(/^(\S+)(?:[ \t]+(.*))?$/);
  return match ? { key: match[1].toLowerCase(), value: (match[2] || '').trim() } : { key: '', value: '' };
}

/**
 * M2EX `soldiers` block: count/extras/mass, a skeleton model and one model pool
 * per armour level. Returns the block and the index of its closing brace.
 */
function parseSoldiers(lines, startIndex, header) {
  const [count, extras, mass, radius, height] = header.split(',').map(s => s.trim());
  const block = {
    count: parseInt(count) || 60, extras: parseInt(extras) || 0, mass: mass || 1,
    radius: radius || '', height: height || '', skeleton: '', pools: [],
  };
  let depth = 0, pool = null, opened = false, index = startIndex;
  for (index = startIndex + 1; index < lines.length; index++) {
    const raw = lines[index].split(';')[0].trim();
    if (!raw) continue;
    if (raw === '{') { depth++; opened = true; continue; }
    if (raw === '}') { depth--; if (depth <= 0) break; if (depth === 1) pool = null; continue; }
    if (depth === 1 && /^skeleton\s+/i.test(raw)) { block.skeleton = raw.replace(/^skeleton\s+/i, '').trim(); continue; }
    const head = depth === 1 ? raw.match(/^(default|armour\s+\d+)\s*(.*)$/i) : null;
    if (head) {
      pool = { level: head[1].toLowerCase().replace(/\s+/, ' '), models: [] };
      const inline = head[2].replace(/[{}]/g, '').trim();
      if (inline) pool.models.push(...inline.split(/[\s,]+/).filter(Boolean));
      block.pools.push(pool);
      const open = (raw.match(/{/g) || []).length, close = (raw.match(/}/g) || []).length;
      depth += open - close;
      if (open) opened = true;
      continue;
    }
    if (depth >= 2 && pool) pool.models.push(...raw.split(/[\s,]+/).filter(Boolean));
  }
  return { block, next: index };
}

function soldierPoolLines(soldiers) {
  const numbers = [soldiers.count, soldiers.extras, soldiers.mass];
  if (soldiers.radius !== '' && soldiers.radius !== undefined) numbers.push(soldiers.radius);
  if (soldiers.height !== '' && soldiers.height !== undefined) numbers.push(soldiers.height);
  const lines = [`soldiers         ${numbers.join(', ')}`, `{`];
  if (soldiers.skeleton) lines.push(`    skeleton  ${soldiers.skeleton}`);
  for (const pool of soldiers.pools || []) {
    if (!pool.models?.length) continue;
    lines.push(`    ${pool.level}`);
    lines.push(`    {`);
    for (const model of pool.models) lines.push(`        ${model}`);
    lines.push(`    }`);
  }
  lines.push(`}`);
  return lines;
}

function parseUnit(lines) {
  const unit = {
    type: '', dictionary: '', dictionaryComment: '',
    category: 'infantry', class: 'heavy', voice_type: 'Heavy', accent: '',
    banner_faction: 'main_infantry', banner_unit: '', banner_holy: 'none',
    // soldier: model, num, extras, mass
    soldier_model: '', soldier_num: 60, soldier_extras: 0, soldier_mass: 1,
    officer1: '', officer2: '', officer3: '',
    mount: '', mount_effect: '',
    attributes: [],
    move_speed_mod: '',
    // formation: spacing, rank_spacing, deep_spacing, deep_rank_spacing, ranks, formations...
    formation: '1.2, 1.2, 2.4, 2.4, 8, square',
    stat_health: '1, 0',
    // stat_pri: attack, charge, projectile, range, ammunition, weapontype, tech, damage, weapon, lethality, minRange, canShootOverWalls
    stat_pri: '7, 3, no, 0, 0, melee, melee_blade, piercing, sword, 25, 1',
    stat_pri_attr: 'no',
    stat_sec: '5, 2, no, 0, 0, melee, melee_blade, piercing, sword, 25, 1',
    stat_sec_attr: 'no',
    // armour: armour, defence_skill, shield, material
    stat_pri_armour: '3, 5, 2, flesh',
    stat_sec_armour: '0, 0, flesh',
    stat_heat: 2,
    stat_ground: '2, -1, 3, 2',
    // mental: morale, discipline, training
    stat_mental: '11, normal, trained',
    stat_charge_dist: 30,
    stat_fire_delay: 0,
    stat_food: '60, 300',
    // cost: turns, cost, upkeep, upgrade_weapon, upgrade_armour, custom_limit, exp_requirement, move_pts
    stat_cost: '1, 500, 175, 100, 100, 500, 4, 100',
    armour_ug_levels: '3',
    armour_ug_models: '',
    armour_ug_card: '',
    armour_ug_info: '',
    // M2EX: per-unit melee crowd spacing, written after stat_mental.
    spacing_factor: '', status_spacing: '', fatigue_spacing: '', morale_spacing: '',
    // M2EX: dismounting.
    dismount_attack: '', dismount_armour: '', dismount_health: '', dismount_morale: '', dismount_speed: '',
    dismount_model: '', dismount_skeleton: '', dismount_as: '',
    dismount_stat_pri: '', dismount_stat_pri_attr: '', dismount_stat_sec: '', dismount_stat_sec_attr: '',
    dismount_attack_sec: '',
    // M2EX: model pool. Null means the classic soldier line.
    soldiers: null,
    ownership: ['england'],
    era0: [], era1: [], era2: [],
    info_pics: '',
    card_pic: '',
    card_info: '',
    _rawLines: [],
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(';')) continue;
    const { key, value } = parseKV(trimmed);
    // Strip inline comments
    const cleanVal = value.split(';')[0].trim();

    switch (key) {
      case 'type': unit.type = cleanVal; break;
      case 'dictionary': {
        const parts = value.split(';');
        unit.dictionary = parts[0].trim();
        unit.dictionaryComment = parts[1] ? parts[1].trim() : '';
        break;
      }
      case 'category': unit.category = cleanVal; break;
      case 'class': unit.class = cleanVal; break;
      case 'voice_type': unit.voice_type = cleanVal; break;
      case 'accent': unit.accent = cleanVal; break;
      case 'banner': {
        // "banner faction main_spear" or "banner holy crusade" or "banner unit dragon_standard"
        const rest = cleanVal;
        if (rest.startsWith('faction')) unit.banner_faction = rest.replace('faction', '').trim();
        else if (rest.startsWith('holy')) unit.banner_holy = rest.replace('holy', '').trim();
        else if (rest.startsWith('unit')) unit.banner_unit = rest.replace('unit', '').trim();
        break;
      }
      case 'soldier': {
        const parts = cleanVal.split(',').map(s => s.trim());
        unit.soldier_model = parts[0] || '';
        unit.soldier_num = parseInt(parts[1]) || 60;
        unit.soldier_extras = parseInt(parts[2]) || 0;
        unit.soldier_mass = parseFloat(parts[3]) || 1;
        break;
      }
      case 'officer':
        if (!unit.officer1) unit.officer1 = cleanVal;
        else if (!unit.officer2) unit.officer2 = cleanVal;
        else unit.officer3 = cleanVal;
        break;
      case 'mount': unit.mount = cleanVal; break;
      case 'mount_effect': unit.mount_effect = cleanVal; break;
      case 'attributes': unit.attributes = cleanVal.split(',').map(s => s.trim()).filter(Boolean); break;
      case 'move_speed_mod': unit.move_speed_mod = cleanVal; break;
      case 'formation': unit.formation = cleanVal; break;
      case 'stat_health': unit.stat_health = cleanVal; break;
      case 'stat_pri': unit.stat_pri = cleanVal; break;
      case 'stat_pri_attr': unit.stat_pri_attr = cleanVal; break;
      case 'stat_sec': unit.stat_sec = cleanVal; break;
      case 'stat_sec_attr': unit.stat_sec_attr = cleanVal; break;
      case 'stat_pri_armour': unit.stat_pri_armour = cleanVal; break;
      case 'stat_sec_armour': unit.stat_sec_armour = cleanVal; break;
      case 'stat_heat': unit.stat_heat = parseInt(cleanVal) || 0; break;
      case 'stat_ground': unit.stat_ground = cleanVal; break;
      case 'stat_mental': unit.stat_mental = cleanVal; break;
      case 'stat_charge_dist': unit.stat_charge_dist = parseInt(cleanVal) || 30; break;
      case 'stat_fire_delay': unit.stat_fire_delay = parseInt(cleanVal) || 0; break;
      case 'stat_food': unit.stat_food = cleanVal; break;
      case 'stat_cost': unit.stat_cost = cleanVal; break;
      case 'armour_ug_levels': unit.armour_ug_levels = cleanVal; break;
      case 'armour_ug_models': unit.armour_ug_models = cleanVal; break;
      case 'ownership': unit.ownership = cleanVal.split(',').map(s => s.trim()).filter(Boolean); break;
      case 'era': {
        const rest = cleanVal;
        if (rest.startsWith('0')) unit.era0 = rest.replace(/^0\s+/, '').split(',').map(s => s.trim()).filter(Boolean);
        else if (rest.startsWith('1')) unit.era1 = rest.replace(/^1\s+/, '').split(',').map(s => s.trim()).filter(Boolean);
        else if (rest.startsWith('2')) unit.era2 = rest.replace(/^2\s+/, '').split(',').map(s => s.trim()).filter(Boolean);
        break;
      }
      case 'info_pic_dir': unit.info_pics = cleanVal; break;
      case 'card_pic_dir': unit.card_pic = cleanVal; break;
      case 'card_info_pic_dir': unit.card_info = cleanVal; break;
      case 'soldiers': {
        const parsed = parseSoldiers(lines, i, cleanVal);
        unit.soldiers = parsed.block;
        // Keep the classic fields usable for the modeldb, ownership and sprite tabs.
        if (!unit.soldier_model) unit.soldier_model = parsed.block.skeleton;
        unit.soldier_num = parsed.block.count;
        unit.soldier_extras = parsed.block.extras;
        unit.soldier_mass = parsed.block.mass;
        i = parsed.next;
        break;
      }
      case 'spacing_factor': unit.spacing_factor = cleanVal; break;
      case 'status_spacing': unit.status_spacing = cleanVal; break;
      case 'fatigue_spacing': unit.fatigue_spacing = cleanVal; break;
      case 'morale_spacing': unit.morale_spacing = cleanVal; break;
      case 'armour_ug_card': unit.armour_ug_card = cleanVal; break;
      case 'armour_ug_info': unit.armour_ug_info = cleanVal; break;
      default:
        if (key.startsWith('dismount_') && key in unit) unit[key] = cleanVal;
        break;
    }
  }
  return unit;
}

export function parseEDU(text) {
  if (typeof text !== 'string') throw new TypeError('EDU source must be text.');
  // Locate blocks without normalising whitespace/newlines or discarding headers.
  const starts = [...text.matchAll(/^[ \t\uFEFF]*type[ \t]+[^\r\n]*(?:\r\n|\r|\n|$)/gmi)];
  const prefix = text.slice(0, starts[0]?.index ?? text.length);
  const units = starts.map((match, index) => {
    const source = text.slice(match.index, starts[index + 1]?.index ?? text.length);
    const unit = parseUnit(source.split(/\r\n|\r|\n/));
    unit._sourceText = source;
    unit._sourcePrefix = prefix;
    unit._sourceGenerated = serializeNewUnit(unit);
    return unit;
  });
  units._sourcePrefix = prefix;
  return units;
}

export function serializeUnit(unit) {
  const generated = serializeNewUnit(unit);
  if (typeof unit._sourceText === 'string' && typeof unit._sourceGenerated === 'string') {
    return patchEditedUnit(unit._sourceText, unit._sourceGenerated, generated);
  }
  // Templates are for deliberately created new units, never a fallback for
  // faction duplication or reconstruction of an imported EDU.
  return generated;
}

function serializeNewUnit(unit) {
  const lines = [];
  lines.push(`type             ${unit.type}`);
  lines.push(`dictionary       ${unit.dictionary}      ; ${unit.dictionaryComment || (unit._sourceText !== undefined ? '' : unit.type)}`);
  lines.push(`category         ${unit.category}`);
  lines.push(`class            ${unit.class}`);
  lines.push(`voice_type       ${unit.voice_type}`);
  if (unit.accent) lines.push(`accent           ${unit.accent}`);
  lines.push(`banner faction   ${unit.banner_faction}`);
  if (unit.banner_unit) lines.push(`banner unit      ${unit.banner_unit}`);
  if (unit.banner_holy && unit.banner_holy !== 'none') lines.push(`banner holy      ${unit.banner_holy}`);
  if (unit.soldiers?.skeleton) lines.push(...soldierPoolLines(unit.soldiers));
  else lines.push(`soldier          ${unit.soldier_model}, ${unit.soldier_num}, ${unit.soldier_extras}, ${unit.soldier_mass}`);
  if (unit.officer1) lines.push(`officer          ${unit.officer1}`);
  if (unit.officer2) lines.push(`officer          ${unit.officer2}`);
  if (unit.officer3) lines.push(`officer          ${unit.officer3}`);
  if (unit.mount) lines.push(`mount            ${unit.mount}`);
  if (unit.mount_effect) lines.push(`mount_effect     ${unit.mount_effect}`);
  if (unit.attributes.length > 0) lines.push(`attributes       ${unit.attributes.join(', ')}`);
  if (unit.move_speed_mod) lines.push(`move_speed_mod   ${unit.move_speed_mod}`);
  lines.push(`formation        ${unit.formation}`);
  lines.push(`stat_health      ${unit.stat_health}`);
  lines.push(`stat_pri         ${unit.stat_pri}`);
  lines.push(`;stat_pri_ex     0, 0, 0`);
  lines.push(`stat_pri_attr    ${unit.stat_pri_attr}`);
  lines.push(`stat_sec         ${unit.stat_sec}`);
  lines.push(`;stat_sec_ex     0, 0, 0`);
  lines.push(`stat_sec_attr    ${unit.stat_sec_attr}`);
  lines.push(`stat_pri_armour  ${unit.stat_pri_armour}`);
  lines.push(`;stat_armour_ex  0, 0, 0, 0, 5, 0, 0, flesh`);
  lines.push(`stat_sec_armour  ${unit.stat_sec_armour}`);
  lines.push(`stat_heat        ${unit.stat_heat}`);
  lines.push(`stat_ground      ${unit.stat_ground}`);
  lines.push(`stat_mental      ${unit.stat_mental}`);
  if (unit.spacing_factor !== '' && unit.spacing_factor !== undefined) lines.push(`spacing_factor   ${unit.spacing_factor}`);
  if (unit.status_spacing) lines.push(`status_spacing   ${unit.status_spacing}`);
  if (unit.fatigue_spacing) lines.push(`fatigue_spacing  ${unit.fatigue_spacing}`);
  if (unit.morale_spacing) lines.push(`morale_spacing   ${unit.morale_spacing}`);
  lines.push(`stat_charge_dist ${unit.stat_charge_dist}`);
  lines.push(`stat_fire_delay  ${unit.stat_fire_delay}`);
  lines.push(`stat_food        ${unit.stat_food}`);
  lines.push(`stat_cost        ${unit.stat_cost}`);
  for (const key of ['dismount_attack', 'dismount_armour', 'dismount_health', 'dismount_morale', 'dismount_speed',
    'dismount_model', 'dismount_skeleton', 'dismount_as', 'dismount_stat_pri', 'dismount_stat_pri_attr',
    'dismount_stat_sec', 'dismount_stat_sec_attr', 'dismount_attack_sec']) {
    if (unit[key]) lines.push(`${key.padEnd(16)} ${unit[key]}`);
  }
  if (!unit.soldiers?.skeleton) {
    lines.push(`armour_ug_levels ${unit.armour_ug_levels}`);
    if (unit.armour_ug_models) lines.push(`armour_ug_models ${unit.armour_ug_models}`);
    if (unit.armour_ug_card) lines.push(`armour_ug_card   ${unit.armour_ug_card}`);
    if (unit.armour_ug_info) lines.push(`armour_ug_info   ${unit.armour_ug_info}`);
  }
  lines.push(`ownership        ${unit.ownership.join(', ')}`);
  if (unit.era0.length) lines.push(`era 0            ${unit.era0.join(', ')}`);
  if (unit.era1.length) lines.push(`era 1            ${unit.era1.join(', ')}`);
  if (unit.era2.length) lines.push(`era 2            ${unit.era2.join(', ')}`);
  if (unit.info_pics) lines.push(`info_pic_dir     ${unit.info_pics}`);
  if (unit.card_pic) lines.push(`card_pic_dir     ${unit.card_pic}`);
  if (unit.card_info) lines.push(`card_info_pic_dir ${unit.card_info}`);
  return lines.join('\n');
}

export function serializeEDU(units) {
  const original = units.find(unit => typeof unit._sourceText === 'string');
  if (!original) return (units._sourcePrefix || '') + units.map(serializeUnit).join('\n\n');
  const newline = original._sourceText.match(/\r\n|\r|\n/)?.[0] || '\n';
  let out = units._sourcePrefix ?? original._sourcePrefix ?? '';
  for (let index = 0; index < units.length; index++) {
    if (index > 0 && out && !/[\r\n]$/.test(out)) out += newline;
    out += serializeUnit(units[index]);
  }
  return out;
}

export function createDefaultUnit() {
  return {
    _createdInEditor: true, type: 'New_Unit', dictionary: 'New_Unit', dictionaryComment: 'New Unit',
    category: 'infantry', class: 'heavy', voice_type: 'Heavy', accent: '',
    banner_faction: 'main_infantry', banner_unit: '', banner_holy: 'none',
    soldier_model: 'New_Unit', soldier_num: 60, soldier_extras: 0, soldier_mass: 1,
    officer1: '', officer2: '', officer3: '',
    mount: '', mount_effect: '',
    attributes: ['sea_faring', 'can_withdraw'],
    move_speed_mod: '',
    formation: '1.2, 1.2, 2.4, 2.4, 8, square',
    stat_health: '1, 0',
    stat_pri: '7, 3, no, 0, 0, melee, melee_blade, piercing, sword, 25, 1',
    stat_pri_attr: 'no',
    stat_sec: '5, 2, no, 0, 0, melee, melee_blade, piercing, sword, 25, 1',
    stat_sec_attr: 'no',
    stat_pri_armour: '3, 5, 2, flesh',
    stat_sec_armour: '0, 0, flesh',
    stat_heat: 2,
    stat_ground: '2, -1, 3, 2',
    stat_mental: '11, normal, trained',
    stat_charge_dist: 30,
    stat_fire_delay: 0,
    stat_food: '60, 300',
    stat_cost: '1, 500, 175, 100, 100, 500, 4, 100',
    armour_ug_levels: '3',
    armour_ug_models: 'New_Unit',
    armour_ug_card: '', armour_ug_info: '',
    spacing_factor: '', status_spacing: '', fatigue_spacing: '', morale_spacing: '',
    dismount_attack: '', dismount_armour: '', dismount_health: '', dismount_morale: '', dismount_speed: '',
    dismount_model: '', dismount_skeleton: '', dismount_as: '',
    dismount_stat_pri: '', dismount_stat_pri_attr: '', dismount_stat_sec: '', dismount_stat_sec_attr: '',
    dismount_attack_sec: '',
    soldiers: null,
    ownership: ['england'],
    era0: [], era1: [], era2: [],
    info_pics: '', card_pic: '', card_info: '',
  };
}