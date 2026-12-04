import React from 'react';
import { User } from 'firebase/auth';
import {
  X,
  Crosshair,
  Compass,
  SlidersHorizontal,
  Globe,
  LogIn,
  LogOut,
  Plus,
  Layers,
  Image as ImageIcon,
} from 'lucide-react';
import { TERRAINS } from '../data/maps';
import { TerrainId } from '../types';
import { GameDefinition, GameId } from '../types/multigame';

interface GameHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  games: GameDefinition[];
  activeGameId: GameId;
  activeArmaTerrainId: TerrainId;
  activeExploreMapId: string;
  onSelectArmaTerrain: (terrainId: TerrainId) => void;
  onSelectExploreMap: (gameId: GameId, mapId: string) => void;
  onOpenAdminPanel: (initialTab?: 'games' | 'maps' | 'backup', preselectedGameId?: string) => void;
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
  lang,
  onToggleLang,
  user,
  authBusy,
  onSignIn,
  onSignOut,
}) => {
  if (!isOpen) return null;
  const isAr = lang === 'ar';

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
                ? 'اختر اللعبة والخريطة الفرعية أو أضف خرائط مخصصة عالية الدقة'
                : 'Select a game and map or manage custom cloud worlds'}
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
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {games.map((game) => {
              const isSelectedGame = game.id === activeGameId;
              const accent = game.accentColor || (game.mode === 'tactical_fcs' ? '#38bdf8' : '#fbbf24');
              const isArma = game.mode === 'tactical_fcs';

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
                          <p className="text-[11px] text-slate-400">
                            {isArma
                              ? isAr
                                ? 'حاسبة هاون تكتيكية · 3 خرائط'
                                : 'Tactical Artillery FCS · 3 Terrains'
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
                              ) : (
                                <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>{isAr ? m.nameAr : m.name}</span>
                            </button>
                          );
                        })}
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
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenAdminPanel('maps', game.id);
                        }}
                        className="w-full min-h-[44px] px-3 rounded-xl border border-dashed border-amber-400/40 bg-amber-400/5 hover:bg-amber-400/10 text-amber-300 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>
                          {isAr
                            ? 'أضف أول خريطة لهذه اللعبة'
                            : 'Add first map to this game'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer Action Bar -> Open Map & Data Management Panel */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-white/10 bg-slate-950/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-slate-400">
            {isAr
              ? 'كل لعبة تحتفظ بعلاماتها وإعداداتها بشكل معزول تماماً.'
              : 'Each game keeps its markers and settings strictly isolated.'}
          </p>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenAdminPanel('maps');
            }}
            className="min-h-[44px] px-4 rounded-xl bg-white text-slate-950 hover:bg-slate-200 text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4 shrink-0" />
            <span>
              {isAr ? 'لوحة إدارة الخرائط والبيانات' : 'Manage Maps & Data'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
