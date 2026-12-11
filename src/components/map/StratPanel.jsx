import { editorStorage as localStorage, editorSessionStorage as sessionStorage } from "@/lib/editorStorage";
import CampaignDropdown from '@/components/map/CampaignDropdown';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Upload, Download, Eye, EyeOff, Trash2, Plus, ChevronDown, ChevronRight, Edit2, Check, X, FolderDown, MapPin, Anchor, Save, GripVertical } from 'lucide-react';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { getItemIcon } from './StratOverlay';
import { serializeDescrStrat, serializeDescrRegions, serializeWinConditions, SETTLEMENT_LEVEL_ICONS } from './stratParser';
import { exportTGA, downloadBlob } from './tgaExporter';
import { LAYER_DEFS } from './mapLayerConstants';

import { readNamesFile } from '@/components/map/settlementNamesIO';
import StratChangePreview, { rememberOriginalStrat } from '@/components/map/StratChangePreview';

import campaignArchive from '@/components/export/campaignArchive';
import { extractHiddenResourcesFromEDB } from './additionalParsers';
import { entriesToTextBytes } from '@/lib/stringsTxtFile';
import { runExportValidation } from '../export/exportValidation';
import ExportValidationDialog from '../export/ExportValidationDialog';
import RegionColorDetector from './RegionColorDetector';
import NewRegionForm from './NewRegionForm';
import OsmRegionSearch from './OsmRegionSearch';
import ReligionsEditor from './ReligionsEditor';
import FactionsCampaignTab from './FactionsCampaignTab';
import CharactersTab from './CharactersTab';
import { parseFactionMovies, serializeFactionMovies } from './factionMoviesParser';
import { parseDisasters, serializeDisasters } from './disastersParser';
import { parseCampaignEvents, serializeCampaignEvents } from './campaignEventsParser';
import DisastersTab from './DisastersTab';
import CampaignEventsTab from './CampaignEventsTab';
import CampaignDescriptionsStrings from './CampaignDescriptionsStrings';
import CampaignSearchSelect from '@/components/map/CampaignSearchSelect';

import BulkSettlementEditor from '@/components/map/BulkSettlementEditor';
import SettlementTypeFields from '@/components/map/SettlementTypeFields';
import StratPanelTabs from '@/components/map/StratPanelTabs';
import SettlementListFilters from '@/components/map/SettlementListFilters';
import settlementMapDetails from '@/components/map/settlementMapDetails';
import useSettlementSearch from '@/components/map/useSettlementSearch';
import { availableSettlementBuildings, normalizeSettlement, replaceSettlementBuilding } from '@/components/map/settlementBuildings';
import { rememberCampaignSourceFiles } from '@/components/map/campaignSourcePaths';

// Ensure Windows line endings (CRLF) for all exported .txt files
const toCRLF = (text) => text.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');

// ─── Inline resource editor ────────────────────────────────────────────────────
function ResourceEditor({ item, onSave, resourceList }) {
  const [draft, setDraft] = useState({ type: item.type || '', x: item.x ?? '', y: item.y ?? '' });
  useEffect(() => {setDraft({ type: item.type || '', x: item.x ?? '', y: item.y ?? '' });}, [item.id]);
  const resOptions = resourceList?.length ? resourceList : RESOURCE_TYPES_LIST;
  // noop
  return (
    <div className="space-y-1 border-t border-amber-500/20 pt-1.5">
      <p className="text-[9px] text-slate-500 uppercase font-semibold">Edit Resource</p>
      <div className="space-y-1">
        <div>
          <span className="text-[9px] text-slate-500">Type</span>
          <CampaignDropdown value={draft.type} onChange={(e) => setDraft((d) => ({ ...d, type: e.target.value }))}
          className="w-full h-6 px-1 text-[10px] bg-slate-800 border border-slate-600/40 rounded text-slate-200">
            {resOptions.map((t) => <option key={t} value={t}>{t}</option>)}
          </CampaignDropdown>
        </div>
        <div>
          <span className="text-[9px] text-slate-500">X / Y</span>
          <div className="flex gap-0.5">
            <input type="number" value={draft.x} placeholder="X"
            onChange={(e) => setDraft((d) => ({ ...d, x: parseInt(e.target.value) || 0 }))}
            className="flex-1 h-6 px-1 text-[9px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
            <input type="number" value={draft.y} placeholder="Y"
            onChange={(e) => setDraft((d) => ({ ...d, y: parseInt(e.target.value) || 0 }))}
            className="flex-1 h-6 px-1 text-[9px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
          </div>
        </div>
        <button onClick={() => onSave({ ...item, ...draft })}
        className="w-full flex items-center justify-center gap-1 py-1 text-[10px] font-semibold rounded border border-green-600/40 bg-green-700/20 text-green-400 hover:bg-green-700/40 transition-colors">
          <Save className="w-3 h-3" /> Save Changes
        </button>
      </div>
    </div>);

}

// ─── Inline fort/watchtower editor ─────────────────────────────────────────────
function FortEditor({ item, cultureList, factionList, onSave }) {
  const buildDraft = () => ({
    fortType: item.fortType || 'me_fort_a',
    faction: item.faction || '',
    culture: item.culture || '',
    permanent: !!item.permanent,
    name: item.name || '',
    comment: item.comment || '',
    x: item.x ?? '',
    y: item.y ?? ''
  });
  const [draft, setDraft] = useState(buildDraft);
  useEffect(() => { setDraft(buildDraft()); }, [item.id]);
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const modelOptions = [...new Set([draft.fortType, ...FORT_TYPES].filter(Boolean))];
  return (
    <div className="space-y-1 border-t border-amber-500/20 pt-1.5">
      <p className="text-[9px] text-slate-500 uppercase font-semibold">Edit {item.type === 'watchtower' ? 'Watchtower' : 'Fort'}</p>
      <div className="space-y-1">
        {item.type === 'fort' &&
        <>
            <div>
              <span className="text-[9px] text-slate-500">Faction (M2EX)</span>
              {factionList?.length > 0 ?
            <CampaignDropdown value={draft.faction} onChange={(e) => set({ faction: e.target.value })}
            className="w-full h-6 px-1 text-[10px] bg-slate-800 border border-slate-600/40 rounded text-slate-200">
                  <option value="">— none (vanilla) —</option>
                  {factionList.map((f) => <option key={f} value={f}>{f}</option>)}
                </CampaignDropdown> :

            <input value={draft.faction} onChange={(e) => set({ faction: e.target.value })}
            placeholder="faction (optional)"
            className="w-full h-6 px-1 text-[10px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
            }
            </div>
            <div>
              <span className="text-[9px] text-slate-500">Fort Model / Variant</span>
              <CampaignDropdown value={draft.fortType} onChange={(e) => set({ fortType: e.target.value })}
            className="w-full h-6 px-1 text-[10px] bg-slate-800 border border-slate-600/40 rounded text-slate-200">
                {modelOptions.map((t) => <option key={t} value={t}>{t}</option>)}
              </CampaignDropdown>
            </div>
            <div>
              <span className="text-[9px] text-slate-500">Culture</span>
              {cultureList?.length > 0 ?
            <CampaignDropdown value={draft.culture} onChange={(e) => setDraft((d) => ({ ...d, culture: e.target.value }))}
            className="w-full h-6 px-1 text-[10px] bg-slate-800 border border-slate-600/40 rounded text-slate-200">
                  <option value="">— none —</option>
                  {cultureList.map((c) => <option key={c} value={c}>{c}</option>)}
                </CampaignDropdown> :

            <input value={draft.culture} onChange={(e) => setDraft((d) => ({ ...d, culture: e.target.value }))}
            placeholder="culture"
            className="w-full h-6 px-1 text-[10px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
            }
            </div>
            <label className="flex items-center gap-1.5 pt-0.5 cursor-pointer">
              <input type="checkbox" checked={draft.permanent} onChange={(e) => set({ permanent: e.target.checked })}
            className="w-3 h-3 accent-amber-500" />
              <span className="text-[10px] text-slate-300">Permanent</span>
            </label>
            <div>
              <span className="text-[9px] text-slate-500">Name (M2EX, optional — leave empty to omit)</span>
              <input value={draft.name} onChange={(e) => set({ name: e.target.value })}
            placeholder="e.g. Fort Chad"
            className="w-full h-6 px-1 text-[10px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
            </div>
            <div>
              <span className="text-[9px] text-slate-500">Comment</span>
              <input value={draft.comment} onChange={(e) => set({ comment: e.target.value })}
            placeholder="optional comment"
            className="w-full h-6 px-1 text-[10px] bg-slate-800 border border-slate-600/40 rounded text-slate-400 font-mono" />
            </div>
          </>
        }
        <div>
          <span className="text-[9px] text-slate-500">X / Y</span>
          <div className="flex gap-0.5">
            <input type="number" value={draft.x} placeholder="X"
            onChange={(e) => setDraft((d) => ({ ...d, x: parseInt(e.target.value) || 0 }))}
            className="flex-1 h-6 px-1 text-[9px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
            <input type="number" value={draft.y} placeholder="Y"
            onChange={(e) => setDraft((d) => ({ ...d, y: parseInt(e.target.value) || 0 }))}
            className="flex-1 h-6 px-1 text-[9px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
          </div>
        </div>
        <button onClick={() => onSave({ ...item, ...draft })}
        className="w-full flex items-center justify-center gap-1 py-1 text-[10px] font-semibold rounded border border-green-600/40 bg-green-700/20 text-green-400 hover:bg-green-700/40 transition-colors">
          <Save className="w-3 h-3" /> Save Changes
        </button>
      </div>
    </div>);

}

const CATEGORIES = [
{ id: 'settlement', label: 'Settlements', emoji: '🏛️' },
{ id: 'resource', label: 'Resources', emoji: '💎' },
{ id: 'character', label: 'Characters', emoji: '⚔️' },
{ id: 'fortification', label: 'Fortifications', emoji: '🏰' }];


// CHARACTER_TYPES moved to CharactersTab
const RESOURCE_TYPES_LIST = ['coal', 'fish', 'amber', 'furs', 'gold', 'silver', 'iron', 'timber', 'wine', 'wool', 'grain', 'silk', 'dyes', 'tin', 'marble', 'ivory', 'sugar', 'spices', 'tobacco', 'chocolate', 'cotton', 'sulfur', 'slaves'];
// Fallback vanilla list used only when descr_sm_resources.txt hasn't been loaded.
// When loaded, the parsed `naturalResList` prop replaces this everywhere.
const FORT_TYPES = ['me_fort_a', 'me_fort_b', 'stone_fort_a', 'stone_fort_b', 'stone_fort_c', 'stone_fort_d'];
const BOOL_FLAGS = ['marian_reforms_disabled', 'marian_reforms_activated', 'rebelling_characters_active', 'gladiator_uprising_disabled', 'night_battles_enabled', 'show_date_as_turns'];
const SEASONS = ['summer', 'winter'];

// Faction color dot
function FactionDot({ factionColors, factionName }) {
  const fc = factionColors?.[factionName];
  if (!fc?.primaryColor) return null;
  const { r, g, b } = fc.primaryColor;
  return <span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ background: `rgb(${r},${g},${b})` }} />;
}

// ─── Overview / Campaign Settings ─────────────────────────────────────────────
function CampaignInfoEditor({ stratData, allFactions, onStratDataChange }) {
  if (!stratData) return <div className="text-[10px] text-slate-600 text-center py-4">Load descr_strat.txt first</div>;

  const [year, season] = (stratData.startDate || '1080 summer').split(' ');
  const [endYear, endSeason] = (stratData.endDate || '1530 winter').split(' ');

  const set = (key, value) => onStratDataChange({ ...stratData, [key]: value });
  const setFlag = (key, value) => onStratDataChange({ ...stratData, flags: { ...(stratData.flags || {}), [key]: value } });

  const moveFaction = (name, from, to) => {
    const remove = (arr) => (arr || []).filter((f) => f !== name);
    const add = (arr) => [...(arr || []), name];
    const updates = { playable: remove(stratData.playable), unlockable: remove(stratData.unlockable), nonplayable: remove(stratData.nonplayable) };
    if (to) updates[to] = add(updates[to]);
    onStratDataChange({ ...stratData, ...updates });
  };

  return (
    <div className="space-y-2">
      {/* Campaign name */}
      <div className="space-y-1">
        
        
        
      </div>

      {/* Start / End dates */}
      <div className="grid grid-cols-2 gap-1.5">
        <div className="space-y-0.5">
          <p className="text-[9px] text-slate-500">Start Year</p>
          <input type="number" value={year || 1080} onChange={(e) => set('startDate', `${e.target.value} ${season || 'summer'}`)}
          className="w-full h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
        </div>
        <div className="space-y-0.5">
          <p className="text-[9px] text-slate-500">Start Season</p>
          <CampaignDropdown value={season || 'summer'} onChange={(e) => set('startDate', `${year || 1080} ${e.target.value}`)}
          className="w-full h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200">
            {SEASONS.map((s) => <option key={s}>{s}</option>)}
          </CampaignDropdown>
        </div>
        <div className="space-y-0.5">
          <p className="text-[9px] text-slate-500">End Year</p>
          <input type="number" value={endYear || 1530} onChange={(e) => set('endDate', `${e.target.value} ${endSeason || 'winter'}`)}
          className="w-full h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
        </div>
        <div className="space-y-0.5">
          <p className="text-[9px] text-slate-500">End Season</p>
          <CampaignDropdown value={endSeason || 'winter'} onChange={(e) => set('endDate', `${endYear || 1530} ${e.target.value}`)}
          className="w-full h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200">
            {SEASONS.map((s) => <option key={s}>{s}</option>)}
          </CampaignDropdown>
        </div>
      </div>

      {/* Timescale + script */}
      <div className="grid grid-cols-2 gap-1.5">
        <div className="space-y-0.5">
          <p className="text-[9px] text-slate-500">Timescale (yr/turn)</p>
          <input type="number" step="0.5" value={stratData.timescale || 2} onChange={(e) => set('timescale', e.target.value)}
          className="w-full h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
        </div>
      </div>
      <div className="space-y-0.5">
        <p className="text-[9px] text-slate-500">Campaign Script file</p>
        <input value={stratData.scriptFile || 'campaign_script.txt'} onChange={(e) => set('scriptFile', e.target.value)}
        className="w-full h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
      </div>

      {/* Flags */}
      <div>
        <p className="text-[9px] text-slate-500 uppercase font-semibold mb-1">Flags</p>
        <div className="space-y-1">
          {BOOL_FLAGS.map((flag) =>
          <label key={flag} className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={stratData.flags?.[flag] === true}
            onChange={(e) => setFlag(flag, e.target.checked)}
            className="w-3 h-3 accent-amber-500" />
              <span className="text-[10px] text-slate-400 font-mono">{flag}</span>
            </label>
          )}
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-slate-500 font-mono w-32">brigand_spawn</span>
            <input type="number" value={stratData.flags?.brigand_spawn_value ?? 20} onChange={(e) => setFlag('brigand_spawn_value', parseInt(e.target.value))}
            className="flex-1 h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-slate-500 font-mono w-32">pirate_spawn</span>
            <input type="number" value={stratData.flags?.pirate_spawn_value ?? 28} onChange={(e) => setFlag('pirate_spawn_value', parseInt(e.target.value))}
            className="flex-1 h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
          </div>
          {[['unit_cost_multiplier', 'unit_cost ×'], ['unit_upkeep_multiplier', 'upkeep ×'], ['building_cost_multiplier', 'building ×']].map(([key, label]) => (
            <div key={key} className="flex items-center gap-2">
              <span className="text-[10px] text-slate-500 font-mono w-32" title="REX / M2EX campaign price multiplier. Blank keeps the file's own prices.">{label}</span>
              <input value={stratData.flags?.[key] ?? ''} placeholder="1.0"
                onChange={(e) => { const v = e.target.value.trim(); setFlag(key, v === '' ? undefined : v); }}
                className="flex-1 h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
            </div>
          ))}
        </div>
      </div>

      {/* Faction playability */}
      {allFactions.length > 0 &&
      <div>
          <p className="text-[9px] text-slate-500 uppercase font-semibold mb-1">Faction Playability</p>
          <div className="max-h-48 overflow-y-auto space-y-0.5">
            {allFactions.map((name) => {
            const inPlayable = (stratData.playable || []).includes(name);
            const inUnlockable = (stratData.unlockable || []).includes(name);
            const inNonplayable = (stratData.nonplayable || []).includes(name);
            const current = inPlayable ? 'playable' : inUnlockable ? 'unlockable' : inNonplayable ? 'nonplayable' : 'none';
            const colors = { playable: 'text-green-400', unlockable: 'text-yellow-400', nonplayable: 'text-slate-500', none: 'text-slate-600' };
            return (
              <div key={name} className="flex items-center gap-1.5 px-1">
                  <span className={`text-[10px] font-mono flex-1 truncate ${colors[current]}`}>{name}</span>
                  <CampaignDropdown value={current} onChange={(e) => moveFaction(name, current, e.target.value === 'none' ? null : e.target.value)}
                className="h-5 px-0.5 text-[9px] bg-slate-800 border border-slate-600/40 rounded text-slate-300">
                    <option value="none">—</option>
                    <option value="playable">playable</option>
                    <option value="unlockable">unlockable</option>
                    <option value="nonplayable">nonplayable</option>
                  </CampaignDropdown>
                </div>);

          })}
          </div>
        </div>
      }

      {/* Stats summary */}
      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px] pt-1 border-t border-slate-700/40">
        <span className="text-slate-500">Playable</span><span className="text-green-400 font-mono">{(stratData.playable || []).length}</span>
        <span className="text-slate-500">Unlockable</span><span className="text-yellow-400 font-mono">{(stratData.unlockable || []).length}</span>
        <span className="text-slate-500">Nonplayable</span><span className="text-slate-500 font-mono">{(stratData.nonplayable || []).length}</span>
      </div>
    </div>);

}

// ─── Settlement editor (inline) ──────────────────────────────────────────────
function SettlementRow({ item, isSelected, factionColors, onSelect, onDelete, onChange, edbData, regionInfo, hiddenResourceMasterList, settlementNames, onSettlementNamesChange, onRegionsDataChange, onRecolorRegion, overlayItems, regionsLayer, onRelocatePixel, mapH, rebelFactionList, musicTypeList, mercenaryPoolList, religionList, allFactions, onAddHiddenResource }) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({});
  const [selectedTree, setSelectedTree] = useState('');
  const [showAllBuildings, setShowAllBuildings] = useState(false);
  const [relocating, setRelocating] = useState(null); // null | 'city' | 'port'
  const [saveError, setSaveError] = useState('');


  // Auto-expand when selected from map click
  const prevSelected = useRef(false);
  useEffect(() => {
    if (isSelected && !prevSelected.current) setExpanded(true);
    prevSelected.current = isSelected;
  }, [isSelected]);

  // Building choices are only needed when editing, not while mounting search results.
  const buildingLevels = useMemo(() => editing ? availableSettlementBuildings(edbData, draft, showAllBuildings) : [], [editing, edbData, draft.level, draft.castle, showAllBuildings]);

  // Compute which resource overlay items sit on this region's territory via pixel lookup
  const regionResources = useMemo(() => {
    if (!expanded || !regionInfo || !regionsLayer?.data || !overlayItems?.length) return [];
    const { r: regR, g: regG, b: regB } = regionInfo;
    const { data, width, height } = regionsLayer;
    const resources = overlayItems.filter((oi) => {
      if (oi.category !== 'resource' || oi.x == null || oi.y == null) return false;
      const px = Math.round(oi.x);
      const py = height - 1 - Math.round(oi.y);
      if (px < 0 || px >= width || py < 0 || py >= height) return false;
      const idx = (py * width + px) * 4;
      return data[idx] === regR && data[idx + 1] === regG && data[idx + 2] === regB;
    });
    return resources;
  }, [expanded, regionInfo, regionsLayer, overlayItems]);

  // Hidden resources from descr_regions resources list (editable)
  const regionHiddenResources = useMemo(() => {
    const hiddenSet = new Set(hiddenResourceMasterList);
    return (regionInfo?.resources || []).filter((r) => hiddenSet.has(r));
  }, [regionInfo, hiddenResourceMasterList]);

  // Group building levels by tree name for two-step dropdown.
  // Each entry stores the full level object { name, settlementMin } so we can
  // filter out levels that require a higher settlement tier than the current one.
  const buildingTrees = useMemo(() => {
    const map = {};
    for (const bl of buildingLevels) {
      const tree = bl.building || '(unknown)';
      if (!map[tree]) map[tree] = [];
      map[tree].push(bl);
    }
    return Object.entries(map).sort((a, b) => a[0].localeCompare(b[0]));
  }, [buildingLevels]);

  const availableTrees = buildingTrees;
  const treeLevels = buildingTrees.find(([tree]) => tree === selectedTree)?.[1] || [];

  // Build faction list from factionColors (descr_sm_factions.txt)
  const factionList = useMemo(() => {
    if (!factionColors) return [];
    return Object.keys(factionColors).sort();
  }, [factionColors]);

  const open = () => {
    setDraft({
      level: item.level,
      castle: !!item.castle,
      population: item.population,
      yearFounded: item.yearFounded,
      planSet: item.planSet,
      legionName: regionInfo?.legionName || '',
      factionCreator: item.factionCreator || regionInfo?.factionCreator || '',
      faction: item.faction,
      buildings: [...(item.buildings || [])],
      region: item.region || '',
      regionDisplayName: settlementNames?.[item.region] || '',
      settlementName: regionInfo?.settlementName || '',
      settlementDisplayName: settlementNames?.[regionInfo?.settlementName] || '',
      regionR: regionInfo?.r ?? 0,
      regionG: regionInfo?.g ?? 0,
      regionB: regionInfo?.b ?? 0,
      hiddenResources: [...regionHiddenResources],
      rebelFaction: regionInfo?.rebelFaction || '',
      musicType: regionInfo?.musicType || '',
      mercenaryPool: regionInfo?.mercenaryPool || '',
      religions: { ...(regionInfo?.religions || {}) },
      triumph: regionInfo?.val1 ?? 5,
      agriculture: regionInfo?.val2 ?? 5
    });
    setEditing(true);
    setExpanded(true);
  };

  const commit = () => {
    let edits;
    try { edits = normalizeSettlement(draft, edbData); setSaveError(''); }
    catch (e) { setSaveError(e.message); return; }
    onChange(item.id, edits);
    // Propagate display name edits back to settlementNames
    if (onSettlementNamesChange) {
      const nameUpdates = {};
      if (draft.region && draft.regionDisplayName) nameUpdates[draft.region] = draft.regionDisplayName;
      if (draft.settlementName && draft.settlementDisplayName) nameUpdates[draft.settlementName] = draft.settlementDisplayName;
      if (Object.keys(nameUpdates).length > 0) onSettlementNamesChange(nameUpdates);
    }
    // Propagate RGB / region data changes back to regionsData
    if (onRegionsDataChange && regionInfo) {
      // If the RGB changed, recolor the TGA layer first
      const oldR = regionInfo.r,oldG = regionInfo.g,oldB = regionInfo.b;
      const newR = draft.regionR,newG = draft.regionG,newB = draft.regionB;
      if ((oldR !== newR || oldG !== newG || oldB !== newB) && onRecolorRegion) {
        onRecolorRegion({ oldR, oldG, oldB }, { newR, newG, newB });
      }
      onRegionsDataChange(regionInfo.regionName, {
        legionName: draft.legionName?.trim() || '',
        settlementName: draft.settlementName,
        factionCreator: draft.factionCreator,
        r: draft.regionR,
        g: draft.regionG,
        b: draft.regionB,
        resources: draft.hiddenResources || [],
        rebelFaction: draft.rebelFaction,
        musicType: draft.musicType,
        mercenaryPool: draft.mercenaryPool,
        religions: draft.religions,
        val1: draft.triumph,
        val2: draft.agriculture
      });
    }
    setEditing(false);
  };

  const cityPortPos = useMemo(() => settlementMapDetails(regionInfo, regionsLayer, expanded && !editing), [regionInfo, regionsLayer, expanded, editing]);

  const iconChar = SETTLEMENT_LEVEL_ICONS[item.level] || '🏘️';
  const posText = item.x != null ? `${item.x},${item.y}` : 'pos?';

  return (
    <div className={`rounded border transition-colors ${isSelected ? 'border-amber-500/50 bg-amber-900/10' : 'border-slate-700/40 bg-slate-900/20'}`}>
      <div className="flex items-center gap-1.5 px-2 py-1.5 cursor-pointer" onClick={() => onSelect(item)}>
        <button onClick={(e) => {e.stopPropagation();setExpanded((v) => !v);}} className="text-slate-500 hover:text-slate-300">
          {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        </button>
        <span className="text-sm shrink-0">{iconChar}</span>
        <FactionDot factionColors={factionColors} factionName={item.faction} />
        <span className={`text-[11px] font-mono flex-1 truncate ${isSelected ? 'text-amber-300' : 'text-slate-300'}`}>
          {settlementNames?.[item.region] || item.region}
        </span>
        <span className="text-[9px] text-slate-600 font-mono shrink-0">{posText}</span>
        <button onClick={(e) => {e.stopPropagation();open();}} title="Edit" className="p-0.5 text-slate-600 hover:text-slate-300 transition-colors">
          <Edit2 className="w-3 h-3" />
        </button>
        <button onClick={(e) => {e.stopPropagation();onDelete(item.id);}} title="Delete" className="p-0.5 text-slate-600 hover:text-red-400 transition-colors">
          <Trash2 className="w-3 h-3" />
        </button>
      </div>

      {expanded &&
      <div className="border-t border-slate-700/40 px-2 py-2 space-y-1.5">
          {editing ?
        <>
              {/* Settlement & Region names */}
              <div>
                <p className="text-[9px] text-slate-500 uppercase font-semibold mb-1">Settlement Identity</p>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <span className="text-[9px] text-slate-500">Region Internal</span>
                    <input value={draft.region} onChange={(e) => setDraft((d) => ({ ...d, region: e.target.value }))}
                className="h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 w-full font-mono" />
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-500">Region Display</span>
                    <input value={draft.regionDisplayName} onChange={(e) => setDraft((d) => ({ ...d, regionDisplayName: e.target.value }))}
                className="h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 w-full font-mono" />
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-500">Settlement Internal</span>
                    <input value={draft.settlementName} onChange={(e) => setDraft((d) => ({ ...d, settlementName: e.target.value }))}
                className="h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 w-full font-mono" />
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-500">Settlement Display</span>
                    <input value={draft.settlementDisplayName} onChange={(e) => setDraft((d) => ({ ...d, settlementDisplayName: e.target.value }))}
                className="h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 w-full font-mono" />
                  </div>
                </div>

                <div className="col-span-2">
                  <span className="text-[9px] text-slate-500">Legion Name (optional)</span>
                  <input value={draft.legionName || ''} onChange={(e) => setDraft((d) => ({ ...d, legionName: e.target.value }))}
                placeholder="legion name from the names file…"
                className="h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 w-full font-mono" />
                  {draft.legionName?.trim() && settlementNames && !settlementNames[draft.legionName.trim()] &&
                <p className="text-[9px] text-amber-400/90 leading-tight mt-0.5">Not in regions_and_settlement_names.txt — the game needs the legion name to exist there.</p>}
                </div>
              </div>

              {/* Region RGB */}
              <div>
                <span className="text-[9px] text-slate-500">Region Color (RGB)</span>
                <div className="flex items-center gap-1.5">
                  <span className="w-4 h-4 rounded border border-slate-600/40 shrink-0" style={{ background: `rgb(${draft.regionR},${draft.regionG},${draft.regionB})` }} />
                  <input type="number" min="0" max="255" value={draft.regionR} onChange={(e) => setDraft((d) => ({ ...d, regionR: parseInt(e.target.value) || 0 }))}
              className="h-6 px-1 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-red-400 w-14 font-mono text-center" />
                  <input type="number" min="0" max="255" value={draft.regionG} onChange={(e) => setDraft((d) => ({ ...d, regionG: parseInt(e.target.value) || 0 }))}
              className="h-6 px-1 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-green-400 w-14 font-mono text-center" />
                  <input type="number" min="0" max="255" value={draft.regionB} onChange={(e) => setDraft((d) => ({ ...d, regionB: parseInt(e.target.value) || 0 }))}
              className="h-6 px-1 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-blue-400 w-14 font-mono text-center" />
                </div>
              </div>

              <SettlementTypeFields value={draft} edbData={edbData} onChange={value => { setDraft(value); setSelectedTree(''); }} />
              {saveError && <p role="alert" className="text-[11px] text-destructive">{saveError}</p>}
              <div className="grid grid-cols-2 gap-1.5">

                <div>
                  <span className="text-[9px] text-slate-500">Year Founded</span>
                  <input type="number" value={draft.yearFounded} onChange={(e) => setDraft((d) => ({ ...d, yearFounded: parseInt(e.target.value) || 0 }))}
              className="h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 w-full font-mono" />
                </div>
              </div>
              <div>
                <span className="text-[9px] text-slate-500">Faction Creator</span>
                {factionList.length > 0 ?
            <CampaignSearchSelect value={draft.factionCreator} onChange={value => setDraft(d => ({ ...d, factionCreator: value }))} options={factionList} placeholder="Select faction creator…" /> :

            <input value={draft.factionCreator} onChange={(e) => setDraft((d) => ({ ...d, factionCreator: e.target.value }))}
            placeholder="Load descr_sm_factions.txt"
            className="h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 w-full font-mono" />
            }
              </div>

              {/* Map Resources in this region (read-only, from overlay items) */}
              <div>
                <p className="text-[9px] text-slate-500 uppercase font-semibold mb-1">Map Resources ({regionResources.length})</p>
                {regionResources.length > 0 ?
            <div className="flex flex-wrap gap-0.5">
                    {regionResources.map((r) =>
              <span key={r.id} className="px-1.5 py-0.5 bg-slate-800/60 rounded text-[10px] text-emerald-400 font-mono">
                        {r.type} <span className="text-slate-600">({r.x},{r.y})</span>
                      </span>
              )}
                  </div> :

            <p className="text-[9px] text-slate-600 italic">No resources placed in this region</p>
            }
              </div>

              {/* Hidden Resources (editable, from EDB) */}
              <div>
                <p className="text-[9px] text-slate-500 uppercase font-semibold mb-1">Hidden Resources (EDB)</p>
                {draft.hiddenResources?.length > 0 &&
            <div className="space-y-0.5 mb-1 max-h-20 overflow-y-auto">
                    {draft.hiddenResources.map((hr) =>
              <div key={hr} className="flex items-center gap-1 px-1.5 py-0.5 bg-slate-800/60 rounded text-[10px]">
                        <span className="text-purple-300 font-mono flex-1 truncate">{hr}</span>
                        <button onClick={() => setDraft((d) => ({ ...d, hiddenResources: d.hiddenResources.filter((x) => x !== hr) }))}
                className="text-slate-600 hover:text-red-400 shrink-0"><X className="w-2.5 h-2.5" /></button>
                      </div>
              )}
                  </div>
            }
                <CampaignSearchSelect value="" options={hiddenResourceMasterList.filter(hr => !draft.hiddenResources?.includes(hr))}
                  onChange={hr => { if (hr) setDraft(d => ({ ...d, hiddenResources: [...(d.hiddenResources || []), hr] })); }}
                  onCreateOption={edbData ? onAddHiddenResource : undefined}
                  createLabel={name => `+ new hidden resource “${name}”`}
                  placeholder={hiddenResourceMasterList.length || (edbData && onAddHiddenResource) ? 'Add hidden resource…' : 'Load EDB for list'}
                  disabled={!hiddenResourceMasterList.length && !(edbData && onAddHiddenResource)} allowClear={false} />
                {edbData && onAddHiddenResource && (
                  <p className="text-[9px] text-slate-600 mt-0.5">
                    Search a name that is missing and pick “+ new hidden resource” — it is appended to the
                    hidden_resources line at the top of export_descr_buildings.txt.
                  </p>
                )}
              </div>

              {/* Triumph & Agriculture (descr_regions numeric values) */}
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <span className="text-[9px] text-slate-500">Triumph Points</span>
                  <input type="number" value={draft.triumph} onChange={(e) => setDraft((d) => ({ ...d, triumph: parseInt(e.target.value) || 0 }))}
                    className="h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 w-full font-mono" />
                </div>
                <div>
                  <span className="text-[9px] text-slate-500">Agriculture (Farm Level)</span>
                  <input type="number" value={draft.agriculture} onChange={(e) => setDraft((d) => ({ ...d, agriculture: parseInt(e.target.value) || 0 }))}
                    className="h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 w-full font-mono" />
                </div>
              </div>

              {/* Buildings editor — ordered list */}
              <div>
                <p className="text-[9px] text-slate-500 uppercase font-semibold mb-1">Buildings</p>
                {draft.buildings.length > 0 &&
                  <div className="space-y-0.5 mb-1 max-h-36 overflow-y-auto">
                    {draft.buildings.map((b, idx) => (
                      <div key={`${b}-${idx}`} className="flex items-center gap-1 px-1 py-0.5 bg-slate-800/60 rounded text-[10px]">
                        <div className="flex flex-col gap-0 shrink-0">
                          <button
                            disabled={idx === 0}
                            onClick={() => {
                              const arr = [...draft.buildings];
                              [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
                              setDraft(d => ({ ...d, buildings: arr }));
                            }}
                            className="leading-none text-slate-600 hover:text-slate-300 disabled:opacity-20 disabled:cursor-default">▲</button>
                          <button
                            disabled={idx === draft.buildings.length - 1}
                            onClick={() => {
                              const arr = [...draft.buildings];
                              [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
                              setDraft(d => ({ ...d, buildings: arr }));
                            }}
                            className="leading-none text-slate-600 hover:text-slate-300 disabled:opacity-20 disabled:cursor-default">▼</button>
                        </div>
                        <span className="text-slate-300 font-mono flex-1 truncate" title={b}>{b}</span>
                        <button disabled={/^core_(?:castle_)?building\s/.test(b)} title="Core buildings follow the settlement level" onClick={() => setDraft(d => ({ ...d, buildings: d.buildings.filter((_, j) => j !== idx) }))}
                          className="text-slate-600 hover:text-red-400 shrink-0"><X className="w-2.5 h-2.5" /></button>
                      </div>
                    ))}
                  </div>
                }
                <div className="grid grid-cols-2 gap-1">
                  <CampaignSearchSelect value={selectedTree} onChange={setSelectedTree} options={availableTrees.map(([tree]) => tree)} placeholder={availableTrees.length ? 'Select building tree…' : 'Load EDB'} />
                  <CampaignSearchSelect value="" onChange={level => {
                    if (!level || !selectedTree) return;
                    const fullName = `${selectedTree} ${level}`;
                    // Only add if not already present
                    if (!draft.buildings.includes(fullName)) {
                      setDraft(d => ({ ...d, buildings: replaceSettlementBuilding(d.buildings, fullName) }));
                    }
                    setSelectedTree('');
                  }}
                    disabled={!selectedTree || treeLevels.length === 0}
                    options={treeLevels.map(bl => bl.name)} allowClear={false}
                    placeholder={treeLevels.length ? 'Select building level…' : 'None available'} />
                </div>
                <label className="flex items-center gap-1.5 cursor-pointer pt-0.5">
                  <input type="checkbox" checked={showAllBuildings}
                    onChange={(e) => { setShowAllBuildings(e.target.checked); setSelectedTree(''); }}
                    className="w-3 h-3 accent-amber-500" />
                  <span className="text-[9px] text-slate-500">Show buildings above {draft.level} level</span>
                </label>
              </div>

              {/* Owning Faction */}
              <div>
                <span className="text-[9px] text-slate-500">Owning Faction (descr_strat)</span>
                <CampaignSearchSelect value={draft.faction || ''} onChange={value => setDraft(d => ({ ...d, faction: value }))} options={allFactions || factionList} placeholder="Select owning faction…" />
              </div>

              {/* Rebel Faction */}
              <div>
                <span className="text-[9px] text-slate-500">Rebel Faction (descr_regions)</span>
                {rebelFactionList?.length > 0 ?
            <CampaignSearchSelect value={draft.rebelFaction || ''} onChange={value => setDraft(d => ({ ...d, rebelFaction: value }))} options={rebelFactionList} placeholder="Select rebel faction…" /> :

            <input value={draft.rebelFaction || ''} onChange={(e) => setDraft((d) => ({ ...d, rebelFaction: e.target.value }))}
            placeholder="rebel faction…"
            className="h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 w-full font-mono" />
            }
              </div>

              {/* Music Type */}
              <div>
                <span className="text-[9px] text-slate-500">Music Type</span>
                {musicTypeList?.length > 0 ?
            <CampaignSearchSelect value={draft.musicType || ''} onChange={value => setDraft(d => ({ ...d, musicType: value }))} options={musicTypeList} placeholder="Select music type…" /> :

            <input value={draft.musicType || ''} onChange={(e) => setDraft((d) => ({ ...d, musicType: e.target.value }))}
            placeholder="music type…"
            className="h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 w-full font-mono" />
            }
              </div>

              {/* Mercenary Pool */}
              <div>
                <span className="text-[9px] text-slate-500">Mercenary Pool</span>
                {mercenaryPoolList?.length > 0 ?
            <CampaignSearchSelect value={draft.mercenaryPool || ''} onChange={value => setDraft(d => ({ ...d, mercenaryPool: value }))} options={mercenaryPoolList} placeholder="Select mercenary pool…" /> :

            <input value={draft.mercenaryPool || ''} onChange={(e) => setDraft((d) => ({ ...d, mercenaryPool: e.target.value }))}
            placeholder="mercenary pool…"
            className="h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 w-full font-mono" />
            }
              </div>

              {/* Religions */}
              <div>
                <p className="text-[9px] text-slate-500 uppercase font-semibold mb-0.5">Religions (sum=100)</p>
                <ReligionsEditor
                  religions={draft.religions}
                  availableReligions={religionList}
                  showAll
                  onChange={(v) => setDraft((d) => ({ ...d, religions: v }))}
                />
              </div>

              <div className="flex gap-1.5 justify-end pt-0.5">
                <button onClick={() => setEditing(false)} className="flex items-center gap-0.5 px-2 py-0.5 rounded text-[10px] text-slate-400 hover:text-slate-200 border border-slate-700/40">
                  <X className="w-2.5 h-2.5" /> Cancel
                </button>
                <button onClick={commit} className="flex items-center gap-0.5 px-2 py-0.5 rounded text-[10px] bg-green-700/80 hover:bg-green-700 border border-green-600/40 text-green-200 font-semibold">
                  <Check className="w-2.5 h-2.5" /> Save
                </button>
              </div>
            </> :

        <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px]">
                <span className="text-slate-500">Region</span><span className="text-slate-300 font-mono truncate">{item.region}</span>
                {settlementNames?.[item.region] &&
            <><span className="text-slate-500">Region Name</span><span className="text-slate-300 font-mono truncate">{settlementNames[item.region]}</span></>
            }
                {regionInfo &&
            <>
                    <span className="text-slate-500">Settlement</span><span className="text-slate-300 font-mono truncate">{regionInfo.settlementName}</span>
                    {settlementNames?.[regionInfo.settlementName] &&
              <><span className="text-slate-500">Settl. Name</span><span className="text-slate-300 font-mono truncate">{settlementNames[regionInfo.settlementName]}</span></>
              }
                    <span className="text-slate-500">RGB</span>
                    <span className="text-slate-300 font-mono flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-sm border border-white/20 inline-block" style={{ background: `rgb(${regionInfo.r},${regionInfo.g},${regionInfo.b})` }} />
                      {regionInfo.r}, {regionInfo.g}, {regionInfo.b}
                    </span>
                  </>
            }
                <span className="text-slate-500">Level</span><span className="text-slate-300 font-mono">{item.level}</span>
                <span className="text-slate-500">Faction</span><span className="text-slate-300 font-mono truncate">{item.faction}</span>
                <span className="text-slate-500">Population</span><span className="text-slate-300 font-mono">{item.population}</span>
                <span className="text-slate-500">Founded</span><span className="text-slate-300 font-mono">{item.yearFounded}</span>
                {regionInfo && <>
                  <span className="text-slate-500">Triumph</span><span className="text-slate-300 font-mono">{regionInfo.val1 ?? 5}</span>
                  <span className="text-slate-500">Agriculture</span><span className="text-slate-300 font-mono">{regionInfo.val2 ?? 5}</span>
                </>}
              </div>
              {/* City / Port coordinates box */}
              <div className="rounded border border-slate-700/40 bg-slate-800/30 p-1.5 space-y-1">
                <p className="text-[9px] text-slate-500 uppercase font-semibold">Map Positions (TGA pixels)</p>
                <div className="flex items-center gap-2">
                  <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                  <span className="text-[10px] text-slate-400 w-8">City</span>
                  {cityPortPos.city ?
              <span className="text-[10px] text-slate-200 font-mono">x:{cityPortPos.city.px} y:{cityPortPos.city.stratY}</span> :

              <span className="text-[10px] text-slate-600 italic">not found</span>
              }
                  {onRelocatePixel &&
              <button onClick={(e) => {e.stopPropagation();onRelocatePixel(item, 'city', regionInfo);}}
              className="ml-auto text-[9px] px-1.5 py-0.5 rounded bg-amber-600/20 border border-amber-500/30 text-amber-400 hover:bg-amber-600/40 transition-colors">
                      Relocate
                    </button>
              }
                </div>
                <div className="flex items-center gap-2">
                  <Anchor className="w-3 h-3 text-blue-400 shrink-0" />
                  <span className="text-[10px] text-slate-400 w-8">Port</span>
                  {cityPortPos.port ?
              <span className="text-[10px] text-slate-200 font-mono">x:{cityPortPos.port.px} y:{cityPortPos.port.stratY}</span> :

              <span className="text-[10px] text-slate-600 italic">none</span>
              }
                  {onRelocatePixel &&
              <button onClick={(e) => {e.stopPropagation();onRelocatePixel(item, 'port', regionInfo);}}
              className="ml-auto text-[9px] px-1.5 py-0.5 rounded bg-blue-600/20 border border-blue-500/30 text-blue-400 hover:bg-blue-600/40 transition-colors">
                      {cityPortPos.port ? 'Relocate' : 'Place'}
                    </button>
              }
                </div>
              </div>
              {(regionResources.length > 0 || regionHiddenResources.length > 0 || item.buildings?.length > 0) &&
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px]">
                  {regionResources.length > 0 &&
            <>
                      <span className="text-emerald-400 col-span-2">Resources ({regionResources.length})</span>
                      <span className="text-emerald-300 font-mono col-span-2 text-[9px] break-all">{regionResources.map((r) => r.type).join(', ')}</span>
                    </>
            }
                  {regionHiddenResources.length > 0 &&
            <>
                      <span className="text-purple-400 col-span-2">Hidden Res. ({regionHiddenResources.length})</span>
                      <span className="text-purple-300 font-mono col-span-2 text-[9px] break-all">{regionHiddenResources.join(', ')}</span>
                    </>
            }
                  {item.buildings?.length > 0 &&
            <>
                      <span className="text-slate-500 col-span-2">Buildings ({item.buildings.length})</span>
                      <span className="text-slate-300 font-mono col-span-2 text-[9px] break-all">{item.buildings.join(', ')}</span>
                    </>
            }
                </div>
          }
            </div>
        }
        </div>
      }
    </div>);

}

// ─── Main ─────────────────────────────────────────────────────────────────────
export default function StratPanel({
  stratData, regionsData, settlementNames, factionColors,
  onStratLoad, onRegionsLoad, onNamesLoad, onFactionsLoad,
  onRegionsDataUpdate, onStratDataChange,
  onSettlementNamesChange,
  overlayItems, selectedItem, onSelectItem, onSaveItem,
  visibleCategories, onToggleCategory,
  onDeleteItem, onAddItem, onSettlementChange, onBulkSettlementChange,
  onReorderSettlements,
  cultureList, edbData, regionsLayer,
  onRecolorRegion, onAddNewRegion,
  layers, dirtyLayers, editedSettlements,
  rebelFactionList, hiddenResourceList, musicTypeList, mercenaryPoolList, religionList, naturalResList,
  onAddHiddenResource,
  pendingPlace, onCancelPlacement,
  onRelocatePixel, mapH,
  onLoadTgaLayer,
  descrNames, namesDisplayMap, traitsList, ancillariesList, eduUnits, onPinCharacter,
  openItemId, onOpenItemHandled,
  onPickFromMap,
  osmBbox, onOsmAddRegion, onOsmPaintBoundary, onOsmLocate, historyRevision = 0,
  campaignDetails, onCampaignDetailsChange
}) {
  const [addMode, setAddMode] = useState(null);
  const [newType, setNewType] = useState('');
  const [newFortType, setNewFortType] = useState('me_fort_a');
  const [newFortFaction, setNewFortFaction] = useState('');
  const [newFortCulture, setNewFortCulture] = useState('');
  const [newFortPermanent, setNewFortPermanent] = useState(false);
  const [newFortName, setNewFortName] = useState('');
  const [newFortComment, setNewFortComment] = useState('');
  const [tab, setTab] = useState('overview');
  const [openCharId, setOpenCharId] = useState(null);
  const [search, setSearch] = useState('');
  const [settlementFaction, setSettlementFaction] = useState('');
  const [settlementResource, setSettlementResource] = useState('');
  // Faction settlement lists are collapsed by default for readability.
  // A faction is added to this Set when the user expands it.
  const [expandedFactions, setExpandedFactions] = useState(() => new Set());
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkIds, setBulkIds] = useState(() => new Set());
  const [showNewRegion, setShowNewRegion] = useState(false);
  const [newRegionSeedColor, setNewRegionSeedColor] = useState(null);
  const [exportIssues, setExportIssues] = useState(null);
  const [exportStatus, setExportStatus] = useState(null);
  const { winConditions, factionMovies, disasters, campaignEvents, campaignDescription } = campaignDetails;
  const setDetail = (key, value) => onCampaignDetailsChange(previous => ({ ...previous, [key]: value }));
  const setWinConditions = value => setDetail('winConditions', value);
  const setFactionMovies = value => setDetail('factionMovies', value);
  const setDisasters = value => setDetail('disasters', value);
  const setCampaignEvents = value => setDetail('campaignEvents', value);
  const setCampaignDescription = value => setDetail('campaignDescription', value);

  // Re-sync factionMovies when folder import stores the raw XML to sessionStorage
  useEffect(() => {
    const handler = () => {
      try {
        const raw = sessionStorage.getItem('m2tw_faction_movies_raw');
        if (raw) setFactionMovies(parseFactionMovies(raw));
      } catch {}
    };
    window.addEventListener('m2tw-faction-movies-loaded', handler);
    return () => window.removeEventListener('m2tw-faction-movies-loaded', handler);
  }, []);



  const [overviewTab, setOverviewTab] = useState('files');
  const [loadError, setLoadError] = useState('');



  // ── M2EX wasteland detection ─────────────────────────────────────────────
  // Wasteland regions are an M2EX-patch feature. A wasteland province uses the
  // keyword 'wasteland' on the settlement-name line of descr_regions.txt and the
  // province MUST be the LAST entry in the file. We also warn the player when
  // they have literally named a region with the word 'wasteland' — they should
  // use the keyword on the settlement line instead.
  const wastelandRegions = useMemo(
    () => (regionsData || []).filter(r =>
      r.wasteland === true || /^wasteland$/i.test(r.settlementName || '')
    ),
    [regionsData]
  );
  const badNameRegions = useMemo(
    () => (regionsData || []).filter(r => /wasteland/i.test(r.regionName || '')).map(r => r.regionName),
    [regionsData]
  );

  // Auto-switch to settlements tab when a settlement is selected
  useEffect(() => {
    if (selectedItem?.category === 'settlement') setTab('settlements');
    if (selectedItem?.category === 'character') setTab('characters');
  }, [selectedItem?.id]);

  // Auto-expand a faction's settlement list when one of its settlements is selected
  useEffect(() => {
    if (selectedItem?.category === 'settlement' && selectedItem.faction) {
      setExpandedFactions(prev => prev.has(selectedItem.faction) ? prev : new Set(prev).add(selectedItem.faction));
    }
  }, [selectedItem?.id, selectedItem?.faction]);

  const handleDoubleClickItem = (item) => {
    if (item.category === 'character') {
      setTab('characters');
      setOpenCharId(item.id);
    }
  };

  // Handle openItemId from parent (double-click on map overlay)
  useEffect(() => {
    if (openItemId != null) {
      setTab('characters');
      setOpenCharId(openItemId);
      onOpenItemHandled?.();
    }
  }, [openItemId]);

  const loadFile = async (e, type) => {
    const file = e.target.files?.[0];if (!file) return;
    setLoadError('');
    try {
    const text = type === 'names' ? await readNamesFile(file) : await file.text();
    rememberCampaignSourceFiles([file], stratData?.campaignName);
    if (type === 'strat') { rememberOriginalStrat(text); onStratLoad(text, file.name); } else
    if (type === 'regions') onRegionsLoad(text);else
    if (type === 'names') onNamesLoad(text);else
    if (type === 'factions') onFactionsLoad(text);else
    if (type === 'movies') {
      const parsed = parseFactionMovies(text);
      setFactionMovies(parsed);
      try {sessionStorage.setItem('m2tw_faction_movies_raw', text);} catch {}
    } else
    if (type === 'disasters') {
      const parsed = parseDisasters(text);
      setDisasters(parsed);
      try {sessionStorage.setItem('m2tw_disasters_raw', text);} catch {}
    } else
    if (type === 'events') {
      const parsed = parseCampaignEvents(text);
      setCampaignEvents(parsed);
      try {sessionStorage.setItem('m2tw_campaign_events_raw', text);} catch {}
    } else
    if (type === 'description') {
      setCampaignDescription(text);
      try {sessionStorage.setItem('m2tw_campaign_description', text);localStorage.setItem('m2tw_campaign_description', text);} catch {}
    }
    } catch (error) { setLoadError(error.message || 'Could not read this file.'); }
    e.target.value = '';
  };

  const handleExportStrat = () => {
    if (!stratData?.raw) return;
    const text = toCRLF(serializeDescrStrat(
      { ...stratData, _regionsLookup: regionsData, _regionsLayer: regionsLayer },
      overlayItems, editedSettlements
    ));
    downloadBlob(new Blob([text], { type: 'text/plain' }), 'descr_strat.txt');
  };

  const handleExportRegions = () => {
    if (!regionsData?.length) return;
    const text = toCRLF(serializeDescrRegions(regionsData, religionList));
    downloadBlob(new Blob([text], { type: 'text/plain' }), 'descr_regions.txt');
  };

  const handleExportNames = () => {
    if (!settlementNames || !Object.keys(settlementNames).length) return;
    const campaignName = (stratData?.campaignName || 'imperial_campaign').replace(/[^a-zA-Z0-9_\-]/g, '_');
    const entries = Object.entries(settlementNames).map(([key, value]) => ({ key, value }));
    downloadBlob(new Blob([entriesToTextBytes(entries)], { type: 'text/plain;charset=utf-16le' }), `${campaignName}_regions_and_settlement_names.txt`);
};

  const handleExportFactions = () => {
    const raw = sessionStorage.getItem('m2tw_factions_raw');
    if (!raw) return;
    downloadBlob(new Blob([toCRLF(raw)], { type: 'text/plain' }), 'descr_sm_factions.txt');
  };

  const handleExportWinConditions = () => {
    if (!winConditions) return;
    const text = toCRLF(serializeWinConditions(winConditions));
    downloadBlob(new Blob([text], { type: 'text/plain' }), 'descr_win_conditions.txt');
  };

  const handleExportTGA = (layerId) => {
    const layer = layers?.[layerId];
    if (!layer?.data) return;
    const def = LAYER_DEFS.find((d) => d.id === layerId);
    const blob = exportTGA(layer.data, layer.width, layer.height);
    downloadBlob(blob, def?.filename || `${layerId}.tga`);
  };

  // Determine if any campaign data has been modified/loaded
  const hasAnyModifiedData = !!(stratData?.raw || regionsData?.length || settlementNames || factionColors || LAYER_DEFS.some((d) => layers?.[d.id]?.data));

  // Automated validation runs before the campaign files are written — anything
  // invalid (placement, features, EDB references) is listed in a popup first.
  const startCampaignExport = () => {
    setExportStatus(null);
    let result;
    try {
      result = runExportValidation({ edbData, layers });
    } catch (error) {
      setExportStatus({ tone: 'error', text: `The pre-export check could not run: ${error.message}` });
      return;
    }
    if (result.errors.length > 0 || result.warnings.length > 0) {
      setExportIssues(result);
      return;
    }
    handleExportCampaignZip();
  };

  const handleExportCampaignZip = async () => {
    setLoadError('');
    setExportStatus({ tone: 'working', text: 'Building the campaign archive…' });
    try {
      const zip = await campaignArchive({ stratData, regionsData, settlementNames, layers, regionsLayer, overlayItems, editedSettlements, religionList, campaignDetails });
      const exportedFiles = Object.values(zip.files).filter(file => !file.dir);
      if (!exportedFiles.length) {
        setExportStatus({ tone: 'warn', text: 'No changes were found against the imported campaign files, so there was nothing to download. Your editor data has been kept.' });
        return;
      }
      const content = await zip.generateAsync({ type: 'blob' });
      const fileName = `${stratData?.campaignName || 'imperial_campaign'}_campaign.zip`;
      downloadBlob(content, fileName);
      const unverified = zip.exportUnverifiedFiles?.length || 0;
      setExportStatus({
        tone: 'done',
        text: `Downloaded ${fileName} with ${exportedFiles.length} file${exportedFiles.length === 1 ? '' : 's'}${unverified ? ` (${unverified} kept without an original to compare)` : ''}.`
      });
    } catch (error) {
      setExportStatus({ tone: 'error', text: `Campaign export stopped: ${error.message}. Your editor changes have been kept.` });
    }
  };

  const settlements = useMemo(() =>
  (overlayItems || []).filter((i) => i.category === 'settlement'),
  [overlayItems]);

  const settlementFactionOptions = useMemo(() => [...new Set(settlements.map(item => item.faction).filter(Boolean))].sort(), [settlements]);
  const regionsByName = useMemo(() => new Map((regionsData || []).map(region => [region.regionName, region])), [regionsData]);
  const settlementHiddenResources = useMemo(() => extractHiddenResourcesFromEDB(edbData), [edbData]);
  const settlementResourceOptions = useMemo(() => [...new Set(hiddenResourceList || settlementHiddenResources)].sort(), [hiddenResourceList, settlementHiddenResources]);
  const { filteredSettlements, settlementFiltersActive, byFaction, visibleByFaction, matchCounts,
    capitalIds, visibleCount, renderableCount, hasMore, showMore } = useSettlementSearch({
    settlements, regionsByName, settlementNames, search, expandedFactions,
    faction: settlementFaction, resource: settlementResource, selectedItem,
  });

  const allFactions = useMemo(() => {
    const from = (stratData?.factions || []).map((f) => f.name).filter(Boolean);
    const fromLists = [...(stratData?.playable || []), ...(stratData?.unlockable || []), ...(stratData?.nonplayable || [])];
    return [...new Set([...from, ...fromLists])].sort();
  }, [stratData]);

  // Faction choices for M2EX fort lines (campaign factions + descr_sm_factions keys)
  const factionList = useMemo(
    () => [...new Set([...allFactions, ...Object.keys(factionColors || {})])].sort(),
    [allFactions, factionColors]
  );

  const regionNames = useMemo(() => (regionsData || []).map((r) => r.regionName).filter(Boolean), [regionsData]);

  // Display name of the most recently added region — shown in the OSM search
  // panel so the "Boundary → last" action makes its target explicit.
  const lastRegionLabel = useMemo(() => {
    if (!regionsData?.length) return '';
    const last = regionsData[regionsData.length - 1];
    return settlementNames?.[last.regionName] || last.regionName || '';
  }, [regionsData, settlementNames]);

  // When a settlement is selected in the list, expose its region's existing
  // colour + display name so the OSM search panel can paint boundaries onto an
  // already-existing region's territory (instead of only the last-added one).
  const selectedRegionInfo = useMemo(() => {
    if (!selectedItem || selectedItem.category !== 'settlement' || !regionsData?.length) return null;
    const reg = regionsData.find(r => r.regionName === selectedItem.region);
    if (!reg) return null;
    return {
      regionName: reg.regionName,
      displayName: settlementNames?.[reg.regionName] || reg.settlementName || reg.regionName || '',
      r: reg.r, g: reg.g, b: reg.b,
    };
  }, [selectedItem, regionsData, settlementNames]);

  // Sources for the "clone fields from existing region" picker in NewRegionForm.
  // Includes every loaded region; the most recently added and the currently selected
  // settlement's region are flagged and pinned to the top of the list.
  const cloneSources = useMemo(() => {
    if (!regionsData?.length) return [];
    const lastRegionName = regionsData[regionsData.length - 1]?.regionName;
    const selectedRegionName = selectedItem?.category === 'settlement' && selectedItem.region ? selectedItem.region : null;
    const sources = [];
    regionsData.forEach((region, idx) => {
      const settlement = (overlayItems || []).find(i => i.category === 'settlement' && i.region === region.regionName);
      const badges = [];
      if (region.regionName === lastRegionName) badges.push('Last created');
      if (region.regionName === selectedRegionName) badges.push('Selected');
      const dispName = settlementNames?.[region.regionName] || region.regionName || '(unnamed)';
      const label = badges.length ? `[${badges.join(' / ')}] ${dispName}` : dispName;
      sources.push({ key: region.regionName || `reg-${idx}`, label, region, settlement });
    });
    const order = (name) => (name === lastRegionName ? 0 : name === selectedRegionName ? 1 : 2);
    sources.sort((a, b) => order(a.region.regionName) - order(b.region.regionName) || a.label.localeCompare(b.label));
    return sources;
  }, [regionsData, overlayItems, selectedItem, settlementNames]);

  return (
    <div className="flex flex-col h-full">
      <StratPanelTabs tab={tab} onChange={setTab} />

      <div key={historyRevision} className="flex-1 overflow-y-auto p-2 space-y-2">

        {/* ── Overview tab ── */}
        {tab === 'overview' && <>
          {/* Overview sub-tabs */}
          <div className="flex rounded overflow-hidden border border-slate-700/50 shrink-0 flex-wrap">
            {[['files', 'Files'], ['settings', 'Settings'], ['overlay', 'Overlay'], ['disasters', 'Disasters'], ['events', 'Events']].map(([id, label]) =>
            <button key={id} onClick={() => setOverviewTab(id)}
            className={`flex-1 py-1 text-[9px] font-semibold border-b-2 transition-colors ${overviewTab === id ? 'bg-amber-600/20 border-amber-500 text-amber-400' : 'bg-slate-800/40 border-transparent text-slate-500 hover:text-slate-300'}`}>
                {label}
              </button>
            )}
          </div>

          {/* Campaign Files sub-tab */}
          {overviewTab === 'files' && <div className="rounded-lg border border-slate-700/40 bg-slate-900/30 p-2.5 space-y-1.5">
            <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Campaign Files</p>
            {loadError && <p role="alert" className="text-[10px] text-destructive">{loadError}</p>}

            {/* ── M2EX encart — wasteland regions ───────────────────────────── */}
            {/* Shown after descr_strat.txt import whenever wasteland regions are
                detected in descr_regions.txt, or when a region's name itself
                contains the word 'wasteland' (a mistake — use the keyword on the
                settlement-name line instead). */}
            {stratData?.raw && (wastelandRegions.length > 0 || badNameRegions.length > 0) && (
              <div className="rounded border border-amber-500/40 bg-amber-950/30 p-2 space-y-1">
                <div className="flex items-center gap-1.5">
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/30 text-[10px] font-bold text-amber-300 tracking-widest">M2EX</span>
                  <span className="text-[9px] text-amber-400/70 italic">extension-patch wasteland regions</span>
                </div>
                {wastelandRegions.length > 0 && (
                  <p className="text-[10px] text-amber-200/80 leading-tight">
                    {wastelandRegions.length} wasteland region{wastelandRegions.length === 1 ? '' : 's'} detected. The wasteland
                    province must always be the <strong>last</strong> entry in <code>descr_regions.txt</code>.
                    {" "}Paint its tiles with the <code>impassable_shrouded</code> ground type (RGB 32&nbsp;32&nbsp;32) to turn it into a permanently black, impassable void.
                  </p>
                )}
                {badNameRegions.length > 0 && (
                  <div className="text-[10px] text-red-300 leading-tight">
                    <span className="font-semibold">⚠ Warning:</span> do not <em>name</em> a region &lsquo;wasteland&rsquo;. Put the
                    <code className="mx-0.5">&nbsp;wasteland&nbsp;</code> keyword on the settlement-name line instead, and leave the region
                    name as a normal province identifier.
                    <ul className="list-disc pl-4 mt-0.5 space-y-0.5">
                      {badNameRegions.map(name => <li key={name} className="font-mono text-red-300/80">{name}</li>)}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Text files — load + download inline */}
            {[
            { label: 'descr_strat.txt', type: 'strat', loaded: !!stratData, onDl: handleExportStrat, ready: !!stratData?.raw },
            { label: 'descr_regions.txt', type: 'regions', loaded: !!regionsData, onDl: handleExportRegions, ready: !!regionsData?.length },
            { label: 'settlement_names', type: 'names', loaded: !!settlementNames, onDl: handleExportNames, ready: !!settlementNames && Object.keys(settlementNames).length > 0, accept: '.txt,.bin,.strings.bin' },
            { label: 'descr_sm_factions.txt', type: 'factions', loaded: !!factionColors, onDl: handleExportFactions, ready: !!factionColors },
            { label: 'descr_faction_movies.xml', type: 'movies', loaded: !!factionMovies, onDl: () => {if (factionMovies) downloadBlob(new Blob([serializeFactionMovies(factionMovies)], { type: 'text/xml' }), 'descr_faction_movies.xml');}, ready: !!factionMovies, accept: '.xml' },
            { label: 'descr_disasters.txt', type: 'disasters', loaded: !!disasters, onDl: () => {if (disasters) downloadBlob(new Blob([toCRLF(serializeDisasters(disasters))], { type: 'text/plain' }), 'descr_disasters.txt');}, ready: !!disasters?.length },
            { label: 'descr_events.txt', type: 'events', loaded: !!campaignEvents, onDl: () => {if (campaignEvents) downloadBlob(new Blob([toCRLF(serializeCampaignEvents(campaignEvents))], { type: 'text/plain' }), 'descr_events.txt');}, ready: !!campaignEvents?.length },
            { label: 'description.txt', type: 'description', loaded: !!campaignDescription, onDl: () => {if (campaignDescription) downloadBlob(new Blob([toCRLF(campaignDescription)], { type: 'text/plain' }), 'description.txt');}, ready: !!campaignDescription }].
            map(({ label, type, loaded, onDl, ready, accept }) =>
            <div key={type} className="flex items-center gap-1.5">
                <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${loaded ? 'bg-green-400' : 'bg-slate-600'}`} />
                <span className="text-[10px] font-mono flex-1 truncate text-slate-400">{label}</span>
                <label className="cursor-pointer text-[10px] px-1.5 py-0.5 rounded bg-slate-700/60 border border-slate-600/40 text-slate-300 hover:text-slate-100 flex items-center gap-0.5 transition-colors">
                  <Upload className="w-2.5 h-2.5" />{loaded ? 'Replace' : 'Load'}
                  <input type="file" accept={accept || '.txt'} className="hidden" onChange={(e) => loadFile(e, type)} />
                </label>
                <button onClick={onDl} disabled={!ready}
              className={`text-[10px] px-1.5 py-0.5 rounded border flex items-center gap-0.5 transition-colors ${
              ready ? 'bg-amber-600/20 hover:bg-amber-600/40 border-amber-500/30 text-amber-400' : 'border-slate-700/30 text-slate-600 cursor-not-allowed opacity-40'}`
              }>
                  <Download className="w-2.5 h-2.5" />
                </button>
              </div>
            )}

            {/* TGA layers — load + download + eye + opacity slider */}
            {LAYER_DEFS.map((def) => {
              const layerState = layers?.[def.id] || {};
              const loaded = !!layerState.data;
              const dirty = dirtyLayers?.has(def.id);
              const visible = layerState.visible ?? def.defaultVisible ?? true;
              const opacity = layerState.opacity ?? def.defaultOpacity ?? 1;
              return (
                <div key={def.id} className="space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => loaded && onLoadTgaLayer && onLoadTgaLayer(def.id, null, { toggleVisible: true })}
                      className={`shrink-0 ${loaded ? 'text-slate-400 hover:text-slate-200' : 'text-slate-700 cursor-default'}`}
                      title={visible ? 'Hide layer' : 'Show layer'}>
                      
                      {visible && loaded ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                    </button>
                    <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${loaded ? 'bg-green-400' : 'bg-slate-600'}`} />
                    <span className="text-[10px] font-mono flex-1 truncate text-slate-400">
                      {def.filename || `${def.id}.tga`}
                      {def.id === 'heights' && layerState.heightsEx && <span className="ml-1 text-[8px] text-sky-400">16-bit</span>}
                      {dirty && <span className="ml-1 text-[8px] text-amber-400">●</span>}
                    </span>
                    {onLoadTgaLayer &&
                    <label className="cursor-pointer text-[10px] px-1.5 py-0.5 rounded bg-slate-700/60 border border-slate-600/40 text-slate-300 hover:text-slate-100 flex items-center gap-0.5 transition-colors">
                        <Upload className="w-2.5 h-2.5" />{loaded ? 'Replace' : 'Load'}
                        <input type="file" accept={def.id === 'heights' ? '.tga,.png' : '.tga'} className="hidden" onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {onLoadTgaLayer(def.id, file);e.target.value = '';}
                      }} />
                      </label>
                    }
                    <button onClick={() => handleExportTGA(def.id)} disabled={!loaded}
                    className={`text-[10px] px-1.5 py-0.5 rounded border flex items-center gap-0.5 transition-colors ${
                    loaded ? 'bg-blue-600/20 hover:bg-blue-600/40 border-blue-500/30 text-blue-400' : 'border-slate-700/30 text-slate-600 cursor-not-allowed opacity-40'}`
                    }>
                      <Download className="w-2.5 h-2.5" />
                    </button>
                  </div>
                  {loaded &&
                  <div className="flex items-center gap-2 pl-6">
                      <span className="text-[9px] text-slate-600 w-7 shrink-0">{Math.round(opacity * 100)}%</span>
                      <input
                      type="range" min="0" max="1" step="0.01"
                      value={opacity}
                      onChange={(e) => onLoadTgaLayer && onLoadTgaLayer(def.id, null, { setOpacity: parseFloat(e.target.value) })}
                      className="flex-1 h-1.5 accent-amber-500" />
                    
                    </div>
                  }
                </div>);

            })}

            <StratChangePreview
              stratData={stratData}
              buildCurrent={() => serializeDescrStrat({ ...stratData, _regionsLookup: regionsData, _regionsLayer: regionsLayer }, overlayItems, editedSettlements)}
              onDownload={(text) => downloadBlob(new Blob([text], { type: 'text/plain' }), 'descr_strat.original.txt')} />

            {/* Download Campaign Folder ZIP */}
            <button
              onClick={startCampaignExport}
              disabled={!hasAnyModifiedData || exportStatus?.tone === 'working'}
              className={`w-full flex items-center justify-center gap-1.5 px-2 py-2 mt-1 rounded text-[11px] font-semibold border transition-colors ${
              hasAnyModifiedData ? 'bg-green-600/20 hover:bg-green-600/40 border-green-500/40 text-green-400' : 'border-slate-700/30 text-slate-600 cursor-not-allowed opacity-40'}`
              }>
              <FolderDown className="w-3.5 h-3.5" /> {exportStatus?.tone === 'working' ? 'Building campaign .zip…' : 'Download Campaign Changes (.zip)'}
            </button>

            {exportStatus && (
              <p role={exportStatus.tone === 'error' ? 'alert' : 'status'}
                className={`text-[10px] leading-snug rounded border px-2 py-1 ${
                exportStatus.tone === 'error' ? 'border-destructive/40 bg-destructive/10 text-destructive' :
                exportStatus.tone === 'done' ? 'border-green-600/40 bg-green-700/10 text-green-400' :
                exportStatus.tone === 'warn' ? 'border-amber-500/40 bg-amber-500/10 text-amber-400' :
                'border-slate-600/40 bg-slate-800/40 text-slate-300'}`
                }>
                {exportStatus.text}
              </p>
            )}

            <ExportValidationDialog
              open={!!exportIssues}
              onOpenChange={(o) => !o && setExportIssues(null)}
              result={exportIssues}
              exportLabel="Export campaign .zip anyway"
              onProceed={() => { setExportIssues(null); handleExportCampaignZip(); }} />
          </div>}

          {/* Campaign Settings sub-tab */}
          {overviewTab === 'settings' && <div className="rounded-lg border border-slate-700/40 bg-slate-900/30 p-2.5 space-y-2">
            <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Campaign Settings</p>
            {/* Campaign internal name + descriptions at the very top */}
            <CampaignDescriptionsStrings
              stratData={stratData}
              onCampaignNameChange={(name) => onStratDataChange({ ...stratData, campaignName: name })} />
            
            <div className="border-t border-slate-700/40 pt-2" />
            {/* Description */}
            <div className="space-y-1">
              <p className="text-[9px] text-slate-500 uppercase font-semibold">Campaign Description (description.txt)</p>
              <textarea
                value={campaignDescription}
                onChange={(e) => {
                  setCampaignDescription(e.target.value);
                  try {sessionStorage.setItem('m2tw_campaign_description', e.target.value);localStorage.setItem('m2tw_campaign_description', e.target.value);} catch {}
                }}
                placeholder="Enter the campaign description text…"
                rows={4}
                className="w-full px-2 py-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono resize-y placeholder-slate-600" />
              
            </div>
            <CampaignInfoEditor stratData={stratData} allFactions={allFactions} onStratDataChange={onStratDataChange} />

          </div>}

          {/* Map Overlay sub-tab */}
          {overviewTab === 'overlay' && <div className="rounded-lg border border-slate-700/40 bg-slate-900/30 p-2.5 space-y-1.5">
            <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Map Overlay</p>
            {CATEGORIES.map((cat) => {
              const visible = visibleCategories?.has(cat.id) ?? true;
              const count = (overlayItems || []).filter((i) => i.category === cat.id).length;
              return (
                <button key={cat.id} onClick={() => onToggleCategory(cat.id)}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-slate-800/40 transition-colors">
                  {visible ? <Eye className="w-3.5 h-3.5 text-slate-300" /> : <EyeOff className="w-3.5 h-3.5 text-slate-600" />}
                  <span className="text-[10px] text-slate-300 flex-1 text-left">{cat.emoji} {cat.label}</span>
                  <span className="text-[10px] text-slate-600 font-mono">{count}</span>
                </button>);

            })}
          </div>}

          {/* Add item (resources + fortifications only; characters moved to Characters tab) */}
          {overviewTab === 'overlay' && <div className="rounded-lg border border-slate-700/40 bg-slate-900/30 p-2.5 space-y-1.5">
            <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Add to Map</p>

            {/* ── Resource placer (always visible) ── */}
            <div className="space-y-1.5 border-b border-slate-700/40 pb-1.5">
              <p className="text-[9px] text-slate-500 uppercase font-semibold">💎 Resources</p>
              <CampaignDropdown value={newType} onChange={(e) => setNewType(e.target.value)}
              className="w-full h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200">
                <option value="">— pick resource —</option>
                {(naturalResList?.length ? naturalResList : RESOURCE_TYPES_LIST).map((t) => <option key={t}>{t}</option>)}
              </CampaignDropdown>
              {pendingPlace?.category === 'resource' ? (
                <button onClick={() => onCancelPlacement?.()}
                className="w-full flex items-center justify-center gap-1 px-2 py-1.5 rounded text-[10px] bg-red-600/80 hover:bg-red-600 text-slate-100 font-semibold transition-colors">
                  <X className="w-3 h-3" /> Stop placing ({pendingPlace.type})
                </button>
              ) : (
                <button
                onClick={() => { if (!newType) return; onAddItem({ category: 'resource', type: newType }); }}
                disabled={!newType}
                className="w-full flex items-center justify-center gap-1 px-2 py-1.5 rounded text-[10px] bg-amber-600/80 hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed text-slate-900 font-semibold transition-colors">
                  <MapPin className="w-3 h-3" /> Place on map
                </button>
              )}
              {pendingPlace?.category === 'resource' && (
                <p className="text-[9px] text-amber-400/70 text-center">Click on the map to place — keep clicking to place more</p>
              )}
              {/* List of placed resources of the selected type */}
              {newType && (() => {
                const placed = (overlayItems || []).filter(i => i.category === 'resource' && i.type === newType);
                if (!placed.length) return null;
                return (
                  <div className="space-y-0.5 max-h-32 overflow-y-auto">
                    <p className="text-[9px] text-slate-500">Placed ({placed.length}):</p>
                    {placed.map((r) => (
                      <div key={r.id} className="flex items-center gap-1 px-1 py-0.5 rounded bg-slate-800/40 hover:bg-slate-800/70">
                        <span className="text-[9px] text-slate-300 font-mono flex-1">{r.x}, {r.y}</span>
                        <button onClick={() => onSelectItem(r)} className="text-slate-500 hover:text-amber-400"><Edit2 className="w-2.5 h-2.5" /></button>
                        <button onClick={() => onDeleteItem(r.id)} className="text-slate-500 hover:text-red-400"><Trash2 className="w-2.5 h-2.5" /></button>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>

            {/* ── Fortification placer ── */}
            <div className="space-y-1.5">
              <p className="text-[9px] text-slate-500 uppercase font-semibold">🏰 Fortifications</p>
              <button onClick={() => setAddMode(addMode?.category === 'fortification' ? null : { category: 'fortification' })}
              className={`w-full px-2 py-1 rounded text-[10px] border transition-colors ${addMode?.category === 'fortification' ? 'bg-amber-500/20 border-amber-500/40 text-amber-400' : 'border-slate-600/40 text-slate-400 hover:text-slate-200'}`}>
                {addMode?.category === 'fortification' ? 'Cancel' : 'Add Fort / Watchtower'}
              </button>
              {addMode?.category === 'fortification' &&
              <div className="space-y-1.5 border-t border-slate-700/40 pt-1.5">
                  <CampaignDropdown value={newType} onChange={(e) => setNewType(e.target.value)}
              className="w-full h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200">
                    <option value="fort">Fort</option>
                    <option value="watchtower">Watchtower</option>
                  </CampaignDropdown>
                  {(newType === 'fort' || newType === '') &&
              <>
                      {factionList?.length > 0 ?
                <CampaignDropdown value={newFortFaction} onChange={(e) => setNewFortFaction(e.target.value)}
                className="w-full h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200">
                          <option value="">— faction (M2EX, optional) —</option>
                          {factionList.map((f) => <option key={f}>{f}</option>)}
                        </CampaignDropdown> :

                <input value={newFortFaction} onChange={(e) => setNewFortFaction(e.target.value)}
                placeholder="faction (optional)"
                className="w-full h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
                }
                      <CampaignDropdown value={newFortType} onChange={(e) => setNewFortType(e.target.value)}
                className="w-full h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200">
                        {FORT_TYPES.map((t) => <option key={t}>{t}</option>)}
                      </CampaignDropdown>
                      {cultureList?.length > 0 ?
                <CampaignDropdown value={newFortCulture} onChange={(e) => setNewFortCulture(e.target.value)}
                className="w-full h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200">
                          <option value="">— culture (optional) —</option>
                          {cultureList.map((c) => <option key={c}>{c}</option>)}
                        </CampaignDropdown> :

                <input value={newFortCulture} onChange={(e) => setNewFortCulture(e.target.value)}
                placeholder="culture name (optional)"
                className="w-full h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
                }
                      <label className="flex items-center gap-1.5 px-0.5 cursor-pointer">
                        <input type="checkbox" checked={newFortPermanent} onChange={(e) => setNewFortPermanent(e.target.checked)}
                className="w-3 h-3 accent-amber-500" />
                        <span className="text-[10px] text-slate-300">Permanent</span>
                      </label>
                      <input value={newFortName} onChange={(e) => setNewFortName(e.target.value)}
                placeholder="name (optional — leave empty to omit)"
                className="w-full h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
                      <input value={newFortComment} onChange={(e) => setNewFortComment(e.target.value)}
                placeholder="comment (optional)"
                className="w-full h-6 px-1.5 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 font-mono" />
                    </>
              }
                  <button
                  onClick={() => {
                    onAddItem({
                      ...addMode,
                      type: newType || 'fort',
                      fortType: newFortType,
                      faction: newFortFaction,
                      culture: newFortCulture,
                      permanent: newFortPermanent,
                      name: newFortName.trim(),
                      comment: newFortComment
                    });
                    setAddMode(null);
                  }}
                  className="w-full flex items-center justify-center gap-1 px-2 py-1.5 rounded text-[10px] bg-amber-600/80 hover:bg-amber-600 text-slate-900 font-semibold transition-colors">
                    <Plus className="w-3 h-3" /> Click on map to place
                  </button>
                </div>
              }
            </div>
          </div>}

          {/* Disasters sub-tab */}
          {overviewTab === 'disasters' && <div className="rounded-lg border border-slate-700/40 bg-slate-900/30 p-2.5">
            <DisastersTab
              disasters={disasters}
              onDisastersChange={(d) => {
                setDisasters(d);
                try {sessionStorage.setItem('m2tw_disasters_raw', serializeDisasters(d));} catch {}
              }}
              regionNames={regionNames}
              onPickFromMap={onPickFromMap} />
            
          </div>}

          {/* Events sub-tab */}
          {overviewTab === 'events' && <div className="rounded-lg border border-slate-700/40 bg-slate-900/30 p-2.5">
            <CampaignEventsTab
              events={campaignEvents}
              onEventsChange={(ev) => {
                setCampaignEvents(ev);
                try {sessionStorage.setItem('m2tw_campaign_events_raw', serializeCampaignEvents(ev));} catch {}
              }}
              onPickFromMap={onPickFromMap} />
            
          </div>}

          {/* Selected item — with inline editor for forts and resources */}
          {overviewTab === 'overlay' && selectedItem &&
          <div className="rounded-lg border border-amber-500/30 bg-amber-900/10 p-2.5 space-y-1.5">
              <p className="text-[10px] font-semibold text-amber-400 uppercase tracking-wider">Selected</p>
              <div className="flex items-center gap-2">
                <span className="text-lg">{getItemIcon(selectedItem)}</span>
                <div className="flex-1 min-w-0">
                  {selectedItem.name && <p className="text-[11px] text-amber-300 font-semibold truncate">{selectedItem.name}</p>}
                  <p className="text-[11px] text-slate-200 font-mono truncate">{selectedItem.region || selectedItem.type || selectedItem.charType}</p>
                  <p className="text-[10px] text-slate-500 font-mono">{selectedItem.x != null ? `x:${selectedItem.x} y:${selectedItem.y}` : 'pos unknown'}</p>
                </div>
                <button onClick={() => onDeleteItem(selectedItem.id)}
              className="p-1 rounded hover:bg-red-900/40 text-slate-500 hover:text-red-400 transition-colors">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Inline editor for resource */}
              {selectedItem.category === 'resource' &&
            <ResourceEditor item={selectedItem} resourceList={naturalResList} onSave={(saved) => {onSaveItem?.(saved);onSelectItem(saved);}} />
            }

              {/* Inline editor for fort/watchtower */}
              {selectedItem.category === 'fortification' &&
            <FortEditor item={selectedItem} cultureList={cultureList} factionList={factionList} onSave={(saved) => {onSaveItem?.(saved);onSelectItem(saved);}} />
            }
            </div>
          }
        </>}


        {/* ── Factions tab ── */}
        {tab === 'factions' &&
        <FactionsCampaignTab
          stratData={stratData}
          factionColors={factionColors}
          settlements={settlements}
          onStratDataChange={onStratDataChange}
          winConditions={winConditions}
          onWinConditionsChange={(wc) => {
            setWinConditions(wc);
            try {sessionStorage.setItem('m2tw_win_conditions_raw', serializeWinConditions(wc));} catch {}
          }}
          factionMovies={factionMovies}
          onFactionMoviesChange={(fm) => {
            setFactionMovies(fm);
            try {sessionStorage.setItem('m2tw_faction_movies_raw', serializeFactionMovies(fm));} catch {}
          }}
          regionNames={regionNames} />

        }

        {/* ── Characters tab ── */}
        {tab === 'characters' &&
        <CharactersTab
          stratData={stratData}
          onStratDataChange={onStratDataChange}
          onSelectItem={onSelectItem}
          descrNames={descrNames}
          namesDisplayMap={namesDisplayMap}
          traitsList={traitsList}
          ancillariesList={ancillariesList}
          eduUnits={eduUnits}
          onPinCharacter={onPinCharacter}
          openCharId={openCharId}
          onOpenCharHandled={() => setOpenCharId(null)} />

        }

        {/* ── Settlements tab ── */}
        {tab === 'settlements' && <>
          <RegionColorDetector
            regionsLayer={regionsLayer}
            regionsData={regionsData}
            onRegionsDataUpdate={onRegionsDataUpdate}
            onAddNewRegion={(seedColor) => {
              setNewRegionSeedColor(seedColor);
              setShowNewRegion(true);
            }} />

          {/* OSM-bounded region search — only when the campaign map editor
              has a validated BBox AND a regions layer is loaded. When a
              settlement is selected in the list, its region's existing colour
              is exposed so the panel can paint OSM boundaries onto it. */}
          {osmBbox && regionsLayer?.data && (
            <OsmRegionSearch
              bbox={osmBbox}
              onAdd={onOsmAddRegion}
              onLocate={onOsmLocate}
              onMergeBoundary={onOsmPaintBoundary}
              lastRegionLabel={lastRegionLabel}
              selectedRegionInfo={selectedRegionInfo} />
          )}

          <div className="flex gap-1.5 sticky top-0 z-10 bg-slate-950/95 backdrop-blur-sm py-1.5 -mx-2 px-2 border-b border-slate-800/60">
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search region or faction…"
            className="flex-1 h-6 px-2 text-[11px] bg-slate-800 border border-slate-600/40 rounded text-slate-200 placeholder-slate-600" />
            <button type="button" onClick={() => { setBulkMode(v => !v); setBulkIds(new Set()); }} className="shrink-0 rounded border border-border px-2 text-[10px] text-foreground">{bulkMode ? 'Done bulk editing' : 'Bulk edit'}</button>
            <button onClick={() => setShowNewRegion((v) => !v)}
            className={`flex items-center gap-0.5 px-2 h-6 rounded text-[10px] border transition-colors shrink-0 ${showNewRegion ? 'bg-green-600/20 border-green-500/40 text-green-400' : 'border-slate-600/40 text-slate-400 hover:text-slate-200'}`}>
              <Plus className="w-3 h-3" /> Region
            </button>
          </div>
          {showNewRegion &&
          <NewRegionForm
            factionColors={factionColors}
            edbData={edbData}
            rebelFactionList={rebelFactionList}
            hiddenResourceList={hiddenResourceList}
            musicTypeList={musicTypeList}
            mercenaryPoolList={mercenaryPoolList}
            religionList={religionList}
            naturalResList={naturalResList}
            seedColor={newRegionSeedColor}
            cloneSources={cloneSources}
            onAddHiddenResource={onAddHiddenResource}
            onCancel={() => { setShowNewRegion(false); setNewRegionSeedColor(null); }}
            onAdd={(draft) => {
              if (onAddNewRegion) onAddNewRegion(draft);
              setShowNewRegion(false);
              setNewRegionSeedColor(null);
            }} />

          }
          <SettlementListFilters faction={settlementFaction} resource={settlementResource}
            factions={settlementFactionOptions} resources={settlementResourceOptions}
            onFactionChange={setSettlementFaction} onResourceChange={setSettlementResource}
            shown={filteredSettlements.length} total={settlements.length} />
          {settlements.length > 0 && !filteredSettlements.length && <p className="py-3 text-center text-[10px] text-muted-foreground">No settlements match these filters.</p>}
          {bulkMode && <BulkSettlementEditor selected={settlements.filter(s => bulkIds.has(s.id))} visible={filteredSettlements} edbData={edbData}
            onSelectVisible={() => { setBulkIds(new Set(filteredSettlements.map(s => s.id))); setExpandedFactions(new Set(byFaction.map(([f]) => f))); }}
            onClear={() => setBulkIds(new Set())} onApply={onBulkSettlementChange} />}
          {settlements.length === 0 ?
          <div className="text-[10px] text-slate-600 text-center py-4">Load descr_strat.txt to see settlements</div> :
          <DragDropContext onDragEnd={(result) => {
            if (!result.destination || !onReorderSettlements) return;
            const { source, destination } = result;
            if (source.droppableId !== destination.droppableId || source.index === destination.index) return;
            const factionName = source.droppableId;
            const factionSetts = byFaction.find(([f]) => f === factionName)?.[1] || [];
            const shown = visibleByFaction.find(([f]) => f === factionName)?.[1] || [];
            const from = factionSetts.indexOf(shown[source.index]);
            const to = factionSetts.indexOf(shown[destination.index]);
            if (from < 0 || to < 0) return;
            const reordered = [...factionSetts];
            const [moved] = reordered.splice(from, 1);
            reordered.splice(to, 0, moved);
            onReorderSettlements(factionName, reordered.map((s) => s.id));
          }}>
              {visibleByFaction.map(([factionName, setts]) => {
                const isExpanded = settlementFiltersActive || expandedFactions.has(factionName);
                return (
            <div key={factionName}>
                  <div className="flex items-center gap-1.5 px-1 py-0.5 mb-0.5">
                    <button onClick={() => setExpandedFactions(prev => { const next = new Set(prev); next.has(factionName) ? next.delete(factionName) : next.add(factionName); return next; })} className="text-slate-500 hover:text-slate-300 shrink-0">
                      {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                    </button>
                    <FactionDot factionColors={factionColors} factionName={factionName} />
                    <span className="text-[10px] font-semibold text-slate-400">{settlementNames?.[factionName] || factionName}</span>
                    <span className="text-[9px] text-slate-600 font-mono">({matchCounts.get(factionName)})</span>
                    <span className="text-[8px] text-slate-700 italic ml-1">drag to reorder • 1st = capital</span>
                  </div>
                  {isExpanded && (
                  <Droppable droppableId={factionName}>
                    {(provided) =>
                <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-0.5 ml-2">
                        {setts.map((s, idx) =>
                  <Draggable key={String(s.id)} draggableId={String(s.id)} index={idx} isDragDisabled={settlementFiltersActive}>
                            {(drag, snapshot) =>
                    <div ref={drag.innerRef} {...drag.draggableProps}
                    className={snapshot.isDragging ? 'opacity-70' : ''}>
                                <div className="flex items-center gap-1">
                                  <div {...drag.dragHandleProps} className="shrink-0 cursor-grab text-slate-700 hover:text-slate-400 px-0.5">
                                    <GripVertical className="w-3 h-3" />
                                  </div>
                                  {bulkMode && <input type="checkbox" aria-label={`Select ${s.region}`} checked={bulkIds.has(s.id)} onChange={() => setBulkIds(prev => { const next = new Set(prev); next.has(s.id) ? next.delete(s.id) : next.add(s.id); return next; })} />}
                                  {capitalIds.get(factionName) === s.id && <span className="text-[8px] text-amber-500 shrink-0" title="Capital">★</span>}
                                  <div className="flex-1 min-w-0">
                                    <SettlementRow
                            item={s}
                            isSelected={selectedItem?.id === s.id}
                            factionColors={factionColors}
                            onSelect={(item) => onSelectItem(item)}
                            onDelete={onDeleteItem}
                            onChange={onSettlementChange}
                            edbData={edbData}
                            regionInfo={regionsByName.get(s.region)}
                            hiddenResourceMasterList={settlementHiddenResources}
                            settlementNames={settlementNames}
                            onSettlementNamesChange={onSettlementNamesChange}
                            onRegionsDataChange={(regionName, edits) => {
                              if (onRegionsDataUpdate) {
                                onRegionsDataUpdate((prev) => prev ? prev.map((r) => r.regionName === regionName ? { ...r, ...edits } : r) : prev);
                              }
                            }}
                            onRecolorRegion={onRecolorRegion}
                            overlayItems={overlayItems}
                            regionsLayer={regionsLayer}
                            onRelocatePixel={onRelocatePixel}
                            mapH={mapH}
                            rebelFactionList={rebelFactionList}
                            musicTypeList={musicTypeList}
                            mercenaryPoolList={mercenaryPoolList}
                            religionList={religionList}
                            allFactions={allFactions}
                            onAddHiddenResource={onAddHiddenResource} />
                          
                                  </div>
                                </div>
                              </div>
                    }
                          </Draggable>
                  )}
                        {provided.placeholder}
                      </div>
                }
                  </Droppable>
                  )}
                </div>
                );
              })}
            </DragDropContext>
          }
          {hasMore && <button type="button" onClick={showMore} className="w-full rounded border border-border bg-card px-2 py-2 text-[10px] text-foreground hover:bg-accent">Show more settlements ({visibleCount} of {renderableCount})</button>}
        </>}


      </div>
    </div>);

}