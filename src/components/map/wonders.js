/**
 * Campaign wonders — landmarks placed on the campaign map overlay.
 *
 * Coordinates use the same convention as the strat overlay items: map pixels
 * with y measured from the bottom of the map. Each wonder carries its own
 * radar picture settings, used when the radar art is generated.
 */
import { editorSessionStorage as sessionStorage } from '@/lib/editorStorage';

const STORAGE_KEY = 'm2tw_campaign_wonders';

export const WONDER_COLORS = ['#f59e0b', '#38bdf8', '#a3e635', '#f472b6', '#c084fc', '#f87171'];

export function defaultWonderRadar() {
  return { map1: true, map2: true, color: WONDER_COLORS[0], size: 3 };
}

let counter = 0;

export function newWonder(x = 0, y = 0, name = 'New wonder') {
  counter += 1;
  return {
    id: `wonder-${Date.now()}-${counter}`,
    name,
    model: '',
    x: Math.max(0, Math.round(Number(x) || 0)),
    y: Math.max(0, Math.round(Number(y) || 0)),
    radar: defaultWonderRadar(),
  };
}

export function normalizeWonder(wonder) {
  const radar = { ...defaultWonderRadar(), ...(wonder?.radar || {}) };
  return {
    id: wonder?.id || newWonder().id,
    name: wonder?.name ?? 'New wonder',
    model: wonder?.model ?? '',
    x: Math.max(0, Math.round(Number(wonder?.x) || 0)),
    y: Math.max(0, Math.round(Number(wonder?.y) || 0)),
    radar: {
      map1: radar.map1 !== false,
      map2: radar.map2 !== false,
      color: /^#[0-9a-f]{6}$/i.test(radar.color || '') ? radar.color : WONDER_COLORS[0],
      size: Math.min(12, Math.max(1, Math.round(Number(radar.size) || 3))),
    },
  };
}

export function loadWonders() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(saved) ? saved.map(normalizeWonder) : [];
  } catch {
    return [];
  }
}

export function saveWonders(wonders) {
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(wonders || [])); } catch {}
}

export function hexToRgb(hex) {
  const value = String(hex || '').replace('#', '');
  if (value.length !== 6) return [245, 158, 11];
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ];
}