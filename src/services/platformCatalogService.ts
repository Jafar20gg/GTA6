import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db } from '../firebase';
import {
  CommunityMarkerCategory,
  CommunityMarkerRecord,
  ExploreMapConfig,
  GameDefinition,
  MapSourceType,
  StaticGamesCatalogFile,
  StaticMapFile,
} from '../types/multigame';
import { handleFirestoreError, OperationType } from './communityMarkersService';
import {
  getCachedMapBlobUrl,
  PreparedUploadedImage,
  reassembleChunksToObjectUrl,
} from './mapImageService';
import { getStaticMapJsonPath, resolveRelativeAssetUrl } from './staticDataService';

const LOCAL_GAME_ORDER_KEY = 'multigame_local_game_order_v1';

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (
    val &&
    typeof val === 'object' &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

export function slugifyId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  const base = cleaned || fallbackPrefix;
  return `${base}_${Math.random().toString(36).slice(2, 7)}`.slice(0, 40);
}

export function loadLocalGameOrder(): string[] {
  try {
    const storage =
      typeof window !== 'undefined' && window.localStorage
        ? window.localStorage
        : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
    if (!storage) return [];
    const raw = storage.getItem(LOCAL_GAME_ORDER_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveLocalGameOrder(order: string[]): void {
  try {
    const storage =
      typeof window !== 'undefined' && window.localStorage
        ? window.localStorage
        : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
    if (!storage) return;
    storage.setItem(LOCAL_GAME_ORDER_KEY, JSON.stringify(order.slice(0, 100)));
  } catch {
    // ignore storage errors
  }
}

export function subscribeToCustomGames(
  onUpdate: (games: GameDefinition[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const path = 'custom_games';
  const q = query(collection(db, path), limit(100));

  return onSnapshot(
    q,
    (snap) => {
      const list: GameDefinition[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        list.push({
          id: String(d.gameId || docSnap.id),
          name: String(d.name || 'Custom Game'),
          nameAr: String(d.nameAr || d.name || 'لعبة مخصصة'),
          shortName: String(d.shortName || d.name || 'Game'),
          badgeText: String(d.badgeText || 'Map'),
          description: String(d.description || ''),
          descriptionAr: String(d.descriptionAr || ''),
          accentColor: String(d.accentColor || '#fbbf24'),
          sortOrder: Number.isFinite(Number(d.sortOrder)) ? Number(d.sortOrder) : 50,
          isBuiltIn: false,
          authorUid: String(d.authorUid || ''),
          mode: 'community_explore',
          storageNamespace: `game_${String(d.gameId || docSnap.id)}`,
          maps: [],
        });
      });
      list.sort((a, b) => (a.sortOrder ?? 50) - (b.sortOrder ?? 50));
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribeToCustomMaps(
  onUpdate: (maps: ExploreMapConfig[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const path = 'custom_maps';
  const q = query(collection(db, path), limit(200));

  return onSnapshot(
    q,
    (snap) => {
      const list: ExploreMapConfig[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const sourceType = (d.sourceType as MapSourceType) || 'image_url';
        const sourceUrl = String(d.sourceUrl || '');
        list.push({
          mapId: String(d.mapId || docSnap.id),
          gameId: String(d.gameId || 'gta6'),
          name: String(d.name || 'Custom Map'),
          nameAr: String(d.nameAr || d.name || 'خريطة مخصصة'),
          description: String(d.description || ''),
          descriptionAr: String(d.descriptionAr || ''),
          sourceType,
          sourceUrl,
          imageUrl: sourceUrl,
          coordWidth: Number(d.coordWidth) || 5000,
          coordHeight: Number(d.coordHeight) || 5000,
          minZoom: Number.isFinite(Number(d.minZoom)) ? Number(d.minZoom) : -3,
          maxNativeZoom: Number.isFinite(Number(d.maxNativeZoom)) ? Number(d.maxNativeZoom) : 4,
          maxZoom: Number.isFinite(Number(d.maxZoom)) ? Number(d.maxZoom) : 6,
          tileSize: Number.isFinite(Number(d.tileSize)) ? Number(d.tileSize) : 256,
          chunkCount: Number(d.chunkCount) || 0,
          mimeType: String(d.mimeType || 'image/jpeg'),
          isCustom: true,
          authorUid: String(d.authorUid || ''),
          updatedAtMs: toMillis(d.updatedAt),
        });
      });
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribeToCatalogOrder(
  onUpdate: (order: string[]) => void,
): () => void {
  const ref = doc(db, 'platform_config', 'catalog');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(loadLocalGameOrder());
        return;
      }
      const raw = snap.data()?.gameOrder;
      if (Array.isArray(raw)) {
        const cleaned = raw.filter((x): x is string => typeof x === 'string');
        saveLocalGameOrder(cleaned);
        onUpdate(cleaned);
      }
    },
    () => {
      // Fallback gracefully to local ordering if offline or rule prevents read
      onUpdate(loadLocalGameOrder());
    },
  );
}

export async function saveCatalogGameOrder(
  gameOrder: string[],
  user: User | null,
): Promise<{ cloudSaved: boolean }> {
  const cleaned = gameOrder.slice(0, 100);
  saveLocalGameOrder(cleaned);

  if (!user || user.email !== 'jafar20gg@gmail.com') {
    return { cloudSaved: false };
  }

  const path = 'platform_config/catalog';
  try {
    await setDoc(doc(db, 'platform_config', 'catalog'), {
      gameOrder: cleaned,
      updatedBy: user.uid,
      updatedAt: serverTimestamp(),
    });
    return { cloudSaved: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface SaveCustomGameInput {
  gameId?: string;
  name: string;
  nameAr: string;
  shortName: string;
  badgeText: string;
  description: string;
  descriptionAr: string;
  accentColor: string;
  sortOrder: number;
}

export async function saveCustomGame(
  input: SaveCustomGameInput,
  user: User,
): Promise<string> {
  const isEdit = Boolean(input.gameId);
  const gameId = input.gameId || slugifyId(input.name, 'game');
  const path = `custom_games/${gameId}`;

  try {
    if (isEdit) {
      const existingSnap = await getDoc(doc(db, 'custom_games', gameId));
      if (!existingSnap.exists()) {
        throw new Error('Game not found.');
      }
      const existing = existingSnap.data();
      await setDoc(doc(db, 'custom_games', gameId), {
        gameId,
        name: input.name.trim().slice(0, 80),
        nameAr: (input.nameAr || input.name).trim().slice(0, 80),
        shortName: (input.shortName || input.name).trim().slice(0, 30),
        badgeText: (input.badgeText || 'Map').trim().slice(0, 24),
        description: input.description.trim().slice(0, 300),
        descriptionAr: input.descriptionAr.trim().slice(0, 300),
        accentColor: /^#[0-9a-fA-F]{3,8}$/.test(input.accentColor) ? input.accentColor : '#fbbf24',
        sortOrder: Math.max(0, Math.min(10000, Math.round(input.sortOrder))),
        authorUid: existing.authorUid,
        createdAt: existing.createdAt,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'custom_games', gameId), {
        gameId,
        name: input.name.trim().slice(0, 80),
        nameAr: (input.nameAr || input.name).trim().slice(0, 80),
        shortName: (input.shortName || input.name).trim().slice(0, 30),
        badgeText: (input.badgeText || 'Map').trim().slice(0, 24),
        description: input.description.trim().slice(0, 300),
        descriptionAr: input.descriptionAr.trim().slice(0, 300),
        accentColor: /^#[0-9a-fA-F]{3,8}$/.test(input.accentColor) ? input.accentColor : '#fbbf24',
        sortOrder: Math.max(0, Math.min(10000, Math.round(input.sortOrder))),
        authorUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return gameId;
  } catch (error) {
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteCustomGame(gameId: string): Promise<void> {
  const path = `custom_games/${gameId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'custom_games', gameId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface CreateExternalMapInput {
  gameId: string;
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  sourceType: 'image_url' | 'xyz_tiles';
  sourceUrl: string;
  coordWidth: number;
  coordHeight: number;
  minZoom: number;
  maxNativeZoom: number;
  maxZoom: number;
  tileSize: number;
}

export async function createExternalCustomMap(
  input: CreateExternalMapInput,
  user: User,
): Promise<string> {
  const mapId = slugifyId(input.name, 'map');
  const path = `custom_maps/${mapId}`;

  try {
    await setDoc(doc(db, 'custom_maps', mapId), {
      mapId,
      gameId: input.gameId,
      name: input.name.trim().slice(0, 80),
      nameAr: (input.nameAr || input.name).trim().slice(0, 80),
      description: input.description.trim().slice(0, 300),
      descriptionAr: input.descriptionAr.trim().slice(0, 300),
      sourceType: input.sourceType,
      sourceUrl: input.sourceUrl.trim().slice(0, 1000),
      coordWidth: Math.max(100, Math.min(10000, Math.round(input.coordWidth))),
      coordHeight: Math.max(100, Math.min(10000, Math.round(input.coordHeight))),
      minZoom: Math.max(-6, Math.min(4, Math.round(input.minZoom))),
      maxNativeZoom: Math.max(0, Math.min(22, Math.round(input.maxNativeZoom))),
      maxZoom: Math.max(0, Math.min(22, Math.round(input.maxZoom))),
      tileSize: Math.max(128, Math.min(1024, Math.round(input.tileSize))),
      chunkCount: 0,
      mimeType: '',
      authorUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return mapId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface CreateUploadedMapInput {
  gameId: string;
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  prepared: PreparedUploadedImage;
}

export async function createUploadedCustomMap(
  input: CreateUploadedMapInput,
  user: User,
): Promise<string> {
  const mapId = slugifyId(input.name, 'upmap');
  const path = `custom_maps/${mapId}`;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'custom_maps', mapId), {
      mapId,
      gameId: input.gameId,
      name: input.name.trim().slice(0, 80),
      nameAr: (input.nameAr || input.name).trim().slice(0, 80),
      description: input.description.trim().slice(0, 300),
      descriptionAr: input.descriptionAr.trim().slice(0, 300),
      sourceType: 'uploaded_image',
      sourceUrl: '',
      coordWidth: input.prepared.coordWidth,
      coordHeight: input.prepared.coordHeight,
      minZoom: -4,
      maxNativeZoom: 3,
      maxZoom: 4,
      tileSize: 256,
      chunkCount: input.prepared.chunks.length,
      mimeType: input.prepared.mimeType,
      authorUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    input.prepared.chunks.forEach((chunkData, idx) => {
      const chunkId = `chunk_${String(idx).padStart(2, '0')}`;
      batch.set(doc(db, 'custom_maps', mapId, 'chunks', chunkId), {
        mapId,
        index: idx,
        data: chunkData,
        authorUid: user.uid,
      });
    });

    await batch.commit();
    return mapId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCustomMap(mapId: string): Promise<void> {
  const path = `custom_maps/${mapId}`;
  try {
    const chunksSnap = await getDocs(
      query(collection(db, 'custom_maps', mapId, 'chunks'), limit(30)),
    );
    const batch = writeBatch(db);
    chunksSnap.forEach((c) => {
      batch.delete(c.ref);
    });
    batch.delete(doc(db, 'custom_maps', mapId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function resolveMapRenderUrl(mapConfig: ExploreMapConfig): Promise<string> {
  if (mapConfig.sourceType === 'uploaded_image') {
    const direct = mapConfig.sourceUrl || mapConfig.imageUrl;
    if (direct && (direct.startsWith('data:') || direct.startsWith('blob:'))) {
      return direct;
    }
  }

  if (mapConfig.sourceType !== 'uploaded_image') {
    return resolveRelativeAssetUrl(mapConfig.sourceUrl || mapConfig.imageUrl);
  }

  const cacheKey = `${mapConfig.mapId}_${mapConfig.updatedAtMs || 0}`;
  const cached = getCachedMapBlobUrl(cacheKey);
  if (cached) return cached;

  const path = `custom_maps/${mapConfig.mapId}/chunks`;
  try {
    const snap = await getDocs(
      query(collection(db, 'custom_maps', mapConfig.mapId, 'chunks'), limit(24)),
    );
    const chunks: Array<{ index: number; data: string }> = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      chunks.push({
        index: Number(d.index) || 0,
        data: String(d.data || ''),
      });
    });
    chunks.sort((a, b) => a.index - b.index);
    if (chunks.length === 0) {
      throw new Error('Map image data not found in cloud.');
    }
    return reassembleChunksToObjectUrl(
      cacheKey,
      chunks.map((c) => c.data),
      mapConfig.mimeType || 'image/jpeg',
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface MarkerExportBundle {
  schemaVersion: 1;
  exportedAt: string;
  gameId: string;
  mapId: string;
  markers: Array<{
    title: string;
    description: string;
    accessGuide?: string;
    imageUrl?: string;
    pinned?: boolean;
    category: CommunityMarkerCategory;
    x: number;
    z: number;
  }>;
}

export function buildMarkersExportJson(
  gameId: string,
  mapId: string,
  markers: CommunityMarkerRecord[],
): string {
  const payload: MarkerExportBundle = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    gameId,
    mapId,
    markers: markers.map((m) => ({
      title: m.title,
      description: m.description,
      ...(m.accessGuide ? { accessGuide: m.accessGuide } : {}),
      ...(m.imageUrl ? { imageUrl: m.imageUrl } : {}),
      ...(m.pinned ? { pinned: true } : {}),
      category: m.category,
      x: m.x,
      z: m.z,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function buildStaticGamesCatalogJson(
  games: GameDefinition[],
  gameOrder: string[],
  adsConfig?: import('../types/multigame').AdsConfig,
): string {
  const payload: StaticGamesCatalogFile = {
    schemaVersion: 1,
    gameOrder: gameOrder.length > 0 ? gameOrder : games.map((g) => g.id),
    games: games.map((g, idx) => ({
      id: g.id,
      name: g.name,
      nameAr: g.nameAr,
      shortName: g.shortName,
      badgeText: g.badgeText,
      description: g.description || '',
      descriptionAr: g.descriptionAr || '',
      accentColor: g.accentColor || (g.mode === 'tactical_fcs' ? '#38bdf8' : '#fbbf24'),
      sortOrder: idx,
      isBuiltIn: Boolean(g.isBuiltIn),
      mode: g.mode,
      storageNamespace: g.storageNamespace,
      ...(g.maps
        ? {
            maps: g.maps.map((m) => ({
              gameId: m.gameId,
              mapId: m.mapId,
              name: m.name,
              nameAr: m.nameAr,
              dataFile: getStaticMapJsonPath(m.gameId, m.mapId, m.dataFile),
              sourceType: m.sourceType || 'image_url',
              imageUrl: m.sourceUrl || m.imageUrl,
              sourceUrl: m.sourceUrl || m.imageUrl,
              coordWidth: m.coordWidth,
              coordHeight: m.coordHeight,
              ...(m.minZoom !== undefined ? { minZoom: m.minZoom } : {}),
              ...(m.maxNativeZoom !== undefined ? { maxNativeZoom: m.maxNativeZoom } : {}),
              ...(m.maxZoom !== undefined ? { maxZoom: m.maxZoom } : {}),
              ...(m.tileSize !== undefined ? { tileSize: m.tileSize } : {}),
              description: m.description,
              descriptionAr: m.descriptionAr,
            })),
          }
        : {}),
    })),
    ...(adsConfig ? { adsConfig } : {}),
  };
  return JSON.stringify(payload, null, 2);
}

export function buildStaticMapFileJson(
  mapConfig: ExploreMapConfig,
  markers: CommunityMarkerRecord[],
): string {
  const payload: StaticMapFile = {
    schemaVersion: 1,
    gameId: mapConfig.gameId,
    mapId: mapConfig.mapId,
    mapConfig: {
      gameId: mapConfig.gameId,
      mapId: mapConfig.mapId,
      name: mapConfig.name,
      nameAr: mapConfig.nameAr,
      dataFile: getStaticMapJsonPath(mapConfig.gameId, mapConfig.mapId, mapConfig.dataFile),
      sourceType: mapConfig.sourceType || 'image_url',
      imageUrl: mapConfig.sourceUrl || mapConfig.imageUrl,
      sourceUrl: mapConfig.sourceUrl || mapConfig.imageUrl,
      coordWidth: mapConfig.coordWidth,
      coordHeight: mapConfig.coordHeight,
      ...(mapConfig.minZoom !== undefined ? { minZoom: mapConfig.minZoom } : {}),
      ...(mapConfig.maxNativeZoom !== undefined ? { maxNativeZoom: mapConfig.maxNativeZoom } : {}),
      ...(mapConfig.maxZoom !== undefined ? { maxZoom: mapConfig.maxZoom } : {}),
      ...(mapConfig.tileSize !== undefined ? { tileSize: mapConfig.tileSize } : {}),
      description: mapConfig.description,
      descriptionAr: mapConfig.descriptionAr,
    },
    markers: markers.map((m) => ({
      id: m.id,
      gameId: mapConfig.gameId,
      mapId: mapConfig.mapId,
      title: m.title,
      description: m.description,
      ...(m.accessGuide ? { accessGuide: m.accessGuide } : {}),
      ...(m.imageUrl ? { imageUrl: m.imageUrl } : {}),
      ...(m.pinned ? { pinned: true } : {}),
      ...(m.tipsCount ? { tipsCount: m.tipsCount } : {}),
      category: m.category,
      x: m.x,
      z: m.z,
      authorUid: m.authorUid,
      authorName: m.authorName,
      confirmCount: m.confirmCount,
      rejectCount: m.rejectCount,
      createdAtMs: m.createdAtMs,
      updatedAtMs: m.updatedAtMs,
      sourceScope: 'static',
    })),
  };
  return JSON.stringify(payload, null, 2);
}

const ALLOWED_CATEGORIES: readonly CommunityMarkerCategory[] = [
  'secret',
  'treasure',
  'mystery',
  'rare_vehicle',
  'container_poi',
];

export function parseImportedMarkersJson(
  rawText: string,
): Array<{
  title: string;
  description: string;
  accessGuide?: string;
  imageUrl?: string;
  pinned?: boolean;
  category: CommunityMarkerCategory;
  x: number;
  z: number;
}> {
  const parsed = JSON.parse(rawText);
  const rawList = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray(parsed.markers)
    ? parsed.markers
    : null;

  if (!rawList) {
    throw new Error('Invalid JSON structure: expected a markers array.');
  }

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

  for (const item of rawList.slice(0, 150)) {
    if (!item || typeof item !== 'object') continue;
    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 100) : '';
    const x = Number(item.x);
    const z = Number(item.z);
    if (title.length < 2 || !Number.isFinite(x) || !Number.isFinite(z)) continue;

    const category = ALLOWED_CATEGORIES.includes(item.category as CommunityMarkerCategory)
      ? (item.category as CommunityMarkerCategory)
      : 'secret';

    out.push({
      title,
      description: typeof item.description === 'string' ? item.description.trim().slice(0, 600) : '',
      ...(typeof item.accessGuide === 'string' && item.accessGuide.trim()
        ? { accessGuide: item.accessGuide.trim().slice(0, 500) }
        : {}),
      ...(typeof item.imageUrl === 'string' && item.imageUrl.trim()
        ? { imageUrl: item.imageUrl.trim().slice(0, 120000) }
        : {}),
      ...(item.pinned ? { pinned: true } : {}),
      category,
      x: Math.round(Math.max(0, Math.min(10000, x)) * 100) / 100,
      z: Math.round(Math.max(0, Math.min(10000, z)) * 100) / 100,
    });
  }

  if (out.length === 0) {
    throw new Error('No valid markers found in the imported file.');
  }

  return out;
}

/**
 * Safely extracts validated Google AdSense client (`ca-pub-...`) and numeric slot ID
 * from either raw IDs or a pasted AdSense `<ins>` snippet without allowing HTML injection.
 */
export function parseAdSenseSnippet(rawText: string): { adClient: string; adSlot: string } | null {
  const clientMatch = rawText.match(/ca-pub-[0-9]{10,20}/i);
  const slotMatch =
    rawText.match(/data-ad-slot=["']?([0-9]{6,20})["']?/i) ||
    rawText.match(/\b([0-9]{8,16})\b/);
  if (!clientMatch && !slotMatch) return null;
  return {
    adClient: clientMatch ? clientMatch[0] : '',
    adSlot: slotMatch ? slotMatch[1] : '',
  };
}

export function subscribeToAdsConfig(
  onUpdate: (config: import('../types/multigame').AdsConfig) => void,
): () => void {
  const ref = doc(db, 'platform_config', 'ads');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      onUpdate({
        enabled: Boolean(d.enabled),
        mode: d.mode === 'adsense' ? 'adsense' : 'banner',
        placement:
          d.placement === 'top_strip' || d.placement === 'game_hub'
            ? d.placement
            : 'bottom_strip',
        title: typeof d.title === 'string' ? d.title : '',
        imageUrl: typeof d.imageUrl === 'string' ? d.imageUrl : '',
        linkUrl: typeof d.linkUrl === 'string' ? d.linkUrl : '',
        adClient: typeof d.adClient === 'string' ? d.adClient : '',
        adSlot: typeof d.adSlot === 'string' ? d.adSlot : '',
        updatedAtMs: toMillis(d.updatedAt),
      });
    },
    () => {
      // Fallback silently to local/static ads config
    },
  );
}

export async function saveAdsConfigToCloud(
  config: import('../types/multigame').AdsConfig,
  user: User | null,
): Promise<{ cloudSaved: boolean }> {
  if (!user || !user.email || user.email.toLowerCase() !== 'jafar20gg@gmail.com') {
    return { cloudSaved: false };
  }
  const path = 'platform_config/ads';
  try {
    await setDoc(doc(db, 'platform_config', 'ads'), {
      enabled: Boolean(config.enabled),
      mode: config.mode === 'adsense' ? 'adsense' : 'banner',
      placement:
        config.placement === 'top_strip' || config.placement === 'game_hub'
          ? config.placement
          : 'bottom_strip',
      title: (config.title || '').trim().slice(0, 120),
      imageUrl: (config.imageUrl || '').trim().slice(0, 1000),
      linkUrl: (config.linkUrl || '').trim().slice(0, 1000),
      adClient: (config.adClient || '').trim().slice(0, 40),
      adSlot: (config.adSlot || '').trim().slice(0, 40),
      updatedBy: user.uid,
      updatedAt: serverTimestamp(),
    });
    return { cloudSaved: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

