import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, ExternalLink, Newspaper, Sparkles } from 'lucide-react';
import { GameDefinition, GameNewsItem, PlatformLocale } from '../types/multigame';
import {
  formatNewsDate,
  getNewsCategoryLabel,
  getPlatformText,
  isRtlLocale,
  pickLocalizedText,
} from '../i18n/platformI18n';
import { resolveRelativeAssetUrl } from '../services/staticDataService';

interface NewsFeedSectionProps {
  items: GameNewsItem[];
  games: GameDefinition[];
  locale: PlatformLocale;
  variant?: 'landing' | 'hub';
  fixedGameId?: string;
  onOpenGame: (gameId: string) => void;
}

export const NewsFeedSection: React.FC<NewsFeedSectionProps> = ({
  items,
  games,
  locale,
  variant = 'landing',
  fixedGameId,
  onOpenGame,
}) => {
  const isRtl = isRtlLocale(locale);
  const t = getPlatformText(locale);
  const JumpArrow = isRtl ? ArrowLeft : ArrowRight;

  const [gameFilter, setGameFilter] = useState<string>('all');
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const gameById = useMemo(
    () => Object.fromEntries(games.map((g) => [g.id, g])),
    [games],
  );

  const visibleItems = useMemo(() => {
    const effectiveFilter = fixedGameId || gameFilter;
    const filtered =
      effectiveFilter === 'all'
        ? items
        : items.filter((n) => n.gameId === effectiveFilter);
    return variant === 'hub' ? filtered.slice(0, 4) : filtered.slice(0, 6);
  }, [items, gameFilter, fixedGameId, variant]);

  const filterGames = useMemo(() => {
    const presentIds = new Set(items.map((i) => i.gameId));
    return games.filter((g) => presentIds.has(g.id));
  }, [games, items]);

  if (items.length === 0) {
    return null;
  }

  return (
    <section
      dir={isRtl ? 'rtl' : 'ltr'}
      className={variant === 'hub' ? 'space-y-3 pt-2 border-t border-white/10' : 'space-y-4'}
    >
      {/* Header & Game Filter Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
            <Newspaper className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-white truncate">
              {variant === 'hub' ? t.hubNewsTitle : t.newsSectionTitle}
            </h2>
            {variant === 'landing' && (
              <p className="text-xs text-slate-400 truncate">{t.newsSectionSubtitle}</p>
            )}
          </div>
        </div>

        {!fixedGameId && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            <button
              type="button"
              onClick={() => setGameFilter('all')}
              className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                gameFilter === 'all'
                  ? 'bg-amber-400 text-slate-950 border-amber-300'
                  : 'bg-slate-900/70 text-slate-300 border-white/10 hover:border-white/25'
              }`}
            >
              {t.newsAllGames}
            </button>
            {filterGames.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGameFilter(g.id)}
                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  gameFilter === g.id
                    ? 'bg-amber-400 text-slate-950 border-amber-300'
                    : 'bg-slate-900/70 text-slate-300 border-white/10 hover:border-white/25'
                }`}
              >
                {isRtl ? g.nameAr : g.shortName || g.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* News Grid */}
      {visibleItems.length === 0 ? (
        <div className="rounded-2xl bg-slate-900/50 border border-white/10 p-4 text-xs text-slate-400 text-center">
          {t.newsEmpty}
        </div>
      ) : (
        <div
          className={
            variant === 'hub'
              ? 'grid grid-cols-1 sm:grid-cols-2 gap-3'
              : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4'
          }
        >
          {visibleItems.map((item) => {
            const game = gameById[item.gameId];
            const accent = game?.accentColor || '#fbbf24';
            const gameTitle = game ? (isRtl ? game.nameAr : game.shortName || game.name) : item.gameId;
            const titleText = pickLocalizedText(item.title, locale);
            const summaryText = pickLocalizedText(item.summary, locale);
            const catLabel = getNewsCategoryLabel(item.category, locale);
            const dateLabel = formatNewsDate(item.publishedAt, locale);
            const resolvedThumb =
              item.imageUrl && !failedImages[item.id]
                ? resolveRelativeAssetUrl(item.imageUrl)
                : '';

            return (
              <article
                key={item.id}
                className="rounded-2xl bg-slate-900/65 border border-white/10 hover:border-white/20 transition-colors flex flex-col justify-between overflow-hidden"
              >
                {resolvedThumb && variant === 'landing' && (
                  <div className="h-32 w-full bg-slate-950 overflow-hidden border-b border-white/10">
                    <img
                      src={resolvedThumb}
                      alt={titleText}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedImages((prev) => ({ ...prev, [item.id]: true }))
                      }
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-400">
                      <span className="font-bold" style={{ color: accent }}>
                        {gameTitle}
                      </span>
                      <span className="text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-300">{catLabel}</span>
                      {dateLabel && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono tabular-nums">{dateLabel}</span>
                        </>
                      )}
                      {item.aiGenerated && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">
                            ·
                          </span>
                          <span className="inline-flex items-center gap-1 text-sky-300">
                            <Sparkles className="w-3 h-3" />
                            <span>{t.newsAiTag}</span>
                          </span>
                        </>
                      )}
                    </div>

                    <h3 className="text-sm font-bold text-white leading-snug line-clamp-2">
                      {titleText}
                    </h3>
                    <p className="text-xs text-slate-400 leading-relaxed line-clamp-3">
                      {summaryText}
                    </p>
                  </div>

                  <div className="pt-2 border-t border-white/5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenGame(item.gameId)}
                      className="text-xs font-bold text-amber-300 hover:text-amber-200 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <span>{t.newsOpenMap}</span>
                      <JumpArrow className="w-3.5 h-3.5 shrink-0" />
                    </button>

                    {item.linkUrl && (
                      <a
                        href={item.linkUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-semibold text-slate-400 hover:text-white inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <span>{t.newsExternalLink}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
