import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Clock,
  ExternalLink,
  List,
  MapPin,
  Navigation,
  Pin,
  Plus,
  Route as RouteIcon,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  CommunityMarkerCategory,
  CommunityMarkerRecord,
  ExplorationRoute,
  ExploreMapConfig,
  VoteChoice,
} from '../types/multigame';
import { CATEGORY_META_BY_ID, COMMUNITY_CATEGORIES } from '../data/games';
import {
  getMarkerVerificationStatus,
  shouldAutoDeleteMarker,
} from '../services/gameIsolation';
import {
  castSingleVote,
  createCloudExplorationRoute,
  createCloudMarkerTip,
  createCommunityMarker,
  deleteCloudExplorationRoute,
  subscribeToExplorationRoutes,
  subscribeToMapMarkers,
} from '../services/communityMarkersService';
import { validateIframeEmbedUrl, validateMarkerImageUrl } from '../services/mapImageService';
import { resolveActiveBackendProvider } from '../config/backendConfig';
import {
  addVisitorMarker,
  addVisitorRoute,
  addVisitorTip,
  computeExplorerLeaderboard,
  deleteVisitorMarker,
  deleteVisitorRoute,
  fetchStaticMapFile,
  generateMathCaptcha,
  getMarkerCooldownRemainingMs,
  getOrCreateVisitorUid,
  hideStaticMarker,
  incrementLocalAutoDeletedCount,
  loadHiddenStaticMarkerIds,
  loadPinnedStaticMarkerOverrides,
  loadVisitorMarkers,
  loadVisitorRoutes,
  loadVisitorTips,
  loadVisitorVotes,
  markMarkerSubmittedNow,
  MathCaptchaChallenge,
  mergeExplorationRoutes,
  mergeMapMarkers,
  toggleVisitorVote,
} from '../services/staticDataService';
import { ExploreFocusRequest } from './CommunityExploreMap';

interface IframeMapWorkspaceProps {
  mapConfig: ExploreMapConfig;
  lang: 'en' | 'ar';
  user: User | null;
  onRequestSignIn: () => Promise<User | null>;
  focusRequest?: ExploreFocusRequest | null;
  onMarkersChange?: (markers: CommunityMarkerRecord[]) => void;
}

type CompanionTab = 'markers' | 'routes' | 'explorers';

export const IframeMapWorkspace: React.FC<IframeMapWorkspaceProps> = ({
  mapConfig,
  lang,
  user,
  focusRequest,
  onMarkersChange,
}) => {
  const isAr = lang === 'ar';

  const validatedEmbed = useMemo(
    () => validateIframeEmbedUrl(mapConfig.sourceUrl || mapConfig.imageUrl),
    [mapConfig.sourceUrl, mapConfig.imageUrl],
  );

  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [companionTab, setCompanionTab] = useState<CompanionTab>('markers');

  const [staticMarkers, setStaticMarkers] = useState<CommunityMarkerRecord[]>([]);
  const [cloudMarkers, setCloudMarkers] = useState<CommunityMarkerRecord[]>([]);
  const [visitorMarkers, setVisitorMarkers] = useState<CommunityMarkerRecord[]>(() =>
    loadVisitorMarkers(mapConfig.gameId, mapConfig.mapId),
  );
  const [visitorVotes, setVisitorVotes] = useState<Record<string, VoteChoice>>(() =>
    loadVisitorVotes(mapConfig.gameId, mapConfig.mapId),
  );
  const [hiddenStaticIds, setHiddenStaticIds] = useState<string[]>(() =>
    loadHiddenStaticMarkerIds(mapConfig.gameId, mapConfig.mapId),
  );
  const [pinnedOverrides, setPinnedOverrides] = useState<Record<string, boolean>>(() =>
    loadPinnedStaticMarkerOverrides(mapConfig.gameId, mapConfig.mapId),
  );

  const [staticRoutes, setStaticRoutes] = useState<ExplorationRoute[]>([]);
  const [cloudRoutes, setCloudRoutes] = useState<ExplorationRoute[]>([]);
  const [visitorRoutes, setVisitorRoutes] = useState<ExplorationRoute[]>(() =>
    loadVisitorRoutes(mapConfig.gameId, mapConfig.mapId),
  );

  const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftCategory, setDraftCategory] = useState<CommunityMarkerCategory>('secret');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftAccessGuide, setDraftAccessGuide] = useState('');
  const [draftImageUrl, setDraftImageUrl] = useState('');
  const [captchaChallenge, setCaptchaChallenge] = useState<MathCaptchaChallenge>(() =>
    generateMathCaptcha(),
  );
  const [captchaInput, setCaptchaInput] = useState('');
  const [cooldownSeconds, setCooldownSeconds] = useState(() =>
    Math.ceil(getMarkerCooldownRemainingMs() / 1000),
  );
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [tipInput, setTipInput] = useState('');
  const [votingBusy, setVotingBusy] = useState(false);

  // Route creation state inside companion drawer
  const [showRouteForm, setShowRouteForm] = useState(false);
  const [routeTitle, setRouteTitle] = useState('');
  const [routeDesc, setRouteDesc] = useState('');
  const [routeMarkerIds, setRouteMarkerIds] = useState<string[]>([]);

  const markers = useMemo(
    () =>
      mergeMapMarkers(
        staticMarkers,
        cloudMarkers,
        visitorMarkers,
        visitorVotes,
        hiddenStaticIds,
        pinnedOverrides,
      ),
    [staticMarkers, cloudMarkers, visitorMarkers, visitorVotes, hiddenStaticIds, pinnedOverrides],
  );

  const routes = useMemo(
    () => mergeExplorationRoutes(staticRoutes, cloudRoutes, visitorRoutes),
    [staticRoutes, cloudRoutes, visitorRoutes],
  );

  const leaderboard = useMemo(() => computeExplorerLeaderboard(markers), [markers]);

  const selectedMarker = useMemo(
    () => markers.find((m) => m.id === selectedMarkerId) || null,
    [markers, selectedMarkerId],
  );

  useEffect(() => {
    onMarkersChange?.(markers);
  }, [markers, onMarkersChange]);

  useEffect(() => {
    if (focusRequest?.markerId) {
      setSelectedMarkerId(focusRequest.markerId);
      setCompanionTab('markers');
      setDrawerOpen(true);
    }
  }, [focusRequest?.seq, focusRequest?.markerId]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const t = setInterval(() => {
      setCooldownSeconds(Math.ceil(getMarkerCooldownRemainingMs() / 1000));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldownSeconds]);

  useEffect(() => {
    let cancelled = false;
    setStaticMarkers([]);
    setStaticRoutes([]);
    setCloudMarkers([]);
    setCloudRoutes([]);
    setVisitorMarkers(loadVisitorMarkers(mapConfig.gameId, mapConfig.mapId));
    setVisitorVotes(loadVisitorVotes(mapConfig.gameId, mapConfig.mapId));
    setHiddenStaticIds(loadHiddenStaticMarkerIds(mapConfig.gameId, mapConfig.mapId));
    setPinnedOverrides(loadPinnedStaticMarkerOverrides(mapConfig.gameId, mapConfig.mapId));
    setVisitorRoutes(loadVisitorRoutes(mapConfig.gameId, mapConfig.mapId));
    setSelectedMarkerId(null);

    void fetchStaticMapFile(mapConfig.gameId, mapConfig.mapId, mapConfig.dataFile).then((file) => {
      if (!cancelled && file) {
        setStaticMarkers(file.markers);
        setStaticRoutes(file.routes || []);
      }
    });

    const provider = resolveActiveBackendProvider();
    let unsubMarkers = () => {};
    let unsubRoutes = () => {};

    if (provider === 'firebase') {
      unsubMarkers = subscribeToMapMarkers(mapConfig.gameId, mapConfig.mapId, (list) => {
        if (!cancelled) setCloudMarkers(list);
      });
      unsubRoutes = subscribeToExplorationRoutes(mapConfig.gameId, mapConfig.mapId, (list) => {
        if (!cancelled) setCloudRoutes(list);
      });
    }

    return () => {
      cancelled = true;
      unsubMarkers();
      unsubRoutes();
    };
  }, [mapConfig.gameId, mapConfig.mapId, mapConfig.dataFile]);

  const handleSubmitCompanionMarker = async (e: React.FormEvent) => {
    e.preventDefault();
    const remMs = getMarkerCooldownRemainingMs();
    if (remMs > 0) {
      setCooldownSeconds(Math.ceil(remMs / 1000));
      setFormError(
        isAr ? `يرجى الانتظار ${Math.ceil(remMs / 1000)} ثانية.` : `Wait ${Math.ceil(remMs / 1000)}s.`,
      );
      return;
    }
    if (draftTitle.trim().length < 2) {
      setFormError(isAr ? 'أدخل عنواناً لا يقل عن حرفين.' : 'Title must be at least 2 characters.');
      return;
    }
    if (Number(captchaInput.trim()) !== captchaChallenge.answer) {
      setFormError(isAr ? 'إجابة سؤال التحقق غير صحيحة.' : 'Incorrect verification answer.');
      return;
    }
    const imgCheck = validateMarkerImageUrl(draftImageUrl);
    if (!imgCheck.valid) {
      setFormError(imgCheck.error || 'Invalid image URL.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    const provider = resolveActiveBackendProvider();
    try {
      let createdId = '';
      if (provider === 'firebase' && user) {
        createdId = await createCommunityMarker(
          {
            gameId: mapConfig.gameId,
            mapId: mapConfig.mapId,
            title: draftTitle.trim(),
            description: draftDescription.trim(),
            accessGuide: draftAccessGuide.trim(),
            imageUrl: imgCheck.normalized,
            category: draftCategory,
            x: Math.round(mapConfig.coordWidth / 2),
            z: Math.round(mapConfig.coordHeight / 2),
          },
          user,
        );
      } else {
        const saved = addVisitorMarker({
          gameId: mapConfig.gameId,
          mapId: mapConfig.mapId,
          title: draftTitle.trim(),
          description: draftDescription.trim(),
          accessGuide: draftAccessGuide.trim(),
          imageUrl: imgCheck.normalized,
          category: draftCategory,
          x: Math.round(mapConfig.coordWidth / 2),
          z: Math.round(mapConfig.coordHeight / 2),
          authorName: user?.displayName || (isAr ? 'مستكشف' : 'Explorer'),
          authorUid: user?.uid,
        });
        setVisitorMarkers(loadVisitorMarkers(mapConfig.gameId, mapConfig.mapId));
        createdId = saved.id;
      }
      markMarkerSubmittedNow();
      setCooldownSeconds(30);
      setDraftTitle('');
      setDraftDescription('');
      setDraftAccessGuide('');
      setDraftImageUrl('');
      setCaptchaInput('');
      setShowAddForm(false);
      setSelectedMarkerId(createdId);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save marker.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVote = async (marker: CommunityMarkerRecord, choice: VoteChoice) => {
    setVotingBusy(true);
    const provider = resolveActiveBackendProvider();
    try {
      if (provider === 'firebase' && marker.sourceScope === 'cloud' && user) {
        const res = await castSingleVote(marker, user.uid, choice);
        if (res.autoDeleted) {
          incrementLocalAutoDeletedCount(1);
          setSelectedMarkerId(null);
        }
      } else {
        const res = toggleVisitorVote(mapConfig.gameId, mapConfig.mapId, marker.id, choice);
        if (!res.locked) {
          setVisitorVotes(res.allVotes);
          const nextC = marker.confirmCount + (choice === 'confirm' ? 1 : 0);
          const nextR = marker.rejectCount + (choice === 'reject' ? 1 : 0);
          if (shouldAutoDeleteMarker(nextC, nextR, marker.pinned)) {
            if (marker.sourceScope === 'local') {
              deleteVisitorMarker(mapConfig.gameId, mapConfig.mapId, marker.id);
              setVisitorMarkers(loadVisitorMarkers(mapConfig.gameId, mapConfig.mapId));
            } else {
              hideStaticMarker(mapConfig.gameId, mapConfig.mapId, marker.id);
              setHiddenStaticIds(loadHiddenStaticMarkerIds(mapConfig.gameId, mapConfig.mapId));
            }
            incrementLocalAutoDeletedCount(1);
            setSelectedMarkerId(null);
          }
        }
      }
    } finally {
      setVotingBusy(false);
    }
  };

  const handleCreateRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (routeTitle.trim().length < 2 || routeMarkerIds.length < 3) return;
    setSubmitting(true);
    const provider = resolveActiveBackendProvider();
    try {
      if (provider === 'firebase' && user) {
        await createCloudExplorationRoute(
          {
            gameId: mapConfig.gameId,
            mapId: mapConfig.mapId,
            title: routeTitle.trim(),
            description: routeDesc.trim(),
            markerIds: routeMarkerIds.slice(0, 5),
          },
          user,
        );
      } else {
        addVisitorRoute({
          gameId: mapConfig.gameId,
          mapId: mapConfig.mapId,
          title: routeTitle.trim(),
          description: routeDesc.trim(),
          markerIds: routeMarkerIds.slice(0, 5),
          authorName: user?.displayName || (isAr ? 'مستكشف' : 'Explorer'),
          authorUid: user?.uid,
        });
        setVisitorRoutes(loadVisitorRoutes(mapConfig.gameId, mapConfig.mapId));
      }
      setRouteTitle('');
      setRouteDesc('');
      setRouteMarkerIds([]);
      setShowRouteForm(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteRoute = async (route: ExplorationRoute) => {
    if (route.sourceScope === 'cloud') {
      await deleteCloudExplorationRoute(route.id);
    } else if (route.sourceScope === 'local') {
      deleteVisitorRoute(mapConfig.gameId, mapConfig.mapId, route.id);
      setVisitorRoutes(loadVisitorRoutes(mapConfig.gameId, mapConfig.mapId));
    }
  };

  const localTips = selectedMarker
    ? loadVisitorTips(mapConfig.gameId, mapConfig.mapId, selectedMarker.id)
    : [];

  return (
    <div className="relative flex-1 min-h-0 h-full w-full bg-[#070b11] flex flex-col overflow-hidden" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Floating Control Ribbon Below GlassTopBar */}
      <div className="pt-[66px] px-3 sm:px-4 pb-2 bg-slate-950/95 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 shrink-0 z-20">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-amber-300 truncate">
            {isAr ? mapConfig.nameAr : mapConfig.name}
          </span>
          <span className="text-slate-600">·</span>
          <span className="text-[11px] text-slate-400 truncate">
            {isAr
              ? 'خريطة تفاعلية خارجية مدمجة بأمان مع نقاط المجتمع'
              : 'Safe external map embed with companion community pins'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setDrawerOpen((v) => !v)}
            className={`min-h-[38px] px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
              drawerOpen
                ? 'bg-amber-400 text-slate-950 border-amber-300'
                : 'bg-white/5 hover:bg-white/10 text-slate-100 border-white/10'
            }`}
          >
            <List className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isAr
                ? `نقاط ومسارات المجتمع (${markers.length})`
                : `Community Pins & Routes (${markers.length})`}
            </span>
          </button>

          {validatedEmbed.valid && (
            <a
              href={validatedEmbed.normalized}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[38px] px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-xs font-bold text-sky-300 flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">
                {isAr ? 'فتح في تبويب مستقل' : 'Open in New Tab'}
              </span>
            </a>
          )}
        </div>
      </div>

      {/* Main Split Area: Sandboxed Iframe + Optional Companion Drawer */}
      <div className="relative flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 min-w-0 h-full relative bg-[#0b1018]">
          {validatedEmbed.valid ? (
            <iframe
              src={validatedEmbed.normalized}
              title={isAr ? mapConfig.nameAr : mapConfig.name}
              sandbox="allow-scripts allow-same-origin allow-popups"
              referrerPolicy="no-referrer-when-downgrade"
              loading="lazy"
              className="w-full h-full border-0 bg-[#0b1018]"
            />
          ) : (
            <div className="h-full flex items-center justify-center p-6">
              <div className="max-w-md rounded-2xl bg-slate-900 border border-rose-500/40 p-5 text-center space-y-2">
                <AlertCircle className="w-7 h-7 text-rose-400 mx-auto" />
                <p className="text-sm font-bold text-white">
                  {isAr ? 'رابط التضمين غير صالح أو غير آمن' : 'Embed URL blocked for security'}
                </p>
                <p className="text-xs text-slate-400">{validatedEmbed.error}</p>
              </div>
            </div>
          )}
        </div>

        {/* Collapsible Community Companion Drawer */}
        {drawerOpen && (
          <aside className="absolute inset-y-0 end-0 w-full sm:w-[400px] bg-slate-950/96 backdrop-blur-xl border-s border-white/10 z-30 flex flex-col shadow-2xl">
            {/* Drawer Header & Tabs */}
            <div className="p-3 border-b border-white/10 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-white">
                  {isAr ? 'لوحة المجتمع والاستكشاف' : 'Companion Community Hub'}
                </h3>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label={isAr ? 'إغلاق' : 'Close'}
                  className="min-w-[36px] min-h-[36px] rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5 bg-slate-900 p-1 rounded-xl border border-white/10">
                <button
                  type="button"
                  onClick={() => setCompanionTab('markers')}
                  className={`min-h-[36px] rounded-lg text-xs font-bold flex items-center justify-center gap-1 cursor-pointer ${
                    companionTab === 'markers' ? 'bg-amber-400 text-slate-950' : 'text-slate-300'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>{isAr ? `النقاط (${markers.length})` : `Pins (${markers.length})`}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCompanionTab('routes')}
                  className={`min-h-[36px] rounded-lg text-xs font-bold flex items-center justify-center gap-1 cursor-pointer ${
                    companionTab === 'routes' ? 'bg-amber-400 text-slate-950' : 'text-slate-300'
                  }`}
                >
                  <RouteIcon className="w-3.5 h-3.5" />
                  <span>{isAr ? `المسارات (${routes.length})` : `Routes (${routes.length})`}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCompanionTab('explorers')}
                  className={`min-h-[36px] rounded-lg text-xs font-bold flex items-center justify-center gap-1 cursor-pointer ${
                    companionTab === 'explorers' ? 'bg-amber-400 text-slate-950' : 'text-slate-300'
                  }`}
                >
                  <Award className="w-3.5 h-3.5" />
                  <span>{isAr ? 'المكتشفون' : 'Scores'}</span>
                </button>
              </div>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
              {companionTab === 'markers' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddForm((v) => !v);
                      setCaptchaChallenge(generateMathCaptcha());
                      setCaptchaInput('');
                    }}
                    className="w-full min-h-[42px] rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{showAddForm ? (isAr ? 'إلغاء' : 'Cancel') : isAr ? 'إضافة نقطة أو سر جديد' : 'Add Companion Discovery'}</span>
                  </button>

                  {showAddForm && (
                    <form onSubmit={(e) => void handleSubmitCompanionMarker(e)} className="rounded-2xl bg-slate-900 border border-white/10 p-3 space-y-2.5">
                      <select
                        value={draftCategory}
                        onChange={(e) => setDraftCategory(e.target.value as CommunityMarkerCategory)}
                        className="w-full min-h-[38px] px-2.5 rounded-lg bg-slate-950 border border-white/10 text-xs text-white"
                      >
                        {COMMUNITY_CATEGORIES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {isAr ? c.labelAr : c.labelEn}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        required
                        maxLength={100}
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        placeholder={isAr ? 'عنوان السر أو الكنز...' : 'Discovery title...'}
                        className="w-full min-h-[38px] px-2.5 rounded-lg bg-slate-950 border border-white/10 text-xs text-white"
                      />
                      <textarea
                        rows={2}
                        maxLength={600}
                        value={draftDescription}
                        onChange={(e) => setDraftDescription(e.target.value)}
                        placeholder={isAr ? 'الوصف...' : 'Description...'}
                        className="w-full px-2.5 py-2 rounded-lg bg-slate-950 border border-white/10 text-xs text-white resize-none"
                      />
                      <input
                        type="text"
                        maxLength={500}
                        value={draftAccessGuide}
                        onChange={(e) => setDraftAccessGuide(e.target.value)}
                        placeholder={isAr ? 'طريقة الوصول (اختياري)...' : 'How to reach (optional)...'}
                        className="w-full min-h-[38px] px-2.5 rounded-lg bg-slate-950 border border-white/10 text-xs text-white"
                      />
                      <input
                        type="text"
                        dir="ltr"
                        value={draftImageUrl}
                        onChange={(e) => setDraftImageUrl(e.target.value)}
                        placeholder="Image https://... (optional)"
                        className="w-full min-h-[38px] px-2.5 rounded-lg bg-slate-950 border border-white/10 text-xs font-mono text-white"
                      />
                      <div className="flex items-center justify-between gap-2 bg-slate-950 rounded-lg px-2.5 py-1.5 border border-white/10">
                        <span className="text-[11px] font-bold text-slate-200 inline-flex items-center gap-1">
                          <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                          <span>{captchaChallenge.prompt}</span>
                        </span>
                        <input
                          type="number"
                          required
                          value={captchaInput}
                          onChange={(e) => setCaptchaInput(e.target.value)}
                          className="w-16 h-8 px-2 rounded bg-slate-900 border border-slate-700 text-center text-xs text-white font-mono"
                        />
                      </div>
                      {formError && <p className="text-[11px] text-rose-300">{formError}</p>}
                      <button
                        type="submit"
                        disabled={submitting || cooldownSeconds > 0}
                        className="w-full min-h-[40px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                      >
                        {cooldownSeconds > 0
                          ? isAr
                            ? `انتظر ${cooldownSeconds}ث`
                            : `Wait ${cooldownSeconds}s`
                          : isAr
                          ? 'حفظ النقطة'
                          : 'Save Discovery'}
                      </button>
                    </form>
                  )}

                  {selectedMarker && (
                    <div className="rounded-2xl bg-slate-900/95 border border-amber-400/35 p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                            <span>
                              {isAr
                                ? CATEGORY_META_BY_ID[selectedMarker.category]?.labelAr
                                : CATEGORY_META_BY_ID[selectedMarker.category]?.labelEn}
                            </span>
                            {selectedMarker.pinned && (
                              <span className="text-sky-400 inline-flex items-center gap-0.5 font-bold">
                                · <Pin className="w-3 h-3" /> {isAr ? 'مثبت' : 'Pinned'}
                              </span>
                            )}
                          </div>
                          <h4 className="text-sm font-bold text-white">{selectedMarker.title}</h4>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedMarkerId(null)}
                          className="text-slate-400 hover:text-white cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {selectedMarker.description && (
                        <p className="text-xs text-slate-300 leading-relaxed">{selectedMarker.description}</p>
                      )}
                      {selectedMarker.accessGuide && (
                        <div className="rounded-xl bg-slate-950/75 border border-white/10 p-2.5 text-xs text-slate-300 space-y-1">
                          <div className="flex items-center gap-1 text-[11px] font-bold text-amber-300">
                            <Navigation className="w-3 h-3" />
                            <span>{isAr ? 'طريقة الوصول' : 'How to Reach'}</span>
                          </div>
                          <p>{selectedMarker.accessGuide}</p>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={votingBusy}
                          onClick={() => void handleVote(selectedMarker, 'confirm')}
                          className="min-h-[38px] rounded-xl bg-slate-950 hover:bg-slate-800 border border-white/10 text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span className="tabular-nums">({selectedMarker.confirmCount})</span>
                        </button>
                        <button
                          type="button"
                          disabled={votingBusy}
                          onClick={() => void handleVote(selectedMarker, 'reject')}
                          className="min-h-[38px] rounded-xl bg-slate-950 hover:bg-slate-800 border border-white/10 text-rose-300 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span className="tabular-nums">({selectedMarker.rejectCount})</span>
                        </button>
                      </div>

                      {/* Quick Tip */}
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!tipInput.trim()) return;
                          if (selectedMarker.sourceScope === 'cloud' && user) {
                            void createCloudMarkerTip(selectedMarker, tipInput.trim(), user);
                          } else {
                            addVisitorTip({
                              gameId: mapConfig.gameId,
                              mapId: mapConfig.mapId,
                              markerId: selectedMarker.id,
                              text: tipInput.trim(),
                              authorName: user?.displayName || 'Explorer',
                              authorUid: user?.uid || getOrCreateVisitorUid(),
                            });
                          }
                          setTipInput('');
                        }}
                        className="flex gap-1.5 pt-1"
                      >
                        <input
                          type="text"
                          value={tipInput}
                          onChange={(e) => setTipInput(e.target.value)}
                          placeholder={isAr ? 'أضف نصيحة...' : 'Add a quick tip...'}
                          className="flex-1 min-h-[34px] px-2.5 rounded-lg bg-slate-950 border border-white/10 text-xs text-white"
                        />
                        <button
                          type="submit"
                          className="px-3 rounded-lg bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
                        >
                          {isAr ? 'إرسال' : 'Post'}
                        </button>
                      </form>
                      {localTips.length > 0 && (
                        <div className="space-y-1 max-h-24 overflow-y-auto">
                          {localTips.map((t) => (
                            <div key={t.id} className="text-[11px] bg-slate-950/60 rounded-lg px-2 py-1 text-slate-300">
                              <span className="font-bold text-slate-200">{t.authorName}: </span>
                              {t.text}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Markers List */}
                  <div className="space-y-2">
                    {markers.map((m) => {
                      const status = getMarkerVerificationStatus(m.confirmCount, m.rejectCount);
                      const cat = CATEGORY_META_BY_ID[m.category];
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setSelectedMarkerId(m.id)}
                          className={`w-full text-start rounded-xl p-3 border transition-colors cursor-pointer space-y-1 ${
                            selectedMarkerId === m.id
                              ? 'bg-slate-900 border-amber-400/50'
                              : 'bg-slate-900/55 border-white/10 hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-white truncate">{m.title}</span>
                            {status === 'verified' ? (
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            ) : (
                              <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 tabular-nums">
                            {isAr ? cat?.labelAr : cat?.labelEn} · ✅ {m.confirmCount} · {m.authorName}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {companionTab === 'routes' && (
                <div className="space-y-3">
                  <button
                    type="button"
                    disabled={markers.length < 3}
                    onClick={() => setShowRouteForm((v) => !v)}
                    className="w-full min-h-[42px] rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <RouteIcon className="w-4 h-4" />
                    <span>{isAr ? 'إنشاء مسار استكشاف (3–5 نقاط)' : 'Create Route (3–5 stops)'}</span>
                  </button>

                  {showRouteForm && (
                    <form onSubmit={(e) => void handleCreateRoute(e)} className="rounded-2xl bg-slate-900 border border-white/10 p-3 space-y-2.5">
                      <input
                        type="text"
                        required
                        maxLength={90}
                        value={routeTitle}
                        onChange={(e) => setRouteTitle(e.target.value)}
                        placeholder={isAr ? 'اسم المسار (مثال: مسار الكنوز)' : 'Route title...'}
                        className="w-full min-h-[38px] px-2.5 rounded-lg bg-slate-950 border border-white/10 text-xs text-white"
                      />
                      <input
                        type="text"
                        maxLength={280}
                        value={routeDesc}
                        onChange={(e) => setRouteDesc(e.target.value)}
                        placeholder={isAr ? 'وصف المسار...' : 'Short description...'}
                        className="w-full min-h-[38px] px-2.5 rounded-lg bg-slate-950 border border-white/10 text-xs text-white"
                      />
                      <div className="text-[11px] text-slate-400">
                        {isAr ? `اختر 3 إلى 5 نقاط (${routeMarkerIds.length}/5):` : `Pick 3–5 markers (${routeMarkerIds.length}/5):`}
                      </div>
                      <div className="max-h-36 overflow-y-auto space-y-1">
                        {markers.map((m) => {
                          const idx = routeMarkerIds.indexOf(m.id);
                          const chosen = idx >= 0;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() =>
                                setRouteMarkerIds((prev) =>
                                  chosen
                                    ? prev.filter((id) => id !== m.id)
                                    : prev.length < 5
                                    ? [...prev, m.id]
                                    : prev,
                                )
                              }
                              className={`w-full text-start px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between border cursor-pointer ${
                                chosen
                                  ? 'bg-amber-400/20 border-amber-400/50 text-amber-200'
                                  : 'bg-slate-950 border-white/5 text-slate-300'
                              }`}
                            >
                              <span className="truncate">{m.title}</span>
                              {chosen && <span className="font-mono font-bold">#{idx + 1}</span>}
                            </button>
                          );
                        })}
                      </div>
                      <button
                        type="submit"
                        disabled={submitting || routeMarkerIds.length < 3 || routeTitle.trim().length < 2}
                        className="w-full min-h-[38px] rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-40"
                      >
                        {isAr ? 'حفظ المسار' : 'Save Route'}
                      </button>
                    </form>
                  )}

                  {routes.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-6">
                      {isAr ? 'لا توجد مسارات استكشاف لهذه الخريطة بعد.' : 'No exploration routes yet.'}
                    </p>
                  ) : (
                    routes.map((rt) => (
                      <div key={rt.id} className="rounded-xl bg-slate-900/70 border border-white/10 p-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="text-xs font-bold text-white">{rt.title}</h4>
                            <p className="text-[11px] text-slate-400">{rt.description}</p>
                          </div>
                          {rt.sourceScope === 'local' && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteRoute(rt)}
                              className="text-xs text-rose-400 hover:text-rose-300 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="space-y-1 pt-1 border-t border-white/5">
                          {rt.markerIds.map((mid, i) => {
                            const mk = markers.find((x) => x.id === mid);
                            if (!mk) return null;
                            return (
                              <button
                                key={mid}
                                type="button"
                                onClick={() => {
                                  setSelectedMarkerId(mk.id);
                                  setCompanionTab('markers');
                                }}
                                className="w-full text-start text-[11px] text-slate-200 hover:text-amber-300 flex items-center gap-2 cursor-pointer"
                              >
                                <span className="font-mono font-bold text-amber-400 tabular-nums">
                                  0{i + 1}.
                                </span>
                                <span className="truncate">{mk.title}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {companionTab === 'explorers' && (
                <div className="space-y-3">
                  <div className="rounded-xl bg-slate-900 border border-white/10 p-3 text-xs text-slate-300">
                    {isAr
                      ? 'يكسب اللاعب 10 نقاط لكل علامة مؤكدة (5+ أصوات)، ونقطتين لكل علامة نشطة، ونقطة لكل نصيحة.'
                      : 'Explorers earn 10 pts per verified pin (5+ confirms), 2 pts per active pin, and 1 pt per tip.'}
                  </div>
                  {leaderboard.map((entry, idx) => (
                    <div
                      key={entry.authorKey}
                      className="rounded-xl bg-slate-900/65 border border-white/10 p-3 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-xs font-mono font-bold text-amber-400 tabular-nums">
                          #{idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">{entry.authorName}</div>
                          <div className="text-[11px] text-slate-400 tabular-nums">
                            {isAr
                              ? `${entry.verifiedCount} مؤكدة · ${entry.markersCount} علامة`
                              : `${entry.verifiedCount} verified · ${entry.markersCount} pins`}
                          </div>
                        </div>
                      </div>
                      <span className="text-sm font-mono font-bold text-emerald-400 tabular-nums shrink-0">
                        {entry.points} {isAr ? 'نقطة' : 'pts'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
