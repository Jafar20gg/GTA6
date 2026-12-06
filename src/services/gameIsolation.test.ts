import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  ACTIVE_GAME_STORAGE_KEY,
  ARMA_STORAGE_PREFIX,
  DEFAULT_GAME_ID,
  getMarkerVerificationStatus,
  getScopedStorageKey,
  loadActiveGameId,
  loadScopedJson,
  saveActiveGameId,
  saveScopedJson,
  shouldAutoDeleteMarker,
} from './gameIsolation';
import { StorageService } from './storageService';
import { grantStorage } from './storageConsent';
import { GAMES_REGISTRY } from '../data/games';
import {
  computeNormalizedBounds,
  probeIframeSource,
  resolveBestMapSourceWithFallback,
  sanitizeBackupSources,
  validateExternalMapUrl,
  validateIframeEmbedUrl,
  validateMarkerImageUrl,
} from './mapImageService';
import {
  checkBrowserSubmissionRateLimit,
  evaluateMarkerSubmissionRules,
} from './aiModeratorService';
import {
  buildAtlasDriveSnapshot,
  DEFAULT_MEDIA_CDN_SETTINGS,
  loadOwnerMediaCdnSettings,
  saveOwnerMediaCdnSettings,
} from './storageMeshService';
import {
  buildMarkersExportJson,
  buildStaticGamesCatalogJson,
  buildStaticMapFileJson,
  parseAdSenseSnippet,
  parseImportedMarkersJson,
} from './platformCatalogService';
import {
  addAnswerToLocalQuestion,
  addVisitorMarker,
  addVisitorQuestion,
  addVisitorRoute,
  addVisitorTip,
  adsConfigToSlotList,
  buildStaticNewsJson,
  computeExplorerLeaderboard,
  fetchMultiSourceMapFeeds,
  generateMathCaptcha,
  getStaticMapJsonPath,
  loadLocalAdSlots,
  loadLocalGameQuestions,
  loadOwnerGeminiKey,
  loadOwnerGitHubToken,
  loadVisitorMarkers,
  loadVisitorRoutes,
  loadVisitorTips,
  loadVisitorVotes,
  mergeExplorationRoutes,
  mergeGameQuestions,
  mergeMapMarkers,
  mergeNewsItems,
  normalizeNewsItem,
  parseImportedMarkersCsv,
  resetPlatformMultiGameData,
  resolveRelativeAssetUrl,
  saveLocalAdSlots,
  saveOwnerGeminiKey,
  saveOwnerGitHubToken,
  toggleVisitorVote,
} from './staticDataService';
import {
  getCategoryLabel,
  getNewsCategoryLabel,
  getPlatformText,
  isRtlLocale,
  loadPlatformLocale,
  pickLocalizedText,
  PLATFORM_LOCALES,
  savePlatformLocale,
} from '../i18n/platformI18n';
import {
  buildPlatformPublishFiles,
  publishRepoFilesAtomically,
} from './githubSyncService';
import {
  DEFAULT_EXPLORE_QUICK_UI,
  getThemeCssVariables,
  loadExploreQuickUi,
  resetExploreQuickUi,
  resolveGameTheme,
  saveExploreQuickUi,
} from './gameThemeService';
import * as fs from 'node:fs';
import * as path from 'node:path';

describe('Multi-Game Strict Isolation', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('defaults active game to arma_reforger and remembers last selected game', () => {
    const validIds = GAMES_REGISTRY.map((g) => g.id);
    expect(loadActiveGameId(validIds)).toBe(DEFAULT_GAME_ID);
    expect(loadActiveGameId(validIds)).toBe('arma_reforger');

    saveActiveGameId('gta6');
    expect(localStorage.getItem(ACTIVE_GAME_STORAGE_KEY)).toBe('gta6');
    expect(loadActiveGameId(validIds)).toBe('gta6');

    // Invalid stored value safely falls back to arma_reforger
    localStorage.setItem(ACTIVE_GAME_STORAGE_KEY, 'unknown_game');
    expect(loadActiveGameId(validIds)).toBe('arma_reforger');
  });

  it('generates distinct scoped storage keys per gameId + mapId without touching arma_reforger_fcs_*', () => {
    const k1 = getScopedStorageKey('gta6', 'leonida', 'filters');
    const k2 = getScopedStorageKey('gta6', 'vice_city', 'filters');
    const k3 = getScopedStorageKey('future_game', 'leonida', 'filters');

    expect(k1).toBe('game_gta6_map_leonida_filters_v1');
    expect(k2).toBe('game_gta6_map_vice_city_filters_v1');
    expect(k3).toBe('game_future_game_map_leonida_filters_v1');
    expect(k1.startsWith(ARMA_STORAGE_PREFIX)).toBe(false);
    expect(new Set([k1, k2, k3]).size).toBe(3);
  });

  it('preserves Arma Reforger settings and markers when GTA 6 scoped data is written', () => {
    grantStorage();
    StorageService.saveMarkers([
      {
        id: 'arma-m1',
        name: 'Everon OP',
        x: 4200,
        z: 5100,
        color: '#38bdf8',
        category: 'observation',
        createdAt: 1700000000000,
      },
    ]);

    saveScopedJson('gta6', 'leonida', 'filters', { category: 'treasure', status: 'verified' });
    saveScopedJson('future_game', 'map_two', 'filters', { category: 'secret', status: 'all' });

    const armaMarkers = StorageService.loadMarkers();
    expect(armaMarkers).toHaveLength(1);
    expect(armaMarkers[0].id).toBe('arma-m1');
    expect(armaMarkers[0].x).toBe(4200);

    expect(loadScopedJson('gta6', 'leonida', 'filters', null)).toEqual({
      category: 'treasure',
      status: 'verified',
    });
    expect(loadScopedJson('future_game', 'map_two', 'filters', null)).toEqual({
      category: 'secret',
      status: 'all',
    });
  });

  it('computes player verification status badges and auto-delete thresholds accurately', () => {
    expect(getMarkerVerificationStatus(0, 0)).toBe('pending');
    expect(getMarkerVerificationStatus(4, 0)).toBe('pending');
    expect(getMarkerVerificationStatus(5, 0)).toBe('verified');
    expect(getMarkerVerificationStatus(5, 2)).toBe('verified'); // 5/7 = 71.4% >= 70%
    expect(getMarkerVerificationStatus(5, 3)).toBe('pending');  // 5/8 = 62.5% < 70%
    expect(getMarkerVerificationStatus(2, 2)).toBe('disputed');
    expect(getMarkerVerificationStatus(0, 2)).toBe('disputed');

    expect(shouldAutoDeleteMarker(0, 2)).toBe(false);
    expect(shouldAutoDeleteMarker(0, 3)).toBe(true);
    expect(shouldAutoDeleteMarker(1, 3)).toBe(false); // net -2, not -3
    expect(shouldAutoDeleteMarker(1, 4)).toBe(true);  // net -3
    expect(shouldAutoDeleteMarker(0, 5, true)).toBe(false); // pinned markers protected
  });

  it('includes GTA 6 Leonida map config with exact aspect ratio and zero mortar tools', () => {
    const gta6 = GAMES_REGISTRY.find((g) => g.id === 'gta6');
    expect(gta6).toBeDefined();
    expect(gta6?.mode).toBe('community_explore');
    expect(gta6?.maps?.[0].mapId).toBe('leonida');
    expect(gta6?.maps?.[0].coordWidth).toBe(5775);
    expect(gta6?.maps?.[0].coordHeight).toBe(7900);
  });

  it('validates external and relative map URLs safely while enforcing XYZ tile placeholders', () => {
    expect(validateExternalMapUrl('javascript:alert(1)').valid).toBe(false);
    expect(validateExternalMapUrl('data:image/png;base64,abc').valid).toBe(false);
    expect(validateExternalMapUrl('../secret/map.png').valid).toBe(false);
    expect(validateExternalMapUrl('https://cdn.example.com/map-4k.jpg').valid).toBe(true);
    expect(validateExternalMapUrl('./assets/leonida_map_web.jpg').valid).toBe(true);
    expect(validateExternalMapUrl('./maps/gta6/leonida/{z}/{x}/{y}.png', true).valid).toBe(true);
    expect(validateExternalMapUrl('./maps/gta6/leonida/0/0/0.png', true).valid).toBe(false);
    expect(validateExternalMapUrl('https://cdn.example.com/tiles/0/0/0.png', true).valid).toBe(false);
    expect(validateExternalMapUrl('https://cdn.example.com/tiles/{z}/{x}/{y}.webp', true).valid).toBe(true);
  });

  it('resolves relative asset URLs and static map JSON paths consistently', () => {
    expect(getStaticMapJsonPath('gta6', 'leonida')).toBe('./data/maps/gta6_leonida.json');
    expect(getStaticMapJsonPath('gta6', 'leonida', './data/maps/custom.json')).toBe('./data/maps/custom.json');
    expect(resolveRelativeAssetUrl('./data/games.json')).toMatch(/data\/games\.json$/);
    expect(resolveRelativeAssetUrl('https://cdn.example.com/a.png')).toBe('https://cdn.example.com/a.png');
  });

  it('stores visitor markers and votes per (gameId, mapId) in LocalStorage without colliding with Arma', () => {
    grantStorage();
    StorageService.saveMarkers([
      {
        id: 'arma-keep',
        name: 'Arland Mortar',
        x: 1200,
        z: 3400,
        color: '#38bdf8',
        category: 'observation',
        createdAt: 1700000000000,
      },
    ]);

    const added = addVisitorMarker({
      gameId: 'gta6',
      mapId: 'leonida',
      title: 'Hidden Crate',
      description: 'Under the pier',
      accessGuide: 'Swim from east dock',
      imageUrl: 'https://cdn.example.com/crate.jpg',
      category: 'treasure',
      x: 1500,
      z: 2200,
    });

    expect(loadVisitorMarkers('gta6', 'leonida')).toHaveLength(1);
    expect(loadVisitorMarkers('gta6', 'vice_city')).toHaveLength(0);

    // Single-vote lock per visitor per marker
    const voteRes = toggleVisitorVote('gta6', 'leonida', added.id, 'confirm');
    expect(voteRes.nextVote).toBe('confirm');
    expect(voteRes.locked).toBe(false);
    const secondVote = toggleVisitorVote('gta6', 'leonida', added.id, 'reject');
    expect(secondVote.locked).toBe(true);
    expect(secondVote.nextVote).toBe('confirm');
    expect(loadVisitorVotes('gta6', 'leonida')[added.id]).toBe('confirm');

    const tip = addVisitorTip({
      gameId: 'gta6',
      mapId: 'leonida',
      markerId: added.id,
      text: 'Bring a flashlight inside the tunnel',
      authorName: 'Scout',
    });
    expect(tip.text).toContain('flashlight');
    expect(loadVisitorTips('gta6', 'leonida', added.id)).toHaveLength(1);

    const merged = mergeMapMarkers([], [], loadVisitorMarkers('gta6', 'leonida'), loadVisitorVotes('gta6', 'leonida'));
    expect(merged).toHaveLength(1);
    expect(merged[0].confirmCount).toBe(1);
    expect(merged[0].accessGuide).toBe('Swim from east dock');

    // Auto-delete at net -3 during merge
    const doomed = addVisitorMarker({
      gameId: 'gta6',
      mapId: 'leonida',
      title: 'Fake Glitch',
      description: 'Spam spot',
      category: 'secret',
      x: 100,
      z: 100,
    });
    const afterSpamVote = mergeMapMarkers(
      [],
      [],
      [{ ...doomed, confirmCount: 0, rejectCount: 2 }],
      { [doomed.id]: 'reject' },
    );
    expect(afterSpamVote.some((m) => m.id === doomed.id)).toBe(false);

    // Arma Reforger tactical data untouched
    expect(StorageService.loadMarkers()).toHaveLength(1);
    expect(StorageService.loadMarkers()[0].id).toBe('arma-keep');
  });

  it('auto-normalizes uploaded map bounds while preserving exact aspect ratio', () => {
    const portrait = computeNormalizedBounds(2888, 3950, 7900);
    expect(portrait.coordHeight).toBe(7900);
    expect(portrait.coordWidth).toBe(5776);

    const landscape = computeNormalizedBounds(4000, 2000, 8000);
    expect(landscape.coordWidth).toBe(8000);
    expect(landscape.coordHeight).toBe(4000);
  });

  it('exports and imports community markers JSON and builds GitHub Pages catalog/map files', () => {
    const sampleMarker = {
      id: 'm1',
      gameId: 'gta6',
      mapId: 'leonida',
      title: 'Secret Bunker',
      description: 'North bridge underpass',
      accessGuide: 'Enter via broken grate on the north bank',
      imageUrl: 'https://cdn.example.com/bunker.jpg',
      pinned: true,
      category: 'secret' as const,
      x: 1200,
      z: 4500,
      authorUid: 'u1',
      authorName: 'Explorer',
      confirmCount: 5,
      rejectCount: 0,
      createdAtMs: 1700000000000,
      updatedAtMs: 1700000000000,
    };

    const json = buildMarkersExportJson('gta6', 'leonida', [sampleMarker]);

    const parsed = parseImportedMarkersJson(json);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toEqual({
      title: 'Secret Bunker',
      description: 'North bridge underpass',
      accessGuide: 'Enter via broken grate on the north bank',
      imageUrl: 'https://cdn.example.com/bunker.jpg',
      pinned: true,
      category: 'secret',
      x: 1200,
      z: 4500,
    });

    const gta6 = GAMES_REGISTRY.find((g) => g.id === 'gta6')!;
    const catalogJson = JSON.parse(
      buildStaticGamesCatalogJson(GAMES_REGISTRY, ['arma_reforger', 'gta6'], {
        enabled: true,
        mode: 'adsense',
        placement: 'bottom_strip',
        title: 'Sponsor',
        imageUrl: '',
        linkUrl: '',
        adClient: 'ca-pub-1234567890123456',
        adSlot: '9876543210',
      }),
    );
    expect(catalogJson.schemaVersion).toBe(1);
    expect(catalogJson.gameOrder).toEqual(['arma_reforger', 'gta6']);
    expect(catalogJson.adsConfig.enabled).toBe(true);
    expect(catalogJson.adsConfig.adClient).toBe('ca-pub-1234567890123456');
    const exportedGta6 = catalogJson.games.find((g: { id: string }) => g.id === 'gta6');
    expect(exportedGta6.maps[0].dataFile).toBe('./data/maps/gta6_leonida.json');

    const mapJson = JSON.parse(buildStaticMapFileJson(gta6.maps![0], [sampleMarker]));
    expect(mapJson.schemaVersion).toBe(1);
    expect(mapJson.gameId).toBe('gta6');
    expect(mapJson.mapId).toBe('leonida');
    expect(mapJson.markers).toHaveLength(1);
    expect(mapJson.markers[0].sourceScope).toBe('static');
    expect(mapJson.markers[0].accessGuide).toBe('Enter via broken grate on the north bank');
    expect(mapJson.markers[0].pinned).toBe(true);
  });

  it('validates marker preview images, math captcha, and AdSense snippets safely', () => {
    expect(validateMarkerImageUrl('').valid).toBe(true);
    expect(validateMarkerImageUrl('javascript:alert(1)').valid).toBe(false);
    expect(validateMarkerImageUrl('data:text/html;base64,PHNjcmlwdD4=').valid).toBe(false);
    expect(validateMarkerImageUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg==').valid).toBe(true);
    expect(validateMarkerImageUrl('https://cdn.example.com/preview.webp').valid).toBe(true);

    const captcha = generateMathCaptcha();
    expect(captcha.prompt).toContain('=');
    expect(Number.isInteger(captcha.answer)).toBe(true);

    const parsedAd = parseAdSenseSnippet(
      '<ins class="adsbygoogle" data-ad-client="ca-pub-1234567890123456" data-ad-slot="1122334455"></ins>',
    );
    expect(parsedAd).toEqual({
      adClient: 'ca-pub-1234567890123456',
      adSlot: '1122334455',
    });
    expect(parseAdSenseSnippet('<script>alert(1)</script>')).toBeNull();
  });

  it('parses RFC-4180 CSV markers with quoted commas, clamps coordinates, and rejects invalid CSV', () => {
    const csv = [
      'title,category,x,z,description,accessGuide,imageUrl,pinned',
      '"Hidden Vault, North",treasure,1450.5,3200.25,"Under the bridge, enter quietly","Swim east",https://cdn.example.com/v.jpg,true',
      'Out of Bounds Spot,secret,15000,-200,Clamped coords,,./assets/previews/vice_city.jpg,false',
    ].join('\n');

    const rows = parseImportedMarkersCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      title: 'Hidden Vault, North',
      category: 'treasure',
      x: 1450.5,
      z: 3200.25,
      description: 'Under the bridge, enter quietly',
      accessGuide: 'Swim east',
      imageUrl: 'https://cdn.example.com/v.jpg',
      pinned: true,
    });
    expect(rows[1].x).toBe(10000);
    expect(rows[1].z).toBe(0);

    // Headerless fallback
    const headerless = parseImportedMarkersCsv('Secret Garage,rare_vehicle,2100,4300,Behind warehouse');
    expect(headerless).toHaveLength(1);
    expect(headerless[0].category).toBe('rare_vehicle');

    expect(() => parseImportedMarkersCsv('')).toThrow();
    expect(() => parseImportedMarkersCsv('title,category,x,z\nA,secret,bad,100')).toThrow();
  });

  it('validates HTTPS iframe embed URLs and blocks loopback or private network addresses', () => {
    expect(validateIframeEmbedUrl('https://mapgenie.io/red-dead-redemption-2/maps/world?embed=light').valid).toBe(true);
    expect(validateIframeEmbedUrl('http://mapgenie.io/elden-ring/maps/the-lands-between').valid).toBe(false);
    expect(validateIframeEmbedUrl('https://localhost:3000/map').valid).toBe(false);
    expect(validateIframeEmbedUrl('https://127.0.0.1/internal').valid).toBe(false);
    expect(validateIframeEmbedUrl('https://192.168.1.50/admin').valid).toBe(false);
    expect(validateIframeEmbedUrl('javascript:alert(1)').valid).toBe(false);
  });

  it('stores and merges scoped exploration routes per (gameId, mapId) without affecting Arma', () => {
    grantStorage();
    StorageService.saveMarkers([
      {
        id: 'arma-route-safe',
        name: 'Everon Battery',
        x: 3100,
        z: 4200,
        color: '#38bdf8',
        category: 'friendly',
        createdAt: 1700000000000,
      },
    ]);

    const r1 = addVisitorRoute({
      gameId: 'gta6',
      mapId: 'leonida',
      title: 'Leonida Treasure Loop',
      description: 'Fast 4-spot loop',
      markerIds: ['m1', 'm2', 'm3', 'm4', 'm2'],
      authorName: 'ScoutOne',
    });
    expect(r1.markerIds).toEqual(['m1', 'm2', 'm3', 'm4']);
    expect(loadVisitorRoutes('gta6', 'leonida')).toHaveLength(1);
    expect(loadVisitorRoutes('rdr2', 'world')).toHaveLength(0);

    const merged = mergeExplorationRoutes(
      [{ ...r1, id: 'rt_static', title: 'Static Loop', sourceScope: 'static' }],
      [{ ...r1, id: 'rt_cloud', title: 'Cloud Loop', sourceScope: 'cloud' }],
      loadVisitorRoutes('gta6', 'leonida'),
    );
    expect(merged).toHaveLength(3);
    expect(StorageService.loadMarkers()).toHaveLength(1);
  });

  it('computes Explorer Points leaderboard (+10 verified, +2 active, +1 per tip)', () => {
    const board = computeExplorerLeaderboard([
      {
        id: 'm1',
        gameId: 'gta6',
        mapId: 'leonida',
        title: 'Spot 1',
        description: '',
        category: 'treasure',
        x: 100,
        z: 100,
        authorUid: 'u_alpha',
        authorName: 'Alpha',
        confirmCount: 5,
        rejectCount: 0,
        tipsCount: 2,
        createdAtMs: 100,
        updatedAtMs: 100,
      },
      {
        id: 'm2',
        gameId: 'gta6',
        mapId: 'leonida',
        title: 'Spot 2',
        description: '',
        category: 'secret',
        x: 200,
        z: 200,
        authorUid: 'u_beta',
        authorName: 'Beta',
        confirmCount: 2,
        rejectCount: 0,
        tipsCount: 1,
        createdAtMs: 100,
        updatedAtMs: 100,
      },
    ]);

    expect(board[0].authorName).toBe('Alpha');
    expect(board[0].points).toBe(12); // 10 verified + 2 tips
    expect(board[0].verifiedCount).toBe(1);
    expect(board[1].authorName).toBe('Beta');
    expect(board[1].points).toBe(3); // 2 active + 1 tip
  });

  it('supports multi-slot Ads CRUD persistence across placements', () => {
    const saved = saveLocalAdSlots([
      {
        id: 'slot_landing',
        enabled: true,
        mode: 'banner',
        placement: 'landing',
        title: 'Landing Sponsor',
        imageUrl: 'https://cdn.example.com/b1.jpg',
        linkUrl: 'https://example.com/1',
        adClient: '',
        adSlot: '',
      },
      {
        id: 'slot_hub',
        enabled: true,
        mode: 'adsense',
        placement: 'game_hub',
        title: 'Hub Ad',
        imageUrl: '',
        linkUrl: '',
        adClient: 'ca-pub-1234567890123456',
        adSlot: '4455667788',
      },
    ]);

    expect(saved).toHaveLength(2);
    const loaded = loadLocalAdSlots();
    expect(loaded).toHaveLength(2);
    expect(loaded[0].placement).toBe('landing');
    expect(loaded[1].placement).toBe('game_hub');

    const roundTrip = adsConfigToSlotList({
      enabled: true,
      mode: 'banner',
      placement: 'bottom_strip',
      title: 'Legacy',
      imageUrl: 'https://cdn.example.com/legacy.jpg',
      linkUrl: '',
      adClient: '',
      adSlot: '',
    });
    expect(roundTrip).toHaveLength(1);
    expect(roundTrip[0].placement).toBe('bottom_strip');
  });

  it('verifies 16-game built-in registry, genres/guides coverage, and 6-region GTA 6 Leonida seed data', () => {
    expect(GAMES_REGISTRY.length).toBeGreaterThanOrEqual(16);
    expect(GAMES_REGISTRY[0].id).toBe('arma_reforger');
    expect(GAMES_REGISTRY[0].mode).toBe('tactical_fcs');

    const genres = new Set(GAMES_REGISTRY.map((g) => g.genre));
    expect(genres.has('open_world')).toBe(true);
    expect(genres.has('action_rpg')).toBe(true);
    expect(genres.has('survival_classic')).toBe(true);

    const exploreBuiltIns = GAMES_REGISTRY.filter((g) => g.mode === 'community_explore');
    expect(exploreBuiltIns.length).toBeGreaterThanOrEqual(15);
    for (const game of exploreBuiltIns) {
      expect(game.maps?.length || 0).toBeGreaterThanOrEqual(1);
      expect(game.secrets?.length || 0).toBeGreaterThanOrEqual(1);
      expect(game.settingsGuide?.length || 0).toBeGreaterThanOrEqual(1);
    }

    const leonidaJsonPath = path.resolve(process.cwd(), 'public/data/maps/gta6_leonida.json');
    const raw = JSON.parse(fs.readFileSync(leonidaJsonPath, 'utf-8'));
    expect(raw.markers.length).toBeGreaterThanOrEqual(6);
    expect(raw.routes.length).toBeGreaterThanOrEqual(1);
    const combinedText = raw.markers.map((m: { title: string; description: string }) => `${m.title} ${m.description}`).join(' ');
    for (const region of ['Vice City', 'Leonida Keys', 'Grassrivers', 'Port Gellhorn', 'Ambrosia', 'Kalaga']) {
      expect(combinedText).toContain(region);
    }
  });

  it('supports full 5-language i18n (ar, en, fr, es, tr), RTL detection, and localized news lookup', () => {
    expect(PLATFORM_LOCALES.map((l) => l.code)).toEqual(['ar', 'en', 'fr', 'es', 'tr']);
    expect(isRtlLocale('ar')).toBe(true);
    expect(isRtlLocale('fr')).toBe(false);
    expect(isRtlLocale('tr')).toBe(false);

    for (const loc of ['ar', 'en', 'fr', 'es', 'tr'] as const) {
      savePlatformLocale(loc);
      expect(loadPlatformLocale()).toBe(loc);
      const strings = getPlatformText(loc);
      expect(strings.newsSectionTitle.length).toBeGreaterThan(4);
      expect(getCategoryLabel('treasure', loc).length).toBeGreaterThan(2);
      expect(getNewsCategoryLabel('event', loc).length).toBeGreaterThan(2);
    }

    expect(
      pickLocalizedText({ en: 'English Title', ar: 'عنوان عربي', tr: 'Türkçe Başlık' }, 'tr'),
    ).toBe('Türkçe Başlık');
    expect(
      pickLocalizedText({ en: 'English Title', ar: 'عنوان عربي' }, 'es'),
    ).toBe('English Title');
  });

  it('sanitizes multi-source backups, silently fails over to valid backup, and dedupes multi-JSON feeds', async () => {
    const backups = sanitizeBackupSources([
      { sourceType: 'image_url', sourceUrl: 'javascript:alert(1)' },
      { sourceType: 'iframe_embed', sourceUrl: 'http://insecure.example.com' },
      { sourceType: 'image_url', sourceUrl: 'https://cdn.example.com/primary_mirror.jpg' },
      { sourceType: 'image_url', sourceUrl: 'https://cdn.example.com/primary_mirror.jpg' },
      { sourceType: 'xyz_tiles', sourceUrl: './maps/gta6/leonida/{z}/{x}/{y}.png' },
    ]);
    expect(backups).toHaveLength(2);
    expect(backups[0].sourceType).toBe('image_url');
    expect(backups[1].sourceType).toBe('xyz_tiles');

    // Silent fallback when primary fails image load and backup succeeds
    const origImage = globalThis.Image;
    class MockProbeImage {
      referrerPolicy = '';
      naturalWidth = 0;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(val: string) {
        setTimeout(() => {
          if (val.includes('broken')) {
            this.naturalWidth = 0;
            this.onerror?.();
          } else {
            this.naturalWidth = 2048;
            this.onload?.();
          }
        }, 0);
      }
    }
    globalThis.Image = MockProbeImage as unknown as typeof Image;

    try {
      const resolved = await resolveBestMapSourceWithFallback(
        {
          gameId: 'gta6',
          mapId: 'leonida',
          name: 'Leonida',
          nameAr: 'ليونيدا',
          sourceType: 'image_url',
          imageUrl: 'https://broken.example.com/map.jpg',
          sourceUrl: 'https://broken.example.com/map.jpg',
          backupSources: [
            { sourceType: 'image_url', sourceUrl: './assets/leonida_map_web.jpg' },
          ],
          coordWidth: 5775,
          coordHeight: 7900,
          description: '',
          descriptionAr: '',
        },
        resolveRelativeAssetUrl,
      );
      expect(resolved).not.toBeNull();
      expect(resolved?.usedBackupIndex).toBe(0);
      expect(resolved?.sourceUrl).toMatch(/leonida_map_web\.jpg$/);
    } finally {
      globalThis.Image = origImage;
    }

    // Multi-JSON feed fetch & duplicate ID/coord removal
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('feed2')) {
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            gameId: 'gta6',
            mapId: 'leonida',
            markers: [
              { id: 'm_dup', title: 'Secret Vault', category: 'treasure', x: 500, z: 600, description: '', authorUid: 'a', authorName: 'A', confirmCount: 1, rejectCount: 0, createdAtMs: 1, updatedAtMs: 1 },
              { id: 'm_new', title: 'Coral Cave', category: 'secret', x: 900, z: 1200, description: 'Underwater', authorUid: 'b', authorName: 'B', confirmCount: 2, rejectCount: 0, createdAtMs: 2, updatedAtMs: 2 },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          schemaVersion: 1,
          gameId: 'gta6',
          mapId: 'leonida',
          markers: [
            { id: 'm_dup', title: 'Secret Vault', category: 'treasure', x: 500, z: 600, description: '', authorUid: 'a', authorName: 'A', confirmCount: 1, rejectCount: 0, createdAtMs: 1, updatedAtMs: 1 },
          ],
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    try {
      const multi = await fetchMultiSourceMapFeeds(
        'gta6',
        'leonida',
        './data/maps/gta6_leonida.json',
        ['https://cdn.example.com/feed2.json'],
      );
      expect(multi.loadedFeedsCount).toBe(2);
      expect(multi.markers.map((m) => m.id)).toEqual(['m_dup', 'm_new']);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('keeps owner Gemini key and GitHub PAT strictly in owner vault outside public exports and resets', async () => {
    saveOwnerGeminiKey('AIzaSyTestOwnerSecret123');
    saveOwnerGitHubToken('ghp_TestOwnerPatSecret456');

    const newsItem = normalizeNewsItem({
      id: 'n1',
      gameId: 'gta6',
      category: 'event',
      title: { en: 'Leonida Weekend', ar: 'فعالية ليونيدا' },
      summary: { en: 'Double secrets hunt', ar: 'بحث مضاعف عن الأسرار' },
      publishedAt: '2026-12-05',
      pinned: true,
    });
    expect(newsItem).not.toBeNull();
    const mergedNews = mergeNewsItems(newsItem ? [newsItem] : [], [], []);
    expect(mergedNews).toHaveLength(1);

    const staticNewsJson = buildStaticNewsJson(mergedNews);
    const staticCatalogJson = buildStaticGamesCatalogJson(GAMES_REGISTRY, ['arma_reforger', 'gta6']);
    expect(staticNewsJson).not.toContain('AIzaSyTestOwnerSecret123');
    expect(staticCatalogJson).not.toContain('ghp_TestOwnerPatSecret456');

    // Public reset clears visitor/game keys without erasing owner secrets vault
    resetPlatformMultiGameData();
    expect(loadOwnerGeminiKey()).toBe('AIzaSyTestOwnerSecret123');
    expect(loadOwnerGitHubToken()).toBe('ghp_TestOwnerPatSecret456');

    // Verify shipped static news.json contains all 5 languages
    const shippedNewsPath = path.resolve(process.cwd(), 'public/data/news.json');
    const shippedNews = JSON.parse(fs.readFileSync(shippedNewsPath, 'utf-8'));
    expect(shippedNews.items.length).toBeGreaterThanOrEqual(4);
    expect(shippedNews.items[0].title.fr).toBeTruthy();
    expect(shippedNews.items[0].title.es).toBeTruthy();
    expect(shippedNews.items[0].title.tr).toBeTruthy();

    // Verify atomic GitHub publish payload construction and mocked Git Data API sequence
    const files = buildPlatformPublishFiles({
      games: GAMES_REGISTRY,
      catalogOrder: ['arma_reforger', 'gta6', 'rdr2', 'elden_ring'],
      newsItems: mergedNews,
    });
    expect(files.map((f) => f.path)).toEqual(['public/data/games.json', 'public/data/news.json']);

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const s = String(url);
      if (s.includes('/git/ref/heads/')) return new Response(JSON.stringify({ object: { sha: 'commit_base' } }), { status: 200 });
      if (s.includes('/git/commits/commit_base')) return new Response(JSON.stringify({ tree: { sha: 'tree_base' } }), { status: 200 });
      if (s.includes('/git/blobs')) return new Response(JSON.stringify({ sha: 'blob_sha' }), { status: 200 });
      if (s.includes('/git/trees')) return new Response(JSON.stringify({ sha: 'tree_new' }), { status: 200 });
      if (s.includes('/git/commits') && init?.method === 'POST') return new Response(JSON.stringify({ sha: 'commit_new_sha', html_url: 'https://github.com/Jafar20gg/GTA6/commit/commit_new_sha' }), { status: 200 });
      return new Response(JSON.stringify({ ref: 'refs/heads/main' }), { status: 200 });
    }) as typeof fetch;

    try {
      const pubRes = await publishRepoFilesAtomically(
        { owner: 'Jafar20gg', repo: 'GTA6', branch: 'main', autoSyncOnSave: true },
        'ghp_mock_token',
        files,
        'Test atomic publish',
      );
      expect(pubRes.ok).toBe(true);
      expect(pubRes.commitSha).toBe('commit_new_sha');
      expect(pubRes.filesCount).toBe(2);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('resolves distinct per-game visual theme tokens and isolates Explore quick UI state from Arma FCS keys', () => {
    const arma = GAMES_REGISTRY.find((g) => g.id === 'arma_reforger')!;
    const gta6 = GAMES_REGISTRY.find((g) => g.id === 'gta6')!;
    const rdr2 = GAMES_REGISTRY.find((g) => g.id === 'rdr2')!;
    const elden = GAMES_REGISTRY.find((g) => g.id === 'elden_ring')!;

    const armaTheme = resolveGameTheme(arma);
    expect(armaTheme.preset).toBe('arma_tactical');
    expect(armaTheme.accent.toLowerCase()).toBe('#38bdf8');
    expect(armaTheme.radiusCard).toBe('4px');
    expect(armaTheme.isTacticalGrid).toBe(true);

    const gtaTheme = resolveGameTheme(gta6);
    expect(gtaTheme.preset).toBe('gta_vice');
    expect(gtaTheme.accent.toLowerCase()).toBe('#fbbf24');
    expect(gtaTheme.radiusCard).toBe('10px');

    const rdrTheme = resolveGameTheme(rdr2);
    expect(rdrTheme.preset).toBe('rdr_frontier');
    expect(rdrTheme.accent.toLowerCase()).toBe('#ef4444');
    expect(rdrTheme.isDoubleFrame).toBe(true);

    const eldenTheme = resolveGameTheme(elden);
    expect(eldenTheme.preset).toBe('elden_gold');
    expect(eldenTheme.accent.toLowerCase()).toBe('#eab308');
    expect(eldenTheme.radiusCard).toBe('6px');

    const autoCustom = resolveGameTheme({
      id: 'cyberpunk',
      mode: 'community_explore',
      accentColor: '#22d3ee',
      themePreset: 'auto',
    });
    expect(autoCustom.preset).toBe('auto');
    expect(autoCustom.accent).toBe('#22d3ee');
    const cssVars = getThemeCssVariables(autoCustom) as Record<string, string>;
    expect(cssVars['--game-accent']).toBe('#22d3ee');

    // Quick UI settings must remain strictly isolated per non-Arma game and never touch Arma FCS keys
    grantStorage();
    StorageService.saveMarkers([
      {
        id: 'arma-quick-safe',
        name: 'Everon OP',
        x: 1111,
        z: 2222,
        color: '#38bdf8',
        category: 'observation',
        createdAt: 1700000000000,
      },
    ]);

    saveExploreQuickUi('gta6', {
      ...DEFAULT_EXPLORE_QUICK_UI,
      showTopBar: false,
      menuButtonPosition: 'bottom-left',
      menuButtonSize: 'lg',
    });

    const loadedGta = loadExploreQuickUi('gta6');
    expect(loadedGta.showTopBar).toBe(false);
    expect(loadedGta.menuButtonPosition).toBe('bottom-left');
    expect(loadedGta.menuButtonSize).toBe('lg');

    // Different game uses default settings
    const loadedRdr = loadExploreQuickUi('rdr2');
    expect(loadedRdr).toEqual(DEFAULT_EXPLORE_QUICK_UI);

    // Confirm scoped storage key does not collide with arma_reforger_fcs_*
    const storedKey = getScopedStorageKey('gta6', 'shell', 'quick_ui');
    expect(storedKey.startsWith(ARMA_STORAGE_PREFIX)).toBe(false);
    expect(localStorage.getItem(storedKey)).toBeTruthy();

    resetExploreQuickUi('gta6');
    expect(loadExploreQuickUi('gta6')).toEqual(DEFAULT_EXPLORE_QUICK_UI);
    expect(StorageService.loadMarkers()).toHaveLength(1);
    expect(StorageService.loadMarkers()[0].id).toBe('arma-quick-safe');
  });

  it('rejects HTTP 404 iframe embeds and fails over silently to local interactive backup', async () => {
    const origFetch = globalThis.fetch;
    const origImage = globalThis.Image;

    globalThis.fetch = vi.fn(async () => new Response('Not Found', { status: 404 })) as typeof fetch;

    class MockOkImage {
      referrerPolicy = '';
      naturalWidth = 0;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        setTimeout(() => {
          this.naturalWidth = 4096;
          this.onload?.();
        }, 0);
      }
    }
    globalThis.Image = MockOkImage as unknown as typeof Image;

    try {
      const iframeOk = await probeIframeSource('https://mapgenie.io/red-dead-redemption-2/maps/world');
      expect(iframeOk).toBe(false);

      const resolved = await resolveBestMapSourceWithFallback(
        {
          gameId: 'rdr2',
          mapId: 'world',
          name: 'RDR2 World',
          nameAr: 'خريطة RDR2',
          sourceType: 'iframe_embed',
          sourceUrl: 'https://mapgenie.io/red-dead-redemption-2/maps/world',
          imageUrl: 'https://mapgenie.io/red-dead-redemption-2/maps/world',
          backupSources: [
            { sourceType: 'image_url', sourceUrl: './assets/maps/rdr2_world.jpg' },
          ],
          coordWidth: 8000,
          coordHeight: 6000,
          description: '',
          descriptionAr: '',
        },
        resolveRelativeAssetUrl,
      );
      expect(resolved).not.toBeNull();
      expect(resolved?.sourceType).toBe('image_url');
      expect(resolved?.usedBackupIndex).toBe(0);
      expect(resolved?.sourceUrl).toMatch(/rdr2_world\.jpg$/);
    } finally {
      globalThis.fetch = origFetch;
      globalThis.Image = origImage;
    }
  });

  it('enforces hybrid AI rule moderator (bounds, spam, duplicates, rate limit), storage mesh snapshot, and Q&A hub', () => {
    const mapCfg = { coordWidth: 8000, coordHeight: 6000 };
    const existing = [
      {
        id: 'mk_1',
        gameId: 'rdr2',
        mapId: 'world',
        title: 'Limphany Gold Bar',
        description: 'Under the sheriff desk',
        category: 'treasure' as const,
        x: 3200,
        z: 2800,
        authorUid: 'u1',
        authorName: 'Arthur',
        confirmCount: 4,
        rejectCount: 0,
        createdAtMs: 100,
        updatedAtMs: 100,
      },
    ];

    expect(
      evaluateMarkerSubmissionRules(
        { title: 'Out of Bounds', description: 'Invalid spot', x: 9500, z: 100, category: 'secret' },
        existing,
        mapCfg,
      ).decision,
    ).toBe('rejected');

    expect(
      evaluateMarkerSubmissionRules(
        { title: 'Free Coins', description: 'Join https://t.me/spam now', x: 1000, z: 1000, category: 'secret' },
        existing,
        mapCfg,
      ).decision,
    ).toBe('rejected');

    expect(
      evaluateMarkerSubmissionRules(
        { title: 'Limphany Gold Bar', description: 'Sheriff desk gold', x: 3220, z: 2810, category: 'treasure' },
        existing,
        mapCfg,
      ).decision,
    ).toBe('rejected');

    expect(
      evaluateMarkerSubmissionRules(
        { title: 'Border Edge Clue', description: 'Check behind the rocks', x: 40, z: 3000, category: 'mystery' },
        existing,
        mapCfg,
      ).decision,
    ).toBe('pending_review');

    expect(
      evaluateMarkerSubmissionRules(
        { title: 'Mount Shann Sundial', description: 'Panoramic stone circle on summit ridge', x: 1800, z: 2200, category: 'mystery' },
        existing,
        mapCfg,
      ).decision,
    ).toBe('verified');

    // Rate limiter allows 4 in window and rejects 5th
    expect(checkBrowserSubmissionRateLimit(4, 60_000).allowed).toBe(true);
    expect(checkBrowserSubmissionRateLimit(4, 60_000).allowed).toBe(true);
    expect(checkBrowserSubmissionRateLimit(4, 60_000).allowed).toBe(true);
    expect(checkBrowserSubmissionRateLimit(4, 60_000).allowed).toBe(true);
    expect(checkBrowserSubmissionRateLimit(4, 60_000).allowed).toBe(false);

    // Scoped Q&A Hub stays isolated per game
    const q = addVisitorQuestion({ gameId: 'elden_ring', question: 'Where is the somber smithing stone bell bearing 1?' });
    const updatedQ = addAnswerToLocalQuestion({
      gameId: 'elden_ring',
      questionId: q.id,
      text: 'Inside Raya Lucaria Crystal Tunnel in Liurnia.',
      isVerified: false,
    });
    expect(loadLocalGameQuestions('elden_ring')).toHaveLength(1);
    expect(loadLocalGameQuestions('gta6')).toHaveLength(0);
    const mergedQ = mergeGameQuestions([], [], updatedQ);
    expect(mergedQ[0].answers).toHaveLength(1);

    // Media CDN & Google Drive Snapshot builder
    saveOwnerMediaCdnSettings({
      ...DEFAULT_MEDIA_CDN_SETTINGS,
      provider: 'imgbb',
      imgbbApiKey: 'test_imgbb_key',
    });
    expect(loadOwnerMediaCdnSettings().provider).toBe('imgbb');

    const snapshot = buildAtlasDriveSnapshot({
      games: GAMES_REGISTRY,
      newsItems: [],
      markers: existing,
      questions: mergedQ,
    });
    expect(snapshot.schemaVersion).toBe(1);
    expect(snapshot.games.length).toBeGreaterThanOrEqual(16);
    expect(snapshot.markers).toHaveLength(1);
    expect(snapshot.questions).toHaveLength(1);
  });
});
