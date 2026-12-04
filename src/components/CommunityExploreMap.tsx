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
} from 'lucide-react';
import {
  CommunityMarkerCategory,
  CommunityMarkerRecord,
  ExploreMapConfig,
  MarkerVerificationStatus,
  VoteChoice,
} from '../types/multigame';
import { CATEGORY_META_BY_ID, COMMUNITY_CATEGORIES } from '../data/games';
import {
  getMarkerVerificationStatus,
  loadScopedJson,
  saveScopedJson,
} from '../services/gameIsolation';
import {
  castOrToggleVote,
  createCommunityMarker,
  deleteOwnCommunityMarker,
  getUserVoteForMarker,
  subscribeToMapMarkers,
} from '../services/communityMarkersService';
import { resolveMapRenderUrl } from '../services/platformCatalogService';
import { resolveActiveBackendProvider } from '../config/backendConfig';
import {
  addVisitorMarker,
  deleteVisitorMarker,
  fetchStaticMapFile,
  getOrCreateVisitorUid,
  loadVisitorMarkers,
  loadVisitorVotes,
  mergeMapMarkers,
  toggleVisitorVote,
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
  const [loadingMarkers, setLoadingMarkers] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [imageReady, setImageReady] = useState<boolean>(false);
  const [imageFailed, setImageFailed] = useState<boolean>(false);
  const [sourceErrorMsg, setSourceErrorMsg] = useState<string | null>(null);

  // Interaction states
  const [isAddMode, setIsAddMode] = useState<boolean>(false);
  const [draftCoords, setDraftCoords] = useState<{ x: number; z: number } | null>(null);
  const [draftCategory, setDraftCategory] = useState<CommunityMarkerCategory>('secret');
  const [draftTitle, setDraftTitle] = useState<string>('');
  const [draftDescription, setDraftDescription] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);
  const [userVotesByMarker, setUserVotesByMarker] = useState<Record<string, VoteChoice | null>>({});
  const [votingBusy, setVotingBusy] = useState<boolean>(false);
  const [voteError, setVoteError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingBusy, setDeletingBusy] = useState<boolean>(false);

  const markers = useMemo(
    () => mergeMapMarkers(staticMarkers, cloudMarkers, visitorMarkers, visitorVotes),
    [staticMarkers, cloudMarkers, visitorMarkers, visitorVotes],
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

  // 1. Load static JSON markers + LocalStorage visitor state + Optional Cloud/Supabase sync
  useEffect(() => {
    let cancelled = false;
    setLoadingMarkers(true);
    setLoadError(null);
    setSelectedMarkerId(null);
    setStaticMarkers([]);
    setCloudMarkers([]);
    setVisitorMarkers(loadVisitorMarkers(mapConfig.gameId, mapConfig.mapId));
    setVisitorVotes(loadVisitorVotes(mapConfig.gameId, mapConfig.mapId));

    void fetchStaticMapFile(mapConfig.gameId, mapConfig.mapId, mapConfig.dataFile).then((file) => {
      if (!cancelled && file) {
        setStaticMarkers(file.markers);
      }
      if (!cancelled) setLoadingMarkers(false);
    });

    const provider = resolveActiveBackendProvider();
    let unsubscribeCloud: (() => void) | null = null;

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
    }

    return () => {
      cancelled = true;
      if (unsubscribeCloud) unsubscribeCloud();
    };
  }, [mapConfig.gameId, mapConfig.mapId, mapConfig.dataFile]);

  // Reset user vote cache when user signs out / changes account
  useEffect(() => {
    setUserVotesByMarker({});
  }, [user?.uid]);

  // Fetch user's vote for currently selected cloud marker
  useEffect(() => {
    if (!selectedMarker || selectedMarker.sourceScope !== 'cloud' || !user?.uid) return;
    let cancelled = false;
    getUserVoteForMarker(selectedMarker.id, user.uid)
      .then((vote) => {
        if (!cancelled) {
          setUserVotesByMarker((prev) => ({ ...prev, [selectedMarker.id]: vote }));
        }
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      cancelled = true;
    };
  }, [selectedMarker, user?.uid]);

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
          border: 2.5px solid ${statusRing};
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
  }, [filteredMarkers, selectedMarkerId, imageReady]);

  const handleFitMap = useCallback(() => {
    const map = mapInstanceRef.current;
    const bounds = boundsRef.current;
    if (map && bounds && map.getPane('mapPane')) {
      map.fitBounds(bounds, { padding: [0, 0], animate: true });
    }
  }, []);

  const handleSubmitMarker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftCoords) return;

    const cleanTitle = draftTitle.trim();
    if (cleanTitle.length < 2) {
      setFormError(isAr ? 'أدخل عنواناً لا يقل عن حرفين.' : 'Please enter a title (at least 2 characters).');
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
            category: draftCategory,
            x: draftCoords.x,
            z: draftCoords.z,
          },
          user,
        );
      } else {
        // Static GitHub Pages / Visitor LocalStorage save (no forced sign-in)
        const saved = addVisitorMarker({
          gameId: mapConfig.gameId,
          mapId: mapConfig.mapId,
          title: cleanTitle,
          description: draftDescription.trim(),
          category: draftCategory,
          x: draftCoords.x,
          z: draftCoords.z,
          authorName: user?.displayName || (isAr ? 'زائر' : 'Visitor'),
          authorUid: user?.uid,
        });
        setVisitorMarkers(loadVisitorMarkers(mapConfig.gameId, mapConfig.mapId));
        newId = saved.id;
      }

      setDraftCoords(null);
      setDraftTitle('');
      setDraftDescription('');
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
        const nextVote = await castOrToggleVote(selectedMarker, user.uid, choice);
        setUserVotesByMarker((prev) => ({
          ...prev,
          [selectedMarker.id]: nextVote,
        }));
      } else {
        const res = toggleVisitorVote(mapConfig.gameId, mapConfig.mapId, selectedMarker.id, choice);
        setVisitorVotes(res.allVotes);

        if (provider === 'supabase' && selectedMarker.sourceScope === 'supabase') {
          let nextConfirm = selectedMarker.confirmCount;
          let nextReject = selectedMarker.rejectCount;
          if (res.prevVote === 'confirm') nextConfirm = Math.max(0, nextConfirm - 1);
          if (res.prevVote === 'reject') nextReject = Math.max(0, nextReject - 1);
          if (res.nextVote === 'confirm') nextConfirm += 1;
          if (res.nextVote === 'reject') nextReject += 1;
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
          <span>{isAr ? 'مؤكد من اللاعبين' : 'Verified by Players'}</span>
        </span>
      );
    }
    if (status === 'disputed') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-400">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{isAr ? 'متنازع عليه' : 'Disputed'}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300">
        <Clock className="w-4 h-4 shrink-0" />
        <span>{isAr ? 'قيد التحقق' : 'Pending Verification'}</span>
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

      {/* Collapsible Floating Filter Drawer below GlassTopBar */}
      <div className="absolute top-[68px] inset-x-2.5 sm:top-[72px] sm:inset-x-4 z-[800] flex flex-col items-start gap-2 pointer-events-none max-w-5xl mx-auto">
        <div className="pointer-events-auto flex items-center gap-2">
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

        {loadError && (
          <div className="pointer-events-auto bg-rose-950/95 border border-rose-500/50 text-rose-200 px-3 py-2 rounded-xl text-xs">
            {loadError}
          </div>
        )}
      </div>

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

      {/* Selected Marker Detail & Community Voting Sheet */}
      {selectedMarker && !draftCoords && (
        <div className="absolute bottom-0 inset-x-0 sm:bottom-5 sm:end-5 sm:start-auto sm:w-[390px] z-[950] p-2 sm:p-0 pointer-events-none">
          <div className="pointer-events-auto bg-slate-950/92 border border-white/10 rounded-2xl shadow-2xl p-4 space-y-3.5 backdrop-blur-xl">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-400">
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

            {selectedMarker.description && (
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed break-words">
                {selectedMarker.description}
              </p>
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

            {/* Community Voting Actions */}
            {(() => {
              const myVote =
                selectedMarker.sourceScope === 'cloud' && user
                  ? userVotesByMarker[selectedMarker.id] || null
                  : visitorVotes[selectedMarker.id] || null;
              return (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={votingBusy}
                    onClick={() => void handleVote('confirm')}
                    className={`min-h-[44px] px-3 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors border cursor-pointer ${
                      myVote === 'confirm'
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                        : 'bg-slate-900 hover:bg-slate-800 text-emerald-300 border-slate-800'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{isAr ? 'صحيح' : 'Confirm'}</span>
                    <span className="font-mono tabular-nums">({selectedMarker.confirmCount})</span>
                  </button>

                  <button
                    type="button"
                    disabled={votingBusy}
                    onClick={() => void handleVote('reject')}
                    className={`min-h-[44px] px-3 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors border cursor-pointer ${
                      myVote === 'reject'
                        ? 'bg-rose-500 text-white border-rose-400'
                        : 'bg-slate-900 hover:bg-slate-800 text-rose-300 border-slate-800'
                    }`}
                  >
                    <XCircle className="w-4 h-4 shrink-0" />
                    <span>{isAr ? 'خطأ' : 'Dispute'}</span>
                    <span className="font-mono tabular-nums">({selectedMarker.rejectCount})</span>
                  </button>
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
            className="w-full sm:max-w-md bg-slate-950 border border-slate-800 rounded-t-2xl sm:rounded-2xl p-4 sm:p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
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
                      className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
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
            <div className="space-y-1.5">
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
                className="w-full min-h-[44px] px-3 rounded-xl bg-slate-900 border border-slate-800 text-white text-base sm:text-sm focus:outline-none focus:border-amber-400"
              />
            </div>

            {/* Description Input */}
            <div className="space-y-1.5">
              <label htmlFor="community-marker-desc" className="text-xs font-semibold text-slate-300 block">
                {isAr ? 'تفاصيل إضافية (اختياري)' : 'Details / Clue (optional)'}
              </label>
              <textarea
                id="community-marker-desc"
                rows={3}
                maxLength={600}
                value={draftDescription}
                onChange={(e) => setDraftDescription(e.target.value)}
                placeholder={isAr ? 'أضف وصفاً يساعد اللاعبين على إيجاده...' : 'Add helpful details for other players...'}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white text-base sm:text-sm focus:outline-none focus:border-amber-400 resize-none"
              />
            </div>

            {!user && (
              <div className="rounded-xl bg-slate-900 border border-white/10 p-3 flex items-center gap-2.5 text-xs text-slate-300">
                <HelpCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  {isAr
                    ? 'تُحفظ العلامة محلياً فوراً ويمكنك تصديرها لـ GitHub، أو تسجيل الدخول بحساب Google للمزامنة السحابية.'
                    : 'Saved locally on your device right away (and exportable to GitHub), or sign in with Google for cloud sync.'}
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
                disabled={submitting}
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
