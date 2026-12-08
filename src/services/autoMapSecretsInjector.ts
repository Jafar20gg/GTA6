import type {
  CommunityMarkerRecord,
  ExploreMapConfig,
  GameDefinition,
  GameSecretGuide,
} from '../types/multigame';
import {
  importLocalGameSecretsBatch,
  importVisitorMarkersBatch,
  resolveRelativeAssetUrl,
} from './staticDataService';
import { resolveChannelKeyCandidates, runOnIsolatedChannel } from './strictIsolatedAgentHub';
import { supervisorInspectAndDispatch } from './supervisorAgent';
import {
  AutoSecretItem,
  MultiLangText,
  communityMarkerToAutoSecret,
  mapAutoSecretCategoryToCommunity,
  normalizeSecretCoord,
  secretGuideToAutoSecret,
} from './universalGameAutoSync';

export interface MapSourceConfig {
  id: string;
  name: string;
  type: 'image_overlay' | 'xyz_tiles';
  urlTemplate: string;
  minZoom?: number;
  maxZoom?: number;
  priority?: number;
}

export interface UnifiedGameMapPayload {
  gameId: string;
  mapId?: string;
  gameTitle: string;
  coordWidth?: number;
  coordHeight?: number;
  sources: MapSourceConfig[];
  markers: AutoSecretItem[];
  lastAutoScanAt?: string;
}

const MAP_PAYLOAD_PREFIX = 'unified_game_map_v1_';

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    return null;
  }
  return null;
}

export function loadUnifiedGameMap(gameId: string): UnifiedGameMapPayload | null {
  if (!gameId || gameId === 'arma_reforger') return null;
  try {
    const raw = getSafeStorage()?.getItem(`${MAP_PAYLOAD_PREFIX}${gameId}`);
    return raw ? (JSON.parse(raw) as UnifiedGameMapPayload) : null;
  } catch {
    return null;
  }
}

export function saveUnifiedGameMap(payload: UnifiedGameMapPayload): void {
  if (!payload.gameId || payload.gameId === 'arma_reforger') return;
  try {
    getSafeStorage()?.setItem(`${MAP_PAYLOAD_PREFIX}${payload.gameId}`, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

async function runSecretsDiscoveryPrompt(
  prompt: string,
  gameTitle: string,
): Promise<string> {
  const channelKeys = resolveChannelKeyCandidates('data_secrets');
  if (channelKeys.length > 0) {
    const { result } = await runOnIsolatedChannel('data_secrets', prompt, true);
    return result;
  }

  // Fallback to server-side Gemini endpoint (/api/ai-agents/chat) when no client channel key is stored yet
  if (typeof fetch === 'function') {
    const res = await fetch('/api/ai-agents/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        agentName: 'Maps & Secrets Scout',
        roleDescription: `Discover newly added secret locations, treasures, and hidden vehicles for ${gameTitle} and return strict JSON only.`,
        domainScope: 'data_secrets',
        message: prompt,
        jsonOutput: true,
        lang: 'ar',
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { reply?: string; error?: string };
    if (res.ok && typeof data.reply === 'string' && data.reply.trim()) {
      return data.reply;
    }
    if (data.error) {
      throw new Error(data.error);
    }
  }

  throw new Error('لا يوجد مفتاح مفعّل في قناة (data_secrets) داخل صفحة الأدمن.');
}

/**
 * Builds a UnifiedGameMapPayload from a GameDefinition, ExploreMapConfig, and current markers/secrets,
 * merging any previously auto-discovered markers stored in localStorage.
 */
export function buildUnifiedMapPayload(params: {
  game: GameDefinition;
  mapConfig?: ExploreMapConfig | null;
  markers?: CommunityMarkerRecord[];
  lang?: keyof MultiLangText;
}): UnifiedGameMapPayload {
  const { game, mapConfig, markers = [], lang = 'ar' } = params;
  const saved = loadUnifiedGameMap(game.id);

  const sources: MapSourceConfig[] = [];
  if (mapConfig) {
    const primaryType = mapConfig.sourceType === 'xyz_tiles' ? 'xyz_tiles' : 'image_overlay';
    const rawPrimary = mapConfig.sourceUrl || mapConfig.imageUrl || '';
    if (rawPrimary && mapConfig.sourceType !== 'iframe_embed') {
      sources.push({
        id: `${mapConfig.mapId}-primary`,
        name: mapConfig.name || mapConfig.mapId,
        type: primaryType,
        urlTemplate: rawPrimary.startsWith('./') ? resolveRelativeAssetUrl(rawPrimary) : rawPrimary,
        minZoom: mapConfig.minZoom,
        maxZoom: mapConfig.maxZoom,
        priority: 1,
      });
    }
    (mapConfig.backupSources || []).forEach((b, idx) => {
      if (b.sourceType === 'iframe_embed') return;
      sources.push({
        id: `${mapConfig.mapId}-backup-${idx}`,
        name: b.label || `Backup ${idx + 1}`,
        type: b.sourceType === 'xyz_tiles' ? 'xyz_tiles' : 'image_overlay',
        urlTemplate: b.sourceUrl.startsWith('./') ? resolveRelativeAssetUrl(b.sourceUrl) : b.sourceUrl,
        priority: idx + 2,
      });
    });
  }

  // Always include safe local genre fallback image at lowest priority
  const localGenreFallback =
    game.id === 'rdr2'
      ? './assets/maps/rdr2_world.jpg'
      : game.id === 'elden_ring'
        ? './assets/maps/elden_lands_between.jpg'
        : game.genre === 'action_rpg'
          ? './assets/maps/medieval_continent.jpg'
          : './assets/maps/urban_grid.jpg';

  sources.push({
    id: `${game.id}-local-fallback`,
    name: 'Local Tactical Map',
    type: 'image_overlay',
    urlTemplate: resolveRelativeAssetUrl(localGenreFallback),
    priority: 90,
  });

  const mergedByKey = new Map<string, AutoSecretItem>();
  const addItem = (item: AutoSecretItem) => {
    const titleKey = (item.title.en || item.title.ar || '').toLowerCase().trim();
    const key = `${titleKey}_${Math.round(item.x)}_${Math.round(item.y)}`;
    if (titleKey && !mergedByKey.has(key)) {
      mergedByKey.set(key, item);
    }
  };

  markers.forEach((m) => addItem(communityMarkerToAutoSecret(m)));
  (game.secrets || []).forEach((s) => addItem(secretGuideToAutoSecret(s)));
  (saved?.markers || []).forEach((s) => addItem(s));

  return {
    gameId: game.id,
    mapId: mapConfig?.mapId || game.maps?.[0]?.mapId || 'main',
    gameTitle: lang === 'ar' ? game.nameAr || game.name : game.name || game.nameAr,
    coordWidth: mapConfig?.coordWidth || saved?.coordWidth || 1000,
    coordHeight: mapConfig?.coordHeight || saved?.coordHeight || 1000,
    sources,
    markers: Array.from(mergedByKey.values()),
    ...(saved?.lastAutoScanAt ? { lastAutoScanAt: saved.lastAutoScanAt } : {}),
  };
}

/**
 * Syncs newly discovered AutoSecretItem entries into both CommunityExploreMap's visitorMarkers
 * and GamePortalTabs' localGameSecrets so all tabs and views stay unified.
 */
export function persistDiscoveredSecretsToGameStores(params: {
  gameId: string;
  mapId: string;
  items: AutoSecretItem[];
  coordWidth?: number;
  coordHeight?: number;
}): void {
  const { gameId, mapId, items, coordWidth = 8000, coordHeight = 8000 } = params;
  if (!gameId || gameId === 'arma_reforger' || items.length === 0) return;

  const markerInputs = items.map((item) => {
    const mappedCategory = mapAutoSecretCategoryToCommunity(item.category);
    const x = normalizeSecretCoord(item.x, coordWidth);
    const z = normalizeSecretCoord(item.y, coordHeight);
    const titleEn = (item.title.en || item.title.ar || 'Secret').trim();
    const titleAr = (item.title.ar || item.title.en || 'مكان سري').trim();
    const descEn = (item.description.en || item.description.ar || '').trim();
    const descAr = (item.description.ar || item.description.en || '').trim();
    return {
      id: item.id,
      title: titleEn,
      description: descEn,
      accessGuide: item.accessGuide?.ar || item.accessGuide?.en || '',
      category: mappedCategory,
      x,
      z,
      moderationStatus: 'verified' as const,
      localizedTitle: {
        en: titleEn,
        ar: titleAr,
        ...(item.title.es ? { es: item.title.es } : {}),
        ...(item.title.fr ? { fr: item.title.fr } : {}),
      },
      localizedDescription: {
        en: descEn,
        ar: descAr,
        ...(item.description.es ? { es: item.description.es } : {}),
        ...(item.description.fr ? { fr: item.description.fr } : {}),
      },
    };
  });

  importVisitorMarkersBatch(gameId, mapId, markerInputs, 'AI Secrets Scout', { mode: 'merge' });

  const guideItems: GameSecretGuide[] = markerInputs.map((m) => ({
    id: m.id,
    title: m.localizedTitle.en || m.title,
    titleAr: m.localizedTitle.ar || m.title,
    description: m.localizedDescription.en || m.description,
    descriptionAr: m.localizedDescription.ar || m.description,
    unlockSteps: m.accessGuide || '',
    unlockStepsAr: m.accessGuide || '',
    difficulty: 'medium',
    category: m.category,
    mapId,
    x: m.x,
    z: m.z,
    verified: true,
  }));

  importLocalGameSecretsBatch(gameId, guideItems, 'merge');
}

// يبحث عن الأماكن السرية الجديدة للعبة ويضيفها مباشرة إلى قائمة النقاط على الخريطة
export async function discoverAndInjectNewSecrets(
  currentMap: UnifiedGameMapPayload,
  language: keyof MultiLangText = 'ar',
): Promise<{ updatedMap: UnifiedGameMapPayload; addedCount: number; newMarkers: AutoSecretItem[] }> {
  if (!currentMap.gameId || currentMap.gameId === 'arma_reforger') {
    return { updatedMap: currentMap, addedCount: 0, newMarkers: [] };
  }

  const existingTitles = currentMap.markers
    .map((m) => m.title[language] || m.title.en || m.title.ar)
    .slice(-40);

  const hasCustomBounds =
    typeof currentMap.coordWidth === 'number' &&
    currentMap.coordWidth > 1000 &&
    typeof currentMap.coordHeight === 'number' &&
    currentMap.coordHeight > 1000;

  const coordHint = hasCustomBounds
    ? `إحداثيات (x) بين 100 و ${Math.round((currentMap.coordWidth || 8000) - 100)}، وإحداثيات (y) بين 100 و ${Math.round((currentMap.coordHeight || 8000) - 100)}`
    : `إحداثيات (x, y) ضمن نطاق [-450, 450]`;

  const prompt = `أنت كشاف أماكن سرية وكنوز ومركبات مخفية للعبة "${currentMap.gameTitle}" (${currentMap.gameId}).
النقاط الموجودة حالياً على الخريطة (لا تكررها): ${JSON.stringify(existingTitles)}

ابحث عن أحدث الأماكن السرية أو الكنوز أو المركبات المخفية الجديدة الخاصة بهذه اللعبة (3 إلى 5 نقاط جديدة)، وأضفها فوراً إلى الخريطة.
الشروط:
- أعد نقاطاً جديدة فقط غير موجودة في القائمة السابقة.
- أعطِ كل نقطة ${coordHint}، ونوعها (secret / treasure / vehicle / weapon / easter_egg).
- اكتب العنوان والوصف المختصر بـ ar و en و es و fr و ru.

أعد JSON فقط:
{
  "newMarkers": [
    {
      "id": "${currentMap.gameId}-new-${Date.now()}",
      "category": "secret",
      "x": ${hasCustomBounds ? 2400 : 240},
      "y": ${hasCustomBounds ? 1800 : -160},
      "title": { "ar": "...", "en": "...", "es": "...", "fr": "...", "ru": "..." },
      "description": { "ar": "...", "en": "...", "es": "...", "fr": "...", "ru": "..." }
    }
  ]
}`;

  try {
    const rawResult = await runSecretsDiscoveryPrompt(prompt, currentMap.gameTitle);
    const parsed = JSON.parse(extractJsonObject(rawResult)) as { newMarkers?: AutoSecretItem[] };
    const incoming = Array.isArray(parsed.newMarkers) ? parsed.newMarkers : [];

    const seenKeys = new Set(
      currentMap.markers.map(
        (m) => `${(m.title.en || m.title.ar).toLowerCase().trim()}_${Math.round(m.x)}_${Math.round(m.y)}`,
      ),
    );

    const uniqueNew: AutoSecretItem[] = [];
    for (const item of incoming) {
      if (!item || typeof item.x !== 'number' || typeof item.y !== 'number') continue;
      const safeTitle: MultiLangText = {
        ar: item.title?.ar || item.title?.en || 'مكان سري جديد',
        en: item.title?.en || item.title?.ar || 'New Secret Spot',
        ...(item.title?.es ? { es: item.title.es } : {}),
        ...(item.title?.fr ? { fr: item.title.fr } : {}),
        ...(item.title?.ru ? { ru: item.title.ru } : {}),
      };
      const safeDesc: MultiLangText = {
        ar: item.description?.ar || item.description?.en || '',
        en: item.description?.en || item.description?.ar || '',
        ...(item.description?.es ? { es: item.description.es } : {}),
        ...(item.description?.fr ? { fr: item.description.fr } : {}),
        ...(item.description?.ru ? { ru: item.description.ru } : {}),
      };

      const key = `${(safeTitle.en || safeTitle.ar).toLowerCase().trim()}_${Math.round(item.x)}_${Math.round(item.y)}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        uniqueNew.push({
          ...item,
          id:
            item.id ||
            `${currentMap.gameId}-sec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          category: item.category || 'secret',
          title: safeTitle,
          description: safeDesc,
        });
      }
    }

    const updatedMap: UnifiedGameMapPayload = {
      ...currentMap,
      markers: [...currentMap.markers, ...uniqueNew],
      lastAutoScanAt: new Date().toISOString(),
    };

    saveUnifiedGameMap(updatedMap);

    if (uniqueNew.length > 0 && currentMap.mapId) {
      persistDiscoveredSecretsToGameStores({
        gameId: currentMap.gameId,
        mapId: currentMap.mapId,
        items: uniqueNew,
        coordWidth: currentMap.coordWidth,
        coordHeight: currentMap.coordHeight,
      });
    }

    return { updatedMap, addedCount: uniqueNew.length, newMarkers: uniqueNew };
  } catch (err) {
    void supervisorInspectAndDispatch({
      domain: 'secrets_maps',
      sourceChannelOrKey: `discoverAndInjectNewSecrets:${currentMap.gameId}`,
      errorMessage:
        err instanceof Error ? err.message : 'فشل اكتشاف الأماكن السرية الجديدة للخريطة',
      autoTriggerFix: false,
    });
    return { updatedMap: currentMap, addedCount: 0, newMarkers: [] };
  }
}
