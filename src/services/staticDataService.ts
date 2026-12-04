import { BACKEND_CONFIG } from '../config/backendConfig';
import {
  CommunityMarkerCategory,
  CommunityMarkerRecord,
  ExploreMapConfig,
  GameDefinition,
  StaticGamesCatalogFile,
  StaticMapFile,
  VoteChoice,
} from '../types/multigame';
import { loadScopedJson, saveScopedJson } from './gameIsolation';

const LOCAL_CUSTOM_GAMES_KEY = 'multigame_local_custom_games_v1';
const LOCAL_CUSTOM_MAPS_KEY = 'multigame_local_custom_maps_v1';
const LOCAL_VISITOR_ID_KEY = 'multigame_visitor_uid_v1';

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

export function importVisitorMarkersBatch(
  gameId: string,
  mapId: string,
  items: Array<{
    title: string;
    description: string;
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
): { nextVote: VoteChoice | null; allVotes: Record<string, VoteChoice>; prevVote: VoteChoice | null } {
  const current = loadVisitorVotes(gameId, mapId);
  const prevVote = current[markerId] || null;
  const updated = { ...current };
  let nextVote: VoteChoice | null = choice;

  if (prevVote === choice) {
    delete updated[markerId];
    nextVote = null;
  } else {
    updated[markerId] = choice;
  }

  saveScopedJson(gameId, mapId, 'visitor_votes', updated);
  return { nextVote, allVotes: updated, prevVote };
}

/**
 * Merges base static markers, cloud/Supabase markers, and local visitor markers
 * without duplicate IDs, and applies local visitor votes onto static/local items.
 */
export function mergeMapMarkers(
  staticMarkers: CommunityMarkerRecord[],
  cloudMarkers: CommunityMarkerRecord[],
  visitorMarkers: CommunityMarkerRecord[],
  visitorVotes: Record<string, VoteChoice>,
): CommunityMarkerRecord[] {
  const byId = new Map<string, CommunityMarkerRecord>();

  staticMarkers.forEach((m) => {
    byId.set(m.id, { ...m, sourceScope: 'static' });
  });

  cloudMarkers.forEach((m) => {
    byId.set(m.id, { ...m, sourceScope: m.sourceScope || 'cloud' });
  });

  visitorMarkers.forEach((m) => {
    if (!byId.has(m.id)) {
      byId.set(m.id, { ...m, sourceScope: 'local' });
    }
  });

  const merged = Array.from(byId.values()).map((m) => {
    // Cloud markers already persist votes on Firestore unless offline;
    // static and local visitor markers add the local visitor's vote immediately.
    if (m.sourceScope === 'cloud') return m;
    const localVote = visitorVotes[m.id];
    if (!localVote) return m;
    return {
      ...m,
      confirmCount: m.confirmCount + (localVote === 'confirm' ? 1 : 0),
      rejectCount: m.rejectCount + (localVote === 'reject' ? 1 : 0),
    };
  });

  merged.sort((a, b) => b.createdAtMs - a.createdAtMs);
  return merged;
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
