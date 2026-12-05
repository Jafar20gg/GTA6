import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import L from 'leaflet';
import { User } from 'firebase/auth';
import {
  CheckCircle2,
  XCircle,
  MapPin,
  Plus,
  X,
  RotateCcw,
  Trash2,
  AlertCircle,
  ShieldCheck,
  Clock,
  HelpCircle,
  LogIn,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Pin,
  Navigation,
  MessageSquare,
  Send,
  Upload,
  Image as ImageIcon,
  ShieldAlert,
  Route as RouteIcon,
  Award,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  CommunityMarkerCategory,
  CommunityMarkerRecord,
  ExplorationRoute,
  ExploreMapConfig,
  MarkerTipRecord,
  MarkerVerificationStatus,
  VoteChoice,
} from '../types/multigame';
import { CATEGORY_META_BY_ID, COMMUNITY_CATEGORIES } from '../data/games';
import {
  getMarkerVerificationStatus,
  loadScopedJson,
  saveScopedJson,
  shouldAutoDeleteMarker,
} from '../services/gameIsolation';
import {
  castSingleVote,
  createCloudExplorationRoute,
  createCloudMarkerTip,
  createCommunityMarker,
  deleteCloudExplorationRoute,
  deleteOwnCommunityMarker,
  getUserVoteForMarker,
  subscribeToExplorationRoutes,
  subscribeToMapMarkers,
  subscribeToMarkerTips,
} from '../services/communityMarkersService';
import { resolveMapRenderUrl } from '../services/platformCatalogService';
import { prepareMarkerThumbnailImage, validateMarkerImageUrl } from '../services/mapImageService';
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
  resolveRelativeAssetUrl,
  toggleVisitorVote,
  updateVisitorMarker,
} from '../services/staticDataService';
import {
  createSupabaseMarker,
  fetchSupabaseMapMarkers,
  updateSupabaseMarkerVoteCounts,
} from '../services/supabaseAdapter';

export interface ExploreFocusRequest {
  markerId?: string;
  x: number;
  z: number;
  seq: number;
}

interface CommunityExploreMapProps {
  mapConfig: ExploreMapConfig;
  lang: 'en' | 'ar';
  user: User | null;
  onRequestSignIn: () => Promise<User | null>;
  focusRequest?: ExploreFocusRequest | null;
  onMarkersChange?: (markers: CommunityMarkerRecord[]) => void;
}

interface ExploreFilters {
  category: CommunityMarkerCategory | 'all';
  status: MarkerVerificationStatus | 'all';
}

const DEFAULT_FILTERS: ExploreFilters = {
  category: 'all',
  status: 'all',
};

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const CommunityExploreMap: React.FC<CommunityExploreMapProps> = ({
  mapConfig,
  lang,
  user,
  onRequestSignIn,
  focusRequest,
  onMarkersChange,
}) => {
  const isAr = lang === 'ar';
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const routesLayerRef = useRef<L.LayerGroup | null>(null);
  const boundsRef = useRef<L.LatLngBounds | null>(null);

  // Scoped per-game, per-map UI filter preferences + collapsible state
  const [filters, setFilters] = useState<ExploreFilters>(() =>
    loadScopedJson<ExploreFilters>(mapConfig.gameId, mapConfig.mapId, 'filters', DEFAULT_FILTERS),
  );
  const [filtersOpen, setFiltersOpen] = useState<boolean>(() =>
    loadScopedJson<boolean>(mapConfig.gameId, mapConfig.mapId, 'filters_open', false),
  );

  useEffect(() => {
    setFilters(
      loadScopedJson<ExploreFilters>(mapConfig.gameId, mapConfig.mapId, 'filters', DEFAULT_FILTERS),
    );
    setFiltersOpen(
      loadScopedJson<boolean>(mapConfig.gameId, mapConfig.mapId, 'filters_open', false),
    );
  }, [mapConfig.gameId, mapConfig.mapId]);

  const updateFilters = useCallback(
    (patch: Partial<ExploreFilters>) => {
      setFilters((prev) => {
        const next = { ...prev, ...patch };
        saveScopedJson(mapConfig.gameId, mapConfig.mapId, 'filters', next);
        return next;
      });
    },
    [mapConfig.gameId, mapConfig.mapId],
  );

  const toggleFiltersOpen = useCallback(() => {
    setFiltersOpen((prev) => {
      const next = !prev;
      saveScopedJson(mapConfig.gameId, mapConfig.mapId, 'filters_open', next);
      return next;
    });
  }, [mapConfig.gameId, mapConfig.mapId]);

  // Layered markers state: Static JSON base + Optional Cloud/Supabase + LocalStorage Visitor overlay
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
  const [loadingMarkers, setLoadingMarkers] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [imageReady, setImageReady] = useState<boolean>(false);
  const [imageFailed, setImageFailed] = useState<boolean>(false);
  const [sourceErrorMsg, setSourceErrorMsg] = useState<string | null>(null);

  // Interaction & rich form states
  const [isAddMode, setIsAddMode] = useState<boolean>(false);
  const [draftCoords, setDraftCoords] = useState<{ x: number; z: number } | null>(null);
  const [draftCategory, setDraftCategory] = useState<CommunityMarkerCategory>('secret');
  const [draftTitle, setDraftTitle] = useState<string>('');
  const [draftDescription, setDraftDescription] = useState<string>('');
  const [draftAccessGuide, setDraftAccessGuide] = useState<string>('');
  const [draftImageUrl, setDraftImageUrl] = useState<string>('');
  const [draftImageBusy, setDraftImageBusy] = useState<boolean>(false);
  const [captchaChallenge, setCaptchaChallenge] = useState<MathCaptchaChallenge>(() =>
    generateMathCaptcha(),
  );
  const [captchaInput, setCaptchaInput] = useState<string>('');
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(() =>
    Math.ceil(getMarkerCooldownRemainingMs() / 1000),
  );
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [moderationToast, setModerationToast] = useState<string | null>(null);

  const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);
  const [selectedImageBroken, setSelectedImageBroken] = useState<boolean>(false);
  const [userVotesByMarker, setUserVotesByMarker] = useState<Record<string, VoteChoice | null>>({});
  const [votingBusy, setVotingBusy] = useState<boolean>(false);
  const [voteError, setVoteError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingBusy, setDeletingBusy] = useState<boolean>(false);

  // Community Tips state for selected marker
  const [cloudTips, setCloudTips] = useState<MarkerTipRecord[]>([]);
  const [localTips, setLocalTips] = useState<MarkerTipRecord[]>([]);
  const [tipInput, setTipInput] = useState<string>('');
  const [tipBusy, setTipBusy] = useState<boolean>(false);

  // Exploration Routes & Explorer Points state
  const [staticRoutes, setStaticRoutes] = useState<ExplorationRoute[]>([]);
  const [cloudRoutes, setCloudRoutes] = useState<ExplorationRoute[]>([]);
  const [visitorRoutes, setVisitorRoutes] = useState<ExplorationRoute[]>(() =>
    loadVisitorRoutes(mapConfig.gameId, mapConfig.mapId),
  );
  const [routesOpen, setRoutesOpen] = useState<boolean>(false);
  const [explorersOpen, setExplorersOpen] = useState<boolean>(false);
  const [activeRouteId, setActiveRouteId] = useState<string | null>(null);
  const [routeStepIdx, setRouteStepIdx] = useState<number>(0);
  const [routeDraftMode, setRouteDraftMode] = useState<boolean>(false);
  const [routeDraftIds, setRouteDraftIds] = useState<string[]>([]);
  const [routeDraftTitle, setRouteDraftTitle] = useState<string>('');
  const [routeDraftDesc, setRouteDraftDesc] = useState<string>('');
  const [routeSaving, setRouteSaving] = useState<boolean>(false);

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

  const activeRoute = useMemo(
    () => routes.find((r) => r.id === activeRouteId) || null,
    [routes, activeRouteId],
  );

  const activeRouteStops = useMemo(() => {
    if (!activeRoute) return [];
    return activeRoute.markerIds
      .map((id) => markers.find((m) => m.id === id))
      .filter((m): m is CommunityMarkerRecord => Boolean(m));
  }, [activeRoute, markers]);

  const leaderboard = useMemo(() => computeExplorerLeaderboard(markers), [markers]);
  const myExplorerUid = user?.uid || getOrCreateVisitorUid();
  const myExplorerEntry = useMemo(
    () => leaderboard.find((e) => e.authorKey === myExplorerUid) || null,
    [leaderboard, myExplorerUid],
  );

  useEffect(() => {
    onMarkersChange?.(markers);
  }, [markers, onMarkersChange]);

  const selectedMarker = useMemo(
    () => markers.find((m) => m.id === selectedMarkerId) || null,
    [markers, selectedMarkerId],
  );

  const activeFilterCount =
    (filters.category !== 'all' ? 1 : 0) + (filters.status !== 'all' ? 1 : 0);

  // Cooldown ticker
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      const rem = Math.ceil(getMarkerCooldownRemainingMs() / 1000);
      setCooldownSeconds(rem);
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  // 1. Load static JSON markers + LocalStorage visitor state + Optional Cloud/Supabase sync
  useEffect(() => {
    let cancelled = false;
    setLoadingMarkers(true);
    setLoadError(null);
    setSelectedMarkerId(null);
    setStaticMarkers([]);
    setCloudMarkers([]);
    setStaticRoutes([]);
    setCloudRoutes([]);
    setActiveRouteId(null);
    setRouteDraftMode(false);
    setRouteDraftIds([]);
    setVisitorMarkers(loadVisitorMarkers(mapConfig.gameId, mapConfig.mapId));
    setVisitorRoutes(loadVisitorRoutes(mapConfig.gameId, mapConfig.mapId));
    setVisitorVotes(loadVisitorVotes(mapConfig.gameId, mapConfig.mapId));
    setHiddenStaticIds(loadHiddenStaticMarkerIds(mapConfig.gameId, mapConfig.mapId));
    setPinnedOverrides(loadPinnedStaticMarkerOverrides(mapConfig.gameId, mapConfig.mapId));

    void fetchStaticMapFile(mapConfig.gameId, mapConfig.mapId, mapConfig.dataFile).then((file) => {
      if (!cancelled && file) {
        setStaticMarkers(file.markers);
        setStaticRoutes(file.routes || []);
      }
      if (!cancelled) setLoadingMarkers(false);
    });

    const provider = resolveActiveBackendProvider();
    let unsubscribeCloud: (() => void) | null = null;
    let unsubscribeRoutes: (() => void) | null = null;

    if (provider === 'supabase') {
      void fetchSupabaseMapMarkers(mapConfig.gameId, mapConfig.mapId)
        .then((items) => {
          if (!cancelled) {
            setCloudMarkers(items);
            setLoadingMarkers(false);
          }
        })
        .catch(() => {
          if (!cancelled) setLoadingMarkers(false);
        });
    } else if (provider === 'firebase') {
      unsubscribeCloud = subscribeToMapMarkers(
        mapConfig.gameId,
        mapConfig.mapId,
        (items) => {
          if (!cancelled) {
            setCloudMarkers(items);
            setLoadingMarkers(false);
          }
        },
        () => {
          // Graceful static fallback: keep static JSON + LocalStorage working smoothly
          if (!cancelled) setLoadingMarkers(false);
        },
      );
      unsubscribeRoutes = subscribeToExplorationRoutes(
        mapConfig.gameId,
        mapConfig.mapId,
        (items) => {
          if (!cancelled) setCloudRoutes(items);
        },
      );
    }

    return () => {
      cancelled = true;
      if (unsubscribeCloud) unsubscribeCloud();
      if (unsubscribeRoutes) unsubscribeRoutes();
    };
  }, [mapConfig.gameId, mapConfig.mapId, mapConfig.dataFile]);

  // Reset user vote cache when user signs out / changes account
  useEffect(() => {
    setUserVotesByMarker({});
  }, [user?.uid]);

  // Fetch user's vote and community tips for currently selected marker
  useEffect(() => {
    setSelectedImageBroken(false);
    setTipInput('');
    if (!selectedMarker) {
      setCloudTips([]);
      setLocalTips([]);
      return;
    }

    setLocalTips(loadVisitorTips(mapConfig.gameId, mapConfig.mapId, selectedMarker.id));

    let cancelled = false;
    let unsubTips = () => {};
    const provider = resolveActiveBackendProvider();

    if (selectedMarker.sourceScope === 'cloud' && provider === 'firebase') {
      unsubTips = subscribeToMarkerTips(selectedMarker.id, (tips) => {
        if (!cancelled) setCloudTips(tips);
      });
      if (user?.uid) {
        getUserVoteForMarker(selectedMarker.id, user.uid)
          .then((vote) => {
            if (!cancelled) {
              setUserVotesByMarker((prev) => ({ ...prev, [selectedMarker.id]: vote }));
            }
          })
          .catch(() => {
            // non-blocking
          });
      }
    } else {
      setCloudTips([]);
    }

    return () => {
      cancelled = true;
      unsubTips();
    };
  }, [selectedMarker, user?.uid, mapConfig.gameId, mapConfig.mapId]);

  // Filtered markers
  const filteredMarkers = useMemo(() => {
    return markers.filter((m) => {
      if (filters.category !== 'all' && m.category !== filters.category) return false;
      if (filters.status !== 'all') {
        const status = getMarkerVerificationStatus(m.confirmCount, m.rejectCount);
        if (status !== filters.status) return false;
      }
      return true;
    });
  }, [markers, filters]);

  // 2. Initialize multi-source Leaflet map (CRS.Simple high-res image / cloud chunks / XYZ tile layer)
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    let cancelled = false;
    let activeMap: L.Map | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let invalidateRafId: number | null = null;

    setImageReady(false);
    setImageFailed(false);
    setSourceErrorMsg(null);

    const bounds = L.latLngBounds(
      [0, 0],
      [mapConfig.coordHeight, mapConfig.coordWidth],
    );
    boundsRef.current = bounds;

    const safeInvalidateSize = (targetMap: L.Map | null) => {
      if (cancelled || !targetMap) return;
      const el = targetMap.getContainer();
      if (!el || !el.isConnected || !targetMap.getPane('mapPane')) return;
      targetMap.invalidateSize();
    };

    const handleResize = () => {
      safeInvalidateSize(activeMap);
    };

    const mountMap = async () => {
      try {
        const resolvedUrl = await resolveMapRenderUrl(mapConfig);
        if (cancelled) return;

        const isXyz = mapConfig.sourceType === 'xyz_tiles';
        const tileSize = mapConfig.tileSize || 256;
        const worldSpan = Math.max(mapConfig.coordWidth, mapConfig.coordHeight);

        const crs = isXyz
          ? L.extend({}, L.CRS.Simple, {
              transformation: new L.Transformation(
                tileSize / worldSpan,
                0,
                -(tileSize / worldSpan),
                tileSize,
              ),
            })
          : L.CRS.Simple;

        const map = L.map(container, {
          crs,
          minZoom: mapConfig.minZoom ?? (isXyz ? 0 : -4),
          maxZoom: mapConfig.maxZoom ?? (isXyz ? 6 : 3),
          zoomSnap: 0.25,
          zoomDelta: 0.5,
          wheelPxPerZoomLevel: 80,
          zoomControl: false,
          attributionControl: false,
          maxBounds: bounds.pad(0.08),
          maxBoundsViscosity: 0.85,
        });

        activeMap = map;
        mapInstanceRef.current = map;

        if (isXyz) {
          let loadedTiles = 0;
          let failedTiles = 0;
          const tileLayer = L.tileLayer(resolvedUrl, {
            minZoom: mapConfig.minZoom ?? 0,
            maxNativeZoom: mapConfig.maxNativeZoom ?? 4,
            maxZoom: mapConfig.maxZoom ?? 6,
            tileSize,
            bounds,
            noWrap: true,
            crossOrigin: 'anonymous',
          }).addTo(map);

          tileLayer.on('tileload', () => {
            loadedTiles += 1;
            if (!cancelled) setImageReady(true);
          });
          tileLayer.on('load', () => {
            if (!cancelled) setImageReady(true);
          });
          tileLayer.on('tileerror', () => {
            failedTiles += 1;
            if (!cancelled && loadedTiles === 0 && failedTiles >= 6) {
              setImageFailed(true);
              setSourceErrorMsg(resolvedUrl);
            }
          });
          fallbackTimer = setTimeout(() => {
            if (!cancelled) setImageReady(true);
          }, 900);
        } else {
          const overlay = L.imageOverlay(resolvedUrl, bounds, {
            interactive: false,
          }).addTo(map);

          const imgEl = overlay.getElement();
          if (imgEl && mapConfig.sourceType === 'image_url') {
            imgEl.setAttribute('referrerpolicy', 'no-referrer');
          }

          overlay.on('load', () => {
            if (!cancelled) setImageReady(true);
          });
          overlay.on('error', () => {
            if (!cancelled) {
              setImageFailed(true);
              setSourceErrorMsg(mapConfig.sourceUrl || mapConfig.imageUrl);
            }
          });
        }

        const routesGroup = L.layerGroup().addTo(map);
        routesLayerRef.current = routesGroup;

        const markersGroup = L.layerGroup().addTo(map);
        markersLayerRef.current = markersGroup;

        map.fitBounds(bounds, { padding: [0, 0] });
        invalidateRafId = requestAnimationFrame(() => {
          invalidateRafId = null;
          safeInvalidateSize(map);
        });
        window.addEventListener('resize', handleResize);
      } catch (err) {
        if (!cancelled) {
          setImageFailed(true);
          setSourceErrorMsg(
            err instanceof Error ? err.message : mapConfig.sourceUrl || mapConfig.imageUrl,
          );
        }
      }
    };

    void mountMap();

    return () => {
      cancelled = true;
      if (invalidateRafId !== null) {
        cancelAnimationFrame(invalidateRafId);
        invalidateRafId = null;
      }
      if (fallbackTimer) clearTimeout(fallbackTimer);
      window.removeEventListener('resize', handleResize);
      if (activeMap) {
        activeMap.remove();
        activeMap = null;
      }
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
      routesLayerRef.current = null;
    };
  }, [mapConfig]);

  // 3. Handle map click for Add Marker mode
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const onMapClick = (e: L.LeafletMouseEvent) => {
      if (!isAddMode) return;
      const x = Math.max(0, Math.min(mapConfig.coordWidth, e.latlng.lng));
      const z = Math.max(0, Math.min(mapConfig.coordHeight, e.latlng.lat));
      setDraftCoords({ x: Math.round(x), z: Math.round(z) });
      setCaptchaChallenge(generateMathCaptcha());
      setCaptchaInput('');
      setCooldownSeconds(Math.ceil(getMarkerCooldownRemainingMs() / 1000));
      setFormError(null);
      setIsAddMode(false);
    };

    map.on('click', onMapClick);
    return () => {
      map.off('click', onMapClick);
    };
  }, [isAddMode, mapConfig.coordWidth, mapConfig.coordHeight, imageReady]);

  // Cursor feedback for Add Mode
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;
    container.style.cursor = isAddMode ? 'crosshair' : '';
  }, [isAddMode]);

  // 4. Focus map on Quick Search selection
  useEffect(() => {
    if (!focusRequest || !mapInstanceRef.current) return;
    const map = mapInstanceRef.current;
    if (!map.getPane('mapPane')) return;
    const targetZoom =
      mapConfig.sourceType === 'xyz_tiles'
        ? Math.max(map.getZoom(), Math.min(mapConfig.maxZoom ?? 5, 2))
        : Math.max(map.getZoom(), 0);
    map.flyTo([focusRequest.z, focusRequest.x], targetZoom, {
      animate: true,
      duration: 0.65,
    });
    if (focusRequest.markerId) {
      setSelectedMarkerId(focusRequest.markerId);
      setVoteError(null);
      setConfirmDeleteId(null);
    }
  }, [focusRequest?.seq, focusRequest, mapConfig.sourceType, mapConfig.maxZoom]);

  // 5. Render filtered community markers onto Leaflet layer
  useEffect(() => {
    const group = markersLayerRef.current;
    if (!group) return;
    group.clearLayers();

    filteredMarkers.forEach((marker) => {
      const cat = CATEGORY_META_BY_ID[marker.category] || COMMUNITY_CATEGORIES[0];
      const status = getMarkerVerificationStatus(marker.confirmCount, marker.rejectCount);
      const isSelected = marker.id === selectedMarkerId;

      const statusRing =
        status === 'verified'
          ? '#10b981'
          : status === 'disputed'
          ? '#ef4444'
          : '#f59e0b';

      const iconHtml = `
        <div style="
          width: ${isSelected ? 36 : 30}px;
          height: ${isSelected ? 36 : 30}px;
          border-radius: 9999px;
          background: ${cat.color};
          border: 2.5px solid ${marker.pinned ? '#38bdf8' : statusRing};
          box-shadow: 0 3px 12px rgba(0,0,0,0.75)${isSelected ? ', 0 0 0 4px rgba(251,191,36,0.35)' : ''};
          display: flex;
          align-items: center;
          justify-content: center;
          color: #090d14;
          font-weight: 800;
          font-size: ${isSelected ? 14 : 12}px;
          font-family: 'JetBrains Mono', monospace;
          transition: transform 0.15s ease;
        ">${escapeHtml(cat.glyph)}</div>
      `;

      const icon = L.divIcon({
        className: 'tac-marker',
        html: iconHtml,
        iconSize: isSelected ? [36, 36] : [30, 30],
        iconAnchor: isSelected ? [18, 18] : [15, 15],
      });

      const leafletMarker = L.marker([marker.z, marker.x], { icon });
      leafletMarker.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        if (routeDraftMode) {
          setRouteDraftIds((prev) =>
            prev.includes(marker.id)
              ? prev.filter((id) => id !== marker.id)
              : prev.length < 5
              ? [...prev, marker.id]
              : prev,
          );
          return;
        }
        setSelectedMarkerId(marker.id);
        setVoteError(null);
        setConfirmDeleteId(null);
      });

      leafletMarker.bindTooltip(escapeHtml(marker.title), {
        direction: 'top',
        offset: [0, -14],
        className: 'tactical-tooltip',
      });

      leafletMarker.addTo(group);
    });
  }, [filteredMarkers, selectedMarkerId, imageReady, routeDraftMode]);

  // 5b. Render active Exploration Route or Draft Route polyline + numbered step badges
  useEffect(() => {
    const rGroup = routesLayerRef.current;
    if (!rGroup) return;
    rGroup.clearLayers();

    const orderedStops = routeDraftMode
      ? routeDraftIds
          .map((id) => markers.find((m) => m.id === id))
          .filter((m): m is CommunityMarkerRecord => Boolean(m))
      : activeRouteStops;

    if (orderedStops.length >= 2) {
      const latlngs = orderedStops.map((m) => [m.z, m.x] as L.LatLngExpression);
      L.polyline(latlngs, {
        color: '#fbbf24',
        weight: 3.5,
        opacity: 0.9,
        dashArray: '8 6',
      }).addTo(rGroup);
    }

    orderedStops.forEach((stop, idx) => {
      const badgeIcon = L.divIcon({
        className: 'route-step-badge',
        html: `<div style="
          width: 22px;
          height: 22px;
          border-radius: 9999px;
          background: #fbbf24;
          color: #090d14;
          font-weight: 900;
          font-size: 11px;
          font-family: 'JetBrains Mono', monospace;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 2px solid #090d14;
          box-shadow: 0 2px 8px rgba(0,0,0,0.8);
        ">${idx + 1}</div>`,
        iconSize: [22, 22],
        iconAnchor: [-6, 20],
      });
      L.marker([stop.z, stop.x], { icon: badgeIcon, interactive: false }).addTo(rGroup);
    });
  }, [activeRouteStops, routeDraftMode, routeDraftIds, markers, imageReady]);

  const focusStopMarker = useCallback(
    (stop: CommunityMarkerRecord) => {
      const map = mapInstanceRef.current;
      if (map && map.getPane('mapPane')) {
        const targetZoom =
          mapConfig.sourceType === 'xyz_tiles'
            ? Math.max(map.getZoom(), Math.min(mapConfig.maxZoom ?? 5, 2))
            : Math.max(map.getZoom(), 0);
        map.flyTo([stop.z, stop.x], targetZoom, { animate: true, duration: 0.55 });
      }
      setSelectedMarkerId(stop.id);
    },
    [mapConfig.sourceType, mapConfig.maxZoom],
  );

  const handleSaveDraftRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (routeDraftTitle.trim().length < 2 || routeDraftIds.length < 3) return;
    setRouteSaving(true);
    const provider = resolveActiveBackendProvider();
    try {
      let createdId = '';
      if (provider === 'firebase' && user) {
        createdId = await createCloudExplorationRoute(
          {
            gameId: mapConfig.gameId,
            mapId: mapConfig.mapId,
            title: routeDraftTitle.trim(),
            description: routeDraftDesc.trim(),
            markerIds: routeDraftIds.slice(0, 5),
          },
          user,
        );
      } else {
        const saved = addVisitorRoute({
          gameId: mapConfig.gameId,
          mapId: mapConfig.mapId,
          title: routeDraftTitle.trim(),
          description: routeDraftDesc.trim(),
          markerIds: routeDraftIds.slice(0, 5),
          authorName: user?.displayName || (isAr ? 'مستكشف' : 'Explorer'),
          authorUid: user?.uid,
        });
        setVisitorRoutes(loadVisitorRoutes(mapConfig.gameId, mapConfig.mapId));
        createdId = saved.id;
      }
      setRouteDraftTitle('');
      setRouteDraftDesc('');
      setRouteDraftIds([]);
      setRouteDraftMode(false);
      setActiveRouteId(createdId);
      setRouteStepIdx(0);
    } finally {
      setRouteSaving(false);
    }
  };

  const handleDeleteRoute = async (route: ExplorationRoute) => {
    if (route.sourceScope === 'cloud') {
      await deleteCloudExplorationRoute(route.id);
    } else if (route.sourceScope === 'local') {
      deleteVisitorRoute(mapConfig.gameId, mapConfig.mapId, route.id);
      setVisitorRoutes(loadVisitorRoutes(mapConfig.gameId, mapConfig.mapId));
    }
    if (activeRouteId === route.id) {
      setActiveRouteId(null);
    }
  };

  const handleFitMap = useCallback(() => {
    const map = mapInstanceRef.current;
    const bounds = boundsRef.current;
    if (map && bounds && map.getPane('mapPane')) {
      map.fitBounds(bounds, { padding: [0, 0], animate: true });
    }
  }, []);

  const handleDraftImageFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDraftImageBusy(true);
    setFormError(null);
    try {
      const dataUrl = await prepareMarkerThumbnailImage(file);
      setDraftImageUrl(dataUrl);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : isAr
          ? 'تعذر تجهيز الصورة المصغرة.'
          : 'Failed to prepare marker preview image.',
      );
    } finally {
      setDraftImageBusy(false);
      e.target.value = '';
    }
  };

  const handleSubmitMarker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftCoords) return;

    const remMs = getMarkerCooldownRemainingMs();
    if (remMs > 0) {
      const sec = Math.ceil(remMs / 1000);
      setCooldownSeconds(sec);
      setFormError(
        isAr
          ? `يرجى الانتظار ${sec} ثانية قبل إضافة علامة جديدة (حماية ضد التكرار).`
          : `Please wait ${sec}s before adding another marker (anti-spam cooldown).`,
      );
      return;
    }

    const cleanTitle = draftTitle.trim();
    if (cleanTitle.length < 2) {
      setFormError(isAr ? 'أدخل عنواناً لا يقل عن حرفين.' : 'Please enter a title (at least 2 characters).');
      return;
    }

    if (Number(captchaInput.trim()) !== captchaChallenge.answer) {
      setFormError(isAr ? 'إجابة سؤال التحقق غير صحيحة.' : 'Incorrect verification answer.');
      return;
    }

    const imgCheck = validateMarkerImageUrl(draftImageUrl);
    if (!imgCheck.valid) {
      setFormError(imgCheck.error || (isAr ? 'رابط الصورة غير صالح.' : 'Invalid image URL.'));
      return;
    }

    setFormError(null);
    setSubmitting(true);
    const provider = resolveActiveBackendProvider();

    try {
      let newId = '';

      if (provider === 'supabase') {
        const uid = getOrCreateVisitorUid();
        newId = `sup_${mapConfig.gameId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        try {
          await createSupabaseMarker({
            id: newId,
            gameId: mapConfig.gameId,
            mapId: mapConfig.mapId,
            title: cleanTitle,
            description: draftDescription.trim(),
            accessGuide: draftAccessGuide.trim(),
            imageUrl: imgCheck.normalized,
            category: draftCategory,
            x: draftCoords.x,
            z: draftCoords.z,
            authorUid: user?.uid || uid,
            authorName: user?.displayName || 'Explorer',
          });
          const refreshed = await fetchSupabaseMapMarkers(mapConfig.gameId, mapConfig.mapId);
          setCloudMarkers(refreshed);
        } catch {
          const saved = addVisitorMarker({
            gameId: mapConfig.gameId,
            mapId: mapConfig.mapId,
            title: cleanTitle,
            description: draftDescription.trim(),
            accessGuide: draftAccessGuide.trim(),
            imageUrl: imgCheck.normalized,
            category: draftCategory,
            x: draftCoords.x,
            z: draftCoords.z,
          });
          setVisitorMarkers(loadVisitorMarkers(mapConfig.gameId, mapConfig.mapId));
          newId = saved.id;
        }
      } else if (provider === 'firebase' && user) {
        newId = await createCommunityMarker(
          {
            gameId: mapConfig.gameId,
            mapId: mapConfig.mapId,
            title: cleanTitle,
            description: draftDescription.trim(),
            accessGuide: draftAccessGuide.trim(),
            imageUrl: imgCheck.normalized,
            category: draftCategory,
            x: draftCoords.x,
            z: draftCoords.z,
          },
          user,
        );
      } else {
        const saved = addVisitorMarker({
          gameId: mapConfig.gameId,
          mapId: mapConfig.mapId,
          title: cleanTitle,
          description: draftDescription.trim(),
          accessGuide: draftAccessGuide.trim(),
          imageUrl: imgCheck.normalized,
          category: draftCategory,
          x: draftCoords.x,
          z: draftCoords.z,
          authorName: user?.displayName || (isAr ? 'زائر' : 'Visitor'),
          authorUid: user?.uid,
        });
        setVisitorMarkers(loadVisitorMarkers(mapConfig.gameId, mapConfig.mapId));
        newId = saved.id;
      }

      markMarkerSubmittedNow();
      setCooldownSeconds(30);
      setDraftCoords(null);
      setDraftTitle('');
      setDraftDescription('');
      setDraftAccessGuide('');
      setDraftImageUrl('');
      setCaptchaInput('');
      setSelectedMarkerId(newId);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : isAr
          ? 'تعذر حفظ العلامة، حاول مرة أخرى.'
          : 'Failed to save marker. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleVote = async (choice: VoteChoice) => {
    if (!selectedMarker) return;
    setVoteError(null);
    setVotingBusy(true);
    const provider = resolveActiveBackendProvider();

    try {
      if (provider === 'firebase' && selectedMarker.sourceScope === 'cloud' && user) {
        const res = await castSingleVote(selectedMarker, user.uid, choice);
        setUserVotesByMarker((prev) => ({
          ...prev,
          [selectedMarker.id]: res.vote,
        }));
        if (res.autoDeleted) {
          incrementLocalAutoDeletedCount(1);
          setSelectedMarkerId(null);
          setModerationToast(
            isAr
              ? 'تم حذف العلامة تلقائياً لوصولها إلى 3 أصوات رفض (-3).'
              : 'Marker was automatically removed at -3 net rejections.',
          );
          setTimeout(() => setModerationToast(null), 5000);
        }
      } else {
        const res = toggleVisitorVote(mapConfig.gameId, mapConfig.mapId, selectedMarker.id, choice);
        if (res.locked) {
          setVoteError(
            isAr
              ? 'لقد صوّتَ على هذه العلامة بالفعل (تصويت واحد لكل لاعب).'
              : 'You have already voted on this marker (one vote per marker).',
          );
          setVotingBusy(false);
          return;
        }
        setVisitorVotes(res.allVotes);

        const nextConfirm = selectedMarker.confirmCount + (choice === 'confirm' ? 1 : 0);
        const nextReject = selectedMarker.rejectCount + (choice === 'reject' ? 1 : 0);

        if (shouldAutoDeleteMarker(nextConfirm, nextReject, selectedMarker.pinned)) {
          if (selectedMarker.sourceScope === 'local') {
            deleteVisitorMarker(mapConfig.gameId, mapConfig.mapId, selectedMarker.id);
            setVisitorMarkers(loadVisitorMarkers(mapConfig.gameId, mapConfig.mapId));
          } else {
            hideStaticMarker(mapConfig.gameId, mapConfig.mapId, selectedMarker.id);
            setHiddenStaticIds(loadHiddenStaticMarkerIds(mapConfig.gameId, mapConfig.mapId));
          }
          incrementLocalAutoDeletedCount(1);
          setSelectedMarkerId(null);
          setModerationToast(
            isAr
              ? 'تم حذف العلامة تلقائياً لوصولها إلى 3 أصوات رفض (-3).'
              : 'Marker was automatically removed at -3 net rejections.',
          );
          setTimeout(() => setModerationToast(null), 5000);
        } else if (provider === 'supabase' && selectedMarker.sourceScope === 'supabase') {
          try {
            await updateSupabaseMarkerVoteCounts(selectedMarker.id, nextConfirm, nextReject, res.nextVote);
          } catch {
            // Local vote still preserved
          }
        }
      }
    } catch (err) {
      setVoteError(
        err instanceof Error
          ? err.message
          : isAr
          ? 'تعذر إرسال التصويت، حاول مرة أخرى.'
          : 'Could not submit vote. Please try again.',
      );
    } finally {
      setVotingBusy(false);
    }
  };

  const handleAddTip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMarker || !tipInput.trim()) return;
    setTipBusy(true);
    setVoteError(null);
    const provider = resolveActiveBackendProvider();
    try {
      if (provider === 'firebase' && selectedMarker.sourceScope === 'cloud' && user) {
        await createCloudMarkerTip(selectedMarker, tipInput.trim(), user);
      } else {
        const added = addVisitorTip({
          gameId: mapConfig.gameId,
          mapId: mapConfig.mapId,
          markerId: selectedMarker.id,
          text: tipInput.trim(),
          authorName: user?.displayName || (isAr ? 'مستكشف' : 'Explorer'),
          authorUid: user?.uid,
        });
        if (added) {
          const updatedTips = loadVisitorTips(mapConfig.gameId, mapConfig.mapId, selectedMarker.id);
          setLocalTips(updatedTips);
          if (selectedMarker.sourceScope === 'local') {
            updateVisitorMarker(mapConfig.gameId, mapConfig.mapId, selectedMarker.id, {
              tipsCount: updatedTips.length,
            });
            setVisitorMarkers(loadVisitorMarkers(mapConfig.gameId, mapConfig.mapId));
          }
        }
      }
      setTipInput('');
    } catch (err) {
      setVoteError(err instanceof Error ? err.message : 'Failed to post tip.');
    } finally {
      setTipBusy(false);
    }
  };

  const handleDeleteOwnMarker = async (marker: CommunityMarkerRecord) => {
    setDeletingBusy(true);
    try {
      if (marker.sourceScope === 'local') {
        deleteVisitorMarker(mapConfig.gameId, mapConfig.mapId, marker.id);
        setVisitorMarkers(loadVisitorMarkers(mapConfig.gameId, mapConfig.mapId));
      } else if (marker.sourceScope === 'cloud') {
        await deleteOwnCommunityMarker(marker.id);
      }
      setSelectedMarkerId(null);
      setConfirmDeleteId(null);
    } catch (err) {
      setVoteError(
        err instanceof Error
          ? err.message
          : isAr
          ? 'تعذر حذف العلامة.'
          : 'Failed to delete marker.',
      );
    } finally {
      setDeletingBusy(false);
    }
  };

  const renderVerificationSummary = (confirmCount: number, rejectCount: number) => {
    const status = getMarkerVerificationStatus(confirmCount, rejectCount);
    if (status === 'verified') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>{isAr ? 'مؤكد من اللاعبين (5+)' : 'Verified by Players (5+)'}</span>
        </span>
      );
    }
    if (status === 'disputed') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-400">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{isAr ? 'متنازع عليه · قريب من الحذف' : 'Disputed · Near Auto-Delete'}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300">
        <Clock className="w-4 h-4 shrink-0" />
        <span>
          {isAr
            ? `قيد التحقق (${confirmCount}/5 ✅)`
            : `Pending Verification (${confirmCount}/5 ✅)`}
        </span>
      </span>
    );
  };

  return (
    <div
      className="relative flex-1 min-h-0 h-full w-full bg-[#070b11] overflow-hidden select-none"
      dir={isAr ? 'rtl' : 'ltr'}
    >
      {/* Full-Screen Leaflet Canvas */}
      <div ref={mapContainerRef} className="w-full h-full z-0" />

      {/* Initial Map Loading Overlay */}
      {!imageReady && !imageFailed && (
        <div className="absolute inset-0 z-[500] flex items-center justify-center bg-[#070b11]/80 pointer-events-none">
          <div className="px-4 py-2.5 rounded-2xl bg-slate-950/85 backdrop-blur-xl border border-white/10 text-xs font-semibold text-slate-200 shadow-2xl">
            {isAr ? `جارٍ تحميل خريطة ${mapConfig.nameAr}...` : `Loading ${mapConfig.name} map...`}
          </div>
        </div>
      )}

      {imageFailed && (
        <div className="absolute inset-0 z-[500] flex items-center justify-center bg-[#070b11]/90 p-6">
          <div className="max-w-sm rounded-2xl bg-slate-900 border border-rose-500/40 p-5 text-center space-y-2">
            <AlertCircle className="w-7 h-7 text-rose-400 mx-auto" />
            <p className="text-sm font-bold text-white">
              {isAr ? 'تعذر تحميل مصدر الخريطة' : 'Could not load map source'}
            </p>
            <p className="text-xs text-slate-400 break-all">
              {sourceErrorMsg || mapConfig.sourceUrl || mapConfig.imageUrl}
            </p>
          </div>
        </div>
      )}

      {/* Collapsible Floating Filter, Routes & Explorer Leaderboard below GlassTopBar */}
      <div className="absolute top-[68px] inset-x-2.5 sm:top-[72px] sm:inset-x-4 z-[800] flex flex-col items-start gap-2 pointer-events-none max-w-5xl mx-auto">
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleFiltersOpen}
            aria-expanded={filtersOpen}
            className="min-h-[38px] px-3.5 rounded-xl bg-slate-950/75 hover:bg-slate-900/90 backdrop-blur-xl border border-white/10 text-xs font-bold text-slate-100 shadow-lg flex items-center gap-2 transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>{isAr ? 'الفلاتر' : 'Filters'}</span>
            {activeFilterCount > 0 && (
              <span className="font-mono text-[11px] text-amber-300 tabular-nums">
                ({activeFilterCount})
              </span>
            )}
            <span className="text-slate-400 font-mono text-[11px] tabular-nums">
              · {filteredMarkers.length}/{markers.length}
            </span>
            {filtersOpen ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setRoutesOpen((v) => !v);
              setExplorersOpen(false);
            }}
            className={`min-h-[38px] px-3 rounded-xl backdrop-blur-xl border text-xs font-bold shadow-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              routesOpen || activeRouteId
                ? 'bg-amber-400 text-slate-950 border-amber-300'
                : 'bg-slate-950/75 hover:bg-slate-900/90 text-slate-100 border-white/10'
            }`}
          >
            <RouteIcon className="w-3.5 h-3.5 shrink-0" />
            <span>{isAr ? 'المسارات' : 'Routes'}</span>
            <span className="font-mono text-[11px] tabular-nums opacity-80">
              ({routes.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setExplorersOpen((v) => !v);
              setRoutesOpen(false);
            }}
            className={`min-h-[38px] px-3 rounded-xl backdrop-blur-xl border text-xs font-bold shadow-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
              explorersOpen
                ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                : 'bg-slate-950/75 hover:bg-slate-900/90 text-slate-100 border-white/10'
            }`}
          >
            <Award className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
            <span className="hidden xs:inline">{isAr ? 'نقاط المكتشف' : 'Explorers'}</span>
            {myExplorerEntry && (
              <span className="font-mono text-[11px] tabular-nums">
                · {myExplorerEntry.points}
              </span>
            )}
          </button>

          {activeFilterCount > 0 && !filtersOpen && (
            <button
              type="button"
              onClick={() => updateFilters(DEFAULT_FILTERS)}
              className="min-h-[38px] px-3 rounded-xl bg-slate-950/75 hover:bg-slate-900/90 backdrop-blur-xl border border-white/10 text-xs font-semibold text-amber-300 shadow-lg cursor-pointer"
            >
              {isAr ? 'إعادة ضبط' : 'Reset'}
            </button>
          )}
        </div>

        {filtersOpen && (
          <div className="pointer-events-auto w-full rounded-2xl bg-slate-950/80 backdrop-blur-xl border border-white/10 p-2 shadow-2xl flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => updateFilters({ category: 'all' })}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-bold shrink-0 transition-colors cursor-pointer border ${
                filters.category === 'all'
                  ? 'bg-amber-400 text-slate-950 border-amber-300 shadow'
                  : 'bg-white/5 text-slate-200 border-white/10 hover:bg-white/10'
              }`}
            >
              {isAr ? `الكل (${markers.length})` : `All (${markers.length})`}
            </button>

            {COMMUNITY_CATEGORIES.map((cat) => {
              const active = filters.category === cat.id;
              const count = markers.filter((m) => m.category === cat.id).length;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => updateFilters({ category: active ? 'all' : cat.id })}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold shrink-0 transition-colors flex items-center gap-1.5 cursor-pointer border ${
                    active
                      ? 'bg-slate-100 text-slate-950 border-white shadow'
                      : 'bg-white/5 text-slate-200 border-white/10 hover:bg-white/10'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: cat.color }}
                  />
                  <span>{isAr ? cat.labelAr : cat.labelEn}</span>
                  <span className={`font-mono tabular-nums text-[11px] ${active ? 'text-slate-700' : 'text-slate-400'}`}>
                    {count}
                  </span>
                </button>
              );
            })}

            <select
              aria-label={isAr ? 'تصفية حسب حالة التأكيد' : 'Filter by verification status'}
              value={filters.status}
              onChange={(e) => updateFilters({ status: e.target.value as MarkerVerificationStatus | 'all' })}
              className="min-h-[38px] px-2.5 rounded-xl bg-slate-900/90 border border-white/10 text-xs font-semibold text-slate-200 shrink-0 focus:outline-none focus:border-amber-400"
            >
              <option value="all">{isAr ? 'كل الحالات' : 'All Statuses'}</option>
              <option value="verified">{isAr ? 'مؤكد من اللاعبين' : 'Verified'}</option>
              <option value="pending">{isAr ? 'قيد التحقق' : 'Pending'}</option>
              <option value="disputed">{isAr ? 'متنازع عليه' : 'Disputed'}</option>
            </select>
          </div>
        )}

        {routesOpen && (
          <div className="pointer-events-auto w-full sm:w-[370px] rounded-2xl bg-slate-950/90 backdrop-blur-xl border border-white/10 p-3.5 shadow-2xl space-y-3 max-h-[62vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-white">
                {isAr ? 'مسارات الاستكشاف' : 'Exploration Routes'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setRouteDraftMode((v) => !v);
                  setRouteDraftIds([]);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  routeDraftMode
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
                    : 'bg-amber-400 text-slate-950'
                }`}
              >
                {routeDraftMode
                  ? isAr
                    ? 'إلغاء المسار'
                    : 'Cancel'
                  : isAr
                  ? '+ مسار جديد (3–5)'
                  : '+ New Route'}
              </button>
            </div>

            {routeDraftMode ? (
              <form onSubmit={(e) => void handleSaveDraftRoute(e)} className="space-y-2 border-t border-white/10 pt-2.5">
                <p className="text-[11px] text-amber-300 font-semibold">
                  {isAr
                    ? `اضغط على العلامات بالخريطة لاختيار 3 إلى 5 محطات (${routeDraftIds.length}/5)`
                    : `Click markers on the map to chain 3–5 stops (${routeDraftIds.length}/5)`}
                </p>
                <input
                  type="text"
                  required
                  maxLength={90}
                  value={routeDraftTitle}
                  onChange={(e) => setRouteDraftTitle(e.target.value)}
                  placeholder={isAr ? 'مثال: مسار تجميع الكنوز السريع' : 'Route name...'}
                  className="w-full min-h-[38px] px-2.5 rounded-lg bg-slate-900 border border-white/10 text-xs text-white"
                />
                <input
                  type="text"
                  maxLength={280}
                  value={routeDraftDesc}
                  onChange={(e) => setRouteDraftDesc(e.target.value)}
                  placeholder={isAr ? 'وصف قصير للمسار...' : 'Brief guide...'}
                  className="w-full min-h-[38px] px-2.5 rounded-lg bg-slate-900 border border-white/10 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={routeSaving || routeDraftIds.length < 3 || routeDraftTitle.trim().length < 2}
                  className="w-full min-h-[38px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-40"
                >
                  {isAr ? 'حفظ المسار وتشغيله' : 'Save & Activate Route'}
                </button>
              </form>
            ) : routes.length === 0 ? (
              <p className="text-xs text-slate-400 py-2">
                {isAr ? 'لا توجد مسارات على هذه الخريطة بعد.' : 'No exploration routes yet.'}
              </p>
            ) : (
              <div className="space-y-2">
                {routes.map((rt) => {
                  const active = activeRouteId === rt.id;
                  return (
                    <div
                      key={rt.id}
                      className={`rounded-xl p-2.5 border transition-colors ${
                        active
                          ? 'bg-amber-400/15 border-amber-400/50'
                          : 'bg-slate-900/70 border-white/10'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (active) {
                              setActiveRouteId(null);
                            } else {
                              setActiveRouteId(rt.id);
                              setRouteStepIdx(0);
                              const firstStop = markers.find((m) => m.id === rt.markerIds[0]);
                              if (firstStop) focusStopMarker(firstStop);
                              setRoutesOpen(false);
                            }
                          }}
                          className="text-start flex-1 min-w-0 cursor-pointer"
                        >
                          <div className="text-xs font-bold text-white truncate">{rt.title}</div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {rt.markerIds.length} {isAr ? 'محطات' : 'stops'} · {rt.authorName}
                          </div>
                        </button>
                        {(rt.sourceScope === 'local' || (user && user.uid === rt.authorUid)) && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteRoute(rt)}
                            aria-label={isAr ? 'حذف المسار' : 'Delete route'}
                            className="text-rose-400 hover:text-rose-300 p-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {explorersOpen && (
          <div className="pointer-events-auto w-full sm:w-[340px] rounded-2xl bg-slate-950/90 backdrop-blur-xl border border-white/10 p-3.5 shadow-2xl space-y-2.5 max-h-[55vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-white">
                {isAr ? 'لوحة شرف المكتشفين' : 'Explorer Points Leaderboard'}
              </h3>
              <span className="text-[10px] font-mono text-slate-400">
                {isAr ? '10 نقاط للمؤكدة' : '10 pts / verified'}
              </span>
            </div>
            {leaderboard.slice(0, 8).map((entry, idx) => (
              <div
                key={entry.authorKey}
                className="rounded-xl bg-slate-900/75 border border-white/10 px-3 py-2 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-mono font-bold text-amber-400 tabular-nums">
                    #{idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">{entry.authorName}</div>
                    <div className="text-[10px] text-slate-400 tabular-nums">
                      {isAr
                        ? `${entry.verifiedCount} مؤكدة · ${entry.markersCount} علامة`
                        : `${entry.verifiedCount} verified · ${entry.markersCount} pins`}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-mono font-bold text-emerald-400 tabular-nums shrink-0">
                  {entry.points} {isAr ? 'نقطة' : 'pts'}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Add-mode prompt banner */}
        {isAddMode && (
          <div className="pointer-events-auto bg-amber-400 text-slate-950 px-3.5 py-2 rounded-xl shadow-lg flex items-center gap-3 text-xs font-bold">
            <MapPin className="w-4 h-4 shrink-0" />
            <span>
              {isAr
                ? 'اضغط على أي مكان في الخريطة لوضع العلامة'
                : 'Tap anywhere on the map to place your marker'}
            </span>
            <button
              type="button"
              onClick={() => setIsAddMode(false)}
              className="px-2 py-1 rounded-md bg-slate-950/15 hover:bg-slate-950/25 text-slate-950 font-bold cursor-pointer"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
          </div>
        )}

        {moderationToast && (
          <div className="pointer-events-auto bg-rose-950/95 border border-rose-500/40 text-rose-200 px-3.5 py-2 rounded-xl text-xs font-semibold shadow-lg">
            {moderationToast}
          </div>
        )}

        {loadError && (
          <div className="pointer-events-auto bg-rose-950/95 border border-rose-500/50 text-rose-200 px-3 py-2 rounded-xl text-xs">
            {loadError}
          </div>
        )}
      </div>

      {/* Active Route Step-Through Floating Bar */}
      {activeRoute && activeRouteStops.length > 0 && !selectedMarker && !draftCoords && (
        <div className="absolute bottom-20 inset-x-3 sm:inset-x-auto sm:start-1/2 sm:-translate-x-1/2 z-[820] pointer-events-none flex justify-center">
          <div className="pointer-events-auto rounded-2xl bg-slate-950/92 backdrop-blur-xl border border-amber-400/40 px-3.5 py-2 shadow-2xl flex items-center gap-3 max-w-md w-full sm:w-auto">
            <button
              type="button"
              onClick={() => {
                const prevIdx = (routeStepIdx - 1 + activeRouteStops.length) % activeRouteStops.length;
                setRouteStepIdx(prevIdx);
                focusStopMarker(activeRouteStops[prevIdx]);
              }}
              aria-label="Previous stop"
              className="min-w-[34px] min-h-[34px] rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center cursor-pointer"
            >
              {isAr ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>

            <div className="min-w-0 flex-1 text-center">
              <div className="text-[11px] font-mono text-amber-300 tabular-nums">
                {activeRoute.title} · {routeStepIdx + 1}/{activeRouteStops.length}
              </div>
              <div className="text-xs font-bold text-white truncate">
                {activeRouteStops[Math.min(routeStepIdx, activeRouteStops.length - 1)]?.title}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                const nextIdx = (routeStepIdx + 1) % activeRouteStops.length;
                setRouteStepIdx(nextIdx);
                focusStopMarker(activeRouteStops[nextIdx]);
              }}
              aria-label="Next stop"
              className="min-w-[34px] min-h-[34px] rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center cursor-pointer"
            >
              {isAr ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setActiveRouteId(null)}
              aria-label="Close route"
              className="min-w-[30px] min-h-[30px] rounded-lg text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Bottom Floating Controls (Fit Map & Add Marker CTA) */}
      <div className="absolute bottom-4 inset-x-3 sm:bottom-5 sm:inset-x-4 z-[800] flex items-center justify-between pointer-events-none">
        <button
          type="button"
          onClick={handleFitMap}
          aria-label={isAr ? 'إعادة توسيط الخريطة' : 'Center Map'}
          title={isAr ? 'إعادة توسيط الخريطة' : 'Center Map'}
          className="pointer-events-auto min-w-[44px] min-h-[44px] px-3.5 rounded-xl bg-slate-950/80 hover:bg-slate-900 backdrop-blur-xl border border-white/10 text-slate-200 shadow-xl flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer"
        >
          <RotateCcw className="w-4 h-4 text-amber-400" />
          <span className="hidden sm:inline">{isAr ? 'توسيط' : 'Fit Map'}</span>
        </button>

        <div className="pointer-events-auto flex items-center gap-2">
          {!loadingMarkers && (
            <div className="hidden sm:flex items-center gap-2 px-3 min-h-[44px] rounded-xl bg-slate-950/80 backdrop-blur-xl border border-white/10 text-xs text-slate-300 tabular-nums">
              <span>{isAr ? mapConfig.nameAr : mapConfig.name}</span>
              <span className="text-slate-600">·</span>
              <span>
                {filteredMarkers.length} {isAr ? 'علامة' : 'markers'}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setSelectedMarkerId(null);
              setDraftCoords(null);
              setIsAddMode((v) => !v);
            }}
            className={`min-h-[44px] px-4 rounded-xl font-bold text-xs sm:text-sm shadow-xl flex items-center gap-2 transition-colors cursor-pointer ${
              isAddMode
                ? 'bg-slate-900 text-amber-300 border border-amber-400'
                : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
            }`}
          >
            {isAddMode ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>
              {isAddMode
                ? isAr
                  ? 'إلغاء الإضافة'
                  : 'Cancel'
                : isAr
                ? 'إضافة علامة'
                : 'Add Marker'}
            </span>
          </button>
        </div>
      </div>

      {/* Selected Marker Detail, Tips & Community Voting Sheet */}
      {selectedMarker && !draftCoords && (
        <div className="absolute bottom-0 inset-x-0 sm:bottom-5 sm:end-5 sm:start-auto sm:w-[410px] z-[950] p-2 sm:p-0 pointer-events-none">
          <div className="pointer-events-auto bg-slate-950/94 border border-white/10 rounded-2xl shadow-2xl p-4 space-y-3.5 backdrop-blur-xl max-h-[78vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{
                      backgroundColor:
                        CATEGORY_META_BY_ID[selectedMarker.category]?.color || '#f59e0b',
                    }}
                  />
                  <span className="font-semibold text-slate-200">
                    {isAr
                      ? CATEGORY_META_BY_ID[selectedMarker.category]?.labelAr
                      : CATEGORY_META_BY_ID[selectedMarker.category]?.labelEn}
                  </span>
                  {selectedMarker.pinned && (
                    <>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1 text-sky-400 font-bold">
                        <Pin className="w-3 h-3" />
                        <span>{isAr ? 'مثبت' : 'Pinned'}</span>
                      </span>
                    </>
                  )}
                  <span>·</span>
                  <span className="truncate">{selectedMarker.authorName}</span>
                  <span>·</span>
                  <span className="font-mono tabular-nums">
                    {Math.round(selectedMarker.x)}, {Math.round(selectedMarker.z)}
                  </span>
                </div>
                <h3 className="text-base font-bold text-white break-words">
                  {selectedMarker.title}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setSelectedMarkerId(null)}
                aria-label={isAr ? 'إغلاق' : 'Close'}
                className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Marker Preview Image */}
            {selectedMarker.imageUrl &&
              !selectedImageBroken &&
              validateMarkerImageUrl(selectedMarker.imageUrl).valid && (
                <div className="rounded-xl overflow-hidden border border-white/10 bg-slate-900">
                  <img
                    src={
                      selectedMarker.imageUrl.startsWith('./')
                        ? resolveRelativeAssetUrl(selectedMarker.imageUrl)
                        : selectedMarker.imageUrl
                    }
                    alt={selectedMarker.title}
                    referrerPolicy="no-referrer"
                    onError={() => setSelectedImageBroken(true)}
                    className="w-full max-h-44 object-cover"
                  />
                </div>
              )}

            {selectedMarker.description && (
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed break-words">
                {selectedMarker.description}
              </p>
            )}

            {/* How to Reach / Access Guide */}
            {selectedMarker.accessGuide && (
              <div className="rounded-xl bg-slate-900/90 border border-white/10 p-3 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300">
                  <Navigation className="w-3.5 h-3.5 shrink-0" />
                  <span>{isAr ? 'طريقة الوصول والمسار' : 'How to Reach'}</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed break-words">
                  {selectedMarker.accessGuide}
                </p>
              </div>
            )}

            {/* Trust Badge Row */}
            <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
              {renderVerificationSummary(selectedMarker.confirmCount, selectedMarker.rejectCount)}
              <span className="text-slate-400 font-mono tabular-nums">
                {new Date(selectedMarker.createdAtMs).toLocaleDateString(
                  isAr ? 'ar-EG' : 'en-US',
                  { month: 'short', day: 'numeric' },
                )}
              </span>
            </div>

            {/* Community Voting Actions (Single Vote Lock) */}
            {(() => {
              const myVote =
                selectedMarker.sourceScope === 'cloud' && user
                  ? userVotesByMarker[selectedMarker.id] || null
                  : visitorVotes[selectedMarker.id] || null;
              const locked = myVote !== null;
              return (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={votingBusy || locked}
                      onClick={() => void handleVote('confirm')}
                      className={`min-h-[44px] px-3 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors border ${
                        myVote === 'confirm'
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                          : locked
                          ? 'bg-slate-900/50 text-slate-500 border-slate-800/70 cursor-not-allowed'
                          : 'bg-slate-900 hover:bg-slate-800 text-emerald-300 border-slate-800 cursor-pointer'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{isAr ? 'صحيح' : 'Confirm'}</span>
                      <span className="font-mono tabular-nums">({selectedMarker.confirmCount})</span>
                    </button>

                    <button
                      type="button"
                      disabled={votingBusy || locked}
                      onClick={() => void handleVote('reject')}
                      className={`min-h-[44px] px-3 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors border ${
                        myVote === 'reject'
                          ? 'bg-rose-500 text-white border-rose-400'
                          : locked
                          ? 'bg-slate-900/50 text-slate-500 border-slate-800/70 cursor-not-allowed'
                          : 'bg-slate-900 hover:bg-slate-800 text-rose-300 border-slate-800 cursor-pointer'
                      }`}
                    >
                      <XCircle className="w-4 h-4 shrink-0" />
                      <span>{isAr ? 'خطأ' : 'Dispute'}</span>
                      <span className="font-mono tabular-nums">({selectedMarker.rejectCount})</span>
                    </button>
                  </div>
                  {locked && (
                    <p className="text-[11px] text-slate-400 text-center">
                      {isAr
                        ? 'تم تسجيل تصويتك بالفعل (تصويت واحد لكل علامة).'
                        : 'Your single vote is recorded for this marker.'}
                    </p>
                  )}
                </div>
              );
            })()}

            {!user && selectedMarker.sourceScope === 'cloud' && (
              <button
                type="button"
                onClick={() => void onRequestSignIn()}
                className="w-full min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-amber-300 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>
                  {isAr
                    ? 'سجّل الدخول بحساب Google لمزامنة تصويتك سحابياً'
                    : 'Sign in with Google to sync your vote to cloud'}
                </span>
              </button>
            )}

            {voteError && (
              <p className="text-xs text-rose-300 bg-rose-950/40 border border-rose-900/50 rounded-lg px-2.5 py-1.5">
                {voteError}
              </p>
            )}

            {/* Community Tips / Short Comments */}
            {(() => {
              const tips = selectedMarker.sourceScope === 'cloud' ? cloudTips : localTips;
              return (
                <div className="pt-2.5 border-t border-white/10 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-200">
                    <span className="inline-flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 text-amber-400" />
                      <span>{isAr ? 'نصائح وتأكيدات اللاعبين' : 'Player Tips & Notes'}</span>
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {Math.max(tips.length, selectedMarker.tipsCount || 0)}
                    </span>
                  </div>

                  {tips.length > 0 && (
                    <div className="max-h-32 overflow-y-auto space-y-1.5 pe-1">
                      {tips.map((tip) => (
                        <div
                          key={tip.id}
                          className="rounded-xl bg-slate-900/80 border border-white/5 px-2.5 py-2 text-xs space-y-0.5"
                        >
                          <div className="flex items-center justify-between text-[11px] text-slate-400">
                            <span className="font-semibold text-slate-200">{tip.authorName}</span>
                            <span className="font-mono tabular-nums">
                              {new Date(tip.createdAtMs).toLocaleDateString(
                                isAr ? 'ar-EG' : 'en-US',
                                { month: 'short', day: 'numeric' },
                              )}
                            </span>
                          </div>
                          <p className="text-slate-300 break-words">{tip.text}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {selectedMarker.sourceScope === 'cloud' && !user ? (
                    <p className="text-[11px] text-slate-400">
                      {isAr
                        ? 'سجّل الدخول بحساب Google لإضافة نصيحة على هذه العلامة السحابية.'
                        : 'Sign in with Google to post a tip on this cloud marker.'}
                    </p>
                  ) : (
                    <form onSubmit={(e) => void handleAddTip(e)} className="flex items-center gap-1.5">
                      <input
                        type="text"
                        maxLength={240}
                        value={tipInput}
                        onChange={(e) => setTipInput(e.target.value)}
                        placeholder={
                          isAr ? 'أضف نصيحة قصيرة للاعبين...' : 'Add a short tip for players...'
                        }
                        className="flex-1 min-h-[38px] px-3 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none focus:border-amber-400"
                      />
                      <button
                        type="submit"
                        disabled={tipBusy || !tipInput.trim()}
                        aria-label={isAr ? 'إرسال النصيحة' : 'Post tip'}
                        className="min-w-[38px] min-h-[38px] rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    </form>
                  )}
                </div>
              );
            })()}

            {/* Author-only single marker removal (local visitor or cloud author) */}
            {(selectedMarker.sourceScope === 'local' ||
              (user && user.uid === selectedMarker.authorUid)) && (
              <div className="pt-2 border-t border-white/10 flex items-center justify-end">
                {confirmDeleteId === selectedMarker.id ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400">
                      {isAr ? 'حذف علامتك؟' : 'Delete your marker?'}
                    </span>
                    <button
                      type="button"
                      disabled={deletingBusy}
                      onClick={() => void handleDeleteOwnMarker(selectedMarker)}
                      className="min-h-[36px] px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                    >
                      {isAr ? 'تأكيد الحذف' : 'Confirm'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="min-h-[36px] px-2.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-semibold cursor-pointer"
                    >
                      {isAr ? 'تراجع' : 'Cancel'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(selectedMarker.id)}
                    className="min-h-[36px] px-2.5 rounded-lg text-slate-400 hover:text-rose-400 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{isAr ? 'حذف علامتي' : 'Delete my marker'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* New Marker Creation Modal / Bottom Sheet */}
      {draftCoords && (
        <div
          className="fixed inset-0 z-[1070] bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setDraftCoords(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmitMarker}
            className="w-full sm:max-w-md bg-slate-950 border border-slate-800 rounded-t-2xl sm:rounded-2xl p-4 sm:p-5 shadow-2xl space-y-3.5 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-white">
                  {isAr ? `إضافة علامة في ${mapConfig.nameAr}` : `Add Marker on ${mapConfig.name}`}
                </h3>
                <p className="text-xs text-slate-400 font-mono tabular-nums">
                  X: {draftCoords.x} · Z: {draftCoords.z}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDraftCoords(null)}
                aria-label={isAr ? 'إغلاق' : 'Close'}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-900 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {cooldownSeconds > 0 && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-200 flex items-center gap-2 tabular-nums">
                <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  {isAr
                    ? `تهدئة منع التكرار: يمكنك الإرسال خلال ${cooldownSeconds} ثانية.`
                    : `Anti-spam cooldown: ready in ${cooldownSeconds}s.`}
                </span>
              </div>
            )}

            {/* Category Selector */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300 block">
                {isAr ? 'التصنيف' : 'Category'}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {COMMUNITY_CATEGORIES.map((cat) => {
                  const selected = draftCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setDraftCategory(cat.id)}
                      className={`min-h-[42px] px-3 rounded-xl border text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
                        selected
                          ? 'bg-slate-100 text-slate-950 border-white'
                          : 'bg-slate-900 text-slate-200 border-slate-800 hover:bg-slate-800'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="truncate">{isAr ? cat.labelAr : cat.labelEn}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Title Input */}
            <div className="space-y-1">
              <label htmlFor="community-marker-title" className="text-xs font-semibold text-slate-300 block">
                {isAr ? 'اسم الموقع أو المعلومة' : 'Marker Title'}
              </label>
              <input
                id="community-marker-title"
                type="text"
                required
                maxLength={100}
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder={isAr ? 'مثال: سيارة نادرة مخبأة قرب الميناء' : 'e.g., Hidden rare vehicle near docks'}
                className="w-full min-h-[42px] px-3 rounded-xl bg-slate-900 border border-slate-800 text-white text-base sm:text-sm focus:outline-none focus:border-amber-400"
              />
            </div>

            {/* Description Input */}
            <div className="space-y-1">
              <label htmlFor="community-marker-desc" className="text-xs font-semibold text-slate-300 block">
                {isAr ? 'الوصف التفصيلي (اختياري)' : 'Detailed Description (optional)'}
              </label>
              <textarea
                id="community-marker-desc"
                rows={2}
                maxLength={600}
                value={draftDescription}
                onChange={(e) => setDraftDescription(e.target.value)}
                placeholder={isAr ? 'اشرح ما يميز الموقع أو المكافأة...' : 'Describe the secret, item, or clue...'}
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-base sm:text-sm focus:outline-none focus:border-amber-400 resize-none"
              />
            </div>

            {/* Access Guide Input */}
            <div className="space-y-1">
              <label htmlFor="community-marker-guide" className="text-xs font-semibold text-slate-300 block">
                {isAr ? 'طريقة الوصول / المسار (اختياري)' : 'How to Reach / Access Guide (optional)'}
              </label>
              <textarea
                id="community-marker-guide"
                rows={2}
                maxLength={500}
                value={draftAccessGuide}
                onChange={(e) => setDraftAccessGuide(e.target.value)}
                placeholder={
                  isAr
                    ? 'مثال: ادخل من البوابة الشمالية ثم انزل للسرداب...'
                    : 'e.g., Enter from the north alley, climb onto the roof...'
                }
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-base sm:text-sm focus:outline-none focus:border-amber-400 resize-none"
              />
            </div>

            {/* Image URL or Upload Thumbnail */}
            <div className="space-y-1.5">
              <label htmlFor="community-marker-img" className="text-xs font-semibold text-slate-300 block">
                {isAr ? 'صورة توضيحية (رابط أو رفع من الجهاز)' : 'Preview Image (URL or upload)'}
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="community-marker-img"
                  type="text"
                  dir="ltr"
                  value={draftImageUrl.startsWith('data:') ? '' : draftImageUrl}
                  onChange={(e) => setDraftImageUrl(e.target.value)}
                  placeholder="https://... or ./assets/..."
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
                <label className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-xs font-bold text-slate-100 flex items-center gap-1.5 shrink-0 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-amber-400" />
                  <span>{draftImageBusy ? '...' : isAr ? 'رفع' : 'Upload'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleDraftImageFilePick(e)}
                    className="hidden"
                  />
                </label>
              </div>
              {draftImageUrl && validateMarkerImageUrl(draftImageUrl).valid && (
                <div className="relative rounded-xl overflow-hidden border border-white/10 bg-slate-900">
                  <img
                    src={draftImageUrl.startsWith('./') ? resolveRelativeAssetUrl(draftImageUrl) : draftImageUrl}
                    alt="Preview"
                    referrerPolicy="no-referrer"
                    className="w-full max-h-28 object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setDraftImageUrl('')}
                    className="absolute top-1.5 end-1.5 px-2 py-1 rounded-lg bg-slate-950/85 text-xs text-rose-300 font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <ImageIcon className="w-3 h-3" />
                    <span>{isAr ? 'إزالة' : 'Remove'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Lightweight Anti-Bot Math Captcha */}
            <div className="rounded-xl bg-slate-900 border border-white/10 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-200">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                  <span>
                    {isAr
                      ? `تحقق بشري: ${captchaChallenge.prompt}`
                      : `Human Check: ${captchaChallenge.prompt}`}
                  </span>
                </span>
                <input
                  type="number"
                  required
                  inputMode="numeric"
                  value={captchaInput}
                  onChange={(e) => setCaptchaInput(e.target.value)}
                  placeholder="?"
                  dir="ltr"
                  className="w-20 min-h-[38px] px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-center text-white font-mono text-sm focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            {!user && (
              <div className="rounded-xl bg-slate-900 border border-white/10 p-2.5 flex items-center gap-2 text-xs text-slate-300">
                <HelpCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  {isAr
                    ? 'تُحفظ العلامة محلياً فوراً أو سحابياً عند الدخول بحساب Google.'
                    : 'Saved locally right away, or synced to cloud when signed in with Google.'}
                </span>
              </div>
            )}

            {formError && (
              <p className="text-xs text-rose-300 bg-rose-950/40 border border-rose-900/50 rounded-lg px-3 py-2">
                {formError}
              </p>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDraftCoords(null)}
                className="min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 text-sm font-semibold cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={submitting || cooldownSeconds > 0}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm transition-colors cursor-pointer disabled:opacity-60"
              >
                {submitting
                  ? isAr
                    ? 'جارٍ الحفظ...'
                    : 'Saving...'
                  : user
                  ? isAr
                    ? 'حفظ العلامة ونشرها'
                    : 'Save & Publish Marker'
                  : isAr
                  ? 'حفظ العلامة الآن'
                  : 'Save Marker'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
