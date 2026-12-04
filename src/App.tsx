import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { Plus } from 'lucide-react';
import { auth, signInWithGoogle, signOutUser } from './firebase';
import { CATEGORY_META_BY_ID, GAMES_REGISTRY } from './data/games';
import { TERRAINS } from './data/maps';
import { resolveActiveBackendProvider } from './config/backendConfig';
import {
  ACTIVE_GAME_STORAGE_KEY,
  DEFAULT_GAME_ID,
  loadActiveGameId,
  loadScopedJson,
  saveActiveGameId,
  saveScopedJson,
} from './services/gameIsolation';
import { StorageService } from './services/storageService';
import {
  loadLocalGameOrder,
  subscribeToCatalogOrder,
  subscribeToCustomGames,
  subscribeToCustomMaps,
} from './services/platformCatalogService';
import {
  fetchStaticGamesCatalog,
  loadLocalCustomGames,
  loadLocalCustomMaps,
} from './services/staticDataService';
import { TerrainId } from './types';
import {
  CommunityMarkerRecord,
  ExploreMapConfig,
  GameDefinition,
  GameId,
  PlatformSearchResult,
} from './types/multigame';
import { GlassTopBar } from './components/GlassTopBar';
import { GameHubModal } from './components/GameHubModal';
import { PlatformAdminModal } from './components/PlatformAdminModal';
import { ArmaReforgerWorkspace } from './components/ArmaReforgerWorkspace';
import { CommunityExploreMap, ExploreFocusRequest } from './components/CommunityExploreMap';
import { FirebaseErrorBoundary } from './components/FirebaseErrorBoundary';

export default function App() {
  const initialBuiltinIds = useMemo(() => GAMES_REGISTRY.map((g) => g.id), []);

  const [activeGameId, setActiveGameId] = useState<GameId>(() =>
    loadActiveGameId(initialBuiltinIds),
  );
  const [activeArmaTerrainId, setActiveArmaTerrainId] = useState<TerrainId>('everon');
  const [selectedMapByGame, setSelectedMapByGame] = useState<Record<string, string>>({});
  const [uiLang, setUiLang] = useState<'en' | 'ar'>(() => StorageService.loadSettings().language);

  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Static JSON catalog + LocalStorage drafts + Optional Firebase Cloud Catalog
  const [staticGames, setStaticGames] = useState<GameDefinition[] | null>(null);
  const [localCustomGames, setLocalCustomGames] = useState<GameDefinition[]>(() =>
    loadLocalCustomGames(),
  );
  const [localCustomMaps, setLocalCustomMaps] = useState<ExploreMapConfig[]>(() =>
    loadLocalCustomMaps(),
  );
  const [cloudGames, setCloudGames] = useState<GameDefinition[]>([]);
  const [cloudMaps, setCloudMaps] = useState<ExploreMapConfig[]>([]);
  const [catalogOrder, setCatalogOrder] = useState<string[]>(() => loadLocalGameOrder());
  const [exploreRefreshNonce, setExploreRefreshNonce] = useState<number>(0);

  // Platform overlays & search focus
  const [isHubOpen, setIsHubOpen] = useState<boolean>(false);
  const [adminModal, setAdminModal] = useState<{
    open: boolean;
    tab: 'games' | 'maps' | 'backup';
    gameId?: string;
  }>({ open: false, tab: 'maps' });

  const [armaSearchItems, setArmaSearchItems] = useState<PlatformSearchResult[]>([]);
  const [activeExploreMarkers, setActiveExploreMarkers] = useState<CommunityMarkerRecord[]>([]);
  const [armaFocusRequest, setArmaFocusRequest] = useState<{
    x: number;
    z: number;
    seq: number;
  } | null>(null);
  const [exploreFocusRequest, setExploreFocusRequest] = useState<ExploreFocusRequest | null>(null);

  const hasManuallySwitchedRef = useRef<boolean>(false);

  // Load static games.json + Subscribe to Firebase Auth & Optional Cloud Catalog
  useEffect(() => {
    let cancelled = false;
    void fetchStaticGamesCatalog().then((catalog) => {
      if (cancelled || !catalog) return;
      setStaticGames(catalog.games);
      if (catalog.gameOrder.length > 0 && loadLocalGameOrder().length === 0) {
        setCatalogOrder(catalog.gameOrder);
      }
    });

    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
    });

    const provider = resolveActiveBackendProvider();
    let unsubGames = () => {};
    let unsubMaps = () => {};
    let unsubOrder = () => {};

    if (provider === 'firebase') {
      unsubGames = subscribeToCustomGames(setCloudGames, () => {});
      unsubMaps = subscribeToCustomMaps(setCloudMaps, () => {});
      unsubOrder = subscribeToCatalogOrder(setCatalogOrder);
    }

    return () => {
      cancelled = true;
      unsubAuth();
      unsubGames();
      unsubMaps();
      unsubOrder();
    };
  }, []);

  const refreshLocalCatalog = useCallback(() => {
    setLocalCustomGames(loadLocalCustomGames());
    setLocalCustomMaps(loadLocalCustomMaps());
    setExploreRefreshNonce((n) => n + 1);
  }, []);

  // Merge Static JSON / Built-in games + LocalStorage custom + Cloud custom games & maps
  const allCustomMaps = useMemo<ExploreMapConfig[]>(() => {
    const byKey = new Map<string, ExploreMapConfig>();
    localCustomMaps.forEach((m) => byKey.set(`${m.gameId}:${m.mapId}`, m));
    cloudMaps.forEach((m) => byKey.set(`${m.gameId}:${m.mapId}`, m));
    return Array.from(byKey.values());
  }, [localCustomMaps, cloudMaps]);

  const mergedGames = useMemo<GameDefinition[]>(() => {
    const baseList = staticGames && staticGames.length > 0 ? staticGames : GAMES_REGISTRY;
    const byId = new Map<string, GameDefinition>();

    baseList.forEach((g) => byId.set(g.id, g));
    localCustomGames.forEach((lg) => {
      if (!byId.has(lg.id)) byId.set(lg.id, lg);
    });
    cloudGames.forEach((cg) => {
      if (!byId.has(cg.id)) byId.set(cg.id, cg);
    });

    const combined = Array.from(byId.values()).map((game) => {
      if (game.mode === 'tactical_fcs') return game;
      const mapById = new Map<string, ExploreMapConfig>();
      (game.maps || []).forEach((m) => mapById.set(m.mapId, m));
      allCustomMaps
        .filter((m) => m.gameId === game.id)
        .forEach((m) => mapById.set(m.mapId, m));
      return {
        ...game,
        maps: Array.from(mapById.values()),
      };
    });

    if (catalogOrder.length === 0) {
      return combined.sort((a, b) => (a.sortOrder ?? 50) - (b.sortOrder ?? 50));
    }

    const rankMap = new Map<string, number>(catalogOrder.map((id, idx) => [id, idx]));
    return combined.sort((a, b) => {
      const ra = rankMap.has(a.id) ? (rankMap.get(a.id) as number) : 1000 + (a.sortOrder ?? 50);
      const rb = rankMap.has(b.id) ? (rankMap.get(b.id) as number) : 1000 + (b.sortOrder ?? 50);
      return ra - rb;
    });
  }, [staticGames, localCustomGames, cloudGames, allCustomMaps, catalogOrder]);

  // Restore saved custom activeGameId cleanly once static/local/cloud games finish loading
  useEffect(() => {
    if (hasManuallySwitchedRef.current) return;
    try {
      const stored = window.localStorage?.getItem(ACTIVE_GAME_STORAGE_KEY);
      if (stored && mergedGames.some((g) => g.id === stored)) {
        setActiveGameId(stored);
      }
    } catch {
      // ignore storage errors
    }
  }, [mergedGames]);

  // Keep document language and RTL/LTR direction in sync across all games
  useEffect(() => {
    document.documentElement.lang = uiLang;
    document.documentElement.dir = uiLang === 'ar' ? 'rtl' : 'ltr';
  }, [uiLang]);

  const activeGame = useMemo(
    () =>
      mergedGames.find((g) => g.id === activeGameId) ||
      mergedGames.find((g) => g.id === DEFAULT_GAME_ID) ||
      GAMES_REGISTRY[0],
    [mergedGames, activeGameId],
  );

  // Active Explore Map resolution for community_explore games
  const activeExploreMap = useMemo(() => {
    if (!activeGame.maps || activeGame.maps.length === 0) return null;
    const chosenId =
      selectedMapByGame[activeGame.id] ||
      loadScopedJson<string>(activeGame.id, 'shell', 'active_map', activeGame.maps[0].mapId);
    return activeGame.maps.find((m) => m.mapId === chosenId) || activeGame.maps[0];
  }, [activeGame, selectedMapByGame]);

  // Clear explore markers list when leaving or switching explore map
  useEffect(() => {
    if (activeGame.mode === 'tactical_fcs' || !activeExploreMap) {
      setActiveExploreMarkers([]);
    }
  }, [activeGame.mode, activeExploreMap]);

  const handleSelectArmaTerrain = useCallback((terrainId: TerrainId) => {
    hasManuallySwitchedRef.current = true;
    setActiveGameId('arma_reforger');
    saveActiveGameId('arma_reforger');
    setActiveArmaTerrainId(terrainId);
    setAuthError(null);
  }, []);

  const handleSelectExploreMap = useCallback((gameId: string, mapId: string) => {
    hasManuallySwitchedRef.current = true;
    setActiveGameId(gameId);
    saveActiveGameId(gameId);
    setSelectedMapByGame((prev) => ({ ...prev, [gameId]: mapId }));
    saveScopedJson(gameId, 'shell', 'active_map', mapId);
    setAuthError(null);
  }, []);

  const handleToggleLang = useCallback(() => {
    setUiLang((prev) => (prev === 'en' ? 'ar' : 'en'));
  }, []);

  const handleSignIn = useCallback(async (): Promise<User | null> => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const signedIn = await signInWithGoogle();
      return signedIn;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in failed';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(
          uiLang === 'ar' ? 'تعذر تسجيل الدخول عبر Google.' : 'Could not sign in with Google.',
        );
      }
      return null;
    } finally {
      setAuthBusy(false);
    }
  }, [uiLang]);

  const handleSignOut = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signOutUser();
    } finally {
      setAuthBusy(false);
    }
  }, []);

  // Quick search items for current active map
  const searchItems = useMemo<PlatformSearchResult[]>(() => {
    if (activeGame.mode === 'tactical_fcs') {
      return armaSearchItems;
    }
    return activeExploreMarkers.map((m) => {
      const meta = CATEGORY_META_BY_ID[m.category];
      const catLabel = meta ? (uiLang === 'ar' ? meta.labelAr : meta.labelEn) : m.category;
      return {
        id: m.id,
        title: m.title,
        subtitle: `${catLabel} · ${m.authorName}`,
        x: m.x,
        z: m.z,
        kind: 'community_marker',
        category: m.category,
      };
    });
  }, [activeGame.mode, armaSearchItems, activeExploreMarkers, uiLang]);

  const handleSelectSearchResult = useCallback(
    (item: PlatformSearchResult) => {
      const seq = Date.now() + Math.random();
      if (activeGame.mode === 'tactical_fcs') {
        setArmaFocusRequest({ x: item.x, z: item.z, seq });
      } else {
        setExploreFocusRequest({
          markerId: item.kind === 'community_marker' ? item.id : undefined,
          x: item.x,
          z: item.z,
          seq,
        });
      }
    },
    [activeGame.mode],
  );

  const activeGameName = uiLang === 'ar' ? activeGame.nameAr : activeGame.name;
  const activeMapName =
    activeGame.mode === 'tactical_fcs'
      ? TERRAINS[activeArmaTerrainId]?.name || 'Everon'
      : activeExploreMap
      ? uiLang === 'ar'
        ? activeExploreMap.nameAr
        : activeExploreMap.name
      : uiLang === 'ar'
      ? 'بدون خريطة'
      : 'No Map';

  const activeAccent =
    activeGame.accentColor || (activeGame.mode === 'tactical_fcs' ? '#38bdf8' : '#fbbf24');

  return (
    <div
      className="relative flex flex-col h-dvh w-screen overflow-hidden bg-[#070b11] font-sans"
      dir={uiLang === 'ar' ? 'rtl' : 'ltr'}
    >
      {/* Persistent Minimal Glassmorphism Top Bar */}
      <GlassTopBar
        gameName={activeGameName}
        mapName={activeMapName}
        accentColor={activeAccent}
        lang={uiLang}
        onOpenGameHub={() => setIsHubOpen(true)}
        searchItems={searchItems}
        onSelectSearchResult={handleSelectSearchResult}
      />

      {authError && (
        <div className="fixed top-16 inset-x-3 sm:inset-x-auto sm:end-4 sm:max-w-sm z-[1065] rounded-xl bg-rose-950/95 backdrop-blur-md border border-rose-500/40 px-3.5 py-2 text-xs text-rose-200 flex items-center justify-between gap-3 shadow-xl">
          <span>{authError}</span>
          <button
            type="button"
            onClick={() => setAuthError(null)}
            className="underline text-rose-300 shrink-0 cursor-pointer"
          >
            {uiLang === 'ar' ? 'إغلاق' : 'Dismiss'}
          </button>
        </div>
      )}

      {/* Full-Screen Isolated Game Workspaces */}
      <FirebaseErrorBoundary lang={uiLang}>
        {activeGame.mode === 'tactical_fcs' ? (
          <ArmaReforgerWorkspace
            langOverride={uiLang}
            onLanguageChange={setUiLang}
            externalTerrainId={activeArmaTerrainId}
            onTerrainChange={setActiveArmaTerrainId}
            focusRequest={armaFocusRequest}
            onSearchItemsChange={setArmaSearchItems}
          />
        ) : activeExploreMap ? (
          <CommunityExploreMap
            key={`${activeExploreMap.gameId}:${activeExploreMap.mapId}:${activeExploreMap.updatedAtMs || 0}:${exploreRefreshNonce}`}
            mapConfig={activeExploreMap}
            lang={uiLang}
            user={user}
            onRequestSignIn={handleSignIn}
            focusRequest={exploreFocusRequest}
            onMarkersChange={setActiveExploreMarkers}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center p-6 bg-[#070b11]">
            <div className="max-w-md w-full rounded-3xl bg-slate-900/70 border border-white/10 p-6 text-center space-y-4 shadow-2xl">
              <h2 className="text-lg font-bold text-white">{activeGameName}</h2>
              <p className="text-xs sm:text-sm text-slate-400">
                {uiLang === 'ar'
                  ? 'لا توجد خريطة مضافة لهذه اللعبة بعد. يمكنك إضافة خريطة بالرابط أو مجلد بلاطات محلي أو رفع صورة عالية الدقة الآن.'
                  : 'This custom game has no maps yet. Add an external URL, local XYZ tiles folder, or upload an image.'}
              </p>
              <button
                type="button"
                onClick={() =>
                  setAdminModal({ open: true, tab: 'maps', gameId: activeGame.id })
                }
                className="w-full min-h-[44px] rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {uiLang === 'ar' ? 'إضافة خريطة الآن' : 'Add First Map'}
                </span>
              </button>
            </div>
          </div>
        )}
      </FirebaseErrorBoundary>

      {/* Game Hub Drawer / Modal */}
      <GameHubModal
        isOpen={isHubOpen}
        onClose={() => setIsHubOpen(false)}
        games={mergedGames}
        activeGameId={activeGame.id}
        activeArmaTerrainId={activeArmaTerrainId}
        activeExploreMapId={activeExploreMap?.mapId || ''}
        onSelectArmaTerrain={handleSelectArmaTerrain}
        onSelectExploreMap={handleSelectExploreMap}
        onOpenAdminPanel={(tab = 'maps', gameId) =>
          setAdminModal({ open: true, tab, gameId })
        }
        lang={uiLang}
        onToggleLang={handleToggleLang}
        user={user}
        authBusy={authBusy}
        onSignIn={() => void handleSignIn()}
        onSignOut={() => void handleSignOut()}
      />

      {/* Maps & Data Management Panel + GitHub Export */}
      <PlatformAdminModal
        isOpen={adminModal.open}
        onClose={() => setAdminModal((prev) => ({ ...prev, open: false }))}
        initialTab={adminModal.tab}
        initialGameId={adminModal.gameId}
        games={mergedGames}
        customMaps={allCustomMaps}
        catalogOrder={catalogOrder}
        activeGameId={activeGame.id}
        activeMapId={
          activeGame.mode === 'tactical_fcs'
            ? activeArmaTerrainId
            : activeExploreMap?.mapId || ''
        }
        activeExploreMap={activeGame.mode === 'tactical_fcs' ? null : activeExploreMap}
        activeMapMarkers={
          activeGame.mode === 'tactical_fcs' ? [] : activeExploreMarkers
        }
        lang={uiLang}
        user={user}
        onRequestSignIn={handleSignIn}
        onSelectExploreMap={handleSelectExploreMap}
        onOrderChanged={setCatalogOrder}
        onLocalCatalogChange={refreshLocalCatalog}
      />
    </div>
  );
}
