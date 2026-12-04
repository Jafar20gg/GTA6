import { BACKEND_CONFIG } from '../config/backendConfig';
import {
  AdsConfig,
  CommunityMarkerCategory,
  CommunityMarkerRecord,
  ExploreMapConfig,
  GameDefinition,
  MarkerTipRecord,
  StaticGamesCatalogFile,
  StaticMapFile,
  VoteChoice,
} from '../types/multigame';
import { loadScopedJson, saveScopedJson, shouldAutoDeleteMarker } from './gameIsolation';

const LOCAL_CUSTOM_GAMES_KEY = 'multigame_local_custom_games_v1';
const LOCAL_CUSTOM_MAPS_KEY = 'multigame_local_custom_maps_v1';
const LOCAL_VISITOR_ID_KEY = 'multigame_visitor_uid_v1';
const LOCAL_COOLDOWN_KEY = 'multigame_marker_cooldown_ts_v1';
const LOCAL_AUTO_DELETED_COUNT_KEY = 'multigame_auto_deleted_count_v1';
const LOCAL_ADS_CONFIG_KEY = 'multigame_ads_config_v1';

export const DEFAULT_ADS_CONFIG: AdsConfig = {
  enabled: false,
  mode: 'banner',
  placement: 'bottom_strip',
  title: '',
  imageUrl: '',
  linkUrl: '',
  adClient: '',
  adSlot: '',
};

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function getOrCreateVisitorUid(): string {
  const storage = getStorage();
  if (!storage) return `visitor_${Math.random().toString(36).slice(2, 10)}`;
  const existing = storage.getItem(LOCAL_VISITOR_ID_KEY);
  if (existing && existing.length >= 6) return existing;
  const created = `visitor_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  storage.setItem(LOCAL_VISITOR_ID_KEY, created);
  return created;
}

/**
 * Resolves relative paths (`./data/...`, `./maps/...`, `./assets/...`) against Vite's BASE_URL
 * so assets work identically on root domains and GitHub Pages project subpaths.
 */
export function resolveRelativeAssetUrl(pathOrUrl: string): string {
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return '';
  if (/^(https?:|blob:|data:)/i.test(trimmed)) {
    return trimmed;
  }
  const baseUrl =
    typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
      ? import.meta.env.BASE_URL
      : './';

  if (trimmed.startsWith('./')) {
    return `${baseUrl}${trimmed.slice(2)}`;
  }
  if (trimmed.startsWith('/')) {
    return `${baseUrl}${trimmed.slice(1)}`;
  }
  return `${baseUrl}${trimmed}`;
}

export async function fetchStaticGamesCatalog(): Promise<StaticGamesCatalogFile | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const res = await fetch(resolveRelativeAssetUrl(BACKEND_CONFIG.staticCatalogPath), {
      cache: 'no-cache',
    });
    if (!res.ok) return null;
    const json = (await res.json()) as Partial<StaticGamesCatalogFile>;
    if (!json || !Array.isArray(json.games)) return null;
    return {
      schemaVersion: 1,
      gameOrder: Array.isArray(json.gameOrder)
        ? json.gameOrder.filter((x): x is string => typeof x === 'string')
        : [],
      games: json.games,
      ...(json.adsConfig ? { adsConfig: json.adsConfig } : {}),
    };
  } catch {
    return null;
  }
}

export function getStaticMapJsonPath(gameId: string, mapId: string, dataFile?: string): string {
  if (dataFile && dataFile.trim().length > 0) {
    return dataFile.trim();
  }
  const safeGame = gameId.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  const safeMap = mapId.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return `${BACKEND_CONFIG.staticMapsDir}/${safeGame}_${safeMap}.json`;
}

export async function fetchStaticMapFile(
  gameId: string,
  mapId: string,
  dataFile?: string,
): Promise<StaticMapFile | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const path = getStaticMapJsonPath(gameId, mapId, dataFile);
    const res = await fetch(resolveRelativeAssetUrl(path), { cache: 'no-cache' });
    if (!res.ok) return null;
    const json = (await res.json()) as Partial<StaticMapFile>;
    if (!json || !Array.isArray(json.markers)) return null;
    return {
      schemaVersion: 1,
      gameId: String(json.gameId || gameId),
      mapId: String(json.mapId || mapId),
      mapConfig: json.mapConfig as ExploreMapConfig,
      markers: json.markers.map((m) => ({
        ...m,
        sourceScope: 'static' as const,
      })),
    };
  } catch {
    return null;
  }
}

// --- Anti-Spam Cooldown & Lightweight Captcha ---

export interface MathCaptchaChallenge {
  prompt: string;
  answer: number;
}

export function generateMathCaptcha(): MathCaptchaChallenge {
  const a = Math.floor(Math.random() * 8) + 2;
  const b = Math.floor(Math.random() * 7) + 1;
  const useAdd = Math.random() >= 0.4;
  if (useAdd) {
    return { prompt: `${a} + ${b} = ?`, answer: a + b };
  }
  const high = Math.max(a, b) + 1;
  const low = Math.min(a, b);
  return { prompt: `${high} - ${low} = ?`, answer: high - low };
}

export function getMarkerCooldownRemainingMs(now = Date.now()): number {
  try {
    const storage = getStorage();
    if (!storage) return 0;
    const raw = storage.getItem(LOCAL_COOLDOWN_KEY);
    const lastTs = raw ? Number(raw) : 0;
    if (!Number.isFinite(lastTs) || lastTs <= 0) return 0;
    const elapsed = now - lastTs;
    return Math.max(0, BACKEND_CONFIG.antiSpam.markerCooldownMs - elapsed);
  } catch {
    return 0;
  }
}

export function markMarkerSubmittedNow(now = Date.now()): void {
  try {
    const storage = getStorage();
    if (storage) {
      storage.setItem(LOCAL_COOLDOWN_KEY, String(now));
    }
  } catch {
    // ignore storage errors
  }
}

// --- Auto-Deleted Stats & Hidden Static Marker Registry ---

export function loadLocalAutoDeletedCount(): number {
  try {
    const storage = getStorage();
    if (!storage) return 0;
    const n = Number(storage.getItem(LOCAL_AUTO_DELETED_COUNT_KEY) || 0);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function incrementLocalAutoDeletedCount(delta = 1): number {
  const next = loadLocalAutoDeletedCount() + Math.max(1, delta);
  try {
    const storage = getStorage();
    if (storage) {
      storage.setItem(LOCAL_AUTO_DELETED_COUNT_KEY, String(next));
    }
  } catch {
    // ignore
  }
  return next;
}

export function loadHiddenStaticMarkerIds(gameId: string, mapId: string): string[] {
  const ids = loadScopedJson<string[]>(gameId, mapId, 'hidden_static_markers', []);
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
}

export function hideStaticMarker(gameId: string, mapId: string, markerId: string): string[] {
  const current = loadHiddenStaticMarkerIds(gameId, mapId);
  if (current.includes(markerId)) return current;
  const next = [...current, markerId];
  saveScopedJson(gameId, mapId, 'hidden_static_markers', next);
  return next;
}

export function loadPinnedStaticMarkerOverrides(gameId: string, mapId: string): Record<string, boolean> {
  const rec = loadScopedJson<Record<string, boolean>>(gameId, mapId, 'pinned_overrides', {});
  return rec && typeof rec === 'object' ? rec : {};
}

export function setStaticMarkerPinnedOverride(
  gameId: string,
  mapId: string,
  markerId: string,
  pinned: boolean,
): void {
  const current = loadPinnedStaticMarkerOverrides(gameId, mapId);
  saveScopedJson(gameId, mapId, 'pinned_overrides', { ...current, [markerId]: pinned });
}

// --- LocalStorage Visitor Markers & Votes (strictly scoped by gameId + mapId) ---

export function loadVisitorMarkers(gameId: string, mapId: string): CommunityMarkerRecord[] {
  const list = loadScopedJson<CommunityMarkerRecord[]>(gameId, mapId, 'visitor_markers', []);
  return Array.isArray(list)
    ? list.map((m) => ({ ...m, sourceScope: 'local' as const }))
    : [];
}

export function saveVisitorMarkers(
  gameId: string,
  mapId: string,
  markers: CommunityMarkerRecord[],
): void {
  saveScopedJson(gameId, mapId, 'visitor_markers', markers);
}

export function addVisitorMarker(
  input: {
    gameId: string;
    mapId: string;
    title: string;
    description: string;
    accessGuide?: string;
    imageUrl?: string;
    pinned?: boolean;
    category: CommunityMarkerCategory;
    x: number;
    z: number;
    authorName?: string;
    authorUid?: string;
  },
): CommunityMarkerRecord {
  const uid = input.authorUid || getOrCreateVisitorUid();
  const now = Date.now();
  const record: CommunityMarkerRecord = {
    id: `loc_${input.gameId}_${now}_${Math.random().toString(36).slice(2, 7)}`,
    gameId: input.gameId,
    mapId: input.mapId,
    title: input.title.trim().slice(0, 100),
    description: input.description.trim().slice(0, 600),
    accessGuide: (input.accessGuide || '').trim().slice(0, 500),
    imageUrl: (input.imageUrl || '').trim().slice(0, 120000),
    pinned: Boolean(input.pinned),
    tipsCount: 0,
    category: input.category,
    x: Math.round(Math.max(0, Math.min(10000, input.x)) * 100) / 100,
    z: Math.round(Math.max(0, Math.min(10000, input.z)) * 100) / 100,
    authorUid: uid,
    authorName: (input.authorName || 'Visitor').trim().slice(0, 80) || 'Visitor',
    confirmCount: 0,
    rejectCount: 0,
    createdAtMs: now,
    updatedAtMs: now,
    sourceScope: 'local',
  };

  const existing = loadVisitorMarkers(input.gameId, input.mapId);
  saveVisitorMarkers(input.gameId, input.mapId, [record, ...existing]);
  return record;
}

export function updateVisitorMarker(
  gameId: string,
  mapId: string,
  markerId: string,
  patch: Partial<
    Pick<
      CommunityMarkerRecord,
      'title' | 'description' | 'accessGuide' | 'imageUrl' | 'pinned' | 'category' | 'tipsCount'
    >
  >,
): CommunityMarkerRecord[] {
  const existing = loadVisitorMarkers(gameId, mapId);
  const next = existing.map((m) =>
    m.id === markerId
      ? {
          ...m,
          ...patch,
          updatedAtMs: Date.now(),
        }
      : m,
  );
  saveVisitorMarkers(gameId, mapId, next);
  return next;
}

export function importVisitorMarkersBatch(
  gameId: string,
  mapId: string,
  items: Array<{
    title: string;
    description: string;
    accessGuide?: string;
    imageUrl?: string;
    pinned?: boolean;
    category: CommunityMarkerCategory;
    x: number;
    z: number;
  }>,
  authorName = 'Imported',
): CommunityMarkerRecord[] {
  const uid = getOrCreateVisitorUid();
  const now = Date.now();
  const created: CommunityMarkerRecord[] = items.slice(0, 150).map((item, idx) => ({
    id: `loc_${gameId}_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    gameId,
    mapId,
    title: item.title.trim().slice(0, 100),
    description: item.description.trim().slice(0, 600),
    accessGuide: (item.accessGuide || '').trim().slice(0, 500),
    imageUrl: (item.imageUrl || '').trim().slice(0, 120000),
    pinned: Boolean(item.pinned),
    tipsCount: 0,
    category: item.category,
    x: Math.round(Math.max(0, Math.min(10000, item.x)) * 100) / 100,
    z: Math.round(Math.max(0, Math.min(10000, item.z)) * 100) / 100,
    authorUid: uid,
    authorName,
    confirmCount: 0,
    rejectCount: 0,
    createdAtMs: now - idx,
    updatedAtMs: now,
    sourceScope: 'local',
  }));

  const existing = loadVisitorMarkers(gameId, mapId);
  saveVisitorMarkers(gameId, mapId, [...created, ...existing]);
  return created;
}

export function deleteVisitorMarker(gameId: string, mapId: string, markerId: string): void {
  const existing = loadVisitorMarkers(gameId, mapId);
  saveVisitorMarkers(
    gameId,
    mapId,
    existing.filter((m) => m.id !== markerId),
  );
}

export function loadVisitorVotes(gameId: string, mapId: string): Record<string, VoteChoice> {
  const votes = loadScopedJson<Record<string, VoteChoice>>(gameId, mapId, 'visitor_votes', {});
  return votes && typeof votes === 'object' ? votes : {};
}

export function toggleVisitorVote(
  gameId: string,
  mapId: string,
  markerId: string,
  choice: VoteChoice,
): {
  nextVote: VoteChoice | null;
  allVotes: Record<string, VoteChoice>;
  prevVote: VoteChoice | null;
  locked?: boolean;
} {
  const current = loadVisitorVotes(gameId, mapId);
  const prevVote = current[markerId] || null;
  // Anti-bot duplicate vote protection: each visitor can vote once per marker
  if (prevVote) {
    return { nextVote: prevVote, allVotes: current, prevVote, locked: true };
  }
  const updated = { ...current, [markerId]: choice };
  saveScopedJson(gameId, mapId, 'visitor_votes', updated);
  return { nextVote: choice, allVotes: updated, prevVote: null, locked: false };
}

// --- Marker Short Tips / Comments (strictly scoped by gameId + mapId) ---

export function loadVisitorTips(
  gameId: string,
  mapId: string,
  markerId: string,
): MarkerTipRecord[] {
  const all = loadScopedJson<Record<string, MarkerTipRecord[]>>(gameId, mapId, 'marker_tips', {});
  const list = all && Array.isArray(all[markerId]) ? all[markerId] : [];
  return list.slice().sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export function addVisitorTip(input: {
  gameId: string;
  mapId: string;
  markerId: string;
  text: string;
  authorName?: string;
  authorUid?: string;
}): MarkerTipRecord {
  const all = loadScopedJson<Record<string, MarkerTipRecord[]>>(
    input.gameId,
    input.mapId,
    'marker_tips',
    {},
  );
  const existing = Array.isArray(all[input.markerId]) ? all[input.markerId] : [];
  const tip: MarkerTipRecord = {
    id: `tip_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    markerId: input.markerId,
    gameId: input.gameId,
    mapId: input.mapId,
    authorUid: input.authorUid || getOrCreateVisitorUid(),
    authorName: (input.authorName || 'Explorer').trim().slice(0, 60) || 'Explorer',
    text: input.text.trim().slice(0, 280),
    createdAtMs: Date.now(),
    sourceScope: 'local',
  };
  saveScopedJson(input.gameId, input.mapId, 'marker_tips', {
    ...all,
    [input.markerId]: [tip, ...existing].slice(0, 50),
  });
  return tip;
}

/**
 * Merges base static markers, cloud/Supabase markers, and local visitor markers
 * without duplicate IDs, applies local visitor votes, enforces auto-deletion at -3 net,
 * and sorts pinned markers first.
 */
export function mergeMapMarkers(
  staticMarkers: CommunityMarkerRecord[],
  cloudMarkers: CommunityMarkerRecord[],
  visitorMarkers: CommunityMarkerRecord[],
  visitorVotes: Record<string, VoteChoice>,
  hiddenIds: readonly string[] = [],
  pinnedOverrides: Record<string, boolean> = {},
): CommunityMarkerRecord[] {
  const hiddenSet = new Set(hiddenIds);
  const byId = new Map<string, CommunityMarkerRecord>();

  staticMarkers.forEach((m) => {
    if (!hiddenSet.has(m.id)) {
      byId.set(m.id, {
        ...m,
        sourceScope: 'static',
        pinned: pinnedOverrides[m.id] ?? m.pinned,
      });
    }
  });

  cloudMarkers.forEach((m) => {
    if (!hiddenSet.has(m.id)) {
      byId.set(m.id, {
        ...m,
        sourceScope: m.sourceScope || 'cloud',
      });
    }
  });

  visitorMarkers.forEach((m) => {
    if (!hiddenSet.has(m.id) && !byId.has(m.id)) {
      byId.set(m.id, {
        ...m,
        sourceScope: 'local',
        pinned: pinnedOverrides[m.id] ?? m.pinned,
      });
    }
  });

  const merged = Array.from(byId.values())
    .map((m) => {
      if (m.sourceScope === 'cloud') return m;
      const localVote = visitorVotes[m.id];
      if (!localVote) return m;
      return {
        ...m,
        confirmCount: m.confirmCount + (localVote === 'confirm' ? 1 : 0),
        rejectCount: m.rejectCount + (localVote === 'reject' ? 1 : 0),
      };
    })
    .filter((m) => !shouldAutoDeleteMarker(m.confirmCount, m.rejectCount, m.pinned));

  merged.sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) {
      return a.pinned ? -1 : 1;
    }
    return b.createdAtMs - a.createdAtMs;
  });
  return merged;
}

// --- Ads Configuration (LocalStorage + Static Catalog fallback) ---

export function loadLocalAdsConfig(): AdsConfig {
  try {
    const storage = getStorage();
    if (!storage) return { ...DEFAULT_ADS_CONFIG };
    const raw = storage.getItem(LOCAL_ADS_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_ADS_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AdsConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      mode: parsed.mode === 'adsense' ? 'adsense' : 'banner',
      placement:
        parsed.placement === 'top_strip' || parsed.placement === 'game_hub'
          ? parsed.placement
          : 'bottom_strip',
      title: typeof parsed.title === 'string' ? parsed.title.slice(0, 120) : '',
      imageUrl: typeof parsed.imageUrl === 'string' ? parsed.imageUrl.slice(0, 1000) : '',
      linkUrl: typeof parsed.linkUrl === 'string' ? parsed.linkUrl.slice(0, 1000) : '',
      adClient: typeof parsed.adClient === 'string' ? parsed.adClient.slice(0, 40) : '',
      adSlot: typeof parsed.adSlot === 'string' ? parsed.adSlot.slice(0, 40) : '',
      updatedAtMs: Number(parsed.updatedAtMs) || 0,
    };
  } catch {
    return { ...DEFAULT_ADS_CONFIG };
  }
}

export function saveLocalAdsConfig(config: AdsConfig): AdsConfig {
  const normalized: AdsConfig = {
    ...config,
    updatedAtMs: Date.now(),
  };
  try {
    const storage = getStorage();
    if (storage) {
      storage.setItem(LOCAL_ADS_CONFIG_KEY, JSON.stringify(normalized));
    }
  } catch {
    // ignore storage errors
  }
  return normalized;
}

// --- Safe Platform Data Reset (preserves GitHub Pages SPA recovery) ---

export function resetPlatformMultiGameData(): void {
  try {
    const storage = getStorage();
    if (!storage) return;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && (k.startsWith('multigame_') || k.startsWith('game_'))) {
        keys.push(k);
      }
    }
    keys.forEach((k) => storage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}

// --- LocalStorage Custom Games & Maps (for browser curation & static GitHub Pages export) ---

export function loadLocalCustomGames(): GameDefinition[] {
  try {
    const storage = getStorage();
    if (!storage) return [];
    const raw = storage.getItem(LOCAL_CUSTOM_GAMES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalCustomGame(game: GameDefinition): GameDefinition[] {
  const current = loadLocalCustomGames();
  const idx = current.findIndex((g) => g.id === game.id);
  const next = idx >= 0 ? current.map((g, i) => (i === idx ? game : g)) : [...current, game];
  const storage = getStorage();
  if (storage) {
    storage.setItem(LOCAL_CUSTOM_GAMES_KEY, JSON.stringify(next));
  }
  return next;
}

export function deleteLocalCustomGame(gameId: string): GameDefinition[] {
  const next = loadLocalCustomGames().filter((g) => g.id !== gameId);
  const storage = getStorage();
  if (storage) {
    storage.setItem(LOCAL_CUSTOM_GAMES_KEY, JSON.stringify(next));
  }
  return next;
}

export function loadLocalCustomMaps(): ExploreMapConfig[] {
  try {
    const storage = getStorage();
    if (!storage) return [];
    const raw = storage.getItem(LOCAL_CUSTOM_MAPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalCustomMap(mapConfig: ExploreMapConfig): ExploreMapConfig[] {
  const current = loadLocalCustomMaps();
  const idx = current.findIndex((m) => m.mapId === mapConfig.mapId && m.gameId === mapConfig.gameId);
  const next = idx >= 0 ? current.map((m, i) => (i === idx ? mapConfig : m)) : [...current, mapConfig];
  const storage = getStorage();
  if (storage) {
    storage.setItem(LOCAL_CUSTOM_MAPS_KEY, JSON.stringify(next));
  }
  return next;
}

export function deleteLocalCustomMap(mapId: string): ExploreMapConfig[] {
  const next = loadLocalCustomMaps().filter((m) => m.mapId !== mapId);
  const storage = getStorage();
  if (storage) {
    storage.setItem(LOCAL_CUSTOM_MAPS_KEY, JSON.stringify(next));
  }
  return next;
}
