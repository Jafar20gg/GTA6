import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Check,
  Compass,
  Copy,
  HelpCircle,
  MapPin,
  MessageCircle,
  Newspaper,
  Search,
  Send,
  ShieldCheck,
  Sliders,
  Sparkles,
  ThumbsUp,
} from 'lucide-react';
import {
  CommunityMarkerRecord,
  GameDefinition,
  GameNewsItem,
  GameQuestionRecord,
  GameSecretGuide,
  GameThemeTokens,
  PlatformLocale,
  SettingsPresetKey,
} from '../types/multigame';
import {
  getCategoryLabel,
  getPlatformText,
  isRtlLocale,
  pickLocalizedText,
} from '../i18n/platformI18n';
import { checkBrowserSubmissionRateLimit } from '../services/aiModeratorService';
import { getMarkerVerificationStatus } from '../services/gameIsolation';
import { NewsFeedSection } from './NewsFeedSection';

export type GamePortalTabId = 'maps' | 'secrets' | 'settings' | 'news' | 'qa';

interface GamePortalTabBarProps {
  activeTab: GamePortalTabId;
  onSelectTab: (tab: GamePortalTabId) => void;
  lang: PlatformLocale;
  themeTokens: GameThemeTokens;
  showTopBar: boolean;
  secretsCount: number;
  qaCount: number;
}

export const GamePortalTabBar: React.FC<GamePortalTabBarProps> = ({
  activeTab,
  onSelectTab,
  lang,
  themeTokens,
  showTopBar,
  secretsCount,
  qaCount,
}) => {
  const t = getPlatformText(lang);
  const rtl = isRtlLocale(lang);

  const tabs: Array<{
    id: GamePortalTabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'maps', label: t.portalTabMaps, icon: MapPin },
    { id: 'secrets', label: t.portalTabSecrets, icon: Compass, count: secretsCount },
    { id: 'settings', label: t.portalTabSettings, icon: Sliders },
    { id: 'news', label: t.portalTabNews, icon: Newspaper },
    { id: 'qa', label: t.portalTabQa, icon: MessageCircle, count: qaCount },
  ];

  return (
    <nav
      dir={rtl ? 'rtl' : 'ltr'}
      aria-label="Game Portal Sections"
      style={{
        backgroundColor: themeTokens.surface,
        borderColor: themeTokens.borderSubtle,
      }}
      className={`${
        showTopBar ? 'pt-[62px] sm:pt-[64px]' : 'pt-2'
      } pb-2 px-2.5 sm:px-4 border-b shrink-0 z-[1040]`}
    >
      <div className="max-w-6xl mx-auto flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              style={
                active
                  ? {
                      backgroundColor: themeTokens.accent,
                      color: themeTokens.accentContrast,
                      borderColor: themeTokens.accent,
                      borderRadius: themeTokens.radiusControl,
                    }
                  : {
                      borderRadius: themeTokens.radiusControl,
                    }
              }
              className={`min-h-[36px] px-3 py-1.5 border text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'shadow-sm'
                  : 'bg-slate-900/75 hover:bg-slate-800/90 text-slate-300 border-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && tab.count > 0 && (
                <span
                  className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded ${
                    active ? 'bg-black/20' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
};

/* ---------- TAB 2: SECRETS & TREASURES ---------- */

interface SecretsTabViewProps {
  activeGame: GameDefinition;
  markers: CommunityMarkerRecord[];
  lang: PlatformLocale;
  themeTokens: GameThemeTokens;
  onViewOnMap: (target: { mapId: string; x: number; z: number; markerId?: string }) => void;
}

export const SecretsTabView: React.FC<SecretsTabViewProps> = ({
  activeGame,
  markers,
  lang,
  themeTokens,
  onViewOnMap,
}) => {
  const rtl = isRtlLocale(lang);
  const t = getPlatformText(lang);
  const [searchQuery, setSearchQuery] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState<'all' | 'easy' | 'medium' | 'hard'>('all');

  const curatedSecrets: GameSecretGuide[] = useMemo(
    () => activeGame.secrets || [],
    [activeGame.secrets],
  );

  const liveSecrets: GameSecretGuide[] = useMemo(() => {
    const existingTitles = new Set(curatedSecrets.map((s) => s.title.toLowerCase()));
    return markers
      .filter((m) => !existingTitles.has(m.title.toLowerCase()))
      .slice(0, 24)
      .map((m) => ({
        id: m.id,
        title: m.title,
        titleAr: pickLocalizedText(
          m.localizedTitle as { en: string; ar: string } | undefined,
          'ar',
          m.title,
        ),
        description: m.description,
        descriptionAr: pickLocalizedText(
          m.localizedDescription as { en: string; ar: string } | undefined,
          'ar',
          m.description,
        ),
        unlockSteps: m.accessGuide || '',
        unlockStepsAr: m.accessGuide || '',
        difficulty: 'medium' as const,
        category: m.category,
        mapId: m.mapId,
        x: m.x,
        z: m.z,
        verified:
          m.moderationStatus === 'verified' ||
          getMarkerVerificationStatus(m.confirmCount, m.rejectCount) === 'verified',
      }));
  }, [markers, curatedSecrets]);

  const combined = useMemo(() => [...curatedSecrets, ...liveSecrets], [curatedSecrets, liveSecrets]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return combined.filter((item) => {
      if (difficultyFilter !== 'all' && item.difficulty !== difficultyFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.titleAr.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.descriptionAr.toLowerCase().includes(q)
      );
    });
  }, [combined, difficultyFilter, searchQuery]);

  const difficultyLabel = (d: GameSecretGuide['difficulty']) =>
    d === 'easy'
      ? t.secretsDifficultyEasy
      : d === 'hard'
      ? t.secretsDifficultyHard
      : t.secretsDifficultyMedium;

  return (
    <div dir={rtl ? 'rtl' : 'ltr'} className="flex-1 overflow-y-auto bg-[#070b11] px-4 sm:px-6 py-6">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg sm:text-xl font-bold text-white">{t.secretsTitle}</h2>
            <p className="text-xs sm:text-sm text-slate-400">{t.secretsSubtitle}</p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.secretsSearchPlaceholder}
                className="min-h-[38px] ps-9 pe-3 rounded-lg bg-slate-900 border border-white/10 text-xs text-white w-full sm:w-64 focus:outline-none focus:border-amber-400"
              />
            </div>

            <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-white/10">
              {(['all', 'easy', 'medium', 'hard'] as const).map((diff) => {
                const active = difficultyFilter === diff;
                return (
                  <button
                    key={diff}
                    type="button"
                    onClick={() => setDifficultyFilter(diff)}
                    style={
                      active
                        ? { backgroundColor: themeTokens.accent, color: themeTokens.accentContrast }
                        : undefined
                    }
                    className={`min-h-[30px] px-2.5 rounded text-xs font-bold whitespace-nowrap cursor-pointer ${
                      active ? '' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {diff === 'all' ? t.secretsDifficultyAll : difficultyLabel(diff)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-2xl bg-slate-900/60 border border-white/10 p-8 text-center text-sm text-slate-400">
            {t.secretsEmpty}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((item) => {
              const title = rtl ? item.titleAr || item.title : item.title;
              const desc = rtl ? item.descriptionAr || item.description : item.description;
              const steps = rtl ? item.unlockStepsAr || item.unlockSteps : item.unlockSteps;
              return (
                <article
                  key={item.id}
                  style={{
                    backgroundColor: themeTokens.surface,
                    borderColor: themeTokens.borderSubtle,
                    borderRadius: themeTokens.radiusCard,
                  }}
                  className="border p-4 flex flex-col justify-between gap-3.5"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                      <span style={{ color: themeTokens.accent }}>
                        {getCategoryLabel(item.category, lang)} · {difficultyLabel(item.difficulty)}
                      </span>
                      {item.verified && (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{t.secretsVerifiedTag}</span>
                        </span>
                      )}
                    </div>

                    <h3 className="text-sm sm:text-base font-bold text-white leading-snug">{title}</h3>
                    {desc && <p className="text-xs text-slate-300 leading-relaxed">{desc}</p>}

                    {steps && (
                      <div className="rounded-lg bg-slate-950/75 border border-white/10 p-2.5 space-y-1">
                        <div className="text-[11px] font-bold text-slate-200">{t.secretsUnlockSteps}</div>
                        <p className="text-xs text-slate-400 leading-relaxed">{steps}</p>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                      X:{Math.round(item.x)} · Z:{Math.round(item.z)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onViewOnMap({
                          mapId: item.mapId,
                          x: item.x,
                          z: item.z,
                          markerId: curatedSecrets.some((s) => s.id === item.id) ? undefined : item.id,
                        })
                      }
                      style={{
                        backgroundColor: themeTokens.accent,
                        color: themeTokens.accentContrast,
                        borderRadius: themeTokens.radiusControl,
                      }}
                      className="min-h-[34px] px-3 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer hover:brightness-105"
                    >
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>{t.secretsViewOnMap}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

/* ---------- TAB 3: RECOMMENDED SETTINGS & PERFORMANCE ---------- */

interface SettingsGuideTabViewProps {
  activeGame: GameDefinition;
  lang: PlatformLocale;
  themeTokens: GameThemeTokens;
}

export const SettingsGuideTabView: React.FC<SettingsGuideTabViewProps> = ({
  activeGame,
  lang,
  themeTokens,
}) => {
  const rtl = isRtlLocale(lang);
  const t = getPlatformText(lang);
  const [preset, setPreset] = useState<SettingsPresetKey>('max_fps');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const entries = activeGame.settingsGuide || [];
  const presets: Array<{ id: SettingsPresetKey; label: string }> = [
    { id: 'max_fps', label: t.settingsPresetMaxFps },
    { id: 'best_visuals', label: t.settingsPresetBestVisuals },
    { id: 'console', label: t.settingsPresetConsole },
    { id: 'low_spec', label: t.settingsPresetLowSpec },
  ];

  const groupLabel = (g: 'graphics' | 'sensitivity' | 'audio' | 'controls') => {
    if (g === 'sensitivity') return t.settingsGroupSensitivity;
    if (g === 'audio') return t.settingsGroupAudio;
    if (g === 'controls') return t.settingsGroupControls;
    return t.settingsGroupGraphics;
  };

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div dir={rtl ? 'rtl' : 'ltr'} className="flex-1 overflow-y-auto bg-[#070b11] px-4 sm:px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg sm:text-xl font-bold text-white">{t.settingsTitle}</h2>
            <p className="text-xs sm:text-sm text-slate-400">{t.settingsSubtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-white/10">
            {presets.map((p) => {
              const active = preset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPreset(p.id)}
                  style={
                    active
                      ? { backgroundColor: themeTokens.accent, color: themeTokens.accentContrast }
                      : undefined
                  }
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active ? '' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {entries.map((entry) => {
            const label = rtl ? entry.labelAr || entry.label : entry.label;
            const explanation = rtl ? entry.explanationAr || entry.explanation : entry.explanation;
            const value = entry.presets[preset] || entry.presets.max_fps;
            const isCopied = copiedId === entry.id;

            return (
              <div
                key={entry.id}
                style={{
                  backgroundColor: themeTokens.surface,
                  borderColor: themeTokens.borderSubtle,
                  borderRadius: themeTokens.radiusCard,
                }}
                className="border p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="text-[11px] font-mono uppercase tracking-wider" style={{ color: themeTokens.accent }}>
                    {groupLabel(entry.group)}
                  </div>
                  <h3 className="text-sm font-bold text-white">{label}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{explanation}</p>
                </div>

                <div className="rounded-xl bg-slate-950/90 border border-white/10 px-3 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-mono font-bold text-slate-100 tabular-nums">
                    {value}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy(entry.id, `${label}: ${value}`)}
                    className="min-h-[30px] px-2.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{isCopied ? t.settingsCopiedLabel : t.settingsCopyBtn}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ---------- TAB 4: GAME NEWS ---------- */

export const GameNewsTabView: React.FC<{
  activeGame: GameDefinition;
  newsItems: GameNewsItem[];
  games: GameDefinition[];
  lang: PlatformLocale;
  onOpenMaps: () => void;
}> = ({ activeGame, newsItems, games, lang, onOpenMaps }) => {
  const rtl = isRtlLocale(lang);
  const t = getPlatformText(lang);
  const scopedItems = useMemo(
    () => newsItems.filter((n) => n.gameId === activeGame.id),
    [newsItems, activeGame.id],
  );

  return (
    <div dir={rtl ? 'rtl' : 'ltr'} className="flex-1 overflow-y-auto bg-[#070b11] px-4 sm:px-6 py-6">
      <div className="max-w-6xl mx-auto">
        {scopedItems.length === 0 ? (
          <div className="rounded-2xl bg-slate-900/60 border border-white/10 p-8 text-center text-sm text-slate-400">
            {t.newsEmpty}
          </div>
        ) : (
          <NewsFeedSection
            items={scopedItems}
            games={games}
            locale={lang}
            fixedGameId={activeGame.id}
            variant="landing"
            onOpenGame={() => onOpenMaps()}
          />
        )}
      </div>
    </div>
  );
};

/* ---------- TAB 5: COMMUNITY Q&A HUB ---------- */

interface GameQaTabViewProps {
  activeGame: GameDefinition;
  questions: GameQuestionRecord[];
  lang: PlatformLocale;
  themeTokens: GameThemeTokens;
  user: User | null;
  helpfulVotedIds: string[];
  onAskQuestion: (questionText: string) => Promise<void> | void;
  onPostAnswer: (questionId: string, answerText: string) => Promise<void> | void;
  onUpvoteQuestion: (questionId: string) => Promise<void> | void;
}

export const GameQaTabView: React.FC<GameQaTabViewProps> = ({
  questions,
  lang,
  themeTokens,
  helpfulVotedIds,
  onAskQuestion,
  onPostAnswer,
  onUpvoteQuestion,
}) => {
  const rtl = isRtlLocale(lang);
  const t = getPlatformText(lang);

  const [searchText, setSearchText] = useState('');
  const [questionDraft, setQuestionDraft] = useState('');
  const [answerDraftById, setAnswerDraftById] = useState<Record<string, string>>({});
  const [rateNotice, setRateNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const filteredQuestions = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return questions;
    return questions.filter(
      (item) =>
        item.question.toLowerCase().includes(q) ||
        item.answers.some((a) => a.text.toLowerCase().includes(q)),
    );
  }, [questions, searchText]);

  const handleSubmitQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = questionDraft.trim();
    if (clean.length < 5) return;
    const gate = checkBrowserSubmissionRateLimit(4, 60_000);
    if (!gate.allowed) {
      setRateNotice(`${t.qaCooldownNotice} (${gate.retryAfterSec}s)`);
      return;
    }
    setRateNotice(null);
    setBusy(true);
    try {
      await onAskQuestion(clean);
      setQuestionDraft('');
    } finally {
      setBusy(false);
    }
  };

  const handleReplySubmit = async (e: React.FormEvent, qId: string) => {
    e.preventDefault();
    const clean = (answerDraftById[qId] || '').trim();
    if (clean.length < 3) return;
    const gate = checkBrowserSubmissionRateLimit(4, 60_000);
    if (!gate.allowed) {
      setRateNotice(`${t.qaCooldownNotice} (${gate.retryAfterSec}s)`);
      return;
    }
    setRateNotice(null);
    await onPostAnswer(qId, clean);
    setAnswerDraftById((prev) => ({ ...prev, [qId]: '' }));
  };

  return (
    <div dir={rtl ? 'rtl' : 'ltr'} className="flex-1 overflow-y-auto bg-[#070b11] px-4 sm:px-6 py-6">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-lg sm:text-xl font-bold text-white">{t.qaTitle}</h2>
            <p className="text-xs sm:text-sm text-slate-400">{t.qaSubtitle}</p>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={t.qaSearchPlaceholder}
              className="min-h-[38px] ps-9 pe-3 rounded-lg bg-slate-900 border border-white/10 text-xs text-white w-full sm:w-64 focus:outline-none focus:border-amber-400"
            />
          </div>
        </div>

        {/* Post Question Form */}
        <form
          onSubmit={(e) => void handleSubmitQuestion(e)}
          style={{
            backgroundColor: themeTokens.surface,
            borderColor: themeTokens.borderSubtle,
            borderRadius: themeTokens.radiusCard,
          }}
          className="border p-3.5 flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="text"
            maxLength={300}
            value={questionDraft}
            onChange={(e) => setQuestionDraft(e.target.value)}
            placeholder={t.qaAskPlaceholder}
            className="flex-1 min-h-[42px] px-3 rounded-lg bg-slate-950 border border-white/10 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-400"
          />
          <button
            type="submit"
            disabled={busy || questionDraft.trim().length < 5}
            style={{
              backgroundColor: themeTokens.accent,
              color: themeTokens.accentContrast,
              borderRadius: themeTokens.radiusControl,
            }}
            className="min-h-[42px] px-4 font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <HelpCircle className="w-4 h-4 shrink-0" />
            <span>{t.qaAskBtn}</span>
          </button>
        </form>

        {rateNotice && (
          <div className="rounded-xl bg-amber-500/15 border border-amber-500/40 px-3.5 py-2 text-xs text-amber-200">
            {rateNotice}
          </div>
        )}

        {filteredQuestions.length === 0 ? (
          <div className="rounded-2xl bg-slate-900/60 border border-white/10 p-8 text-center text-sm text-slate-400">
            {t.qaEmpty}
          </div>
        ) : (
          <div className="space-y-4">
            {filteredQuestions.map((item) => {
              const voted = helpfulVotedIds.includes(item.id);
              return (
                <article
                  key={item.id}
                  style={{
                    backgroundColor: themeTokens.surface,
                    borderColor: themeTokens.borderSubtle,
                    borderRadius: themeTokens.radiusCard,
                  }}
                  className="border p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="text-[11px] text-slate-400">{item.authorName}</div>
                      <h3 className="text-sm sm:text-base font-bold text-white leading-snug">
                        {item.question}
                      </h3>
                    </div>

                    <button
                      type="button"
                      disabled={voted}
                      onClick={() => void onUpvoteQuestion(item.id)}
                      className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 shrink-0 tabular-nums cursor-pointer disabled:opacity-60 ${
                        voted
                          ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                          : 'bg-slate-950 hover:bg-slate-800 border-white/10 text-slate-300'
                      }`}
                    >
                      <ThumbsUp className="w-3.5 h-3.5" />
                      <span>
                        {t.qaHelpfulBtn} ({item.helpfulCount})
                      </span>
                    </button>
                  </div>

                  {item.answers.length > 0 && (
                    <div className="space-y-2 ps-3 border-s border-white/10">
                      {item.answers.map((ans) => (
                        <div
                          key={ans.id}
                          className="rounded-lg bg-slate-950/75 border border-white/10 p-2.5 space-y-1"
                        >
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                            <span className="font-bold text-slate-200">{ans.authorName}</span>
                            {ans.isVerified && (
                              <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                                <ShieldCheck className="w-3 h-3" />
                                <span>{t.qaVerifiedBadge}</span>
                              </span>
                            )}
                            {ans.isAiAssisted && (
                              <span className="inline-flex items-center gap-1 text-sky-300 font-semibold">
                                <Sparkles className="w-3 h-3" />
                                <span>{t.qaAiBadge}</span>
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-200 leading-relaxed">{ans.text}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  <form onSubmit={(e) => void handleReplySubmit(e, item.id)} className="flex gap-2 pt-1">
                    <input
                      type="text"
                      maxLength={700}
                      value={answerDraftById[item.id] || ''}
                      onChange={(e) =>
                        setAnswerDraftById((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder={t.qaAnswerPlaceholder}
                      className="flex-1 min-h-[36px] px-3 rounded-lg bg-slate-950 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="submit"
                      disabled={(answerDraftById[item.id] || '').trim().length < 3}
                      className="min-h-[36px] px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
                    >
                      <Send className="w-3 h-3" />
                      <span>{t.qaAnswerBtn}</span>
                    </button>
                  </form>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
