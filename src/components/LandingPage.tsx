import React, { useMemo } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowRight,
  Compass,
  Crosshair,
  Globe,
  Layers,
  Lock,
  Play,
  Route,
  ShieldCheck,
} from 'lucide-react';
import { AdSlotItem, GameDefinition } from '../types/multigame';
import { resolveRelativeAssetUrl } from '../services/staticDataService';
import { AdBannerBar } from './AdBannerBar';

interface LandingPageProps {
  lang: 'en' | 'ar';
  onToggleLang: () => void;
  games: GameDefinition[];
  lastGameName: string;
  lastMapName: string;
  lastAccentColor: string;
  adSlots: AdSlotItem[];
  dismissedAdIds: string[];
  onDismissAd: (adId?: string) => void;
  onEnterHub: () => void;
  onResumeLastMap: () => void;
  onQuickJumpGame: (gameId: string) => void;
  onOpenAdmin: () => void;
  user: User | null;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  lang,
  onToggleLang,
  games,
  lastGameName,
  lastMapName,
  lastAccentColor,
  adSlots,
  dismissedAdIds,
  onDismissAd,
  onEnterHub,
  onResumeLastMap,
  onQuickJumpGame,
  onOpenAdmin,
}) => {
  const isAr = lang === 'ar';
  const heroImgUrl = useMemo(() => resolveRelativeAssetUrl('./assets/previews/hero_maps.jpg'), []);
  const EnterArrow = isAr ? ArrowLeft : ArrowRight;

  const features = [
    {
      num: '01.',
      icon: Compass,
      accent: '#fbbf24',
      title: isAr ? 'خرائط الأسرار والكنوز التفاعلية' : 'Interactive Discovery Maps',
      desc: isAr
        ? 'استكشف ولاية ليونيدا في GTA 6 بمناطقها الست مع تفاصيل الوصول والصور، وخرائط RDR2 و Elden Ring التفاعلية.'
        : 'Explore all 6 GTA 6 Leonida regions with access guides & screenshots alongside RDR2 and Elden Ring companion maps.',
    },
    {
      num: '02.',
      icon: Crosshair,
      accent: '#38bdf8',
      title: isAr ? 'حاسبة Arma Reforger التكتيكية' : 'Arma Reforger Tactical FCS',
      desc: isAr
        ? 'منظومة مدفعية باليستية معزولة تماماً لخرائط Everon و Arland و Kolguyev بحسابات السمت والزاوية بدقة.'
        : 'Isolated mortar ballistic calculator and grid planner for Everon, Arland, and Kolguyev without touching legacy data.',
    },
    {
      num: '03.',
      icon: Route,
      accent: '#a855f7',
      title: isAr ? 'مسارات الاستكشاف ونقاط المكتشف' : 'Exploration Routes & Explorer Points',
      desc: isAr
        ? 'اربط 3 إلى 5 نقاط في مسار مرقّم واحد واكسب نقاط المكتشف عند تأكيد مواقعك من بقية اللاعبين.'
        : 'Chain 3 to 5 linked discoveries into a numbered route and earn Explorer Points as players verify your pins.',
    },
    {
      num: '04.',
      icon: ShieldCheck,
      accent: '#10b981',
      title: isAr ? 'تحقق جماعي وحماية من السبام' : 'Crowd Verification & Anti-Spam',
      desc: isAr
        ? 'تتحول العلامة إلى مؤكدة تلقائياً عند 5 أصوات صحيحة، وتُحذف العلامات الوهمية فورياً عند -3 مع حماية Captcha.'
        : 'Pins upgrade to Verified at 5+ player confirmations while spam drops off automatically at -3 rejections.',
    },
  ];

  const featuredGames = games.slice(0, 4);

  return (
    <div
      className="min-h-dvh w-full bg-[#070b11] text-slate-100 overflow-y-auto flex flex-col"
      dir={isAr ? 'rtl' : 'ltr'}
    >
      {/* Top Minimal Header */}
      <header className="w-full border-b border-white/10 bg-[#070b11]/85 backdrop-blur-xl sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-400/35 flex items-center justify-center text-amber-300 shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="text-sm sm:text-base font-bold text-white tracking-tight block truncate">
                {isAr ? 'أطلس الخرائط التكتيكية والاستكشاف' : 'Atlas Game Maps Platform'}
              </span>
              <span className="text-[11px] text-slate-400 block truncate">
                {isAr
                  ? 'GTA 6 · Arma Reforger · RDR2 · Elden Ring'
                  : 'Multi-Game Interactive Cartography'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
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
              onClick={onEnterHub}
              className="min-h-[40px] px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>{isAr ? 'مركز الخرائط' : 'Map Hub'}</span>
              <EnterArrow className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-10">
        {/* Hero Split */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-center">
          <div className="lg:col-span-6 space-y-5">
            <p className="text-xs font-mono uppercase tracking-widest text-amber-300">
              {isAr
                ? 'منصة خرائط متعددة الألعاب · مجتمعية وتكتيكية'
                : 'MULTI-GAME EXPLORATION & TACTICAL PLATFORM'}
            </p>

            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-white leading-[1.15] tracking-tight">
              {isAr
                ? 'اكشف الأسرار والكنوز، وخطط مساراتك بدقة'
                : 'Uncover World Secrets, Routes & Tactical Coordinates'}
            </h1>

            <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-xl">
              {isAr
                ? 'منصة موحّدة تجمع خرائط العالم المفتوح التفاعلية (GTA 6، Red Dead Redemption 2، Elden Ring) مع حاسبة الهاون التكتيكية لـ Arma Reforger بعزل كامل لكل لعبة، مع مشاركة اللاعبين والتصويت الذكي.'
                : 'One unified platform combining interactive open-world discovery maps (GTA 6, Red Dead Redemption 2, Elden Ring) with the isolated Arma Reforger artillery computer, powered by crowd verification.'}
            </p>

            {/* Primary & Resume CTAs */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
              <button
                type="button"
                onClick={onEnterHub}
                className="min-h-[48px] px-6 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm sm:text-base flex items-center justify-center gap-2.5 shadow-lg shadow-amber-500/15 transition-colors cursor-pointer"
              >
                <span>
                  {isAr ? 'دخول المنصة واستعراض الخرائط' : 'Enter Platform & Browse Maps'}
                </span>
                <EnterArrow className="w-4 h-4 shrink-0" />
              </button>

              <button
                type="button"
                onClick={onResumeLastMap}
                className="min-h-[48px] px-4 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-white/15 text-slate-100 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 shrink-0" style={{ color: lastAccentColor }} />
                <span className="truncate max-w-[230px]">
                  {isAr
                    ? `استكمال آخر خريطة: ${lastGameName} · ${lastMapName}`
                    : `Resume: ${lastGameName} · ${lastMapName}`}
                </span>
              </button>
            </div>

            {/* Quick Game Jumps (Unboxed Typographic Links) */}
            <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-400">
              <span>{isAr ? 'انتقال مباشر:' : 'Quick Jump:'}</span>
              {featuredGames.map((g, i) => (
                <React.Fragment key={g.id}>
                  <button
                    type="button"
                    onClick={() => onQuickJumpGame(g.id)}
                    className="font-semibold text-slate-200 hover:text-amber-300 transition-colors cursor-pointer"
                  >
                    {isAr ? g.nameAr : g.name}
                  </button>
                  {i < featuredGames.length - 1 && (
                    <span className="text-slate-600" aria-hidden="true">
                      ·
                    </span>
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>

          {/* 16:9 Visual Cartography Card */}
          <div className="lg:col-span-6">
            <div className="relative rounded-2xl overflow-hidden border border-white/15 bg-slate-900 shadow-2xl aspect-video">
              <img
                src={heroImgUrl}
                alt={isAr ? 'خرائط المنصة التفاعلية' : 'Interactive game cartography'}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#070b11] via-[#070b11]/25 to-transparent" />
              <div className="absolute bottom-0 inset-x-0 p-4 sm:p-5 flex items-end justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-mono text-amber-300 tabular-nums">
                    {games.length} {isAr ? 'ألعاب جاهزة للاستكشاف' : 'GAMES READY TO EXPLORE'}
                  </p>
                  <p className="text-sm sm:text-base font-bold text-white truncate">
                    {isAr
                      ? 'ليونيدا الـ 6 مناطق · الغرب المتوحش · الأراضي الوسطى · إيفرون'
                      : 'Leonida 6 Regions · Frontier · Lands Between · Everon'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Optional Landing Ad Slot */}
        <AdBannerBar
          ads={adSlots}
          variant="landing"
          lang={lang}
          dismissedIds={dismissedAdIds}
          onDismiss={onDismissAd}
        />

        {/* 4 Platform Pillars */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {features.map((feat) => {
            const Icon = feat.icon;
            return (
              <div
                key={feat.num}
                className="rounded-2xl bg-slate-900/60 border border-white/10 p-5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold tabular-nums text-slate-400">
                    {feat.num}
                  </span>
                  <Icon className="w-4 h-4" style={{ color: feat.accent }} />
                </div>
                <h2 className="text-sm font-bold text-white leading-snug">{feat.title}</h2>
                <p className="text-xs text-slate-400 leading-relaxed">{feat.desc}</p>
              </div>
            );
          })}
        </section>
      </main>

      {/* Clean Footer with Discreet Owner Lock */}
      <footer className="border-t border-white/10 bg-slate-950/60 py-4 px-4 sm:px-6">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3 text-xs text-slate-500">
          <span>
            {isAr
              ? 'بيانات كل لعبة وخريطة محفوظة بشكل معزول تماماً'
              : 'Every game and map maintains strictly isolated workspace storage.'}
          </span>
          <button
            type="button"
            onClick={onOpenAdmin}
            aria-label={isAr ? 'لوحة تحكم المالك' : 'Owner Control Panel'}
            title={isAr ? 'لوحة تحكم المالك' : 'Owner Control Panel'}
            className="min-w-[36px] min-h-[36px] rounded-lg text-slate-600 hover:text-slate-200 hover:bg-white/5 flex items-center justify-center transition-colors cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
          </button>
        </div>
      </footer>
    </div>
  );
};
