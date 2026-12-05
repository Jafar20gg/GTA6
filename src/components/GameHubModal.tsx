import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  X,
  Crosshair,
  Compass,
  Lock,
  Globe,
  LogIn,
  LogOut,
  Plus,
  Layers,
  Image as ImageIcon,
  ExternalLink,
} from 'lucide-react';
import { TERRAINS } from '../data/maps';
import { TerrainId } from '../types';
import { AdsConfig, AdSlotItem, GameDefinition, GameId } from '../types/multigame';
import { isOwnerAdminEmail } from '../config/backendConfig';
import { getMarkerVerificationStatus } from '../services/gameIsolation';
import {
  fetchStaticMapFile,
  loadVisitorMarkers,
  loadVisitorRoutes,
  loadVisitorVotes,
  mergeExplorationRoutes,
  mergeMapMarkers,
} from '../services/staticDataService';
import { AdBannerBar } from './AdBannerBar';

interface GamePreviewSummary {
  markersTotal: number;
  verifiedCount: number;
  secretsTreasuresCount: number;
  routesCount: number;
}

interface GameHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  games: GameDefinition[];
  activeGameId: GameId;
  activeArmaTerrainId: TerrainId;
  activeExploreMapId: string;
  onSelectArmaTerrain: (terrainId: TerrainId) => void;
  onSelectExploreMap: (gameId: GameId, mapId: string) => void;
  onOpenAdminPanel: (
    initialTab?: 'analytics' | 'games' | 'maps' | 'ads' | 'backup',
    preselectedGameId?: string,
  ) => void;
  adsConfig?: AdsConfig;
  adSlots?: AdSlotItem[];
  lang: 'en' | 'ar';
  onToggleLang: () => void;
  user: User | null;
  authBusy: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}

export const GameHubModal: React.FC<GameHubModalProps> = ({
  isOpen,
  onClose,
  games,
  activeGameId,
  activeArmaTerrainId,
  activeExploreMapId,
  onSelectArmaTerrain,
  onSelectExploreMap,
  onOpenAdminPanel,
  adsConfig,
  adSlots,
  lang,
  onToggleLang,
  user,
  authBusy,
  onSignIn,
  onSignOut,
}) => {
  const [previewsByGame, setPreviewsByGame] = useState<Record<string, GamePreviewSummary>>({});

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const loadSummaries = async () => {
      const next: Record<string, GamePreviewSummary> = {};
      await Promise.all(
        games
          .filter((g) => g.mode === 'community_explore')
          .map(async (g) => {
            let markersTotal = 0;
            let verifiedCount = 0;
            let secretsTreasuresCount = 0;
            let routesCount = 0;

            await Promise.all(
              (g.maps || []).map(async (m) => {
                const file = await fetchStaticMapFile(m.gameId, m.mapId, m.dataFile);
                const merged = mergeMapMarkers(
                  file?.markers || [],
                  [],
                  loadVisitorMarkers(m.gameId, m.mapId),
                  loadVisitorVotes(m.gameId, m.mapId),
                );
                markersTotal += merged.length;
                verifiedCount += merged.filter(
                  (mk) => getMarkerVerificationStatus(mk.confirmCount, mk.rejectCount) === 'verified',
                ).length;
                secretsTreasuresCount += merged.filter(
                  (mk) => mk.category === 'secret' || mk.category === 'treasure',
                ).length;
                const mergedRoutes = mergeExplorationRoutes(
                  file?.routes || [],
                  [],
                  loadVisitorRoutes(m.gameId, m.mapId),
                );
                routesCount += mergedRoutes.length;
              }),
            );

            next[g.id] = {
              markersTotal,
              verifiedCount,
              secretsTreasuresCount,
              routesCount,
            };
          }),
      );
      if (!cancelled) {
        setPreviewsByGame(next);
      }
    };

    void loadSummaries();
    return () => {
      cancelled = true;
    };
  }, [isOpen, games]);

  if (!isOpen) return null;
  const isAr = lang === 'ar';
  const isOwner = Boolean(user && isOwnerAdminEmail(user.email));
  const armaTerrains = Object.values(TERRAINS);

  return (
    <div
      className="fixed inset-0 z-[1080] bg-slate-950/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
      dir={isAr ? 'rtl' : 'ltr'}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-4xl max-h-[90vh] bg-[#0b1018]/95 border border-white/10 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-white">
              {isAr ? 'مركز الألعاب والخرائط' : 'Game & Map Hub'}
            </h2>
            <p className="text-xs text-slate-400">
              {isAr
                ? 'اختر اللعبة والخريطة الفرعية للتنقل واستكشاف المواقع'
                : 'Select a game and map to explore or run tactical planning'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {user ? (
              <button
                type="button"
                onClick={onSignOut}
                disabled={authBusy}
                className="min-h-[40px] px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 text-slate-400" />
                <span className="max-w-[110px] truncate">
                  {user.displayName || (isAr ? 'خروج' : 'Sign Out')}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                disabled={authBusy}
                className="min-h-[40px] px-3 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-xs font-bold text-amber-300 flex items-center gap-1.5 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{isAr ? 'دخول Google' : 'Sign In'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleLang}
              className="min-h-[40px] px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-mono font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-sky-400" />
              <span>{isAr ? 'EN' : 'AR'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label={isAr ? 'إغلاق' : 'Close'}
              className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Game Cards Grid */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-4">
          {(adSlots || adsConfig) && (
            <AdBannerBar ads={adSlots} config={adsConfig} variant="game_hub" lang={lang} />
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {games.map((game) => {
              const isSelectedGame = game.id === activeGameId;
              const accent = game.accentColor || (game.mode === 'tactical_fcs' ? '#38bdf8' : '#fbbf24');
              const isArma = game.mode === 'tactical_fcs';
              const summary = previewsByGame[game.id];

              return (
                <div
                  key={game.id}
                  className={`rounded-2xl p-4 border transition-colors flex flex-col justify-between gap-4 ${
                    isSelectedGame
                      ? 'bg-slate-900/95 border-white/25'
                      : 'bg-slate-900/55 border-white/10 hover:border-white/20'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border border-white/10 bg-slate-950/70"
                          style={{ color: accent }}
                        >
                          {isArma ? (
                            <Crosshair className="w-4 h-4" />
                          ) : (
                            <Compass className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm sm:text-base font-bold text-white truncate">
                            {isAr ? game.nameAr : game.name}
                          </h3>
                          <p className="text-[11px] text-slate-400 tabular-nums truncate">
                            {isArma
                              ? isAr
                                ? 'حاسبة هاون تكتيكية · 3 خرائط'
                                : 'Tactical Artillery FCS · 3 Terrains'
                              : summary
                              ? isAr
                                ? `${summary.markersTotal} علامة · ${summary.verifiedCount} مؤكدة · ${summary.secretsTreasuresCount} سر وكنز · ${summary.routesCount} مسار`
                                : `${summary.markersTotal} markers · ${summary.verifiedCount} verified · ${summary.secretsTreasuresCount} secrets & treasures · ${summary.routesCount} routes`
                              : `${game.maps?.length || 0} ${isAr ? 'خريطة استكشافية' : 'Explore Maps'}`}
                          </p>
                        </div>
                      </div>

                      {isSelectedGame && (
                        <span
                          className="text-[11px] font-bold shrink-0"
                          style={{ color: accent }}
                        >
                          {isAr ? 'نشطة الآن' : 'Active'}
                        </span>
                      )}
                    </div>

                    {(isAr ? game.descriptionAr || game.description : game.description) && (
                      <p className="text-xs text-slate-400 leading-relaxed pt-1">
                        {isAr ? game.descriptionAr || game.description : game.description}
                      </p>
                    )}
                  </div>

                  {/* Sub-Maps Selection */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold text-slate-400">
                      {isAr ? 'اختر الخريطة الفرعية:' : 'Select Map:'}
                    </div>

                    {isArma ? (
                      <div className="grid grid-cols-3 gap-2">
                        {armaTerrains.map((terrain) => {
                          const isCurrentMap =
                            isSelectedGame && activeArmaTerrainId === terrain.id;
                          return (
                            <button
                              key={terrain.id}
                              type="button"
                              onClick={() => {
                                onSelectArmaTerrain(terrain.id);
                                onClose();
                              }}
                              className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-bold transition-colors flex flex-col items-start justify-center cursor-pointer ${
                                isCurrentMap
                                  ? 'bg-sky-500 text-slate-950 border-sky-400'
                                  : 'bg-slate-950/75 hover:bg-slate-800 text-slate-200 border-white/10'
                              }`}
                            >
                              <span className="truncate w-full text-start">{terrain.name}</span>
                              <span
                                className={`text-[10px] font-mono tabular-nums ${
                                  isCurrentMap ? 'text-slate-900/80' : 'text-slate-400'
                                }`}
                              >
                                {terrain.worldSize === 4096 ? '4.1 km' : '12.8 km'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : game.maps && game.maps.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {game.maps.map((m) => {
                          const isCurrentMap =
                            isSelectedGame && activeExploreMapId === m.mapId;
                          return (
                            <button
                              key={m.mapId}
                              type="button"
                              onClick={() => {
                                onSelectExploreMap(game.id, m.mapId);
                                onClose();
                              }}
                              className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold transition-colors flex items-center gap-2 cursor-pointer ${
                                isCurrentMap
                                  ? 'bg-amber-400 text-slate-950 border-amber-300'
                                  : 'bg-slate-950/75 hover:bg-slate-800 text-slate-200 border-white/10'
                              }`}
                            >
                              {m.sourceType === 'xyz_tiles' ? (
                                <Layers className="w-3.5 h-3.5 shrink-0" />
                              ) : m.sourceType === 'iframe_embed' ? (
                                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>{isAr ? m.nameAr : m.name}</span>
                            </button>
                          );
                        })}
                        {isOwner && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenAdminPanel('maps', game.id);
                            }}
                            className="min-h-[44px] px-3 py-2 rounded-xl border border-dashed border-white/20 hover:border-white/40 text-xs font-semibold text-slate-300 hover:text-white flex items-center gap-1.5 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{isAr ? 'خريطة جديدة' : 'Add Map'}</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-500">
                        {isAr ? 'لا توجد خرائط متاحة لهذه اللعبة حالياً.' : 'No maps available yet.'}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer with Discreet Owner-Only Lock Entry */}
        <div className="px-4 sm:px-6 py-3 border-t border-white/10 bg-slate-950/60 flex items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-slate-400">
            {isAr
              ? 'كل لعبة تحتفظ بعلاماتها وإعداداتها بشكل معزول تماماً.'
              : 'Each game keeps its markers and settings strictly isolated.'}
          </p>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenAdminPanel('analytics');
            }}
            aria-label={isAr ? 'لوحة تحكم المالك' : 'Owner Control Panel'}
            title={isAr ? 'لوحة تحكم المالك' : 'Owner Control Panel'}
            className="min-w-[36px] min-h-[36px] rounded-lg text-slate-600 hover:text-slate-200 hover:bg-white/5 flex items-center justify-center transition-colors cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
