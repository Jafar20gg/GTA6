import { describe, it, expect, beforeEach } from 'vitest';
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
} from './gameIsolation';
import { StorageService } from './storageService';
import { grantStorage } from './storageConsent';
import { GAMES_REGISTRY } from '../data/games';
import { computeNormalizedBounds, validateExternalMapUrl } from './mapImageService';
import { buildMarkersExportJson, buildStaticGamesCatalogJson, buildStaticMapFileJson, parseImportedMarkersJson } from './platformCatalogService';
import {
  addVisitorMarker,
  getStaticMapJsonPath,
  loadVisitorMarkers,
  loadVisitorVotes,
  mergeMapMarkers,
  resolveRelativeAssetUrl,
  toggleVisitorVote,
} from './staticDataService';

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

  it('computes player verification status badges accurately from confirm/reject counts', () => {
    expect(getMarkerVerificationStatus(0, 0)).toBe('pending');
    expect(getMarkerVerificationStatus(1, 0)).toBe('pending');
    expect(getMarkerVerificationStatus(2, 0)).toBe('verified');
    expect(getMarkerVerificationStatus(5, 2)).toBe('verified');
    expect(getMarkerVerificationStatus(2, 2)).toBe('disputed');
    expect(getMarkerVerificationStatus(0, 3)).toBe('disputed');
    expect(getMarkerVerificationStatus(3, 2)).toBe('pending');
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
      category: 'treasure',
      x: 1500,
      z: 2200,
    });

    expect(loadVisitorMarkers('gta6', 'leonida')).toHaveLength(1);
    expect(loadVisitorMarkers('gta6', 'vice_city')).toHaveLength(0);

    const voteRes = toggleVisitorVote('gta6', 'leonida', added.id, 'confirm');
    expect(voteRes.nextVote).toBe('confirm');
    expect(loadVisitorVotes('gta6', 'leonida')[added.id]).toBe('confirm');

    const merged = mergeMapMarkers([], [], loadVisitorMarkers('gta6', 'leonida'), loadVisitorVotes('gta6', 'leonida'));
    expect(merged).toHaveLength(1);
    expect(merged[0].confirmCount).toBe(1);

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
      category: 'secret' as const,
      x: 1200,
      z: 4500,
      authorUid: 'u1',
      authorName: 'Explorer',
      confirmCount: 3,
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
      category: 'secret',
      x: 1200,
      z: 4500,
    });

    const gta6 = GAMES_REGISTRY.find((g) => g.id === 'gta6')!;
    const catalogJson = JSON.parse(buildStaticGamesCatalogJson(GAMES_REGISTRY, ['arma_reforger', 'gta6']));
    expect(catalogJson.schemaVersion).toBe(1);
    expect(catalogJson.gameOrder).toEqual(['arma_reforger', 'gta6']);
    const exportedGta6 = catalogJson.games.find((g: { id: string }) => g.id === 'gta6');
    expect(exportedGta6.maps[0].dataFile).toBe('./data/maps/gta6_leonida.json');

    const mapJson = JSON.parse(buildStaticMapFileJson(gta6.maps![0], [sampleMarker]));
    expect(mapJson.schemaVersion).toBe(1);
    expect(mapJson.gameId).toBe('gta6');
    expect(mapJson.mapId).toBe('leonida');
    expect(mapJson.markers).toHaveLength(1);
    expect(mapJson.markers[0].sourceScope).toBe('static');
  });
});
