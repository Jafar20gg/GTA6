import { BACKEND_CONFIG } from '../config/backendConfig';
import {
  AdBannerPlacement,
  AdsConfig,
  AdSlotItem,
  CommunityMarkerCategory,
  CommunityMarkerRecord,
  ExplorationRoute,
  ExplorerLeaderboardEntry,
  ExploreMapConfig,
  GameDefinition,
  GameNewsItem,
  GameQuestionRecord,
  GitHubSyncSettings,
  LocalizedTextMap,
  MarkerTipRecord,
  NewsCategory,
  StaticGamesCatalogFile,
  StaticMapFile,
  StaticNewsFile,
  VoteChoice,
} from '../types/multigame';
import {
  getMarkerVerificationStatus,
  loadScopedJson,
  saveScopedJson,
  shouldAutoDeleteMarker,
} from './gameIsolation';
import { readMeshCache, writeMeshCache } from './storageMeshService';

const LOCAL_CUSTOM_GAMES_KEY = 'multigame_local_custom_games_v1';
const LOCAL_CUSTOM_MAPS_KEY = 'multigame_local_custom_maps_v1';
const LOCAL_VISITOR_ID_KEY = 'multigame_visitor_uid_v1';
const LOCAL_COOLDOWN_KEY = 'multigame_marker_cooldown_ts_v1';
const LOCAL_AUTO_DELETED_COUNT_KEY = 'multigame_auto_deleted_count_v1';
const LOCAL_VISITS_COUNT_KEY = 'multigame_visits_count_v1';
const SESSION_VISIT_RECORDED_KEY = 'multigame_session_visit_v1';
const LOCAL_ADS_CONFIG_KEY = 'multigame_ads_config_v1';
const LOCAL_ADS_LIST_KEY = 'multigame_ads_slots_v1';

export const DEFAULT_ADS_CONFIG: AdsConfig = {
  enabled: false,
  mode: 'banner',
  placement: 'bottom_strip',
  title: '',
  imageUrl: '',
  linkUrl: '',
  adClient: '',
  adSlot: '',
  ads: [],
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

function getSessionStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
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
  if (typeof fetch !== 'function') {
    return readMeshCache<StaticGamesCatalogFile>('static_games_catalog');
  }
  try {
    const res = await fetch(resolveRelativeAssetUrl(BACKEND_CONFIG.staticCatalogPath), {
      cache: 'no-cache',
    });
    if (!res.ok) {
      return readMeshCache<StaticGamesCatalogFile>('static_games_catalog');
    }
    const json = (await res.json()) as Partial<StaticGamesCatalogFile>;
    if (!json || !Array.isArray(json.games)) {
      return readMeshCache<StaticGamesCatalogFile>('static_games_catalog');
    }
    const normalized: StaticGamesCatalogFile = {
      schemaVersion: 1,
      gameOrder: Array.isArray(json.gameOrder)
        ? json.gameOrder.filter((x): x is string => typeof x === 'string')
        : [],
      games: json.games,
      ...(json.adsConfig ? { adsConfig: json.adsConfig } : {}),
      ...(Array.isArray(json.ads) ? { ads: normalizeAdSlots(json.ads) } : {}),
    };
    void writeMeshCache('static_games_catalog', normalized);
    return normalized;
  } catch {
    return readMeshCache<StaticGamesCatalogFile>('static_games_catalog');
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
      ...(Array.isArray(json.routes)
        ? {
            routes: json.routes.map((r) => ({
              ...r,
              gameId: String(r.gameId || gameId),
              mapId: String(r.mapId || mapId),
              sourceScope: 'static' as const,
            })),
          }
        : {}),
    };
  } catch {
    return null;
  }
}

export async function fetchMultiSourceMapFeeds(
  gameId: string,
  mapId: string,
  dataFile?: string,
  dataFiles?: string[],
): Promise<{ markers: CommunityMarkerRecord[]; routes: ExplorationRoute[]; loadedFeedsCount: number }> {
  const primaryPath = getStaticMapJsonPath(gameId, mapId, dataFile);
  const feedPaths = Array.from(
    new Set(
      [primaryPath, ...(Array.isArray(dataFiles) ? dataFiles : [])]
        .map((p) => (typeof p === 'string' ? p.trim() : ''))
        .filter((p) => p.length > 0 && !p.includes('..')),
    ),
  ).slice(0, 8);

  const results = await Promise.allSettled(
    feedPaths.map((feedPath) => fetchStaticMapFile(gameId, mapId, feedPath)),
  );

  const markerById = new Map<string, CommunityMarkerRecord>();
  const markerCoordKeySet = new Set<string>();
  const routeById = new Map<string, ExplorationRoute>();
  let loadedFeedsCount = 0;

  results.forEach((res) => {
    if (res.status !== 'fulfilled' || !res.value) return;
    loadedFeedsCount += 1;

    res.value.markers.forEach((m) => {
      if (!m || typeof m.id !== 'string' || typeof m.title !== 'string') return;
      if (markerById.has(m.id)) return;
      const coordKey = `${m.title.trim().toLowerCase()}|${Math.round(Number(m.x) || 0)}|${Math.round(Number(m.z) || 0)}`;
      if (markerCoordKeySet.has(coordKey)) return;

      markerById.set(m.id, { ...m, gameId, mapId, sourceScope: 'static' });
      markerCoordKeySet.add(coordKey);
    });

    (res.value.routes || []).forEach((r) => {
      if (!r || typeof r.id !== 'string' || routeById.has(r.id)) return;
      routeById.set(r.id, { ...r, gameId, mapId, sourceScope: 'static' });
    });
  });

  const output = {
    markers: Array.from(markerById.values()),
    routes: Array.from(routeById.values()),
    loadedFeedsCount,
  };
  const cacheKey = `map_feeds_${gameId}_${mapId}`;
  if (loadedFeedsCount > 0) {
    void writeMeshCache(cacheKey, output);
    return output;
  }
  const cached = await readMeshCache<{
    markers: CommunityMarkerRecord[];
    routes: ExplorationRoute[];
    loadedFeedsCount: number;
  }>(cacheKey);
  return cached || output;
}

// --- Session Visit Counter ---

export function loadLocalVisitsCount(): number {
  try {
    const storage = getStorage();
    if (!storage) return 0;
    const n = Number(storage.getItem(LOCAL_VISITS_COUNT_KEY) || 0);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function recordLocalVisitIfNewSession(): { count: number; isNewSession: boolean } {
  const current = loadLocalVisitsCount();
  try {
    const sess = getSessionStorage();
    if (sess && sess.getItem(SESSION_VISIT_RECORDED_KEY) === '1') {
      return { count: Math.max(1, current), isNewSession: false };
    }
    const next = current + 1;
    const storage = getStorage();
    if (storage) {
      storage.setItem(LOCAL_VISITS_COUNT_KEY, String(next));
    }
    if (sess) {
      sess.setItem(SESSION_VISIT_RECORDED_KEY, '1');
    }
    return { count: next, isNewSession: true };
  } catch {
    return { count: Math.max(1, current), isNewSession: false };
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
    moderationStatus?: CommunityMarkerRecord['moderationStatus'];
    moderationReason?: string;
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
    ...(input.moderationStatus ? { moderationStatus: input.moderationStatus } : {}),
    ...(input.moderationReason ? { moderationReason: input.moderationReason.slice(0, 200) } : {}),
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
      | 'title'
      | 'description'
      | 'accessGuide'
      | 'imageUrl'
      | 'pinned'
      | 'category'
      | 'tipsCount'
      | 'moderationStatus'
      | 'moderationReason'
      | 'localizedTitle'
      | 'localizedDescription'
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

// --- Scoped Exploration Routes (3-5 linked spots per route) ---

export function loadVisitorRoutes(gameId: string, mapId: string): ExplorationRoute[] {
  const list = loadScopedJson<ExplorationRoute[]>(gameId, mapId, 'routes', []);
  return Array.isArray(list)
    ? list.map((r) => ({ ...r, sourceScope: 'local' as const }))
    : [];
}

export function saveVisitorRoutes(
  gameId: string,
  mapId: string,
  routes: ExplorationRoute[],
): void {
  saveScopedJson(gameId, mapId, 'routes', routes.slice(0, 50));
}

export function addVisitorRoute(input: {
  gameId: string;
  mapId: string;
  title: string;
  description: string;
  markerIds: string[];
  authorName?: string;
  authorUid?: string;
}): ExplorationRoute {
  const uniqueIds = Array.from(new Set(input.markerIds)).slice(0, 5);
  const now = Date.now();
  const route: ExplorationRoute = {
    id: `rt_${input.gameId}_${now}_${Math.random().toString(36).slice(2, 6)}`,
    gameId: input.gameId,
    mapId: input.mapId,
    title: input.title.trim().slice(0, 90),
    description: input.description.trim().slice(0, 280),
    markerIds: uniqueIds,
    authorUid: input.authorUid || getOrCreateVisitorUid(),
    authorName: (input.authorName || 'Explorer').trim().slice(0, 60) || 'Explorer',
    createdAtMs: now,
    sourceScope: 'local',
  };
  const existing = loadVisitorRoutes(input.gameId, input.mapId);
  saveVisitorRoutes(input.gameId, input.mapId, [route, ...existing]);
  return route;
}

export function deleteVisitorRoute(gameId: string, mapId: string, routeId: string): void {
  const existing = loadVisitorRoutes(gameId, mapId);
  saveVisitorRoutes(
    gameId,
    mapId,
    existing.filter((r) => r.id !== routeId),
  );
}

export function mergeExplorationRoutes(
  staticRoutes: ExplorationRoute[],
  cloudRoutes: ExplorationRoute[],
  visitorRoutes: ExplorationRoute[],
): ExplorationRoute[] {
  const byId = new Map<string, ExplorationRoute>();
  staticRoutes.forEach((r) => byId.set(r.id, { ...r, sourceScope: 'static' }));
  cloudRoutes.forEach((r) => byId.set(r.id, { ...r, sourceScope: 'cloud' }));
  visitorRoutes.forEach((r) => {
    if (!byId.has(r.id)) byId.set(r.id, { ...r, sourceScope: 'local' });
  });
  return Array.from(byId.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
}

// --- Explorer Points Gamification ---

export function computeExplorerLeaderboard(
  markers: CommunityMarkerRecord[],
): ExplorerLeaderboardEntry[] {
  const byAuthor = new Map<string, ExplorerLeaderboardEntry>();

  markers.forEach((m) => {
    const key = m.authorUid || m.authorName || 'explorer';
    const current = byAuthor.get(key) || {
      authorKey: key,
      authorName: m.authorName || 'Explorer',
      points: 0,
      verifiedCount: 0,
      markersCount: 0,
    };
    const isVerified = getMarkerVerificationStatus(m.confirmCount, m.rejectCount) === 'verified';
    const markerPts = (isVerified ? 10 : 2) + Math.min(5, Math.max(0, m.tipsCount || 0));
    current.points += markerPts;
    current.markersCount += 1;
    if (isVerified) current.verifiedCount += 1;
    byAuthor.set(key, current);
  });

  return Array.from(byAuthor.values()).sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    return b.verifiedCount - a.verifiedCount;
  });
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

// --- RFC-4180 CSV Marker Importer ---

const ALLOWED_CSV_CATEGORIES: readonly CommunityMarkerCategory[] = [
  'secret',
  'treasure',
  'mystery',
  'rare_vehicle',
  'container_poi',
];

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      // handled on \n or standalone
      if (text[i + 1] !== '\n') {
        row.push(field.trim());
        rows.push(row);
        row = [];
        field = '';
      }
    } else if (ch === '\n') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.length > 0));
}

export function parseImportedMarkersCsv(rawText: string): Array<{
  title: string;
  description: string;
  accessGuide?: string;
  imageUrl?: string;
  pinned?: boolean;
  category: CommunityMarkerCategory;
  x: number;
  z: number;
}> {
  const cleanedText = rawText.replace(/^\uFEFF/, '');
  const rows = parseCsvRows(cleanedText);
  if (rows.length === 0) {
    throw new Error('CSV file is empty.');
  }

  const firstLower = rows[0].map((c) => c.toLowerCase());
  const hasHeader =
    firstLower.includes('title') ||
    firstLower.includes('x') ||
    firstLower.includes('z') ||
    firstLower.includes('category');

  const headerMap: Record<string, number> = hasHeader
    ? Object.fromEntries(firstLower.map((h, i) => [h, i]))
    : {
        title: 0,
        category: 1,
        x: 2,
        z: 3,
        description: 4,
        accessguide: 5,
        imageurl: 6,
      };

  const dataRows = hasHeader ? rows.slice(1) : rows;
  const titleIdx = headerMap.title ?? 0;
  const catIdx = headerMap.category ?? 1;
  const xIdx = headerMap.x ?? 2;
  const zIdx = headerMap.z ?? 3;
  const descIdx = headerMap.description ?? 4;
  const guideIdx = headerMap.accessguide ?? headerMap.access_guide ?? headerMap.guide ?? 5;
  const imgIdx = headerMap.imageurl ?? headerMap.image_url ?? headerMap.image ?? 6;
  const pinnedIdx = headerMap.pinned ?? 7;

  const out: Array<{
    title: string;
    description: string;
    accessGuide?: string;
    imageUrl?: string;
    pinned?: boolean;
    category: CommunityMarkerCategory;
    x: number;
    z: number;
  }> = [];

  for (const cols of dataRows.slice(0, 150)) {
    const title = (cols[titleIdx] || '').trim().slice(0, 100);
    const x = Number(cols[xIdx]);
    const z = Number(cols[zIdx]);
    if (title.length < 2 || !Number.isFinite(x) || !Number.isFinite(z)) continue;

    const rawCat = (cols[catIdx] || '').trim().toLowerCase() as CommunityMarkerCategory;
    const category: CommunityMarkerCategory = ALLOWED_CSV_CATEGORIES.includes(rawCat)
      ? rawCat
      : 'secret';

    const accessGuide = (cols[guideIdx] || '').trim().slice(0, 500);
    const imageUrl = (cols[imgIdx] || '').trim().slice(0, 120000);
    const pinnedRaw = (cols[pinnedIdx] || '').trim().toLowerCase();

    out.push({
      title,
      description: (cols[descIdx] || '').trim().slice(0, 600),
      ...(accessGuide ? { accessGuide } : {}),
      ...(imageUrl ? { imageUrl } : {}),
      ...(pinnedRaw === 'true' || pinnedRaw === '1' || pinnedRaw === 'yes' ? { pinned: true } : {}),
      category,
      x: Math.round(Math.max(0, Math.min(10000, x)) * 100) / 100,
      z: Math.round(Math.max(0, Math.min(10000, z)) * 100) / 100,
    });
  }

  if (out.length === 0) {
    throw new Error('No valid CSV rows found. Expected columns: title, category, x, z, description.');
  }
  return out;
}

// --- Multi-Slot Ads Configuration (LocalStorage + Static Catalog fallback) ---

function sanitizePlacement(val: unknown): AdBannerPlacement {
  if (val === 'landing' || val === 'top_strip' || val === 'game_hub' || val === 'bottom_strip') {
    return val;
  }
  return 'bottom_strip';
}

export function normalizeAdSlotItem(raw: Partial<AdSlotItem>, fallbackIdx = 0): AdSlotItem {
  return {
    id:
      typeof raw.id === 'string' && raw.id.trim().length > 0
        ? raw.id.trim().slice(0, 40)
        : `ad_${Date.now().toString(36)}_${fallbackIdx}`,
    enabled: Boolean(raw.enabled),
    mode: raw.mode === 'adsense' ? 'adsense' : 'banner',
    placement: sanitizePlacement(raw.placement),
    title: typeof raw.title === 'string' ? raw.title.slice(0, 120) : '',
    imageUrl: typeof raw.imageUrl === 'string' ? raw.imageUrl.slice(0, 1000) : '',
    linkUrl: typeof raw.linkUrl === 'string' ? raw.linkUrl.slice(0, 1000) : '',
    adClient: typeof raw.adClient === 'string' ? raw.adClient.slice(0, 40) : '',
    adSlot: typeof raw.adSlot === 'string' ? raw.adSlot.slice(0, 40) : '',
    updatedAtMs: Number(raw.updatedAtMs) || 0,
  };
}

export function normalizeAdSlots(list: unknown): AdSlotItem[] {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, 12)
    .filter((item): item is Partial<AdSlotItem> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => normalizeAdSlotItem(item, idx));
}

export function adsConfigToSlotList(config: Partial<AdsConfig>): AdSlotItem[] {
  if (Array.isArray(config.ads) && config.ads.length > 0) {
    return normalizeAdSlots(config.ads);
  }
  const hasMeaningfulLegacy =
    Boolean(config.enabled) ||
    Boolean(config.title) ||
    Boolean(config.imageUrl) ||
    Boolean(config.adClient);
  if (!hasMeaningfulLegacy) return [];
  return [
    normalizeAdSlotItem({
      id: 'ad_primary',
      enabled: Boolean(config.enabled),
      mode: config.mode,
      placement: config.placement,
      title: config.title,
      imageUrl: config.imageUrl,
      linkUrl: config.linkUrl,
      adClient: config.adClient,
      adSlot: config.adSlot,
      updatedAtMs: config.updatedAtMs,
    }),
  ];
}

export function adSlotsToAdsConfig(slots: AdSlotItem[]): AdsConfig {
  const firstActive = slots.find((s) => s.enabled) || slots[0];
  if (!firstActive) {
    return {
      ...DEFAULT_ADS_CONFIG,
      ads: [],
      updatedAtMs: Date.now(),
    };
  }
  return {
    enabled: firstActive.enabled,
    mode: firstActive.mode,
    placement: firstActive.placement,
    title: firstActive.title,
    imageUrl: firstActive.imageUrl,
    linkUrl: firstActive.linkUrl,
    adClient: firstActive.adClient,
    adSlot: firstActive.adSlot,
    ads: slots.slice(0, 12),
    updatedAtMs: Date.now(),
  };
}

export function loadLocalAdSlots(): AdSlotItem[] {
  try {
    const storage = getStorage();
    if (!storage) return [];
    const listRaw = storage.getItem(LOCAL_ADS_LIST_KEY);
    if (listRaw) {
      return normalizeAdSlots(JSON.parse(listRaw));
    }
    const legacyRaw = storage.getItem(LOCAL_ADS_CONFIG_KEY);
    if (!legacyRaw) return [];
    const legacy = JSON.parse(legacyRaw) as Partial<AdsConfig>;
    return adsConfigToSlotList(legacy);
  } catch {
    return [];
  }
}

export function saveLocalAdSlots(slots: AdSlotItem[]): AdSlotItem[] {
  const normalized = normalizeAdSlots(slots).map((s) => ({
    ...s,
    updatedAtMs: s.updatedAtMs || Date.now(),
  }));
  try {
    const storage = getStorage();
    if (storage) {
      storage.setItem(LOCAL_ADS_LIST_KEY, JSON.stringify(normalized));
      storage.setItem(LOCAL_ADS_CONFIG_KEY, JSON.stringify(adSlotsToAdsConfig(normalized)));
    }
  } catch {
    // ignore storage errors
  }
  return normalized;
}

export function loadLocalAdsConfig(): AdsConfig {
  const slots = loadLocalAdSlots();
  if (slots.length > 0) {
    return adSlotsToAdsConfig(slots);
  }
  try {
    const storage = getStorage();
    if (!storage) return { ...DEFAULT_ADS_CONFIG };
    const raw = storage.getItem(LOCAL_ADS_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_ADS_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AdsConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      mode: parsed.mode === 'adsense' ? 'adsense' : 'banner',
      placement: sanitizePlacement(parsed.placement),
      title: typeof parsed.title === 'string' ? parsed.title.slice(0, 120) : '',
      imageUrl: typeof parsed.imageUrl === 'string' ? parsed.imageUrl.slice(0, 1000) : '',
      linkUrl: typeof parsed.linkUrl === 'string' ? parsed.linkUrl.slice(0, 1000) : '',
      adClient: typeof parsed.adClient === 'string' ? parsed.adClient.slice(0, 40) : '',
      adSlot: typeof parsed.adSlot === 'string' ? parsed.adSlot.slice(0, 40) : '',
      ads: Array.isArray(parsed.ads) ? normalizeAdSlots(parsed.ads) : [],
      updatedAtMs: Number(parsed.updatedAtMs) || 0,
    };
  } catch {
    return { ...DEFAULT_ADS_CONFIG };
  }
}

export function saveLocalAdsConfig(config: AdsConfig): AdsConfig {
  const slots = adsConfigToSlotList(config);
  const savedSlots = saveLocalAdSlots(slots);
  return {
    ...config,
    ads: savedSlots,
    updatedAtMs: Date.now(),
  };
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

// --- Game News & Events Feed (Static JSON + Local + Cloud merge) ---

const LOCAL_NEWS_ITEMS_KEY = 'multigame_news_items_v1';
const OWNER_GEMINI_KEY_STORAGE = 'owner_secret_gemini_key_v1';
const OWNER_GITHUB_CONFIG_STORAGE = 'owner_secret_github_sync_v1';
const OWNER_GITHUB_PAT_STORAGE = 'owner_secret_github_pat_v1';

const VALID_NEWS_CATEGORIES: readonly NewsCategory[] = [
  'update',
  'event',
  'promo',
  'secret',
  'guide',
];

function normalizeLocalizedMap(raw: unknown, fallbackStr = ''): LocalizedTextMap {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const en = typeof obj.en === 'string' && obj.en.trim() ? obj.en.trim().slice(0, 500) : fallbackStr;
  const ar = typeof obj.ar === 'string' && obj.ar.trim() ? obj.ar.trim().slice(0, 500) : en;
  const out: LocalizedTextMap = { en, ar };
  if (typeof obj.fr === 'string' && obj.fr.trim()) out.fr = obj.fr.trim().slice(0, 500);
  if (typeof obj.es === 'string' && obj.es.trim()) out.es = obj.es.trim().slice(0, 500);
  if (typeof obj.tr === 'string' && obj.tr.trim()) out.tr = obj.tr.trim().slice(0, 500);
  return out;
}

export function normalizeNewsItem(raw: Partial<GameNewsItem>, idx = 0): GameNewsItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const title = normalizeLocalizedMap(raw.title);
  const summary = normalizeLocalizedMap(raw.summary);
  if (!title.en && !title.ar) return null;

  const category: NewsCategory = VALID_NEWS_CATEGORIES.includes(raw.category as NewsCategory)
    ? (raw.category as NewsCategory)
    : 'update';

  const safeImageUrl =
    typeof raw.imageUrl === 'string' && /^(https?:\/\/|\.\/)/i.test(raw.imageUrl.trim()) && !raw.imageUrl.includes('..')
      ? raw.imageUrl.trim().slice(0, 1000)
      : '';
  const safeLinkUrl =
    typeof raw.linkUrl === 'string' && /^https?:\/\//i.test(raw.linkUrl.trim())
      ? raw.linkUrl.trim().slice(0, 1000)
      : '';

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().slice(0, 60)
        : `news_${Date.now().toString(36)}_${idx}`,
    gameId: typeof raw.gameId === 'string' && raw.gameId.trim() ? raw.gameId.trim().slice(0, 40) : 'gta6',
    category,
    title,
    summary,
    ...(safeImageUrl ? { imageUrl: safeImageUrl } : {}),
    ...(safeLinkUrl ? { linkUrl: safeLinkUrl } : {}),
    publishedAt:
      typeof raw.publishedAt === 'string' && raw.publishedAt.trim()
        ? raw.publishedAt.trim().slice(0, 40)
        : new Date().toISOString().slice(0, 10),
    ...(raw.pinned ? { pinned: true } : {}),
    ...(raw.aiGenerated ? { aiGenerated: true } : {}),
    ...(raw.sourceScope ? { sourceScope: raw.sourceScope } : {}),
  };
}

export async function fetchStaticNewsFeed(): Promise<GameNewsItem[]> {
  if (typeof fetch !== 'function') {
    return (await readMeshCache<GameNewsItem[]>('static_news_feed')) || [];
  }
  try {
    const res = await fetch(resolveRelativeAssetUrl('./data/news.json'), { cache: 'no-cache' });
    if (!res.ok) {
      return (await readMeshCache<GameNewsItem[]>('static_news_feed')) || [];
    }
    const json = (await res.json()) as Partial<StaticNewsFile>;
    if (!json || !Array.isArray(json.items)) {
      return (await readMeshCache<GameNewsItem[]>('static_news_feed')) || [];
    }
    const items = json.items
      .map((item, idx) => normalizeNewsItem({ ...item, sourceScope: 'static' }, idx))
      .filter((x): x is GameNewsItem => Boolean(x));
    void writeMeshCache('static_news_feed', items);
    return items;
  } catch {
    return (await readMeshCache<GameNewsItem[]>('static_news_feed')) || [];
  }
}

export function loadLocalNewsItems(): GameNewsItem[] {
  try {
    const storage = getStorage();
    if (!storage) return [];
    const raw = storage.getItem(LOCAL_NEWS_ITEMS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item, idx) => normalizeNewsItem({ ...item, sourceScope: 'local' }, idx))
      .filter((x): x is GameNewsItem => Boolean(x));
  } catch {
    return [];
  }
}

export function saveLocalNewsItems(items: GameNewsItem[]): GameNewsItem[] {
  const normalized = items
    .slice(0, 40)
    .map((item, idx) => normalizeNewsItem(item, idx))
    .filter((x): x is GameNewsItem => Boolean(x));
  try {
    const storage = getStorage();
    if (storage) {
      storage.setItem(LOCAL_NEWS_ITEMS_KEY, JSON.stringify(normalized));
    }
  } catch {
    // ignore storage errors
  }
  return normalized;
}

export function mergeNewsItems(
  staticItems: GameNewsItem[],
  cloudItems: GameNewsItem[],
  localItems: GameNewsItem[],
): GameNewsItem[] {
  const byId = new Map<string, GameNewsItem>();
  staticItems.forEach((n) => byId.set(n.id, { ...n, sourceScope: 'static' }));
  cloudItems.forEach((n) => byId.set(n.id, { ...n, sourceScope: 'cloud' }));
  localItems.forEach((n) => byId.set(n.id, { ...n, sourceScope: 'local' }));

  return Array.from(byId.values()).sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return String(b.publishedAt || '').localeCompare(String(a.publishedAt || ''));
  });
}

export function buildStaticNewsJson(items: GameNewsItem[]): string {
  const payload: StaticNewsFile = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    items: items.slice(0, 40).map((item) => ({
      id: item.id,
      gameId: item.gameId,
      category: item.category,
      title: item.title,
      summary: item.summary,
      ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
      ...(item.linkUrl ? { linkUrl: item.linkUrl } : {}),
      publishedAt: item.publishedAt,
      ...(item.pinned ? { pinned: true } : {}),
      ...(item.aiGenerated ? { aiGenerated: true } : {}),
    })),
  };
  return JSON.stringify(payload, null, 2);
}

// --- Owner-Only Local Browser Secret Vault (Never included in public exports or resets) ---

export function loadOwnerGeminiKey(): string {
  try {
    return getStorage()?.getItem(OWNER_GEMINI_KEY_STORAGE)?.trim() || '';
  } catch {
    return '';
  }
}

export function saveOwnerGeminiKey(apiKey: string): void {
  try {
    const storage = getStorage();
    if (!storage) return;
    const trimmed = apiKey.trim();
    if (!trimmed) {
      storage.removeItem(OWNER_GEMINI_KEY_STORAGE);
    } else {
      storage.setItem(OWNER_GEMINI_KEY_STORAGE, trimmed);
    }
  } catch {
    // ignore storage errors
  }
}

export const DEFAULT_GITHUB_SYNC_SETTINGS: GitHubSyncSettings = {
  owner: 'Jafar20gg',
  repo: 'GTA6',
  branch: 'main',
  autoSyncOnSave: true,
};

export function loadOwnerGitHubConfig(): GitHubSyncSettings {
  try {
    const raw = getStorage()?.getItem(OWNER_GITHUB_CONFIG_STORAGE);
    if (!raw) return { ...DEFAULT_GITHUB_SYNC_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GitHubSyncSettings>;
    return {
      owner: typeof parsed.owner === 'string' && parsed.owner.trim() ? parsed.owner.trim() : DEFAULT_GITHUB_SYNC_SETTINGS.owner,
      repo: typeof parsed.repo === 'string' && parsed.repo.trim() ? parsed.repo.trim() : DEFAULT_GITHUB_SYNC_SETTINGS.repo,
      branch: typeof parsed.branch === 'string' && parsed.branch.trim() ? parsed.branch.trim() : DEFAULT_GITHUB_SYNC_SETTINGS.branch,
      autoSyncOnSave: parsed.autoSyncOnSave !== false,
    };
  } catch {
    return { ...DEFAULT_GITHUB_SYNC_SETTINGS };
  }
}

export function saveOwnerGitHubConfig(cfg: GitHubSyncSettings): void {
  try {
    getStorage()?.setItem(OWNER_GITHUB_CONFIG_STORAGE, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

export function loadOwnerGitHubToken(): string {
  try {
    return getStorage()?.getItem(OWNER_GITHUB_PAT_STORAGE)?.trim() || '';
  } catch {
    return '';
  }
}

export function saveOwnerGitHubToken(token: string): void {
  try {
    const storage = getStorage();
    if (!storage) return;
    const trimmed = token.trim();
    if (!trimmed) {
      storage.removeItem(OWNER_GITHUB_PAT_STORAGE);
    } else {
      storage.setItem(OWNER_GITHUB_PAT_STORAGE, trimmed);
    }
  } catch {
    // ignore
  }
}

export function clearOwnerSecrets(): void {
  try {
    const storage = getStorage();
    if (!storage) return;
    storage.removeItem(OWNER_GEMINI_KEY_STORAGE);
    storage.removeItem(OWNER_GITHUB_PAT_STORAGE);
  } catch {
    // ignore
  }
}

// --- Scoped Community Q&A Hub Persistence (Isolated per Game) ---

export function loadLocalGameQuestions(gameId: string): GameQuestionRecord[] {
  const list = loadScopedJson<GameQuestionRecord[]>(gameId, 'portal', 'questions', []);
  return Array.isArray(list) ? list : [];
}

export function addVisitorQuestion(params: {
  gameId: string;
  question: string;
  authorName?: string;
  authorUid?: string;
}): GameQuestionRecord {
  const existing = loadLocalGameQuestions(params.gameId);
  const now = Date.now();
  const entry: GameQuestionRecord = {
    id: `q_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    gameId: params.gameId,
    question: params.question.trim().slice(0, 320),
    authorUid: params.authorUid || getOrCreateVisitorUid(),
    authorName: (params.authorName || '').trim().slice(0, 40) || 'Explorer',
    answers: [],
    helpfulCount: 0,
    createdAtMs: now,
    updatedAtMs: now,
    sourceScope: 'local',
  };
  saveScopedJson(params.gameId, 'portal', 'questions', [entry, ...existing].slice(0, 80));
  return entry;
}

export function addAnswerToLocalQuestion(params: {
  gameId: string;
  questionId: string;
  text: string;
  authorName?: string;
  authorUid?: string;
  isVerified?: boolean;
  isAiAssisted?: boolean;
}): GameQuestionRecord[] {
  const existing = loadLocalGameQuestions(params.gameId);
  const now = Date.now();
  const next = existing.map((q) => {
    if (q.id !== params.questionId) return q;
    return {
      ...q,
      updatedAtMs: now,
      answers: [
        ...q.answers,
        {
          id: `ans_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          text: params.text.trim().slice(0, 900),
          authorUid: params.authorUid || getOrCreateVisitorUid(),
          authorName: (params.authorName || '').trim().slice(0, 40) || 'Explorer',
          isVerified: Boolean(params.isVerified),
          isAiAssisted: Boolean(params.isAiAssisted),
          createdAtMs: now,
        },
      ],
    };
  });
  saveScopedJson(params.gameId, 'portal', 'questions', next);
  return next;
}

export function mergeGameQuestions(
  staticQuestions: GameQuestionRecord[],
  cloudQuestions: GameQuestionRecord[],
  localQuestions: GameQuestionRecord[],
): GameQuestionRecord[] {
  const map = new Map<string, GameQuestionRecord>();
  staticQuestions.forEach((q) => map.set(q.id, { ...q, sourceScope: 'static' }));
  cloudQuestions.forEach((q) => map.set(q.id, { ...q, sourceScope: 'cloud' }));
  localQuestions.forEach((q) => {
    const prev = map.get(q.id);
    if (!prev) {
      map.set(q.id, { ...q, sourceScope: 'local' });
    } else if (q.answers.length > prev.answers.length) {
      map.set(q.id, { ...prev, answers: q.answers, updatedAtMs: Math.max(prev.updatedAtMs, q.updatedAtMs) });
    }
  });
  return Array.from(map.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}


