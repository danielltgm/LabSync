import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/*
 * User customization preferences for Android home-screen widgets.
 * Persisted in AsyncStorage so both the in-app Widget Studio (/atur-widget) and the headless
 * Android widget task handler read the exact same config.
 */

export type WidgetThemeId =
  | 'auto-class'
  | 'signature'
  | 'ultraviolet'
  | 'coral'
  | 'sage'
  | 'cyber'
  | 'mustard'
  | 'aqua'
  | 'glass';

export type WidgetAppearance = 'system' | 'light' | 'dark';
export type WidgetPattern = 'auto' | 'cincin' | 'titik' | 'garis' | 'grid' | 'polos';
export type WidgetRadius = 'round' | 'medium' | 'sharp';
export type WidgetSummaryGauge = 'ring' | 'big';
export type WidgetSummarySlot = 'fines' | 'breakdown' | 'lowest' | 'streak';
export type WidgetDockAction = 'scan' | 'jadwal' | 'presensi' | 'izin' | 'tagihan' | 'peta' | 'riwayat' | 'kelas';

export interface WidgetPrefs {
  v: 1;
  theme: WidgetThemeId;
  appearance: WidgetAppearance;
  pattern: WidgetPattern;
  radius: WidgetRadius;
  /** Used when theme === 'glass' (45, 65, 85). */
  glassOpacity: 45 | 65 | 85;
  showMascot: boolean;
  /** Which headline takes the big spot on LabSyncNext. */
  nextTitle: 'course' | 'topic';
  nextShowProgress: boolean;
  nextShowPager: boolean;
  nextShowAction: boolean;
  summaryGauge: WidgetSummaryGauge;
  summarySlot: WidgetSummarySlot;
  /** 4 quick-launch shortcuts on LabSyncQuick (4x1 dock). */
  dockActions: WidgetDockAction[];
}

export const WIDGET_PREFS_KEY = 'labsync.widget.prefs.v1';
const WIDGET_OFFSET_KEY = 'labsync.widget.offset.v1';

export const DEFAULT_WIDGET_PREFS: WidgetPrefs = {
  v: 1,
  theme: 'auto-class',
  appearance: 'system',
  pattern: 'auto',
  radius: 'round',
  glassOpacity: 65,
  showMascot: true,
  nextTitle: 'course',
  nextShowProgress: true,
  nextShowPager: true,
  nextShowAction: true,
  summaryGauge: 'ring',
  summarySlot: 'fines',
  dockActions: ['scan', 'jadwal', 'izin', 'tagihan'],
};

export const DOCK_CATALOG: Record<
  WidgetDockAction,
  { label: string; short: string; uri: string; accent: `#${string}`; fg: `#${string}` }
> = {
  scan: { label: 'Scan QR', short: 'Scan', uri: 'labsync://scan', accent: '#F46143', fg: '#1B1B1B' },
  jadwal: { label: 'Jadwal', short: 'Jadwal', uri: 'labsync://jadwal', accent: '#6B66F0', fg: '#FFFFFF' },
  presensi: { label: 'Presensi', short: 'Presensi', uri: 'labsync://presensi', accent: '#2E9E6E', fg: '#FFFFFF' },
  izin: { label: 'Ajukan izin', short: 'Izin', uri: 'labsync://izin', accent: '#F5C443', fg: '#1B1B1B' },
  tagihan: { label: 'Denda', short: 'Denda', uri: 'labsync://tagihan', accent: '#F4A6C0', fg: '#1B1B1B' },
  peta: { label: 'Peta lab', short: 'Peta', uri: 'labsync://peta', accent: '#A6E4EF', fg: '#1B1B1B' },
  riwayat: { label: 'Riwayat', short: 'Riwayat', uri: 'labsync://riwayat', accent: '#9CC4AE', fg: '#1B1B1B' },
  kelas: { label: 'Kelas', short: 'Kelas', uri: 'labsync://kelas', accent: '#8A86FF', fg: '#FFFFFF' },
};

export function normalizeWidgetPrefs(raw?: Partial<WidgetPrefs> | null): WidgetPrefs {
  if (!raw || typeof raw !== 'object') return DEFAULT_WIDGET_PREFS;
  const dock = Array.isArray(raw.dockActions)
    ? raw.dockActions.filter((k): k is WidgetDockAction => typeof k === 'string' && k in DOCK_CATALOG).slice(0, 4)
    : DEFAULT_WIDGET_PREFS.dockActions;
  return {
    ...DEFAULT_WIDGET_PREFS,
    ...raw,
    v: 1,
    dockActions: dock.length === 4 ? dock : DEFAULT_WIDGET_PREFS.dockActions,
  };
}

let cached: WidgetPrefs = DEFAULT_WIDGET_PREFS;
let loaded = false;
const listeners = new Set<() => void>();

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  AsyncStorage.getItem(WIDGET_PREFS_KEY)
    .then((raw) => {
      if (!raw) return;
      cached = normalizeWidgetPrefs(JSON.parse(raw) as Partial<WidgetPrefs>);
      listeners.forEach((l) => l());
    })
    .catch(() => undefined);
}

export async function loadWidgetPrefs(): Promise<WidgetPrefs> {
  try {
    const raw = await AsyncStorage.getItem(WIDGET_PREFS_KEY);
    if (!raw) return DEFAULT_WIDGET_PREFS;
    const next = normalizeWidgetPrefs(JSON.parse(raw) as Partial<WidgetPrefs>);
    cached = next;
    return next;
  } catch {
    return DEFAULT_WIDGET_PREFS;
  }
}

export async function saveWidgetPrefs(next: WidgetPrefs): Promise<WidgetPrefs> {
  const clean = normalizeWidgetPrefs(next);
  cached = clean;
  loaded = true;
  listeners.forEach((l) => l());
  await AsyncStorage.setItem(WIDGET_PREFS_KEY, JSON.stringify(clean));
  return clean;
}

export function useWidgetPrefs(): WidgetPrefs {
  ensureLoaded();
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => cached,
    () => cached,
  );
}

/** Interactive pager index for LabSyncNext (cycles upcoming sessions via WIDGET_CLICK). */
export async function loadWidgetSessionOffset(widgetId: number): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(WIDGET_OFFSET_KEY);
    if (!raw) return 0;
    const map = JSON.parse(raw) as Record<string, number>;
    return Math.max(0, Number(map[String(widgetId)] ?? 0));
  } catch {
    return 0;
  }
}

export async function setWidgetSessionOffset(widgetId: number, offset: number): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(WIDGET_OFFSET_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    const clean = Math.max(0, offset);
    map[String(widgetId)] = clean;
    await AsyncStorage.setItem(WIDGET_OFFSET_KEY, JSON.stringify(map));
    return clean;
  } catch {
    return 0;
  }
}
