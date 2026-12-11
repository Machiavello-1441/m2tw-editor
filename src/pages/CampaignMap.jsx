import { editorStorage as localStorage, editorSessionStorage as sessionStorage } from "@/lib/editorStorage";
import CampaignDropdown from '@/components/map/CampaignDropdown';
import React, { useState, useRef, useCallback, useMemo, useEffect } from 'react';
import { Map, CheckSquare, Globe, FolderOpen, Box, Layers, Waves, Landmark } from 'lucide-react';
import WondersPanel from '@/components/map/WondersPanel';
import { loadWonders, saveWonders, newWonder } from '@/components/map/wonders';
import CoastlineTracer from '../components/map/CoastlineTracer';
import CoastlineSmoothPanel from '../components/map/CoastlineSmoothPanel';
import useCoastlineSmoothing from '../components/map/useCoastlineSmoothing';
import Map3DPreview from '../components/map/Map3DPreview';
import MapCanvas, { floodFillRGB } from '../components/map/MapCanvas';
import MapPaintToolbar from '../components/map/MapPaintToolbar';
import CampaignValidationTab from '@/components/map/CampaignValidationTab';

import StratPanel from '../components/map/StratPanel';
import NewRegionPaintWizard from '../components/map/NewRegionPaintWizard';
import { loadTGA } from '../components/map/tgaLoader';
import { readHeightsEx, attachHeightsEx, stashHeightsEx, takePendingHeightsEx } from '../components/map/heightsEx';
import { exportTGA, downloadBlob } from '../components/map/tgaExporter';
import { LAYER_DEFS } from '../components/map/mapLayerConstants';
import { parseDescrStrat, parseDescrRegions, parseSettlementNames, computeSettlementPositions, serializeDescrStrat } from '../components/map/stratParser';
import { parseDescrMercenaries, extractHiddenResourcesFromEDB, extractBuildingLevelsFromEDB } from '../components/map/additionalParsers';
import { parseFactionMovies } from '../components/map/factionMoviesParser';
import useSharedEduUnits, { seedCampaignEdu } from '@/components/units/useSharedEduUnits';
import useSharedCharacterNames from '@/components/map/useSharedCharacterNames';
import seedCampaignCharacterNames, { seedCampaignCharacterDisplayNames } from '@/components/map/seedCampaignCharacterNames';
import { importCampaignToDatabase } from '../components/map/campaignImporter';
import { latLngToPixel, paintBoundary } from '../components/newmap/boundaryRasterizer';
import { useEDB } from '../components/edb/EDBContext';
import { base44 } from '@/api/base44Client';
import { setLayer, getLayer, getAllLayers, hasAnyLayer } from '../lib/mapLayerStore';
import { getFile, setFile } from '../lib/bigFileStore';
import CampaignSelector from '@/components/map/CampaignSelector';
import useCampaignSelection from '@/components/map/useCampaignSelection';
import useSettlementChanges from '@/components/map/useSettlementChanges';
import { loadSettlementMechanicsFile } from '@/components/map/settlementMechanics';
import { storedCampaignNames, loadNamesMap, persistNames } from '@/components/map/settlementNamesIO';
import { rememberCampaignExportDraft } from '@/components/export/campaignExportDraft';
import { rememberCampaignSourceFiles } from '@/components/map/campaignSourcePaths';
import campaignCheckpoint from '@/components/map/campaignCheckpoint';
import { restoreCampaignStorage } from '@/components/map/campaignSession';
import useCampaignUndoHistory from '@/components/map/useCampaignUndoHistory';
import { restoreUndoStorage } from '@/components/map/campaignUndoStorage';
import readCampaignDetails from '@/components/map/readCampaignDetails';
import ConfirmDeleteItemDialog from '@/components/map/ConfirmDeleteItemDialog';
import useCampaignRecovery from '@/components/map/useCampaignRecovery';
import CampaignRecoveryStatus from '@/components/map/CampaignRecoveryStatus';
import useSharedFactionColors, { seedCampaignFactions } from '@/components/map/useSharedFactionColors';
import useCampaignPaintBitmaps from '@/components/map/useCampaignPaintBitmaps';
import { buildPoliticalStyles, politicalMapPixels } from '@/components/map/politicalMapPixels';
import { politicalBorderRuns } from '@/components/map/politicalBorders';
import useSharedCampaignReferences, { CAMPAIGN_SHARED_REFERENCES, seedSharedModFile } from '@/components/map/useSharedCampaignReferences';

const INITIAL_PAINT = {
  active: false,
  layerId: 'heights',
  paintColor: { r: 128, g: 128, b: 128 },
  tool: 'pencil',
  brushSize: 1,
};

// Files we recognize in a campaign/base folder
const TGA_MAP = {
  'map_heights.tga':     'heights',
  'map_ground_types.tga':'ground',
  'map_climates.tga':    'climates',
  'map_regions.tga':     'regions',
  'map_features.tga':    'features',
  'map_fog.tga':         'fog',
};
const TXT_MAP = {
  'descr_strat.txt':     'strat',
  'descr_regions.txt':   'regions',
  'descr_sm_factions.txt':'factions',
};

// M2EX keeps the lossless heights in this 16-bit PNG next to map_heights.tga.
const HEIGHTS_EX_FILE = 'map_heights_ex.png';

export default function CampaignMap() {
  const [layers, setLayers] = useState(() => {
    // Restore pixel data from module-level store (survives navigation, not page close)
    const stored = getAllLayers();
    return Object.fromEntries(LAYER_DEFS.map(d => {
      const base = { visible: d.defaultVisible, opacity: d.defaultOpacity };
      const saved = stored[d.id];
      if (saved?.data) return [d.id, { ...base, ...saved }];
      return [d.id, base];
    }));
  });
  const [dirtyLayers, setDirtyLayers] = useState(new Set());
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const [overlayDirty, setOverlayDirty] = useState(false);
  const [paintState, setPaintState] = useState(INITIAL_PAINT);
  const [activeTab, setActiveTab] = useState('strat');
  // 3D view fully replaces the 2D map body (it used to be a tab overlaid on top
  // of the live Leaflet map, so the zoom controls kept driving the 2D canvas).
  const [show3D, setShow3D] = useState(false);
  const [, setTransform] = useState({ x: 0, y: 0, scale: 1 });
  const [showPixelGrid, setShowPixelGrid] = useState(false);
  const [showTooltip, setShowTooltip] = useState(true);
  const [regionsMode, setRegionsMode] = useState('fill');
  const [showPolitical, setShowPolitical] = useState(false);

  // Strat overlay state — initialize from sessionStorage if available
  const [stratData, setStratDataRaw] = useState(() => {
    try {
      // Fall back to the copy stored by the Home page loader so navigating here
      // after a fresh page load doesn't require re-importing the campaign folder.
      const raw = sessionStorage.getItem('m2tw_strat_raw') || localStorage.getItem('m2tw_campaign_strat');
      if (raw && raw.length < 20_000_000) { // guard against absurdly large files
        const p = parseDescrStrat(raw);
        // Merge any persisted overlay items (includes newly added items from previous session)
        const savedOverlay = sessionStorage.getItem('m2tw_overlay_items_json');
        if (savedOverlay) {
          const savedItems = JSON.parse(savedOverlay);
          // Add new items (negative IDs) that aren't in the parsed strat
          const parsedIds = new Set((p.items || []).map(i => i.id));
          const newItems = savedItems.filter(i => i.id < 0 && !parsedIds.has(i.id));
          if (newItems.length > 0) {
            return { ...p, items: [...(p.items || []), ...newItems] };
          }
        }
        return p;
      }
    } catch (e) {
      console.error('[CampaignMap] Failed to restore strat from sessionStorage:', e);
      try { sessionStorage.removeItem('m2tw_strat_raw'); } catch {}
    }
    return null;
  });
  const [regionsData, setRegionsDataRaw] = useState(() => {
    try {
      // Prefer the JSON snapshot which includes any newly added regions
      const savedJson = sessionStorage.getItem('m2tw_regions_data_json');
      if (savedJson) return JSON.parse(savedJson);
      const raw = sessionStorage.getItem('m2tw_regions_raw');
      if (raw && raw.length < 5_000_000) return parseDescrRegions(raw);
    } catch (e) {
      console.error('[CampaignMap] Failed to restore regions from sessionStorage:', e);
      try { sessionStorage.removeItem('m2tw_regions_data_json'); sessionStorage.removeItem('m2tw_regions_raw'); } catch {}
    }
    return null;
  });
  const [settlementNames, setSettlementNamesRaw] = useState(() => {
    try {
      const raw = sessionStorage.getItem('m2tw_names_raw') || getFile('m2tw_names_raw');
      if (raw) return parseSettlementNames(raw);
    } catch {}
    return null;
  });
  const factionColors = useSharedFactionColors();
  const [overlayItems, setOverlayItems] = useState(() => {
    try {
      // First try the persisted overlay (includes any new items added in this session)
      const savedOverlay = sessionStorage.getItem('m2tw_overlay_items_json');
      if (savedOverlay) return JSON.parse(savedOverlay);
      // Fall back to parsing strat raw
      const raw = sessionStorage.getItem('m2tw_strat_raw') || localStorage.getItem('m2tw_campaign_strat');
      if (raw && raw.length < 20_000_000) { const p = parseDescrStrat(raw); return p.items || []; }
    } catch (e) {
      console.error('[CampaignMap] Failed to restore overlayItems:', e);
      try { sessionStorage.removeItem('m2tw_overlay_items_json'); } catch {}
    }
    return [];
  });
  const [selectedItem, setSelectedItem] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null); // item awaiting delete confirmation
  const [visibleCategories, setVisibleCategories] = useState(new Set(['settlement', 'resource', 'character', 'fortification']));
  const [editedSettlements, setEditedSettlements] = useState({});
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [undoRevision, setUndoRevision] = useState(0);
  const [saveMessage, setSaveMessage] = useState('');
  const [campaignDetails, setCampaignDetails] = useState(readCampaignDetails);
  const undoHistoryRef = useRef(null);
  const movingUndoRef = useRef(false);
  const updateSettlements = useSettlementChanges({ setEditedSettlements, setOverlayItems, setStratDataRaw, setSelectedItem, setOverlayDirty });
  const [pendingPlace, setPendingPlace] = useState(null); // item waiting to be placed on click
  const [regionWizard, setRegionWizard] = useState(null); // { draft, step: 'paint'|'city'|'port' }
  const [pendingRelocate, setPendingRelocate] = useState(null); // { type: 'city'|'port', regionInfo, settlement }
  const [stratPanelOpenItemId, setStratPanelOpenItemId] = useState(null); // double-click to open char
  const [pendingCoordPick, setPendingCoordPick] = useState(null); // callback(x, y) waiting for map click
  const [wonders, setWonders] = useState(() => loadWonders());
  const [selectedWonderId, setSelectedWonderId] = useState(null);
  const [pendingWonder, setPendingWonder] = useState(false); // click map to drop a new wonder
  const [draggingWonderId, setDraggingWonderId] = useState(null); // wonder dragged from the panel
  const wonderCoordPicker = useRef(null);
  const [osmBbox, setOsmBbox] = useState(null); // { north, south, east, west } from bbox_coords.txt
  const [osmOpacity, setOsmOpacity] = useState(0.5);
  const [showOsm, setShowOsm] = useState(false);
  const [showTopo, setShowTopo] = useState(false);
  const [overlayMap, setOverlayMap] = useState(null); // { url, name, mode } | null

  // ── Extra data sources for region editor ──────────────────────────────────
  const { rebelFactions, religions, naturalResources, cultures, musicTypes, traitsList, ancillariesList } = useSharedCampaignReferences();
  const [mercenaryPools, setMercenaryPools] = useState(() => { try { const r = sessionStorage.getItem('m2tw_mercenaries_raw'); return r ? parseDescrMercenaries(r) : []; } catch { return []; } });

  // ── Character creation data sources ──────────────────────────────────────
  const { descrNames, namesDisplayMap } = useSharedCharacterNames();
  const eduUnits = useSharedEduUnits();

  // ── Selected region (click on map) ────────────────────────────────────────
  const [selectedRegion, setSelectedRegion] = useState(null);

  // Sync TGA pixel data to module-level store so it survives navigation
  useEffect(() => {
    for (const [id, layer] of Object.entries(layers)) {
      if (layer?.data) setLayer(id, { data: layer.data, width: layer.width, height: layer.height, bitmap: layer.bitmap, heightsEx: layer.heightsEx, heightValues: layer.heightValues });
    }
  }, [layers]);

  // Persist overlayItems to sessionStorage whenever they change so navigation
  // away and back doesn't lose newly added items (settlements, characters, etc.)
  useEffect(() => {
    try { sessionStorage.setItem('m2tw_overlay_items_json', JSON.stringify(overlayItems)); } catch {}
  }, [overlayItems]);

  useEffect(() => { saveWonders(wonders); }, [wonders]);

  // Persist regionsData to sessionStorage whenever it changes
  useEffect(() => {
    if (regionsData?.length) {
      try { sessionStorage.setItem('m2tw_regions_data_json', JSON.stringify(regionsData)); } catch {}
    }
  }, [regionsData]);

  const { edbData, setEdbData } = useEDB();
  const hiddenResourceList = useMemo(() => extractHiddenResourcesFromEDB(edbData || {}), [edbData]);

  // Create a hidden resource that isn't in the EDB yet. It is appended to the
  // hidden_resources line at the top of export_descr_buildings.txt, so the
  // edited EDB ships with the campaign export.
  const handleAddHiddenResource = useCallback((name) => {
    const clean = (name || '').trim().replace(/\s+/g, '_');
    if (!clean) return;
    setEdbData(prev => {
      if (!prev) return prev;
      const list = prev.hiddenResources || [];
      if (list.includes(clean)) return prev;
      return { ...prev, hiddenResources: [...list, clean] };
    });
  }, [setEdbData]);
  const buildingLevelList  = useMemo(() => extractBuildingLevelsFromEDB(edbData || {}), [edbData]);
  const factionList        = useMemo(() => {
    const fromFactions = (stratData?.factions || []).map(f => f.name).filter(Boolean);
    const fromPlayable = [...(stratData?.playable || []), ...(stratData?.unlockable || []), ...(stratData?.nonplayable || [])];
    return [...new Set([...fromFactions, ...fromPlayable])];
  }, [stratData]);
  const rebelFactionList   = useMemo(() => rebelFactions.map(f => f.name || f).filter(Boolean), [rebelFactions]);
  // Canonical M2TW religions used as a fallback when descr_religions.txt isn't loaded,
  // so the religion editors stay usable for brand-new regions without preloading a file.
  const RELIGION_DEFAULTS = ['catholic', 'orthodox', 'islam', 'pagan', 'heretic'];
  const religionList       = useMemo(() => {
    const list = religions.map(r => r.name || r).filter(Boolean);
    return list.length ? list : RELIGION_DEFAULTS;
  }, [religions]);
  const naturalResList     = useMemo(() => naturalResources.map(r => r.name || r).filter(Boolean), [naturalResources]);
  const mercenaryPoolList  = useMemo(() => mercenaryPools.map(p => p.name || p).filter(Boolean), [mercenaryPools]);
  const musicTypeList      = useMemo(() => musicTypes.map(t => t.name || t).filter(Boolean), [musicTypes]);
  const cultureList        = useMemo(() => cultures.map(c => c.name || c).filter(Boolean), [cultures]);

  // Compute settlement positions once we have both strat + regions layer
  const applySettlementPositions = React.useCallback((stratParsed, regData, regLayer) => {
    if (!stratParsed?.items?.length) return stratParsed;
    const settlements = stratParsed.items.filter(i => i.category === 'settlement');
    const withPos = computeSettlementPositions(settlements, regData, regLayer);
    const posMap = Object.fromEntries(withPos.map(s => [s.id, s]));
    const items = stratParsed.items.map(i => posMap[i.id] || i);
    return { ...stratParsed, items };
  }, []);

  // Wrappers that also persist to sessionStorage
  const setStratData = (data) => {
    setStratDataRaw(data);
    try { if (data?.raw) sessionStorage.setItem('m2tw_strat_raw', data.raw); } catch {}
  };
  const setRegionsData = (data) => {
    setRegionsDataRaw(data);
  };
  const setSettlementNames = (data) => {
    setSettlementNamesRaw(data);
  };

  const [importProgress, setImportProgress] = React.useState(null); // null | { step, total }

  const jumpRef = useRef(null);
  const locateRef = useRef(null);
  const folderInputRef = useRef();

  // Auto-load files pre-staged from Home page (keep them in window for re-navigation)
  React.useEffect(() => {
    // Campaign selection below loads the staged files only once per workspace.

    const handler = (e) => {
      if (e.detail?.files) handleFolderImport({ files: e.detail.files, target: { value: '' } });
    };
    window.addEventListener('m2tw-map-folder-loaded', handler);
    return () => window.removeEventListener('m2tw-map-folder-loaded', handler);
  }, []); // eslint-disable-line

  // ── Layer loading ──────────────────────────────────────────────────────────
  const loadLayerFile = useCallback(async (layerId, file, options) => {
    // Handle visibility toggle
    if (options?.toggleVisible) {
      setLayers(prev => ({ ...prev, [layerId]: { ...prev[layerId], visible: !(prev[layerId]?.visible ?? true) } }));
      return;
    }
    // Handle opacity change
    if (options?.setOpacity !== undefined) {
      setLayers(prev => ({ ...prev, [layerId]: { ...prev[layerId], opacity: options.setOpacity } }));
      return;
    }
    // Normal file load
    if (!file) return;
    const buf = await file.arrayBuffer();
    // M2EX 16-bit heightmap: kept beside the 8-bit layer, not shown on its own.
    if (layerId === 'heights' && /\.png$/i.test(file.name)) {
      const ex = await readHeightsEx(buf);
      if (!ex) return;
      rememberCampaignSourceFiles([file]);
      setLayers(prev => {
        const layer = prev.heights;
        if (!layer?.data || layer.width !== ex.width || layer.height !== ex.height) { stashHeightsEx(ex); return prev; }
        return { ...prev, heights: attachHeightsEx(layer, ex) };
      });
      return;
    }
    const result = await loadTGA(buf);
    if (!result) return;
    rememberCampaignSourceFiles([file]);
    setLayers(prev => {
      const next = { ...prev, [layerId]: { ...prev[layerId], ...result } };
      if (layerId === 'heights') {
        const { heightsEx: _stale, ...fresh } = next.heights;
        const ex = takePendingHeightsEx(result.width, result.height);
        next.heights = ex ? attachHeightsEx(fresh, ex) : fresh;
      }
      // Re-compute settlement positions when regions layer loads
      if (layerId === 'regions') {
        setStratDataRaw(prevStrat => {
          if (!prevStrat) return prevStrat;
          setRegionsDataRaw(prevReg => {
            const enriched = applySettlementPositions(prevStrat, prevReg, result);
            setStratDataRaw(enriched);
            setOverlayItems(enriched.items);
            return prevReg;
          });
          return prevStrat;
        });
      }
      return next;
    });
  }, [applySettlementPositions]);

  // ── Bulk folder import ─────────────────────────────────────────────────────
  const handleFolderImport = useCallback(async (e) => {
    const files = Array.from(e.files || e.target?.files || []).sort((a, b) => Number(a.name.endsWith('_regions_and_settlement_names.txt')) - Number(b.name.endsWith('_regions_and_settlement_names.txt')));
    try { if (e.target) e.target.value = ''; } catch {}

    for (const file of files) {
      const name = file.name.toLowerCase();
      if (await loadSettlementMechanicsFile(file)) continue;
      if (CAMPAIGN_SHARED_REFERENCES[name]) {
        await seedSharedModFile(file, CAMPAIGN_SHARED_REFERENCES[name]);
        continue;
      }
      if (name === HEIGHTS_EX_FILE) {
        const ex = await readHeightsEx(await file.arrayBuffer());
        if (ex) setLayers(prev => {
          const layer = prev.heights;
          if (!layer?.data || layer.width !== ex.width || layer.height !== ex.height) { stashHeightsEx(ex); return prev; }
          return { ...prev, heights: attachHeightsEx(layer, ex) };
        });
        continue;
      }
      if (TGA_MAP[name]) {
        const buf = await file.arrayBuffer();
        const result = await loadTGA(buf);
        if (result) {
          setLayers(prev => {
            const layer = { ...prev[TGA_MAP[name]], ...result };
            if (TGA_MAP[name] === 'heights') {
              const ex = takePendingHeightsEx(result.width, result.height);
              return { ...prev, heights: ex ? attachHeightsEx(layer, ex) : layer };
            }
            return { ...prev, [TGA_MAP[name]]: layer };
          });
          // Re-compute settlement positions when regions layer loads during bulk import
          if (TGA_MAP[name] === 'regions') {
            setStratDataRaw(prevStrat => {
              if (!prevStrat) return prevStrat;
              setRegionsDataRaw(prevReg => {
                const enriched = applySettlementPositions(prevStrat, prevReg, result);
                setStratDataRaw(enriched);
                setOverlayItems(enriched.items);
                return prevReg;
              });
              return prevStrat;
            });
          }
        }
      }
      if (name === 'descr_strat.txt') {
        const text = await file.text();
        try { sessionStorage.setItem('m2tw_strat_raw', text); } catch {}
        const parsed = parseDescrStrat(text);
        // Try to apply positions immediately if we already have regions data
        setRegionsDataRaw(prevReg => {
          setLayers(prevLayers => {
            const enriched = applySettlementPositions(parsed, prevReg, prevLayers['regions']);
            setStratDataRaw(enriched);
            setOverlayItems(enriched.items);
            return prevLayers;
          });
          return prevReg;
        });
      }
      if (name === 'descr_regions.txt') {
        const text = await file.text();
        try { sessionStorage.setItem('m2tw_regions_raw', text); } catch {}
        const regData = parseDescrRegions(text);
        setRegionsDataRaw(regData);
        // Re-enrich settlements if strat already loaded
        setStratDataRaw(prev => {
          if (!prev) return prev;
          setLayers(prevLayers => {
            const enriched = applySettlementPositions(prev, regData, prevLayers['regions']);
            setStratDataRaw(enriched);
            setOverlayItems(enriched.items);
            return prevLayers;
          });
          return prev;
        });
      }
      if (name === 'campaign_script.txt' && !e.preserveScript) {
        const text = await file.text();
        try { localStorage.setItem('m2tw_campaign_script', text); sessionStorage.setItem('m2tw_script_raw', text); } catch {}
      }
      if (name === 'descr_sm_factions.txt') await seedCampaignFactions(file);
      if (/_regions_and_settlement_names\.(txt|txt\.strings\.bin|strings\.bin|bin)$/i.test(name)) {
        const names = await loadNamesMap(file);
        setSettlementNamesRaw(prev => ({ ...(prev || {}), ...names }));
        continue;
      }
      // Original campaign dictionaries may seed missing names, never replace edits.
      if ((name.endsWith('.strings.bin') || name.endsWith('.bin')) && name.includes('names') && !name.includes('settlement') && !name.includes('region')) {
        await seedCampaignCharacterDisplayNames(file);
      }
      if (name === 'descr_mercenaries.txt') {
        const text = await file.text();
        try { sessionStorage.setItem('m2tw_mercenaries_raw', text); } catch {}
        setMercenaryPools(parseDescrMercenaries(text));
      }
      if (name === 'descr_names.txt') await seedCampaignCharacterNames(file);
      if (name === 'export_descr_unit.txt') await seedCampaignEdu(file);
      // Store additional campaign text files for ZIP export
      const extraSessionMap = {
        'descr_events.txt': 'm2tw_events_raw',
        'descr_mercenaries.txt': 'm2tw_mercenaries_raw',
        'descr_sounds_music_types.txt': 'm2tw_music_types_raw',
        'descr_terrain.txt': 'm2tw_terrain_raw',
        'descr_win_conditions.txt': 'm2tw_win_conditions_raw',
      };
      const campaignExtraMap = {
        'descr_event.txt': ['m2tw_campaign_events_raw', 'm2tw_campaign_events'],
        'descr_events.txt': ['m2tw_campaign_events_raw', 'm2tw_campaign_events'],
        'description.txt': ['m2tw_campaign_description', 'm2tw_campaign_description'],
        'descr_disasters.txt': ['m2tw_disasters_raw', 'm2tw_campaign_disasters'],
      };
      if (campaignExtraMap[name]) {
        const text = await file.text();
        const [sessionKey, localKey] = campaignExtraMap[name];
        setFile(localKey, text);
        try { sessionStorage.setItem(sessionKey, text); }
        catch { sessionStorage.removeItem(sessionKey); }
      }
      if (extraSessionMap[name]) {
        const text = await file.text();
        try { sessionStorage.setItem(extraSessionMap[name], text); } catch {}
        // Also mirror win conditions to localStorage so StratPanel can read it on fresh navigation
        if (name === 'descr_win_conditions.txt') {
          try { localStorage.setItem('m2tw_campaign_win_conditions', text); } catch {}
        }
      }
      // Parse bbox_coords.txt from New Map Editor
      if (name === 'bbox_coords.txt') {
        const text = await file.text();
        const parsedBbox = {};
        for (const line of text.split('\n')) {
          const trimmed = line.trim();
          if (trimmed.startsWith('#') || !trimmed.includes('=')) continue;
          const [k, v] = trimmed.split('=');
          parsedBbox[k.trim()] = parseFloat(v.trim());
        }
        if (parsedBbox.north && parsedBbox.south && parsedBbox.east && parsedBbox.west) {
          setOsmBbox({ north: parsedBbox.north, south: parsedBbox.south, east: parsedBbox.east, west: parsedBbox.west });
        }
      }
      // Parse descr_faction_movies.xml
      if (name === 'descr_faction_movies.xml') {
        const text = await file.text();
        try {
          sessionStorage.setItem('m2tw_faction_movies_raw', text);
          window.dispatchEvent(new Event('m2tw-faction-movies-loaded'));
        } catch {}
      }
    }

    const importedCampaign = e.campaignName || parseDescrStrat(sessionStorage.getItem('m2tw_strat_raw') || '').campaignName;
    rememberCampaignSourceFiles(files, importedCampaign, files.some(file => file.name.toLowerCase() === 'descr_strat.txt'));
    if (importedCampaign) {
      const originalNames = storedCampaignNames(importedCampaign);
      setSettlementNamesRaw(prev => ({ ...originalNames, ...(prev || {}) }));
    }
    setCampaignDetails(readCampaignDetails());
    // ── Trigger DB import in background ──────────────────────────────────────
    const stratText = sessionStorage.getItem('m2tw_strat_raw');
    const regionsText = sessionStorage.getItem('m2tw_regions_raw');
    const factionsText = sessionStorage.getItem('m2tw_factions_raw');
    if (stratText || regionsText || factionsText) {
      setImportProgress({ step: 0, total: 5 });
      await importCampaignToDatabase({
        stratText,
        regionsText,
        factionsText,
        campaignName: importedCampaign || 'imperial_campaign',
        onProgress: (step, total) => setImportProgress({ step, total }),
      }).then(() => {
        setTimeout(() => setImportProgress(null), 2000);
      }).catch(err => {
        console.warn('DB import failed (non-critical):', err);
        setImportProgress(null);
      });
    }
  }, []);

  const campaignSnapshot = { layers, stratData, regionsData, settlementNames, overlayItems, editedSettlements, dirtyLayers, overlayDirty, osmBbox, mercenaryPools, campaignDetails, regionWizard, pendingPlace, paintState };
  const campaignSelection = useCampaignSelection(
    campaignSnapshot,
    (saved) => {
      undoHistoryRef.current?.reset();
      movingUndoRef.current = false;
      setLayers(saved?.layers || Object.fromEntries(LAYER_DEFS.map(d => [d.id, { visible: d.defaultVisible, opacity: d.defaultOpacity }])));
      setStratDataRaw(saved?.stratData || null); setRegionsDataRaw(saved?.regionsData || null);
      setSettlementNamesRaw(saved?.settlementNames || null); setOverlayItems(saved?.overlayItems || []);
      setEditedSettlements(saved?.editedSettlements || {}); setDirtyLayers(saved?.dirtyLayers || new Set());
      setOverlayDirty(saved?.overlayDirty || false); setOsmBbox(saved?.osmBbox || null);
      setMercenaryPools(saved?.mercenaryPools || []);
      if (saved?.edbData && getFile('m2tw_edb_file') === null) setEdbData(saved.edbData);
      setCampaignDetails(saved?.campaignDetails || readCampaignDetails());
      setSaveError(''); setSaveMessage('');
      setSelectedItem(null); setSelectedRegion(null); setPendingPlace(saved?.pendingPlace || null); setPendingRelocate(null);
      setRegionWizard(saved?.regionWizard || null); setPendingCoordPick(null); setPaintState(saved?.paintState || INITIAL_PAINT); setOverlayMap(null);
    },
    handleFolderImport
  );
  useEffect(() => {
    if (!campaignSelection.loading && settlementNames) persistNames(settlementNames, stratData?.campaignName);
  }, [settlementNames, campaignSelection.loading, stratData?.campaignName]);
  useEffect(() => {
    if (!campaignSelection.loading) rememberCampaignExportDraft({ ...campaignSnapshot, religionList });
  }, [campaignSelection.loading, layers, stratData, regionsData, settlementNames, overlayItems, editedSettlements, campaignDetails, religionList]);

  const undoHistory = useCampaignUndoHistory(
    { layers, stratData, regionsData, settlementNames, overlayItems, editedSettlements, dirtyLayers, overlayDirty, edbData, descrNames, namesDisplayMap, campaignDetails },
    restored => {
      restoreUndoStorage(restored.storage, restored);
      paintBitmaps.cancel();
      layersRef.current = restored.layers; setLayers(restored.layers);
      setStratDataRaw(restored.stratData); setOverlayItems(restored.overlayItems);
      setRegionsDataRaw(restored.regionsData); setSettlementNamesRaw(restored.settlementNames);
      setCampaignDetails(restored.campaignDetails);
      setEditedSettlements(restored.editedSettlements); setDirtyLayers(restored.dirtyLayers); setOverlayDirty(restored.overlayDirty);
      if (restored.edbData !== edbData) setEdbData(restored.edbData);
      setSelectedItem(previous => restored.overlayItems.find(item => item.id === previous?.id) || null);
      setSelectedRegion(previous => restored.regionsData?.find(region => region.regionName === previous?.regionName) || null);
      setPendingPlace(null); setPendingRelocate(null); setPendingCoordPick(null); setRegionWizard(null);
      setStratPanelOpenItemId(null); clearOverlayMap(); movingUndoRef.current = false;
      setUndoRevision(revision => revision + 1);
    },
    saving || undoing || campaignSelection.loading
  );
  undoHistoryRef.current = undoHistory;
  const recovery = useCampaignRecovery(campaignSnapshot, campaignSelection.active,
    !saving && !undoing && !campaignSelection.loading && !campaignSelection.error,
    saving || undoing || overlayDirty || dirtyLayers.size > 0 || undoHistory.entries.length > 0 || Boolean(regionWizard || pendingPlace));

  // ── Political map view — faction colours on the regions layer ──────────────
  const politicalTransform = useMemo(() => {
    if (!showPolitical || !factionColors) return null;
    const styles = buildPoliticalStyles(regionsData, overlayItems, factionColors);
    if (!styles.size) return null;
    return (data, width, height) => politicalMapPixels(data, width, height, styles);
  }, [showPolitical, regionsData, overlayItems, factionColors]);

  // Hairline province borders, drawn on the pixel edges of the regions layer.
  const regionsLayer = layers.regions;
  const politicalBorders = useMemo(() => {
    if (!showPolitical || !factionColors || !regionsLayer?.data) return null;
    const styles = buildPoliticalStyles(regionsData, overlayItems, factionColors);
    if (!styles.size) return null;
    return politicalBorderRuns(regionsLayer.data, regionsLayer.width, regionsLayer.height, styles);
  }, [showPolitical, factionColors, regionsData, overlayItems, regionsLayer]);

  // ── Painting ───────────────────────────────────────────────────────────────
  const paintBitmaps = useCampaignPaintBitmaps(layers, layersRef, setLayers);

  // ── Vector coastline smoother ──────────────────────────────────────────────
  const coastActive = activeTab === 'coast';
  const coast = useCoastlineSmoothing({ active: coastActive, layer: layers.heights, campaignId: campaignSelection.active, layersRef, setLayers, setDirtyLayers, undoHistory, paintBitmaps, regionsData, overlayItems });
  useEffect(() => {
    if (coast.drawing && paintState.active) setPaintState(previous => ({ ...previous, active: false }));
  }, [coast.drawing, paintState.active]);

  const handlePaint = useCallback((type, layerId, color, patches, bucketCoord) => {
    if (type === 'pipette') {
      setPaintState(ps => ({ ...ps, paintColor: color }));
      return;
    }
    const layer = layersRef.current[layerId];
    if (!layer?.data) return;
    // Mutate the pixel buffer in place — avoids copying the entire array
    // (several MB for large TGA maps) on every mouse-move stroke. The bitmap
    // is rebuilt on a debounced timer in flushBitmaps.
    const data = layer.data;
    if (type === 'pencil') {
      for (const { x, y } of patches) {
        const i = (y * layer.width + x) * 4;
        data[i] = color.r; data[i+1] = color.g; data[i+2] = color.b;
      }
    } else if (type === 'bucket') {
      floodFillRGB(data, layer.width, layer.height, bucketCoord.x, bucketCoord.y, color.r, color.g, color.b);
    }
    // Debounce bitmap rebuild — coalesces rapid strokes into one GPU upload
    paintBitmaps.schedule(layerId, data);
    setDirtyLayers(prev => new Set([...prev, layerId]));
  }, [paintBitmaps.schedule]);

  // Derive map dimensions from loaded layers
  const mapH = (() => {
    const reg = layers['regions'];
    if (reg?.height) return reg.height;
    for (const def of LAYER_DEFS) { const s = layers[def.id]; if (s?.height) return s.height; }
    return 0;
  })();
  const mapW2 = (() => {
    const reg = layers['regions'];
    if (reg?.width) return reg.width;
    for (const def of LAYER_DEFS) { const s = layers[def.id]; if (s?.width) return s.width; }
    return 0;
  })();

  // ── Campaign wonders: drag on the map, or drag from the side panel ───────
  const clampToMap = useCallback((x, y) => ({
    x: Math.max(0, Math.min(Math.max(0, mapW2 - 1), Math.round(Number(x) || 0))),
    y: Math.max(0, Math.min(Math.max(0, mapH - 1), Math.round(Number(y) || 0))),
  }), [mapW2, mapH]);

  const handleMoveWonder = useCallback((id, x, y) => {
    setWonders(prev => prev.map(w => (w.id === id ? { ...w, ...clampToMap(x, y) } : w)));
  }, [clampToMap]);

  const handleAddWonder = useCallback(() => {
    const wonder = newWonder(mapW2 ? Math.round(mapW2 / 2) : 0, mapH ? Math.round(mapH / 2) : 0);
    setWonders(prev => [...prev, wonder]);
    setSelectedWonderId(wonder.id);
    setActiveTab('wonders');
  }, [mapW2, mapH]);

  const handleUpdateWonder = useCallback((id, patch) => {
    setWonders(prev => prev.map(w => (w.id === id ? { ...w, ...patch } : w)));
  }, []);

  const handleDeleteWonder = useCallback(id => {
    setWonders(prev => prev.filter(w => w.id !== id));
    setSelectedWonderId(current => (current === id ? null : current));
  }, []);

  const handleWonderDrop = useCallback(event => {
    const id = event.dataTransfer?.getData('text/plain') || draggingWonderId;
    if (!id) return;
    event.preventDefault();
    const coords = wonderCoordPicker.current?.(event.clientX, event.clientY);
    if (coords) handleMoveWonder(id, coords.mx, coords.my);
    setDraggingWonderId(null);
  }, [draggingWonderId, handleMoveWonder]);

  // ── Helper: place a single pixel on the regions layer ────────────────────
  const placePixelOnRegions = useCallback((rx, ry, r, g, b) => {
    setLayers(prev => {
      const regLayer = prev['regions'];
      if (!regLayer?.data) return prev;
      const newData = new Uint8ClampedArray(regLayer.data);
      const idx = (ry * regLayer.width + rx) * 4;
      newData[idx] = r; newData[idx + 1] = g; newData[idx + 2] = b;
      createImageBitmap(new ImageData(newData, regLayer.width, regLayer.height)).then(bitmap => {
        setLayers(p => {
          if (p.regions?.data !== newData) return p;
          return { ...p, regions: { ...p.regions, bitmap } };
        });
      });
      return { ...prev, regions: { ...regLayer, data: newData } };
    });
    setDirtyLayers(prev => new Set([...prev, 'regions']));
  }, []);

  // ── Finalize new region (must be defined before handlers that reference it) ─
  const finalizeNewRegion = useCallback((draft, cityX, cityY, portX, portY) => {
    // Detect natural resources on the map for this region's color
    // overlayItems is captured in the closure at call time
    const regLayer = layers['regions'];
    const mapResources = [];
    if (regLayer?.data) {
      const { data, width, height } = regLayer;
      const { r: dr, g: dg, b: db } = draft;
      for (const oi of overlayItems) {
        if (oi.category !== 'resource' || oi.x == null || oi.y == null) continue;
        const px = Math.round(oi.x);
        const py = height - 1 - Math.round(oi.y);
        if (px < 0 || px >= width || py < 0 || py >= height) continue;
        const idx = (py * width + px) * 4;
        if (data[idx] === dr && data[idx + 1] === dg && data[idx + 2] === db) {
          if (oi.type && !mapResources.includes(oi.type)) mapResources.push(oi.type);
        }
      }
    }

    // 1. Add to regionsData — merge manual resources + hidden resources + map-detected resources
    const allResources = [...new Set([
      ...(draft.resources || []),
      ...(draft.hiddenResources || []),
      ...mapResources,
    ])];
    const newRegion = {
      regionName: draft.regionName,
      settlementName: draft.settlementName,
      factionCreator: draft.factionCreator || draft.faction || '',
      rebelFaction: draft.rebelFaction || 'slave',
      r: draft.r, g: draft.g, b: draft.b,
      resources: allResources,
      val1: draft.val1 || 0,
      val2: draft.val2 || 0,
      religions: draft.religions || {},
      musicType: draft.musicType || '',
      mercenaryPool: draft.mercenaryPool || '',
    };
    setRegionsDataRaw(prev => {
      const updated = [...(prev || []), newRegion];
      return updated;
    });

    // 2. Add settlement overlay item with the placed city position
    const stratY = mapH > 0 ? mapH - 1 - cityY : cityY;
    const newItemId = -(Date.now());
    const newItem = {
      id: newItemId,
      category: 'settlement',
      region: draft.regionName,
      faction: draft.faction || 'slave',
      factionCreator: draft.factionCreator || draft.faction || 'slave',
      castle: draft.castle || false,
      level: draft.level || 'village',
      population: draft.population || 400,
      yearFounded: draft.yearFounded || 0,
      planSet: 'default_set',
      buildings: draft.buildings || [],
      x: cityX, y: stratY,
    };

    // Add the new settlement both to overlayItems AND into stratData so the serializer
    // can find it even if stratData was already enriched. Items with negative IDs are
    // treated as NEW by the serializer (not present in origIds from the original file).
    setOverlayItems(prev => [...prev, newItem]);
    setStratDataRaw(prev => {
      if (!prev) return prev;
      const updated = { ...prev, items: [...(prev.items || []), newItem] };
      return updated;
    });
    setOverlayDirty(true);

    // 3. Update settlement names
    if (draft.regionDisplayName || draft.settlementDisplayName) {
      const nameUpdates = {};
      if (draft.regionDisplayName) nameUpdates[draft.regionName] = draft.regionDisplayName;
      if (draft.settlementDisplayName) nameUpdates[draft.settlementName] = draft.settlementDisplayName;
      setSettlementNamesRaw(prev => ({ ...(prev || {}), ...nameUpdates }));
    }

    // 4. Store port coordinates in regionsData if placed
    if (portX != null && portY != null) {
      setRegionsDataRaw(prev => (prev || []).map(r =>
        r.regionName === draft.regionName ? { ...r, portX, portY: mapH > 0 ? mapH - 1 - portY : portY } : r
      ));
    }
  }, [mapH, layers, overlayItems]);

  // ── Region paint wizard step handlers ─────────────────────────────────────
  const handleWizardFinishPaint = useCallback(() => {
    if (!regionWizard) return;
    setPaintState(prev => ({ ...prev, active: false }));
    setRegionWizard(prev => ({ ...prev, step: 'city' }));
  }, [regionWizard]);

  const handleWizardSkipPort = useCallback(() => {
    if (!regionWizard) return;
    finalizeNewRegion(regionWizard.draft, regionWizard.cityX, regionWizard.cityY, null, null);
    setRegionWizard(null);
  }, [regionWizard, finalizeNewRegion]);

  // ── Canvas click — place strat item OR select region ──────────────────────
  const handleCanvasClick = useCallback((rx, ry) => {
    // Wonder placement mode — a new wonder, or moving the selected one
    if (pendingWonder) {
      const wonderY = mapH > 0 ? mapH - 1 - ry : ry;
      if (pendingWonder === 'new') {
        const wonder = newWonder(rx, wonderY);
        setWonders(prev => [...prev, wonder]);
        setSelectedWonderId(wonder.id);
      } else {
        handleMoveWonder(pendingWonder, rx, wonderY);
        setSelectedWonderId(pendingWonder);
      }
      setPendingWonder(null);
      setActiveTab('wonders');
      return;
    }

    // Coordinate pick mode (from disasters/events position picker)
    if (pendingCoordPick) {
      const stratY = mapH > 0 ? mapH - 1 - ry : ry;
      pendingCoordPick(rx, stratY);
      setPendingCoordPick(null);
      return;
    }

    // Region wizard: place city or port pixel
    if (regionWizard) {
      if (regionWizard.step === 'city') {
        // Place black pixel (0,0,0) for settlement location
        placePixelOnRegions(rx, ry, 0, 0, 0);
        setRegionWizard(prev => ({ ...prev, step: 'port', cityX: rx, cityY: ry }));
        return;
      }
      if (regionWizard.step === 'port') {
        // Place white pixel (255,255,255) for port location
        placePixelOnRegions(rx, ry, 255, 255, 255);
        finalizeNewRegion(regionWizard.draft, regionWizard.cityX, regionWizard.cityY, rx, ry);
        setRegionWizard(null);
        return;
      }
      return; // During 'paint' step, clicks go to the paint handler in MapCanvas
    }

    // Handle pending relocate (city or port pixel)
    if (pendingRelocate) {
      const { type, regionInfo, settlement } = pendingRelocate;
      const regLayer = layers['regions'];
      if (regLayer?.data && regionInfo) {
        // Find and replace old pixel: scan for old city/port adjacent to this region
        const { r: rr, g: rg, b: rb } = regionInfo;
        const { data, width, height } = regLayer;
        const oldColor = type === 'city' ? 0 : 255; // black for city, white for port
        const threshold = type === 'city' ? 5 : 250;
        for (let py = 0; py < height; py++) {
          for (let px = 0; px < width; px++) {
            const idx = (py * width + px) * 4;
            const isTarget = type === 'city'
              ? (data[idx] < threshold && data[idx + 1] < threshold && data[idx + 2] < threshold)
              : (data[idx] > threshold && data[idx + 1] > threshold && data[idx + 2] > threshold);
            if (!isTarget) continue;
            // Check adjacency to region
            for (const [dx, dy] of [[-1,0],[1,0],[0,-1],[0,1]]) {
              const nx = px + dx, ny = py + dy;
              if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
              const ni = (ny * width + nx) * 4;
              if (data[ni] === rr && data[ni + 1] === rg && data[ni + 2] === rb) {
                // Replace old pixel with region color
                placePixelOnRegions(px, py, rr, rg, rb);
                break;
              }
            }
          }
        }
      }
      // Place new pixel
      const newR = type === 'city' ? 0 : 255;
      const newG = type === 'city' ? 0 : 255;
      const newB = type === 'city' ? 0 : 255;
      placePixelOnRegions(rx, ry, newR, newG, newB);
      // Update settlement overlay position if it's a city relocation
      if (type === 'city' && settlement) {
        const stratY = mapH > 0 ? mapH - 1 - ry : ry;
        setOverlayItems(prev => prev.map(i => i.id === settlement.id ? { ...i, x: rx, y: stratY } : i));
        setStratDataRaw(prev => prev ? { ...prev, items: (prev.items || []).map(i => i.id === settlement.id ? { ...i, x: rx, y: stratY } : i) } : prev);
        setOverlayDirty(true);
      }
      setPendingRelocate(null);
      return;
    }

    if (pendingPlace) {
      const stratY = mapH > 0 ? mapH - 1 - ry : ry;
      // If the pending item already exists in stratData (has a real id), just update its position
      const existingItem = stratData?.items?.find(i => i.id === pendingPlace.id);
      if (existingItem) {
        const updated = { ...existingItem, x: rx, y: stratY };
        setOverlayItems(prev => prev.map(i => i.id === pendingPlace.id ? updated : i));
        setStratDataRaw(prev => prev ? { ...prev, items: (prev.items || []).map(i => i.id === pendingPlace.id ? updated : i) } : prev);
        setPendingPlace(null);
        setSelectedItem(updated);
      } else {
        const newItem = { ...pendingPlace, id: pendingPlace.id || -Date.now(), x: rx, y: stratY };
        setOverlayItems(prev => [...prev, newItem]);
        setStratDataRaw(prev => prev ? { ...prev, items: [...(prev.items || []), newItem] } : prev);
        // For resources, keep placement mode armed with the same type so the
        // user can place multiple of the same type in succession without
        // having to re-open the Add panel and re-select the type each time.
        if (pendingPlace.category !== 'resource') setPendingPlace(null);
        setSelectedItem(newItem);
      }
      setOverlayDirty(true);
      return;
    }
    // Region click: find which region the clicked pixel belongs to
    if (layers['regions']?.data) {
      const layer = layers['regions'];
      const idx = (ry * layer.width + rx) * 4;
      const r = layer.data[idx], g = layer.data[idx + 1], b = layer.data[idx + 2];
      // The selected campaign's in-memory regions take priority over the shared DB.
      const currentRegion = regionsData?.find(reg => reg.r === r && reg.g === g && reg.b === b);
      if (currentRegion) {
        setSelectedRegion(currentRegion); setActiveTab('strat');
        const settlement = overlayItems.find(i => i.category === 'settlement' && i.region === currentRegion.regionName);
        setSelectedItem(settlement || null);
        return;
      }
      if (regionsData) return; // Never select another campaign's DB region by a reused colour.
      base44.entities.Region.filter({ color_r: r, color_g: g, color_b: b }).then(results => {
        if (results?.length) {
          // Normalize to same shape as regionsData for RegionEditorPanel
          const dbReg = results[0];
          const region = {
            regionName: dbReg.province_in,
            settlementName: dbReg.city_in,
            factionCreator: dbReg.original_faction,
            rebelFaction: dbReg.rebels,
            r: dbReg.color_r, g: dbReg.color_g, b: dbReg.color_b,
            resources: dbReg.resources || [],
            val1: dbReg.victory_points, val2: dbReg.agriculture,
            religions: {},
            _dbRecord: dbReg,
          };
          setSelectedRegion(region);
          setActiveTab('strat');
          // Auto-select matching settlement overlay item
          const matchSettlement = overlayItems.find(oi => oi.category === 'settlement' && oi.region === region.regionName);
          if (matchSettlement) setSelectedItem(matchSettlement);
        } else if (regionsData) {
          // Fallback to in-memory
          const region = regionsData.find(reg => reg.r === r && reg.g === g && reg.b === b);
          if (region) {
            setSelectedRegion(region); setActiveTab('strat');
            const matchSettlement = overlayItems.find(oi => oi.category === 'settlement' && oi.region === region.regionName);
            if (matchSettlement) setSelectedItem(matchSettlement);
          }
        }
      }).catch(() => {
        // Fallback to in-memory if DB unavailable
        if (regionsData) {
          const region = regionsData.find(reg => reg.r === r && reg.g === g && reg.b === b);
          if (region) { setSelectedRegion(region); setActiveTab('region'); }
        }
      });
    }
  }, [pendingWonder, handleMoveWonder, pendingCoordPick, pendingPlace, pendingRelocate, mapH, regionsData, layers, regionWizard, placePixelOnRegions, finalizeNewRegion, overlayItems]);

  // Handle relocate pixel request from SettlementRow
  const handleRelocatePixel = useCallback((settlement, type, regionInfo) => {
    setPendingRelocate({ type, regionInfo, settlement });
  }, []);

  const handleAddItem = (itemTemplate) => {
    setPendingPlace(itemTemplate);
    setSelectedItem(null);
  };

  // Reorder settlements within a faction — updates overlayItems order which drives serializer
  const handleReorderSettlements = useCallback((factionName, orderedIds) => {
    setOverlayItems(prev => {
      const nonFactionItems = prev.filter(i => !(i.category === 'settlement' && i.faction === factionName));
      // Find insertion index: position of first settlement of this faction in current list
      const firstIdx = prev.findIndex(i => i.category === 'settlement' && i.faction === factionName);
      const reordered = orderedIds.map(id => prev.find(i => i.id === id)).filter(Boolean);
      const result = [...nonFactionItems];
      result.splice(firstIdx < 0 ? result.length : Math.min(firstIdx, result.length), 0, ...reordered);
      return result;
    });
    setOverlayDirty(true);
  }, []);

  const handlePinCharacter = (char) => {
    // Set the character as pending place so the user can click the map to place it
    setPendingPlace({ ...char });
    setSelectedItem(null);
  };

  // Deleting asks for confirmation first; the item only goes once confirmed.
  const handleDeleteItem = (id) => {
    setPendingDelete(overlayItems.find(i => i.id === id) || { id });
  };

  const confirmDeleteItem = () => {
    const item = pendingDelete;
    setPendingDelete(null);
    if (!item) return;
    setOverlayItems(prev => prev.filter(i => i.id !== item.id));
    setStratData(prev => {
      if (!prev) return prev;
      const orig = (prev.items || []).find(i => i.id === item.id);
      // Remember the original file line of a deleted resource / fort so the
      // writer drops it — otherwise it survived the rewrite and came back.
      const removedItems = orig && orig.id >= 0 && (orig.category === 'resource' || orig.category === 'fortification')
        ? [...(prev.removedItems || []), orig]
        : prev.removedItems;
      return { ...prev, removedItems, items: (prev.items || []).filter(i => i.id !== item.id) };
    });
    setSelectedItem(null);
    setOverlayDirty(true);
  };

  // ── Move item (drag or click-to-reposition) ────────────────────────────────
  const handleMoveItem = useCallback((id, mx, my, commit = false) => {
    if (!movingUndoRef.current) { undoHistoryRef.current?.begin(); movingUndoRef.current = true; }
    const clampedX = Math.max(0, mx);
    const clampedY = Math.max(0, my);
    setOverlayItems(prev => prev.map(i => i.id === id ? { ...i, x: clampedX, y: clampedY } : i));
    setSelectedItem(prev => prev?.id === id ? { ...prev, x: clampedX, y: clampedY } : prev);
    if (commit) {
      setStratDataRaw(prev => prev ? { ...prev, items: (prev.items || []).map(i => i.id === id ? { ...i, x: clampedX, y: clampedY } : i) } : prev);
      setOverlayDirty(true);
      movingUndoRef.current = false; undoHistoryRef.current?.end();
    }
  }, []);

  // ── Recolor region TGA pixels (old color → new color) ──────────────────────
  const handleRecolorRegion = useCallback((oldColor, newColor) => {
    setLayers(prev => {
      const regLayer = prev['regions'];
      if (!regLayer?.data) return prev;
      const newData = new Uint8ClampedArray(regLayer.data);
      const { oldR, oldG, oldB } = oldColor;
      const { newR, newG, newB } = newColor;
      let count = 0;
      for (let i = 0; i < newData.length; i += 4) {
        if (newData[i] === oldR && newData[i + 1] === oldG && newData[i + 2] === oldB) {
          newData[i] = newR;
          newData[i + 1] = newG;
          newData[i + 2] = newB;
          count++;
        }
      }
      if (count === 0) return prev;
      // Rebuild bitmap
      createImageBitmap(new ImageData(newData, regLayer.width, regLayer.height)).then(bitmap => {
        setLayers(p => {
          if (p.regions?.data !== newData) return p;
          return { ...p, regions: { ...p.regions, bitmap } };
        });
      });
      return { ...prev, regions: { ...regLayer, data: newData } };
    });
    setDirtyLayers(prev => new Set([...prev, 'regions']));
  }, []);

  // Generate a random region colour that doesn't collide with the(sea-blue,
  // pure-white port, pure-black city) reserved pixels or any colour already
  // used by an existing region.
  const randomRegionColor = useCallback((used) => {
    for (let i = 0; i < 200; i++) {
      const r = 10 + Math.floor(Math.random() * 240);
      const g = 10 + Math.floor(Math.random() * 240);
      const b = 10 + Math.floor(Math.random() * 240);
      if (r < 5 && g < 5 && b > 200) continue;           // sea blue
      if (r > 250 && g > 250 && b > 250) continue;        // white port
      if (r < 5 && g < 5 && b < 5) continue;              // black city
      const key = `${r},${g},${b}`;
      if (!used.has(key)) { used.add(key); return [r, g, b]; }
    }
    return [Math.floor(Math.random() * 255), Math.floor(Math.random() * 255), Math.floor(Math.random() * 255)];
  }, []);

  // ── Paint the settlement dot (black center + 8 surrounding RGB pixels)
  // onto the regions TGA, then create the matching region + strat settlement
  // with the auto-naming convention: <Name>_Province / <Name> / <Name>_City / <Name>.
  // Copy the non-identity fields (faction, faction creator, religions,
  // buildings, hidden resources, music, mercenaries, level, population, …)
  // from the most recently created region + its matching settlement, so that
  // newly OSM-created regions inherit their predecessor's setup instead of
  // being created under "slave" with empty data.
  const cloneFromLastRegion = useCallback(() => {
    if (!regionsData?.length) return null;
    const last = regionsData[regionsData.length - 1];
    const settlement = (overlayItems || []).find(
      (oi) => oi.category === 'settlement' && oi.region === last.regionName
    );
    const srcResources = last.resources || [];
    const edbHidden = hiddenResourceList?.length ? hiddenResourceList : [];
    const hiddenRes = srcResources.filter(
      (res) => !(naturalResList || []).includes(res) && (edbHidden.length ? edbHidden.includes(res) : true)
    );
    const cleanReligions = {};
    if (religionList?.length) {
      for (const k of religionList) if ((last.religions || {})[k] != null) cleanReligions[k] = parseInt(last.religions[k]) || 0;
    } else {
      Object.assign(cleanReligions, last.religions || {});
    }
    return {
      faction: settlement?.faction || '',
      factionCreator: last.factionCreator || settlement?.factionCreator || '',
      rebelFaction: last.rebelFaction || '',
      level: settlement?.level || 'village',
      population: settlement?.population ?? 400,
      buildings: [...(settlement?.buildings || [])],
      hiddenResources: hiddenRes,
      val1: last.val1 ?? 0,
      val2: last.val2 ?? 0,
      musicType: last.musicType || '',
      mercenaryPool: last.mercenaryPool || '',
      religions: cleanReligions,
    };
  }, [regionsData, overlayItems, hiddenResourceList, naturalResList, religionList]);

  const handleOsmAddRegion = useCallback(async (result) => {
    const regLayer = layers['regions'];
    if (!regLayer?.data || !osmBbox) return;
    const lat = parseFloat(result.lat);
    const lng = parseFloat(result.lon);
    const { px, py } = latLngToPixel(lat, lng, osmBbox, regLayer.width, regLayer.height);
    if (px < 0 || py < 0 || px >= regLayer.width || py >= regLayer.height) return;
    const usedKeys = new Set();
    for (const r of (regionsData || [])) usedKeys.add(`${r.r},${r.g},${r.b}`);
    const [r, g, b] = randomRegionColor(usedKeys);
    const topName = (result.display_name || result.name || '').split(',')[0].trim() || 'Settlement';
    // Preserve the source capitalisation (e.g. "Camerino" → "Camerino_Province"),
    // collapse spaces to underscores and strip non-ASCII for engine-safe internals.
    const internalName = topName.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_]/g, '') || 'Settlement';

    // Inherit the last region's non-identity fields (faction, religions,
    // buildings, etc.) so the new region carries on its predecessor's setup
    // instead of falling back to "slave" with empty data.
    const clone = cloneFromLastRegion();

    // Paint 3×3 dot: black city center + 8 surrounding region-RGB pixels
    setLayers(prev => {
      const layer = prev['regions'];
      if (!layer?.data) return prev;
      const newData = new Uint8ClampedArray(layer.data);
      const w = layer.width, h = layer.height;
      const set = (x, y, rr, gg, bb) => {
        if (x < 0 || y < 0 || x >= w || y >= h) return;
        const i = (y * w + x) * 4;
        newData[i] = rr; newData[i + 1] = gg; newData[i + 2] = bb;
      };
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) set(px + dx, py + dy, 0, 0, 0);
          else set(px + dx, py + dy, r, g, b);
        }
      }
      createImageBitmap(new ImageData(newData, w, h)).then(bitmap => {
        setLayers(p => {
          if (p.regions?.data !== newData) return p;
          return { ...p, regions: { ...p.regions, bitmap } };
        });
      });
      return { ...prev, regions: { ...layer, data: newData } };
    });
    setDirtyLayers(prev => new Set([...prev, 'regions']));

    const draft = {
      regionName: internalName + '_Province',
      settlementName: internalName + '_City',
      regionDisplayName: topName,
      settlementDisplayName: topName,
      r, g, b,
      faction: clone?.faction ?? '',
      factionCreator: clone?.factionCreator ?? '',
      rebelFaction: clone?.rebelFaction || 'slave',
      castle: false,
      level: clone?.level ?? 'village',
      population: clone?.population ?? 400,
      yearFounded: 0,
      resources: [], hiddenResources: clone?.hiddenResources ?? [], buildings: clone?.buildings ?? [],
      val1: clone?.val1 ?? 0, val2: clone?.val2 ?? 0,
      musicType: clone?.musicType ?? '', mercenaryPool: clone?.mercenaryPool ?? '',
      religions: clone?.religions ?? {},
      _osm: { lat, lng, osmId: result.osm_id, osmType: result.osm_type },
    };
    finalizeNewRegion(draft, px, py, null, null);
  }, [layers, regionsData, osmBbox, randomRegionColor, finalizeNewRegion, cloneFromLastRegion]);

  // ── Paint a Nominatim-resolved municipality polygon onto the regions TGA
  // using the last-added region's colour (merges territory — preserves sea,
  // black cities and white ports). Mirrors the New Map Editor "Merge to last".
  const handleOsmPaintBoundary = useCallback(async (result, colorOverride) => {
    const regLayer = layers['regions'];
    if (!regLayer?.data || !osmBbox) return;
    // When a colour override is supplied (e.g. painting the boundary onto an
    // existing region picked from the settlements list) use it; otherwise fall
    // back to the most recently added region's colour.
    const last = colorOverride
      ? { r: colorOverride.r, g: colorOverride.g, b: colorOverride.b }
      : (regionsData || [])[regionsData?.length ? regionsData.length - 1 : 0];
    if (!last) return;
    const rgb = [last.r, last.g, last.b];
    const targetKey = `${last.r},${last.g},${last.b}`;
    // Every other non-wasteland province keeps its territory: the automatic
    // boundary only fills empty space and wasteland pixels.
    const protectColors = (regionsData || [])
      .filter(reg => !reg.wasteland && !/^wasteland$/i.test(reg.settlementName || ''))
      .map(reg => `${reg.r},${reg.g},${reg.b}`)
      .filter(key => key !== targetKey);
    const imageData = new ImageData(new Uint8ClampedArray(regLayer.data), regLayer.width, regLayer.height);
    const fakeLayers = { regions: { imageData, opacity: regLayer.opacity ?? 1 } };
    try {
      await paintBoundary({
        lat: parseFloat(result.lat),
        lng: parseFloat(result.lon),
        osmId: result.osm_id,
        osmType: result.osm_type,
        rgb,
        drawDot: false,
        protectColors,
        bbox: osmBbox,
        layers: fakeLayers,
        mapWidth: regLayer.width,
        mapHeight: regLayer.height,
        onLayerUpdate: (_id, update) => {
          const newData = new Uint8ClampedArray(update.imageData.data);
          setLayers(previous => ({ ...previous, regions: { ...previous.regions, data: newData } }));
          createImageBitmap(new ImageData(newData, regLayer.width, regLayer.height)).then(bitmap => {
            setLayers(previous => {
              if (previous.regions?.data !== newData) return previous;
              return { ...previous, regions: { ...previous.regions, bitmap } };
            });
          });
        },
      });
      setDirtyLayers(prev => new Set([...prev, 'regions']));
    } catch (e) {
      console.error('OSM boundary paint failed:', e);
      throw e;
    }
  }, [layers, regionsData, osmBbox]);

  // ── Add brand-new region — start paint wizard ───────────────────────────
  const handleAddNewRegion = useCallback((draft) => {
    // Start the region paint wizard
    setRegionWizard({ draft, step: 'paint' });
    // Auto-activate paint mode on regions layer with the new color
    setPaintState({
      active: true,
      layerId: 'regions',
      paintColor: { r: draft.r, g: draft.g, b: draft.b },
      tool: 'pencil',
      brushSize: 3,
    });
    // Ensure regions layer is visible
    setLayers(prev => ({ ...prev, regions: { ...prev.regions, visible: true } }));
  }, []);

  // ── Apply coastline ImageData onto heights layer ───────────────────────────
  const handleApplyCoastlineToLayer = useCallback((layerId, coastlineImageData) => {
    setLayers(prev => {
      const layer = prev[layerId];
      if (!layer?.data) {
        // No heights layer loaded — create one from the coastline data
        const newData = new Uint8ClampedArray(coastlineImageData.data);
        createImageBitmap(new ImageData(newData, coastlineImageData.width, coastlineImageData.height)).then(bitmap => {
          setLayers(p => {
            if (p[layerId]?.data !== newData) return p;
            return { ...p, [layerId]: { ...p[layerId], bitmap } };
          });
        });
        return { ...prev, [layerId]: { ...prev[layerId], data: newData, width: coastlineImageData.width, height: coastlineImageData.height } };
      }
      // Merge: paint only non-transparent coastline pixels on top of existing data
      const newData = new Uint8ClampedArray(layer.data);
      const cd = coastlineImageData.data;
      for (let i = 0; i < cd.length; i += 4) {
        if (cd[i + 3] > 0) {
          newData[i] = cd[i]; newData[i + 1] = cd[i + 1]; newData[i + 2] = cd[i + 2]; newData[i + 3] = 255;
        }
      }
      createImageBitmap(new ImageData(newData, layer.width, layer.height)).then(bitmap => {
        setLayers(p => {
          if (p[layerId]?.data !== newData) return p;
          return { ...p, [layerId]: { ...p[layerId], bitmap } };
        });
      });
      return { ...prev, [layerId]: { ...layer, data: newData } };
    });
    setDirtyLayers(prev => new Set([...prev, layerId]));
  }, []);

  const handleToggleCategory = (catId) => {
    setVisibleCategories(prev => {
      const next = new Set(prev);
      if (next.has(catId)) next.delete(catId); else next.add(catId);
      return next;
    });
  };

  const showOverlayMap = useCallback((o) => {
    setOverlayMap(prev => { if (prev?.url && prev.url !== o.url) URL.revokeObjectURL(prev.url); return o; });
  }, []);
  const clearOverlayMap = useCallback(() => {
    setOverlayMap(prev => { if (prev?.url) URL.revokeObjectURL(prev.url); return null; });
  }, []);

  // ── Save / Undo / Export TGA ─────────────────────────────────────────────
  const handleSave = async () => {
    if (saving || undoing || campaignSelection.loading) return;
    setSaveError(''); setSaveMessage('');
    if (!stratData && !regionsData && !Object.values(layers).some(layer => layer.data)) {
      setSaveError('Load a campaign or map layer before saving.');
      return;
    }
    setSaving(true);
    try {
      await paintBitmaps.flush();
      await recovery.flush();
      const saved = campaignCheckpoint({ layers, stratData, regionsData, settlementNames, overlayItems, editedSettlements, religionList });
      // Keep the draft and dirty flags untouched until persistent storage confirms the save.
      await campaignSelection.commit(saved);
      restoreCampaignStorage(saved.storage, false);
      undoHistory.reset();
      recovery.committed();
      setStratDataRaw(saved.stratData);
      setOverlayItems(saved.overlayItems);
      setSelectedItem(previous => previous?.category === 'settlement'
        ? saved.overlayItems.find(item => item.category === 'settlement' && item.region === previous.region) || null
        : previous);
      setEditedSettlements({});
      setDirtyLayers(new Set()); setOverlayDirty(false);
      setSaveMessage('Saved inside the editor on this browser.');
    } catch (error) {
      setSaveError(error.message || 'Could not save campaign changes. Your edits have been kept.');
    } finally { setSaving(false); }
  };

  const handleHistoryChange = async (index, redo = false) => {
    if (saving || undoing || campaignSelection.loading) return;
    setUndoing(true); setSaveError(''); setSaveMessage('');
    paintBitmaps.cancel();
    try {
      if (redo) await undoHistory.redo(); else await undoHistory.undo(index);
    } catch (error) {
      setSaveError(error.message || 'Could not restore this change. Your current edits have been kept.');
    } finally { setUndoing(false); }
  };
  const handleExportTGA = () => {
    dirtyLayers.forEach(layerId => {
      const layer = layers[layerId];
      if (!layer?.data) return;
      const def = LAYER_DEFS.find(d => d.id === layerId);
      const blob = exportTGA(layer.data, layer.width, layer.height);
      downloadBlob(blob, def?.filename || `${layerId}.tga`);
    });
    // Also export descr_strat.txt if it has changes
    if (stratData?.raw && overlayDirty) {
      const text = serializeDescrStrat(
        { ...stratData, _regionsLookup: regionsData, _regionsLayer: layers['regions'] },
        overlayItems, editedSettlements
      );
      downloadBlob(new Blob([text], { type: 'text/plain' }), 'descr_strat.txt');
    }
  };

  const tabs = [
    { id: 'strat',      label: 'Strat',    Icon: Globe },
    { id: 'coast',      label: 'Coast',    Icon: Waves },
    { id: 'wonders',    label: 'Wonders',   Icon: Landmark },
    { id: 'validation', label: 'Validate', Icon: CheckSquare },
  ];

  return (
    <>
    <div inert={saving || undoing ? '' : undefined} className="h-screen flex flex-col bg-slate-950 text-slate-200 relative">
      {campaignSelection.loading && <div className="absolute inset-0 top-9 z-50 bg-background/90 flex items-center justify-center text-foreground">Loading campaign files…</div>}
      {/* Toolbar */}
      <div className="h-9 border-b border-slate-800 flex items-center px-3 gap-2 shrink-0 bg-slate-900/80">
        <Map className="w-3.5 h-3.5 text-primary shrink-0" />
        <span className="text-xs font-semibold">Campaign Map Editor</span>
        <span className="text-[10px] text-slate-500 font-mono hidden lg:block">— M2TW map_*.tga + descr_strat.txt</span>

        <CampaignSelector value={campaignSelection.active} loading={campaignSelection.loading} error={campaignSelection.error} onChange={async id => {
          if (await recovery.flush() === false) return;
          paintBitmaps.cancel();
          campaignSelection.select(id);
        }} />

        {/* OSM / Topo layer controls */}
        <div className="flex items-center gap-1 border-l border-slate-700 pl-2 ml-1">
          <button
            onClick={() => setShowOsm(v => !v)}
            className={`px-1.5 py-0.5 rounded text-[9px] border transition-colors ${showOsm ? 'border-blue-500/50 text-blue-300 bg-blue-500/10' : 'border-slate-600/40 text-slate-500 hover:text-slate-200'}`}
            title="Toggle OSM layer"
          >OSM</button>
          <button
            onClick={() => setShowTopo(v => !v)}
            className={`px-1.5 py-0.5 rounded text-[9px] border transition-colors ${showTopo ? 'border-green-500/50 text-green-300 bg-green-500/10' : 'border-slate-600/40 text-slate-500 hover:text-slate-200'}`}
            title="Toggle OpenTopoMap layer"
          >Topo</button>
          <input type="range" min={0} max={1} step={0.05} value={osmOpacity}
            onChange={e => setOsmOpacity(parseFloat(e.target.value))}
            className="w-14 accent-blue-400 h-1" title={`Map opacity: ${Math.round(osmOpacity * 100)}%`} />
          {/* bbox import */}
          <label className="cursor-pointer flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] border border-slate-600/40 text-slate-400 hover:text-slate-200 hover:bg-slate-700 transition-colors" title="Import bbox_coords.txt">
            <Layers className="w-3 h-3" />
            {osmBbox ? 'bbox ✓' : 'bbox'}
            <input type="file" className="hidden" accept=".txt" onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const text = await file.text();
              const parsedBbox = {};
              for (const line of text.split('\n')) {
                const trimmed = line.trim();
                if (trimmed.startsWith('#') || !trimmed.includes('=')) continue;
                const [k, v] = trimmed.split('=');
                parsedBbox[k.trim()] = parseFloat(v.trim());
              }
              if (parsedBbox.north && parsedBbox.south && parsedBbox.east && parsedBbox.west) {
                setOsmBbox({ north: parsedBbox.north, south: parsedBbox.south, east: parsedBbox.east, west: parsedBbox.west });
              }
              e.target.value = '';
            }} />
          </label>
          {osmBbox && (
            <button onClick={() => setOsmBbox(null)} className="text-[10px] text-slate-600 hover:text-red-400" title="Remove bbox">✕</button>
          )}
          {/* Tooltip visibility toggle — keeps the pixel tooltip on top of all map layers */}
          <button
            onClick={() => setShowTooltip(v => !v)}
            className={`px-1.5 py-0.5 rounded text-[9px] border transition-colors ${showTooltip ? 'border-amber-500/40 text-amber-400 bg-amber-500/10' : 'border-slate-600/40 text-slate-500 hover:text-slate-200'}`}
            title="Show/hide pixel tooltip"
          >Tooltip</button>
        </div>

        {/* Pixel grid toggle */}
        <button
          onClick={() => setShowPixelGrid(v => !v)}
          className={`px-2 py-1 rounded text-[10px] border transition-colors ${showPixelGrid ? 'border-amber-500/40 text-amber-400 bg-amber-500/10' : 'border-slate-600/40 text-slate-500 hover:text-slate-200'}`}
        >Grid</button>

        {/* Vector coastline smoother */}
        <button
          onClick={() => setActiveTab(coastActive ? 'strat' : 'coast')}
          className={`px-2 py-1 rounded text-[10px] border transition-colors ${coastActive ? 'border-cyan-500/50 text-cyan-300 bg-cyan-500/10' : 'border-slate-600/40 text-slate-500 hover:text-slate-200'}`}
          title="Draw a vector coastline and smooth the heights layer along it (opens in the right panel)"
        >≈ Smooth</button>

        {/* Regions mode */}
        <CampaignDropdown
          value={regionsMode}
          onChange={e => setRegionsMode(e.target.value)}
          className="h-6 px-1.5 text-[10px] bg-slate-800 border border-slate-600/40 rounded text-slate-300"
        >
          <option value="fill">Regions: fill</option>
          <option value="citiesports">Regions: cities+ports</option>
        </CampaignDropdown>

        {/* Political map view — provinces in faction colours, borders in secondary */}
        <button
          onClick={() => setShowPolitical(v => !v)}
          className={`px-2 py-1 rounded text-[10px] border transition-colors ${showPolitical ? 'border-purple-500/50 text-purple-300 bg-purple-500/10' : 'border-slate-600/40 text-slate-500 hover:text-slate-200'}`}
          title="Political map: each province in its owner's main colour, province borders in the secondary colour"
        >Political</button>
        {showPolitical && !politicalTransform && (
          <span className="text-[9px] text-amber-400" title="Faction ownership comes from descr_strat.txt and the colours from descr_sm_factions.txt">
            needs regions + strat + factions
          </span>
        )}

        {/* DB import progress */}
        {importProgress && (
          <span className="flex items-center gap-1 px-2 py-1 rounded bg-blue-500/20 border border-blue-500/40 text-blue-400 text-[10px] font-semibold">
            Saving to DB… {importProgress.step}/{importProgress.total}
          </span>
        )}

        {/* Coordinate pick indicator */}
        {pendingCoordPick && (
          <span className="flex items-center gap-1 px-2 py-1 rounded bg-cyan-500/20 border border-cyan-500/40 text-cyan-400 text-[10px] font-semibold animate-pulse">
            📍 Click map to pick coordinate
            <button onClick={() => setPendingCoordPick(null)} className="ml-1 text-cyan-600 hover:text-cyan-400">✕</button>
          </span>
        )}

        {/* Pending place indicator */}
        {pendingPlace && pendingPlace.category !== 'resource' && (
          <span className="flex items-center gap-1 px-2 py-1 rounded bg-amber-500/20 border border-amber-500/40 text-amber-400 text-[10px] font-semibold animate-pulse">
            Click map to place {pendingPlace.type || pendingPlace.charType}
            <button onClick={() => setPendingPlace(null)} className="ml-1 text-amber-600 hover:text-amber-400">✕</button>
          </span>
        )}

        {/* Relocate pixel indicator */}
        {pendingRelocate && (
          <span className="flex items-center gap-1 px-2 py-1 rounded bg-cyan-500/20 border border-cyan-500/40 text-cyan-400 text-[10px] font-semibold animate-pulse">
            {pendingRelocate.type === 'city' ? '⬛' : '⬜'} Click map to place new <b>{pendingRelocate.type}</b> pixel
            <button onClick={() => setPendingRelocate(null)} className="ml-1 text-cyan-600 hover:text-cyan-400">✕</button>
          </span>
        )}

        {/* Region wizard step indicator in toolbar */}
        {regionWizard?.step === 'city' && (
          <span className="flex items-center gap-1 px-2 py-1 rounded bg-slate-900/80 border border-slate-500/40 text-slate-200 text-[10px] font-semibold animate-pulse">
            ⬛ Click map to place <b>settlement</b> (black pixel)
          </span>
        )}
        {regionWizard?.step === 'port' && (
          <span className="flex items-center gap-1 px-2 py-1 rounded bg-white/10 border border-white/30 text-white text-[10px] font-semibold animate-pulse">
            ⬜ Click map to place <b>port</b> (white pixel) or
            <button onClick={handleWizardSkipPort} className="ml-1 underline text-slate-400 hover:text-white">skip</button>
          </span>
        )}
      </div>

      {/* Region paint wizard panel */}
      {regionWizard && (
        <div className="px-3 py-1.5 bg-slate-900/90 border-b border-amber-500/30">
          <NewRegionPaintWizard
            regionDraft={regionWizard.draft}
            currentStep={regionWizard.step}
            onFinish={handleWizardFinishPaint}
            onSkipPort={handleWizardSkipPort}
          />
        </div>
      )}

      {/* Paint toolbar */}
      <MapPaintToolbar
        paintState={paintState}
        onPaintChange={setPaintState}
        onSave={handleSave}
        onUndo={index => handleHistoryChange(index)}
        onRedo={() => handleHistoryChange(null, true)}
        undoEntries={undoHistory.entries}
        redoEntries={undoHistory.redoEntries}
        historyDisabled={saving || undoing || campaignSelection.loading}
        onExport={handleExportTGA}
        hasUnsaved={dirtyLayers.size > 0 || overlayDirty || undoHistory.entries.length > 0}
        dirtyLayers={dirtyLayers}
        show3D={show3D}
        onToggle3D={() => setShow3D(v => !v)}
      />

      <CampaignRecoveryStatus status={recovery.status} recoveredAt={campaignSelection.recoveredAt} />
      {saveError && <p role="alert" className="border-b border-destructive bg-card px-3 py-2 text-xs text-destructive">{saveError}</p>}
      {saveMessage && !overlayDirty && dirtyLayers.size === 0 && undoHistory.entries.length === 0 && <p role="status" className="border-b border-border bg-card px-3 py-2 text-xs text-foreground">{saveMessage}</p>}

      {/* Body — 3D view replaces the map entirely so nothing renders underneath */}
      {show3D && (
        <div className="flex-1 min-h-0 relative">
          <Map3DPreview layers={layers} />
        </div>
      )}
      <div className={show3D ? 'hidden' : 'flex-1 flex min-h-0'}>
        {/* Canvas */}
        <div
          id="campaign-map-family-overlay"
          className="flex-1 relative min-w-0"
          onDragOver={event => {
            if (!draggingWonderId) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
          }}
          onDrop={handleWonderDrop}
        >
          <MapCanvas
            osmBbox={osmBbox}
            osmOpacity={osmOpacity}
            showOsm={showOsm}
            showTopo={showTopo}
            layers={layers}
            regionsMode={regionsMode}
            politicalTransform={politicalTransform}
            politicalBorders={politicalBorders}
            overlayUrl={overlayMap?.url}
            onRegionClick={handleCanvasClick}
            jumpRef={jumpRef}
            locateRef={locateRef}
            paintState={paintState}
            onPaint={handlePaint}
            onPaintStart={undoHistory.begin}
            onPaintEnd={undoHistory.end}
            showPixelGrid={showPixelGrid}
            coastDraw={coastActive ? coast : null}
            showTooltip={showTooltip && (!paintState.active || !!regionWizard)}
            onTransformChange={setTransform}
            regionsData={regionsData}
            settlementNames={settlementNames}
            highlightRegion={selectedRegion}
            overlayItems={overlayItems}
            visibleCategories={visibleCategories}
            selectedId={selectedItem?.id}
            onSelectItem={setSelectedItem}
            onMoveItem={handleMoveItem}
            onDoubleClickItem={(item) => {
              setSelectedItem(item);
              setActiveTab('strat');
              setStratPanelOpenItemId(item.category === 'character' ? item.id : null);
            }}
            wonders={wonders}
            selectedWonderId={selectedWonderId}
            onSelectWonder={wonder => setSelectedWonderId(wonder.id)}
            onMoveWonder={handleMoveWonder}
            coordPickerRef={wonderCoordPicker}
          />
        </div>

        {/* Right panel */}
        <div className="w-80 xl:w-[22rem] border-l border-slate-800 flex flex-col shrink-0">
          {/* Tab bar */}
          <div className="flex border-b border-slate-800 shrink-0">
            {tabs.map(({ id, label, Icon }) => (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`flex-1 flex items-center justify-center gap-1 py-2 text-[10px] font-semibold border-b-2 transition-colors ${
                  activeTab === id ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-300'
                }`}
              >
                <Icon className="w-3 h-3" />{label}
              </button>
            ))}
          </div>

          {/* Tab content */}
          <div className="flex-1 overflow-hidden">
            {activeTab === 'strat' && !campaignSelection.loading && (
              <div className="h-full overflow-hidden">
                <StratPanel key={campaignSelection.active} historyRevision={undoRevision}
                  campaignDetails={campaignDetails} onCampaignDetailsChange={setCampaignDetails}
                  stratData={stratData}
                  regionsData={regionsData}
                  settlementNames={settlementNames}
                  factionColors={factionColors}
                  cultureList={cultureList}
                 edbData={edbData}
                 onStratDataChange={(updatedStratData) => {
                   // Preserve raw so the CharactersTab guard (!stratData?.raw) keeps working
                   const withRaw = updatedStratData.raw ? updatedStratData : { ...updatedStratData, raw: stratData?.raw };
                   setStratDataRaw(withRaw);
                   setOverlayItems(withRaw.items || overlayItems);
                   setOverlayDirty(true);
                 }}
                 onStratLoad={(text) => {
                    try { sessionStorage.setItem('m2tw_strat_raw', text); } catch {}
                    const p = parseDescrStrat(text);
                    const enriched = applySettlementPositions(p, regionsData, layers['regions']);
                    setStratDataRaw(enriched);
                    setOverlayItems(enriched.items);
                  }}
                  onRegionsLoad={(text) => {
                    try { sessionStorage.setItem('m2tw_regions_raw', text); } catch {}
                    const regData = parseDescrRegions(text);
                    setRegionsDataRaw(regData);
                    if (stratData) {
                      const enriched = applySettlementPositions(stratData, regData, layers['regions']);
                      setStratDataRaw(enriched);
                      setOverlayItems(enriched.items);
                    }
                  }}
                  onNamesLoad={(text) => { try { sessionStorage.setItem('m2tw_names_raw', text); } catch {} setSettlementNamesRaw(parseSettlementNames(text)); }}
                  onFactionsLoad={text => setFile('m2tw_factions_file', text)}
                  onRegionsDataUpdate={updated => { setRegionsDataRaw(updated); setOverlayDirty(true); }}
                  onSettlementChange={(id, edits) => updateSettlements([{ id, edits }])}
                  onBulkSettlementChange={updateSettlements}
                  overlayItems={overlayItems}
                  selectedItem={selectedItem}
                  onSaveItem={(item) => {
                    setOverlayItems(prev => prev.map(i => i.id === item.id ? item : i));
                    setStratDataRaw(prev => prev ? { ...prev, items: (prev.items || []).map(i => i.id === item.id ? item : i) } : prev);
                    setSelectedItem(item);
                    setOverlayDirty(true);
                  }}
                  onSelectItem={(item) => {
                    setSelectedItem(item);
                    if (jumpRef.current && item.x != null) jumpRef.current(item.x, mapH > 0 ? mapH - 1 - item.y : item.y, mapW2, mapH);
                    // Highlight region on map when selecting a settlement
                    if (item.category === 'settlement' && item.region && regionsData) {
                      const reg = regionsData.find(r => r.regionName === item.region);
                      if (reg) {
                        setSelectedRegion(reg);
                        setActiveTab('strat');
                      }
                    }
                  }}
                  visibleCategories={visibleCategories}
                  onToggleCategory={handleToggleCategory}
                  onDeleteItem={handleDeleteItem}
                  onAddItem={handleAddItem}
                  regionsLayer={layers['regions']}
                  onSettlementNamesChange={(nameUpdates) => {
                    setSettlementNamesRaw(prev => ({ ...(prev || {}), ...nameUpdates }));
                    setOverlayDirty(true);
                  }}
                  onRecolorRegion={handleRecolorRegion}
                  onAddNewRegion={handleAddNewRegion}
                  layers={layers}
                  dirtyLayers={dirtyLayers}
                  editedSettlements={editedSettlements}
                  rebelFactionList={rebelFactionList}
                  hiddenResourceList={hiddenResourceList}
                  onAddHiddenResource={handleAddHiddenResource}
                  musicTypeList={musicTypeList}
                  mercenaryPoolList={mercenaryPoolList}
                  religionList={religionList}
                  naturalResList={naturalResList}
                  pendingPlace={pendingPlace}
                  onCancelPlacement={() => setPendingPlace(null)}
                  onRelocatePixel={handleRelocatePixel}
                    mapH={mapH}
                    onLoadTgaLayer={loadLayerFile}
                    descrNames={descrNames}
                    namesDisplayMap={namesDisplayMap}
                    traitsList={traitsList}
                    ancillariesList={ancillariesList}
                    eduUnits={eduUnits}
                    onPinCharacter={(char) => setPendingPlace({ ...char })}
                    onReorderSettlements={handleReorderSettlements}
                    openItemId={stratPanelOpenItemId}
                    onOpenItemHandled={() => setStratPanelOpenItemId(null)}
                    onPickFromMap={(cb) => setPendingCoordPick(() => cb)}
                    osmBbox={osmBbox}
                    onOsmAddRegion={handleOsmAddRegion}
                    onOsmLocate={(lat, lng) => locateRef.current?.(lat, lng)}
                    onOsmPaintBoundary={handleOsmPaintBoundary}
                    />
                    </div>
            )}

            {activeTab === 'wonders' && (
              <WondersPanel
                wonders={wonders}
                selectedId={selectedWonderId}
                mapW={mapW2}
                mapH={mapH}
                onSelect={wonder => setSelectedWonderId(wonder.id)}
                onAdd={handleAddWonder}
                onUpdate={handleUpdateWonder}
                onDelete={handleDeleteWonder}
                onDragStartWonder={setDraggingWonderId}
                onDragEndWonder={() => setDraggingWonderId(null)}
                onLocate={wonder => jumpRef.current?.(wonder.x, mapH > 0 ? mapH - 1 - wonder.y : wonder.y, mapW2, mapH)}
                onPlaceOnMap={() => setPendingWonder(selectedWonderId || 'new')}
                pendingPlace={Boolean(pendingWonder)}
                onCancelPlace={() => setPendingWonder(null)}
              />
            )}

            {activeTab === 'coast' && (
              <div className="h-full overflow-y-auto p-2 space-y-2">
                {osmBbox && mapW2 > 0 && mapH > 0 && (
                  <CoastlineTracer
                    bbox={osmBbox}
                    mapW={mapW2}
                    mapH={mapH}
                    onApplyToLayer={handleApplyCoastlineToLayer}
                  />
                )}
                <CoastlineSmoothPanel coast={coast} heightsReady={!!layers.heights?.data} />
              </div>
            )}

            {activeTab === 'validation' && <CampaignValidationTab
              layers={layers} regionsData={regionsData} settlementNames={settlementNames}
              settlements={overlayItems.filter(item => item.category === 'settlement')}
              edbData={edbData} onApply={updateSettlements}
              onJumpTo={(x, y) => jumpRef.current?.(x, y, mapW2, mapH)}
              overlayProps={{ regionsLayer: layers['regions'], regionsData, hiddenResourceList, religionList, factionList, stratData, factionColors, onShowOverlay: showOverlayMap, onClearOverlay: clearOverlayMap, active: !!overlayMap }}
            />}
          </div>
        </div>
      </div>

    </div>
    <ConfirmDeleteItemDialog item={pendingDelete} onCancel={() => setPendingDelete(null)} onConfirm={confirmDeleteItem} />
    {(saving || undoing) && <div role="status" className="fixed inset-0 z-[1200] flex items-center justify-center bg-background/80 text-sm text-foreground">{undoing ? 'Restoring changes…' : 'Saving campaign…'}</div>}
    </>
  );
}