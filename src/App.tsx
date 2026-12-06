import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { Plus } from 'lucide-react';
import { auth, signInWithGoogle, signOutUser } from './firebase';
import { CATEGORY_META_BY_ID, GAMES_REGISTRY } from './data/games';
import { TERRAINS } from './data/maps';
import { isOwnerAdminEmail, resolveActiveBackendProvider } from './config/backendConfig';
import {
  getCategoryLabel,
  getPlatformText,
  isRtlLocale,
  loadPlatformLocale,
  pickLocalizedText,
  savePlatformLocale,
} from './i18n/platformI18n';
import {
  ACTIVE_GAME_STORAGE_KEY,
  DEFAULT_GAME_ID,
  loadActiveGameId,
  loadScopedJson,
  saveActiveGameId,
  saveScopedJson,
} from './services/gameIsolation';
import {
  DEFAULT_EXPLORE_QUICK_UI,
  getThemeCssVariables,
  loadExploreQuickUi,
  resetExploreQuickUi,
  resolveGameTheme,
  saveExploreQuickUi,
} from './services/gameThemeService';
import { StorageService } from './services/storageService';
import {
  incrementCloudVisitCount,
  loadLocalGameOrder,
  subscribeToAdsConfig,
  subscribeToCatalogOrder,
  subscribeToCustomGames,
  subscribeToCustomMaps,
  subscribeToNewsFeed,
  subscribeToPlatformStats,
} from './services/platformCatalogService';
import {
  adsConfigToSlotList,
  DEFAULT_ADS_CONFIG,
  fetchStaticGamesCatalog,
  fetchStaticNewsFeed,
  loadLocalAdSlots,
  loadLocalAdsConfig,
  loadLocalCustomGames,
  loadLocalCustomMaps,
  loadLocalNewsItems,
  mergeNewsItems,
  recordLocalVisitIfNewSession,
  resetPlatformMultiGameData,
  saveLocalAdSlots,
  saveLocalAdsConfig,
} from './services/staticDataService';
import { TerrainId } from './types';
import {
  AdsConfig,
  AdSlotItem,
  CommunityMarkerRecord,
  ExploreMapConfig,
  ExploreQuickUiSettings,
  GameDefinition,
  GameId,
  GameNewsItem,
  PlatformLocale,
  PlatformSearchResult,
} from './types/multigame';
import { GlassTopBar } from './components/GlassTopBar';
import { GameHubModal } from './components/GameHubModal';
import { AdminModalTab, PlatformAdminModal } from './components/PlatformAdminModal';
import { ArmaReforgerWorkspace } from './components/ArmaReforgerWorkspace';
import { CommunityExploreMap, ExploreFocusRequest } from './components/CommunityExploreMap';
import { IframeMapWorkspace } from './components/IframeMapWorkspace';
import { LandingPage } from './components/LandingPage';
import { FirebaseErrorBoundary } from './components/FirebaseErrorBoundary';
import { AdBannerBar } from './components/AdBannerBar';

export default function App() {
  const initialBuiltinIds = useMemo(() => GAMES_REGISTRY.map((g) => g.id), []);

  const [showLanding, setShowLanding] = useState<boolean>(() => {
    try {
      return window.location.hash !== '#admin';
    } catch {
      return true;
    }
  });
  const [activeGameId, setActiveGameId] = useState<GameId>(() =>
    loadActiveGameId(initialBuiltinIds),
  );
  const [activeArmaTerrainId, setActiveArmaTerrainId] = useState<TerrainId>('everon');
  const [selectedMapByGame, setSelectedMapByGame] = useState<Record<string, string>>({});
  const [uiLang, setUiLang] = useState<PlatformLocale>(() =>
    loadPlatformLocale(StorageService.loadSettings().language),
  );
  const t = useMemo(() => getPlatformText(uiLang), [uiLang]);

  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Visits analytics state (session-deduped local + cloud)
  const [localVisitsCount, setLocalVisitsCount] = useState<number>(1);
  const [cloudVisitsCount, setCloudVisitsCount] = useState<number>(0);
  const cloudVisitRecordedRef = useRef<boolean>(false);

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
  const [staticNews, setStaticNews] = useState<GameNewsItem[]>([]);
  const [cloudNews, setCloudNews] = useState<GameNewsItem[]>([]);
  const [localNews, setLocalNews] = useState<GameNewsItem[]>(() => loadLocalNewsItems());
  const [catalogOrder, setCatalogOrder] = useState<string[]>(() => loadLocalGameOrder());
  const [adsConfig, setAdsConfig] = useState<AdsConfig>(() => loadLocalAdsConfig());
  const [adSlots, setAdSlots] = useState<AdSlotItem[]>(() => loadLocalAdSlots());
  const [dismissedAdIds, setDismissedAdIds] = useState<string[]>([]);
  const [exploreRefreshNonce, setExploreRefreshNonce] = useState<number>(0);

  // Platform overlays & search focus
  const [isHubOpen, setIsHubOpen] = useState<boolean>(false);
  const [adminModal, setAdminModal] = useState<{
    open: boolean;
    tab: AdminModalTab;
    gameId?: string;
  }>({ open: false, tab: 'analytics' });

  const [armaSearchItems, setArmaSearchItems] = useState<PlatformSearchResult[]>([]);
  const [activeExploreMarkers, setActiveExploreMarkers] = useState<CommunityMarkerRecord[]>([]);
  const [armaFocusRequest, setArmaFocusRequest] = useState<{
    x: number;
    z: number;
    seq: number;
  } | null>(null);
  const [exploreFocusRequest, setExploreFocusRequest] = useState<ExploreFocusRequest | null>(null);
  const [exploreUiByGame, setExploreUiByGame] = useState<Record<string, ExploreQuickUiSettings>>({});

  const hasManuallySwitchedRef = useRef<boolean>(false);

  // Secret #admin URL hash listener
  useEffect(() => {
    const syncAdminHash = () => {
      if (window.location.hash === '#admin') {
        setShowLanding(false);
        setIsHubOpen(false);
        setAdminModal({ open: true, tab: 'analytics' });
      }
    };
    syncAdminHash();
    window.addEventListener('hashchange', syncAdminHash);
    return () => window.removeEventListener('hashchange', syncAdminHash);
  }, []);

  // Load static games.json + record visit + Subscribe to Firebase Auth & Optional Cloud Catalog/Ads
  useEffect(() => {
    let cancelled = false;
    const visitInfo = recordLocalVisitIfNewSession();
    setLocalVisitsCount(visitInfo.count);

    void fetchStaticGamesCatalog().then((catalog) => {
      if (cancelled || !catalog) return;
      setStaticGames(catalog.games);
      if (catalog.gameOrder.length > 0 && loadLocalGameOrder().length === 0) {
        setCatalogOrder(catalog.gameOrder);
      }
      if (loadLocalAdSlots().length === 0) {
        if (catalog.ads && catalog.ads.length > 0) {
          setAdSlots(catalog.ads);
        } else if (catalog.adsConfig) {
          const merged = { ...DEFAULT_ADS_CONFIG, ...catalog.adsConfig };
          setAdsConfig(merged);
          setAdSlots(adsConfigToSlotList(merged));
        }
      }
    });

    void fetchStaticNewsFeed().then((items) => {
      if (!cancelled) setStaticNews(items);
    });

    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      if (nextUser && nextUser.emailVerified && !cloudVisitRecordedRef.current) {
        cloudVisitRecordedRef.current = true;
        void incrementCloudVisitCount(nextUser);
      }
    });

    const provider = resolveActiveBackendProvider();
    let unsubGames = () => {};
    let unsubMaps = () => {};
    let unsubOrder = () => {};
    let unsubAds = () => {};
    let unsubStats = () => {};
    let unsubNews = () => {};

    if (provider === 'firebase') {
      unsubGames = subscribeToCustomGames(setCloudGames, () => {});
      unsubMaps = subscribeToCustomMaps(setCloudMaps, () => {});
      unsubOrder = subscribeToCatalogOrder(setCatalogOrder);
      unsubAds = subscribeToAdsConfig((cloudAds) => {
        if (cloudAds && !cancelled) {
          setAdsConfig(cloudAds);
          saveLocalAdsConfig(cloudAds);
          const nextSlots = adsConfigToSlotList(cloudAds);
          setAdSlots(nextSlots);
          saveLocalAdSlots(nextSlots);
        }
      });
      unsubStats = subscribeToPlatformStats((stats) => {
        if (!cancelled) setCloudVisitsCount(stats.visitsCount);
      });
      unsubNews = subscribeToNewsFeed((items) => {
        if (!cancelled) setCloudNews(items);
      });
    }

    return () => {
      cancelled = true;
      unsubAuth();
      unsubGames();
      unsubMaps();
      unsubOrder();
      unsubAds();
      unsubStats();
      unsubNews();
    };
  }, []);

  const refreshLocalCatalog = useCallback(() => {
    setLocalCustomGames(loadLocalCustomGames());
    setLocalCustomMaps(loadLocalCustomMaps());
    setLocalNews(loadLocalNewsItems());
    setExploreRefreshNonce((n) => n + 1);
  }, []);

  const handleCloseAdminModal = useCallback(() => {
    setAdminModal((prev) => ({ ...prev, open: false }));
    try {
      if (window.location.hash === '#admin') {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    } catch {
      // ignore history errors
    }
  }, []);

  const handleSafePlatformReset = useCallback(() => {
    resetPlatformMultiGameData();
    hasManuallySwitchedRef.current = true;
    setActiveGameId(DEFAULT_GAME_ID);
    setActiveArmaTerrainId('everon');
    setSelectedMapByGame({});
    setIsHubOpen(false);
    setShowLanding(true);
    setAdminModal({ open: false, tab: 'analytics' });
    setAdsConfig(loadLocalAdsConfig());
    setAdSlots(loadLocalAdSlots());
    setLocalNews(loadLocalNewsItems());
    setDismissedAdIds([]);
    refreshLocalCatalog();
    try {
      if (window.location.hash === '#admin') {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    } catch {
      // ignore
    }
  }, [refreshLocalCatalog]);

  const handleDismissAd = useCallback((adId?: string) => {
    const key = adId || '__all__';
    setDismissedAdIds((prev) => (prev.includes(key) ? prev : [...prev, key]));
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
    document.documentElement.dir = isRtlLocale(uiLang) ? 'rtl' : 'ltr';
  }, [uiLang]);

  const newsItems = useMemo(
    () => mergeNewsItems(staticNews, cloudNews, localNews),
    [staticNews, cloudNews, localNews],
  );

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
    setShowLanding(false);
    setAuthError(null);
  }, []);

  const handleSelectExploreMap = useCallback((gameId: string, mapId: string) => {
    hasManuallySwitchedRef.current = true;
    setActiveGameId(gameId);
    saveActiveGameId(gameId);
    setSelectedMapByGame((prev) => ({ ...prev, [gameId]: mapId }));
    saveScopedJson(gameId, 'shell', 'active_map', mapId);
    setShowLanding(false);
    setAuthError(null);
  }, []);

  const handleQuickJumpFromLanding = useCallback(
    (gameId: string) => {
      const target = mergedGames.find((g) => g.id === gameId);
      if (!target) return;
      hasManuallySwitchedRef.current = true;
      setActiveGameId(target.id);
      saveActiveGameId(target.id);
      if (target.mode === 'community_explore' && target.maps?.[0]) {
        const chosenMapId =
          selectedMapByGame[target.id] ||
          loadScopedJson<string>(target.id, 'shell', 'active_map', target.maps[0].mapId);
        setSelectedMapByGame((prev) => ({ ...prev, [target.id]: chosenMapId }));
      }
      setShowLanding(false);
      setIsHubOpen(false);
    },
    [mergedGames, selectedMapByGame],
  );

  const handleSelectLang = useCallback((next: PlatformLocale) => {
    setUiLang(next);
    savePlatformLocale(next);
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
        setAuthError(t.signInError);
      }
      return null;
    } finally {
      setAuthBusy(false);
    }
  }, [t.signInError]);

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
      const catLabel = getCategoryLabel(m.category, uiLang);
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

  const activeGameName = pickLocalizedText(
    { en: activeGame.name, ar: activeGame.nameAr },
    uiLang,
    activeGame.name,
  );
  const activeMapName =
    activeGame.mode === 'tactical_fcs'
      ? TERRAINS[activeArmaTerrainId]?.name || 'Everon'
      : activeExploreMap
      ? pickLocalizedText(
          { en: activeExploreMap.name, ar: activeExploreMap.nameAr },
          uiLang,
          activeExploreMap.name,
        )
      : t.noMapTitle;

  const activeAccent =
    activeGame.accentColor || (activeGame.mode === 'tactical_fcs' ? '#38bdf8' : '#fbbf24');
  const activeTheme = useMemo(() => resolveGameTheme(activeGame), [activeGame]);
  const activeThemeVars = useMemo(() => getThemeCssVariables(activeTheme), [activeTheme]);

  const activeExploreUi = useMemo<ExploreQuickUiSettings>(() => {
    if (activeGame.mode === 'tactical_fcs') return DEFAULT_EXPLORE_QUICK_UI;
    return exploreUiByGame[activeGame.id] || loadExploreQuickUi(activeGame.id);
  }, [activeGame.id, activeGame.mode, exploreUiByGame]);

  const handleUpdateExploreUi = useCallback(
    (patch: Partial<ExploreQuickUiSettings>) => {
      if (activeGame.mode === 'tactical_fcs') return;
      setExploreUiByGame((prev) => {
        const current = prev[activeGame.id] || loadExploreQuickUi(activeGame.id);
        const next = { ...current, ...patch };
        saveExploreQuickUi(activeGame.id, next);
        return { ...prev, [activeGame.id]: next };
      });
    },
    [activeGame.id, activeGame.mode],
  );

  const handleExploreQuickShowAll = useCallback(() => {
    handleUpdateExploreUi({
      showTopBar: true,
      showFilterBar: true,
      showRoutesBar: true,
      showZoomControls: true,
      showBottomControls: true,
    });
  }, [handleUpdateExploreUi]);

  const handleExploreQuickMapOnly = useCallback(() => {
    handleUpdateExploreUi({
      showTopBar: false,
      showFilterBar: false,
      showRoutesBar: false,
      showZoomControls: false,
      showBottomControls: false,
    });
  }, [handleUpdateExploreUi]);

  const handleExploreQuickRestoreDefault = useCallback(() => {
    if (activeGame.mode === 'tactical_fcs') return;
    const restored = resetExploreQuickUi(activeGame.id);
    setExploreUiByGame((prev) => ({ ...prev, [activeGame.id]: restored }));
  }, [activeGame.id, activeGame.mode]);

  const isOwner = Boolean(user && isOwnerAdminEmail(user.email));
  const totalVisitsCount = Math.max(localVisitsCount, cloudVisitsCount);

  const showTopBarForWorkspace =
    activeGame.mode === 'tactical_fcs' || activeExploreUi.showTopBar;

  return (
    <div
      style={activeThemeVars}
      className="relative flex flex-col h-dvh w-screen overflow-hidden bg-[#070b11] font-sans"
      dir={isRtlLocale(uiLang) ? 'rtl' : 'ltr'}
    >
      <FirebaseErrorBoundary lang={uiLang} onFullReset={handleSafePlatformReset}>
        {showLanding ? (
          <LandingPage
            lang={uiLang}
            onSelectLang={handleSelectLang}
            games={mergedGames}
            newsItems={newsItems}
            lastGameName={activeGameName}
            lastMapName={activeMapName}
            lastAccentColor={activeAccent}
            adSlots={adSlots}
            dismissedAdIds={dismissedAdIds}
            onDismissAd={handleDismissAd}
            onEnterHub={() => {
              setShowLanding(false);
              setIsHubOpen(true);
            }}
            onResumeLastMap={() => {
              setShowLanding(false);
              setIsHubOpen(false);
            }}
            onQuickJumpGame={handleQuickJumpFromLanding}
            onOpenAdmin={() => setAdminModal({ open: true, tab: 'analytics' })}
            user={user}
          />
        ) : (
          <>
            {/* Persistent Minimal Glassmorphism Top Bar */}
            {showTopBarForWorkspace && (
              <GlassTopBar
                gameName={activeGameName}
                mapName={activeMapName}
                accentColor={activeTheme.accent}
                themeTokens={activeTheme}
                lang={uiLang}
                onSelectLang={handleSelectLang}
                onOpenGameHub={() => setIsHubOpen(true)}
                onOpenLanding={() => setShowLanding(true)}
                searchItems={searchItems}
                onSelectSearchResult={handleSelectSearchResult}
              />
            )}

            {/* Optional Slim Top Ad Strip (Never covers map canvas) */}
            <AdBannerBar
              ads={adSlots}
              config={adsConfig}
              variant="top_strip"
              lang={uiLang}
              dismissedIds={dismissedAdIds}
              onDismiss={handleDismissAd}
            />

            {authError && (
              <div className="fixed top-16 inset-x-3 sm:inset-x-auto sm:end-4 sm:max-w-sm z-[1065] rounded-xl bg-rose-950/95 backdrop-blur-md border border-rose-500/40 px-3.5 py-2 text-xs text-rose-200 flex items-center justify-between gap-3 shadow-xl">
                <span>{authError}</span>
                <button
                  type="button"
                  onClick={() => setAuthError(null)}
                  className="underline text-rose-300 shrink-0 cursor-pointer"
                >
                  {t.dismissLabel}
                </button>
              </div>
            )}

            {/* Full-Screen Isolated Game Workspaces */}
            <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
              {activeGame.mode === 'tactical_fcs' ? (
                <ArmaReforgerWorkspace
                  langOverride={uiLang === 'ar' ? 'ar' : 'en'}
                  onLanguageChange={(next) => handleSelectLang(next)}
                  platformLang={uiLang}
                  onSelectPlatformLang={handleSelectLang}
                  themeTokens={activeTheme}
                  externalTerrainId={activeArmaTerrainId}
                  onTerrainChange={setActiveArmaTerrainId}
                  focusRequest={armaFocusRequest}
                  onSearchItemsChange={setArmaSearchItems}
                />
              ) : activeExploreMap ? (
                activeExploreMap.sourceType === 'iframe_embed' ? (
                  <IframeMapWorkspace
                    key={`iframe:${activeExploreMap.gameId}:${activeExploreMap.mapId}:${activeExploreMap.updatedAtMs || 0}:${exploreRefreshNonce}`}
                    mapConfig={activeExploreMap}
                    lang={uiLang}
                    user={user}
                    onRequestSignIn={handleSignIn}
                    focusRequest={exploreFocusRequest}
                    onMarkersChange={setActiveExploreMarkers}
                    activeGame={activeGame}
                    themeTokens={activeTheme}
                    exploreUi={activeExploreUi}
                    onUpdateExploreUi={handleUpdateExploreUi}
                    onQuickShowAll={handleExploreQuickShowAll}
                    onQuickMapOnly={handleExploreQuickMapOnly}
                    onQuickRestoreDefault={handleExploreQuickRestoreDefault}
                    onSelectPlatformLang={handleSelectLang}
                  />
                ) : (
                  <CommunityExploreMap
                    key={`${activeExploreMap.gameId}:${activeExploreMap.mapId}:${activeExploreMap.updatedAtMs || 0}:${exploreRefreshNonce}`}
                    mapConfig={activeExploreMap}
                    lang={uiLang}
                    user={user}
                    onRequestSignIn={handleSignIn}
                    focusRequest={exploreFocusRequest}
                    onMarkersChange={setActiveExploreMarkers}
                    activeGame={activeGame}
                    themeTokens={activeTheme}
                    exploreUi={activeExploreUi}
                    onUpdateExploreUi={handleUpdateExploreUi}
                    onQuickShowAll={handleExploreQuickShowAll}
                    onQuickMapOnly={handleExploreQuickMapOnly}
                    onQuickRestoreDefault={handleExploreQuickRestoreDefault}
                    onSelectPlatformLang={handleSelectLang}
                  />
                )
              ) : (
                <div className="flex-1 flex items-center justify-center p-6 bg-[#070b11]">
                  <div
                    data-double-frame={activeTheme.isDoubleFrame ? 'true' : 'false'}
                    data-tactical-grid={activeTheme.isTacticalGrid ? 'true' : 'false'}
                    className="game-theme-card max-w-md w-full p-6 text-center space-y-4 shadow-2xl"
                  >
                    <h2 className="text-lg font-bold text-white">{activeGameName}</h2>
                    <p className="text-xs sm:text-sm text-slate-400">
                      {t.noMapDesc}
                    </p>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() =>
                          setAdminModal({ open: true, tab: 'maps', gameId: activeGame.id })
                        }
                        style={{
                          backgroundColor: activeTheme.accent,
                          color: '#090d14',
                          borderRadius: activeTheme.radiusControl,
                        }}
                        className="w-full min-h-[44px] hover:opacity-90 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>{t.addFirstMap}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Optional Slim Dismissible Bottom Ad Strip (Never covers map canvas) */}
            <AdBannerBar
              ads={adSlots}
              config={adsConfig}
              variant="bottom_strip"
              lang={uiLang}
              dismissedIds={dismissedAdIds}
              onDismiss={handleDismissAd}
            />
          </>
        )}

        {/* Game Hub Drawer / Modal */}
        <GameHubModal
          isOpen={isHubOpen}
          onClose={() => setIsHubOpen(false)}
          games={mergedGames}
          newsItems={newsItems}
          activeGameId={activeGame.id}
          activeArmaTerrainId={activeArmaTerrainId}
          activeExploreMapId={activeExploreMap?.mapId || ''}
          onSelectArmaTerrain={handleSelectArmaTerrain}
          onSelectExploreMap={handleSelectExploreMap}
          onQuickJumpGame={handleQuickJumpFromLanding}
          onOpenAdminPanel={(tab = 'analytics', gameId) =>
            setAdminModal({ open: true, tab, gameId })
          }
          adsConfig={adsConfig}
          adSlots={adSlots}
          lang={uiLang}
          onSelectLang={handleSelectLang}
          user={user}
          authBusy={authBusy}
          onSignIn={() => void handleSignIn()}
          onSignOut={() => void handleSignOut()}
        />

        {/* Owner-Only Control Panel + Analytics + Ad Manager + AI/News + GitHub Auto-Sync */}
        <PlatformAdminModal
          isOpen={adminModal.open}
          onClose={handleCloseAdminModal}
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
          newsItems={newsItems}
          onNewsItemsChange={(nextLocal) => setLocalNews(nextLocal)}
          adsConfig={adsConfig}
          adSlots={adSlots}
          visitsCount={totalVisitsCount}
          onAdsConfigChange={(next) => {
            setAdsConfig(next);
            setDismissedAdIds([]);
          }}
          onAdSlotsChange={(nextSlots) => {
            setAdSlots(nextSlots);
            setDismissedAdIds([]);
          }}
          lang={uiLang}
          user={user}
          onRequestSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onSelectExploreMap={handleSelectExploreMap}
          onOrderChanged={setCatalogOrder}
          onLocalCatalogChange={refreshLocalCatalog}
        />
      </FirebaseErrorBoundary>
    </div>
  );
}
