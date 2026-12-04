import React, { useState, useRef } from 'react';
import { User } from 'firebase/auth';
import {
  X,
  ArrowUp,
  ArrowDown,
  Trash2,
  Edit3,
  Plus,
  Link2,
  Upload,
  Download,
  FileJson,
  Layers,
  Image as ImageIcon,
  Check,
  AlertCircle,
  LogIn,
  Copy,
  Code2,
  FolderOpen,
} from 'lucide-react';
import {
  CommunityMarkerRecord,
  ExploreMapConfig,
  GameDefinition,
} from '../types/multigame';
import {
  buildDataUrlFromChunks,
  computeNormalizedBounds,
  getExternalImageNaturalSize,
  PreparedUploadedImage,
  prepareUploadedMapImage,
  validateExternalMapUrl,
} from '../services/mapImageService';
import {
  buildMarkersExportJson,
  buildStaticGamesCatalogJson,
  buildStaticMapFileJson,
  createExternalCustomMap,
  createUploadedCustomMap,
  deleteCustomGame,
  deleteCustomMap,
  parseImportedMarkersJson,
  saveCatalogGameOrder,
  saveCustomGame,
  slugifyId,
} from '../services/platformCatalogService';
import { importCommunityMarkersBatch } from '../services/communityMarkersService';
import {
  deleteLocalCustomGame,
  deleteLocalCustomMap,
  getStaticMapJsonPath,
  importVisitorMarkersBatch,
  resolveRelativeAssetUrl,
  saveLocalCustomGame,
  saveLocalCustomMap,
} from '../services/staticDataService';

interface PlatformAdminModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'games' | 'maps' | 'backup';
  initialGameId?: string;
  games: GameDefinition[];
  customMaps: ExploreMapConfig[];
  catalogOrder?: string[];
  activeGameId: string;
  activeMapId: string;
  activeExploreMap?: ExploreMapConfig | null;
  activeMapMarkers: CommunityMarkerRecord[];
  lang: 'en' | 'ar';
  user: User | null;
  onRequestSignIn: () => Promise<User | null>;
  onSelectExploreMap: (gameId: string, mapId: string) => void;
  onOrderChanged: (newOrder: string[]) => void;
  onLocalCatalogChange?: () => void;
}

const ACCENT_SWATCHES = ['#fbbf24', '#38bdf8', '#10b981', '#a855f7', '#ec4899', '#f97316'];

export const PlatformAdminModal: React.FC<PlatformAdminModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'maps',
  initialGameId,
  games,
  customMaps,
  catalogOrder = [],
  activeGameId,
  activeMapId,
  activeExploreMap = null,
  activeMapMarkers,
  lang,
  user,
  onRequestSignIn,
  onSelectExploreMap,
  onOrderChanged,
  onLocalCatalogChange,
}) => {
  const isAr = lang === 'ar';
  const [tab, setTab] = useState<'games' | 'maps' | 'backup'>(initialTab);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<'map' | 'games' | null>(null);
  const [previewTarget, setPreviewTarget] = useState<'map' | 'games' | null>(null);

  // Sync initial tab when modal opens
  React.useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setNotice(null);
      if (initialGameId && initialGameId !== 'arma_reforger') {
        setMapTargetGameId(initialGameId);
      }
    }
  }, [isOpen, initialTab, initialGameId]);

  // --- Games Manager State ---
  const [editingGameId, setEditingGameId] = useState<string | undefined>(undefined);
  const [gameName, setGameName] = useState('');
  const [gameNameAr, setGameNameAr] = useState('');
  const [gameBadge, setGameBadge] = useState('');
  const [gameDesc, setGameDesc] = useState('');
  const [gameAccent, setGameAccent] = useState('#fbbf24');

  // --- Maps Manager State ---
  const exploreGames = games.filter((g) => g.mode === 'community_explore');
  const [mapTargetGameId, setMapTargetGameId] = useState<string>(
    initialGameId && initialGameId !== 'arma_reforger'
      ? initialGameId
      : exploreGames[0]?.id || 'gta6',
  );
  const [mapMode, setMapMode] = useState<'external' | 'upload'>('external');
  const [externalKind, setExternalKind] = useState<'image_url' | 'xyz_tiles'>('image_url');
  const [mapName, setMapName] = useState('');
  const [mapNameAr, setMapNameAr] = useState('');
  const [mapDesc, setMapDesc] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [coordW, setCoordW] = useState(8000);
  const [coordH, setCoordH] = useState(8000);
  const [minZoom, setMinZoom] = useState(-3);
  const [maxNativeZoom, setMaxNativeZoom] = useState(5);
  const [maxZoom, setMaxZoom] = useState(7);
  const [tileSize, setTileSize] = useState(256);
  const [preparedUpload, setPreparedUpload] = useState<PreparedUploadedImage | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // --- Import/Export State ---
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingImport, setPendingImport] = useState<ReturnType<typeof parseImportedMarkersJson> | null>(null);

  if (!isOpen) return null;

  const ensureAuth = async (): Promise<User | null> => {
    if (user) return user;
    const signedIn = await onRequestSignIn();
    if (!signedIn) {
      setNotice({
        type: 'err',
        text: isAr ? 'يلزم تسجيل الدخول بحساب Google للحفظ في السحابة.' : 'Google Sign-In is required to save to the cloud.',
      });
    }
    return signedIn;
  };

  // Reorder games
  const handleMoveGame = async (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= games.length) return;
    const ids = games.map((g) => g.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(nextIdx, 0, moved);
    onOrderChanged(ids);
    try {
      const res = await saveCatalogGameOrder(ids, user);
      setNotice({
        type: 'ok',
        text: res.cloudSaved
          ? isAr
            ? 'تم حفظ الترتيب في السحابة للجميع.'
            : 'Game order saved to cloud for everyone.'
          : isAr
          ? 'تم تحديث الترتيب على جهازك.'
          : 'Game order updated.',
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update order.',
      });
    }
  };

  const handleSaveGameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gameName.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      let savedId = editingGameId || slugifyId(gameName, 'game');

      if (user) {
        savedId = await saveCustomGame(
          {
            gameId: editingGameId,
            name: gameName,
            nameAr: gameNameAr || gameName,
            shortName: gameName.slice(0, 20),
            badgeText: gameBadge || 'Explore',
            description: gameDesc,
            descriptionAr: gameDesc,
            accentColor: gameAccent,
            sortOrder: games.length,
          },
          user,
        );
      } else {
        saveLocalCustomGame({
          id: savedId,
          name: gameName.trim().slice(0, 80),
          nameAr: (gameNameAr || gameName).trim().slice(0, 80),
          shortName: gameName.trim().slice(0, 20),
          badgeText: (gameBadge || 'Explore').trim().slice(0, 24),
          description: gameDesc.trim().slice(0, 300),
          descriptionAr: gameDesc.trim().slice(0, 300),
          accentColor: gameAccent,
          sortOrder: games.length,
          isBuiltIn: false,
          authorUid: 'local',
          mode: 'community_explore',
          storageNamespace: `game_${savedId}`,
          maps: [],
        });
        onLocalCatalogChange?.();
      }

      setEditingGameId(undefined);
      setGameName('');
      setGameNameAr('');
      setGameBadge('');
      setGameDesc('');
      setMapTargetGameId(savedId);
      setNotice({
        type: 'ok',
        text: user
          ? isAr
            ? 'تم حفظ اللعبة في السحابة. يمكنك الآن إضافة خريطة لها أو تصدير games.json.'
            : 'Game saved to cloud. You can now add a map or export games.json.'
          : isAr
          ? 'تم حفظ اللعبة محلياً! يمكنك فتح الخرائط الآن ثم تصدير games.json لرفعه على GitHub.'
          : 'Game saved locally! You can add maps now and export games.json for GitHub.',
      });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save game.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteGame = async (gameId: string, isLocalOnly: boolean) => {
    setBusy(true);
    setNotice(null);
    try {
      if (isLocalOnly || !user) {
        deleteLocalCustomGame(gameId);
        onLocalCatalogChange?.();
      } else {
        await deleteCustomGame(gameId);
      }
      setNotice({ type: 'ok', text: isAr ? 'تم حذف اللعبة.' : 'Game deleted.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDetectExternalDimensions = async () => {
    const check = validateExternalMapUrl(externalUrl, false);
    if (!check.valid) {
      setNotice({ type: 'err', text: check.error || 'Invalid URL or path' });
      return;
    }
    setBusy(true);
    const dims = await getExternalImageNaturalSize(resolveRelativeAssetUrl(check.normalized));
    setBusy(false);
    if (dims) {
      const norm = computeNormalizedBounds(dims.width, dims.height);
      setCoordW(norm.coordWidth);
      setCoordH(norm.coordHeight);
      setNotice({
        type: 'ok',
        text: isAr
          ? `تم ضبط الأبعاد تلقائياً (${dims.width}×${dims.height})`
          : `Auto-detected ${dims.width}×${dims.height} dimensions.`,
      });
    } else {
      setNotice({
        type: 'err',
        text: isAr
          ? 'تعذر قراءة أبعاد الصورة تلقائياً (CORS أو مسار غير متاح)، سيتم استخدام الأبعاد المدخلة.'
          : 'Could not read image size automatically; using manual dimensions.',
      });
    }
  };

  const handleUploadFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setNotice(null);
    try {
      const prep = await prepareUploadedMapImage(file);
      setPreparedUpload(prep);
      if (!mapName) {
        setMapName(file.name.replace(/\.[^.]+$/, '').slice(0, 40));
      }
      setNotice({
        type: 'ok',
        text: isAr
          ? `جاهزة (${prep.naturalWidth}×${prep.naturalHeight} · ${(prep.byteLength / 1024).toFixed(0)} KB)`
          : `Ready (${prep.naturalWidth}×${prep.naturalHeight} · ${(prep.byteLength / 1024).toFixed(0)} KB)`,
      });
    } catch (err) {
      setPreparedUpload(null);
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Image preparation failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mapName.trim()) {
      setNotice({ type: 'err', text: isAr ? 'أدخل اسم الخريطة.' : 'Enter map name.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      let newMapId = '';
      if (mapMode === 'external') {
        const isXyz = externalKind === 'xyz_tiles';
        const urlCheck = validateExternalMapUrl(externalUrl, isXyz);
        if (!urlCheck.valid) {
          setNotice({ type: 'err', text: urlCheck.error || 'Invalid URL or path' });
          setBusy(false);
          return;
        }
        if (user) {
          newMapId = await createExternalCustomMap(
            {
              gameId: mapTargetGameId,
              name: mapName,
              nameAr: mapNameAr || mapName,
              description: mapDesc,
              descriptionAr: mapDesc,
              sourceType: externalKind,
              sourceUrl: urlCheck.normalized,
              coordWidth: coordW,
              coordHeight: coordH,
              minZoom,
              maxNativeZoom,
              maxZoom,
              tileSize,
            },
            user,
          );
        } else {
          newMapId = slugifyId(mapName, 'map');
          saveLocalCustomMap({
            mapId: newMapId,
            gameId: mapTargetGameId,
            name: mapName.trim().slice(0, 80),
            nameAr: (mapNameAr || mapName).trim().slice(0, 80),
            dataFile: getStaticMapJsonPath(mapTargetGameId, newMapId),
            description: mapDesc.trim().slice(0, 300),
            descriptionAr: mapDesc.trim().slice(0, 300),
            sourceType: externalKind,
            sourceUrl: urlCheck.normalized,
            imageUrl: urlCheck.normalized,
            coordWidth: Math.max(100, Math.min(10000, Math.round(coordW))),
            coordHeight: Math.max(100, Math.min(10000, Math.round(coordH))),
            minZoom,
            maxNativeZoom,
            maxZoom,
            tileSize,
            isCustom: true,
            authorUid: 'local',
            updatedAtMs: Date.now(),
          });
          onLocalCatalogChange?.();
        }
      } else {
        if (!preparedUpload) {
          setNotice({ type: 'err', text: isAr ? 'اختر صورة خريطة من جهازك أولاً.' : 'Select a map image first.' });
          setBusy(false);
          return;
        }
        if (user) {
          newMapId = await createUploadedCustomMap(
            {
              gameId: mapTargetGameId,
              name: mapName,
              nameAr: mapNameAr || mapName,
              description: mapDesc,
              descriptionAr: mapDesc,
              prepared: preparedUpload,
            },
            user,
          );
        } else {
          newMapId = slugifyId(mapName, 'upmap');
          const dataUrl = buildDataUrlFromChunks(preparedUpload.chunks, preparedUpload.mimeType);
          saveLocalCustomMap({
            mapId: newMapId,
            gameId: mapTargetGameId,
            name: mapName.trim().slice(0, 80),
            nameAr: (mapNameAr || mapName).trim().slice(0, 80),
            dataFile: getStaticMapJsonPath(mapTargetGameId, newMapId),
            description: mapDesc.trim().slice(0, 300),
            descriptionAr: mapDesc.trim().slice(0, 300),
            sourceType: 'uploaded_image',
            sourceUrl: dataUrl,
            imageUrl: dataUrl,
            coordWidth: preparedUpload.coordWidth,
            coordHeight: preparedUpload.coordHeight,
            minZoom: -4,
            maxNativeZoom: 3,
            maxZoom: 4,
            tileSize: 256,
            mimeType: preparedUpload.mimeType,
            isCustom: true,
            authorUid: 'local',
            updatedAtMs: Date.now(),
          });
          onLocalCatalogChange?.();
        }
      }

      setMapName('');
      setMapNameAr('');
      setMapDesc('');
      setExternalUrl('');
      setPreparedUpload(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      onSelectExploreMap(mapTargetGameId, newMapId);
      setNotice({
        type: 'ok',
        text: user
          ? isAr
            ? 'تم حفظ الخريطة سحابياً وفتحها بنجاح!'
            : 'Map saved to cloud and opened!'
          : isAr
          ? 'تم حفظ الخريطة محلياً وفتحها! يمكنك تصدير JSON لـ GitHub من تبويب التصدير.'
          : 'Map saved locally and opened! Export JSON from the GitHub tab when ready to publish.',
      });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save map.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteMap = async (m: ExploreMapConfig) => {
    setBusy(true);
    setNotice(null);
    try {
      if (m.authorUid === 'local' || !user) {
        deleteLocalCustomMap(m.mapId);
        onLocalCatalogChange?.();
      } else {
        await deleteCustomMap(m.mapId);
      }
      setNotice({ type: 'ok', text: isAr ? 'تم حذف الخريطة.' : 'Map deleted.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setBusy(false);
    }
  };

  const downloadJsonText = (filename: string, jsonText: string, okText: string) => {
    const blob = new Blob([jsonText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setNotice({ type: 'ok', text: okText });
  };

  const copyJsonText = async (target: 'map' | 'games', jsonText: string) => {
    try {
      await navigator.clipboard.writeText(jsonText);
      setCopiedTarget(target);
      setTimeout(() => setCopiedTarget(null), 2000);
      setNotice({
        type: 'ok',
        text: isAr
          ? 'تم نسخ كود JSON إلى الحافظة — جاهز للصق في GitHub.'
          : 'JSON code copied to clipboard — ready to commit to GitHub.',
      });
    } catch {
      setNotice({
        type: 'err',
        text: isAr ? 'تعذر النسخ التلقائي، استخدم زر التحميل أو المعاينة.' : 'Clipboard copy blocked; use Download JSON.',
      });
    }
  };

  const mapJsonText = React.useMemo(() => {
    if (activeGameId === 'arma_reforger' || !activeExploreMap) {
      return buildMarkersExportJson(activeGameId, activeMapId, activeMapMarkers);
    }
    return buildStaticMapFileJson(activeExploreMap, activeMapMarkers);
  }, [activeGameId, activeMapId, activeExploreMap, activeMapMarkers]);

  const gamesJsonText = React.useMemo(
    () => buildStaticGamesCatalogJson(games, catalogOrder),
    [games, catalogOrder],
  );

  const handleExportActiveMapJson = () => {
    const filename =
      activeGameId === 'arma_reforger'
        ? `${activeGameId}_${activeMapId}.json`
        : `${activeGameId}_${activeMapId}.json`;
    downloadJsonText(
      filename,
      mapJsonText,
      isAr
        ? `تم تصدير ${filename} (${activeMapMarkers.length} علامة). ارفعه إلى public/data/maps/`
        : `Downloaded ${filename} (${activeMapMarkers.length} markers). Place in public/data/maps/`,
    );
  };

  const handleExportGamesJson = () => {
    downloadJsonText(
      'games.json',
      gamesJsonText,
      isAr
        ? 'تم تصدير ملف games.json. ارفعه إلى public/data/games.json في GitHub.'
        : 'Downloaded games.json. Place in public/data/games.json on GitHub.',
    );
  };

  const handleSelectImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseImportedMarkersJson(text);
      setPendingImport(parsed);
      setNotice({
        type: 'ok',
        text: isAr
          ? `تمت قراءة ${parsed.length} علامة جاهزة للاستيراد.`
          : `Parsed ${parsed.length} markers ready for import.`,
      });
    } catch (err) {
      setPendingImport(null);
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Invalid JSON file.' });
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport || activeGameId === 'arma_reforger') return;
    setBusy(true);
    setNotice(null);
    try {
      let count = 0;
      if (user) {
        count = await importCommunityMarkersBatch(
          activeGameId,
          activeMapId,
          pendingImport,
          user,
        );
      } else {
        const added = importVisitorMarkersBatch(activeGameId, activeMapId, pendingImport);
        count = added.length;
        onLocalCatalogChange?.();
      }
      setPendingImport(null);
      if (importInputRef.current) importInputRef.current.value = '';
      setNotice({
        type: 'ok',
        text: isAr
          ? `تم استيراد ${count} علامة إلى الخريطة الحالية مع الحفاظ على كل العلامات السابقة.`
          : `Imported ${count} markers cleanly without removing existing ones.`,
      });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Import failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1090] bg-slate-950/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      dir={isAr ? 'rtl' : 'ltr'}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-4xl max-h-[92vh] bg-[#0b1018] border border-white/10 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-white">
              {isAr ? 'لوحة إدارة الخرائط والبيانات' : 'Maps & Data Management'}
            </h2>
            <p className="text-xs text-slate-400">
              {isAr
                ? 'إضافة الألعاب، رفع الخرائط عالية الدقة سحابياً، وتصدير/استيراد العلامات'
                : 'Manage games, high-resolution cloud maps (URL / XYZ / Upload), and JSON backups'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق' : 'Close'}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-4 sm:px-6 pt-3 pb-2 border-b border-white/10 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
          {[
            { id: 'maps', label: isAr ? 'إضافة وإدارة الخرائط' : 'Maps & Sources' },
            { id: 'games', label: isAr ? 'الألعاب والترتيب' : 'Games & Order' },
            { id: 'backup', label: isAr ? 'تصدير لـ GitHub و JSON' : 'GitHub Export & JSON' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id as 'games' | 'maps' | 'backup');
                setNotice(null);
              }}
              className={`min-h-[40px] px-4 rounded-xl text-xs font-bold shrink-0 transition-colors cursor-pointer ${
                tab === t.id
                  ? 'bg-white text-slate-950'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Status Banner */}
        {(notice || !user) && (
          <div className="px-4 sm:px-6 pt-3 space-y-2 shrink-0">
            {!user && (
              <div className="rounded-xl bg-white/5 border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs text-slate-200">
                <span>
                  {isAr
                    ? 'تُحفظ الإضافات محلياً للاستضافة الثابتة ويمكنك تصديرها لـ GitHub فوراً، أو الدخول بحساب Google للمزامنة السحابية.'
                    : 'Changes save locally for GitHub Pages export right away, or sign in with Google for optional cloud sync.'}
                </span>
                <button
                  type="button"
                  onClick={() => void onRequestSignIn()}
                  className="min-h-[36px] px-3 rounded-lg bg-amber-400 text-slate-950 font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{isAr ? 'دخول' : 'Sign In'}</span>
                </button>
              </div>
            )}
            {notice && (
              <div
                className={`rounded-xl px-3.5 py-2.5 border text-xs flex items-center gap-2 ${
                  notice.type === 'ok'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                }`}
              >
                {notice.type === 'ok' ? (
                  <Check className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{notice.text}</span>
              </div>
            )}
          </div>
        )}

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-6">
          {/* TAB 1: MAPS & MULTI-SOURCE UPLOADER */}
          {tab === 'maps' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleSaveMapSubmit}
                className="lg:col-span-7 space-y-4 bg-slate-900/50 border border-white/10 rounded-2xl p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-white">
                    {isAr ? 'إضافة خريطة جديدة' : 'Add High-Res Map'}
                  </h3>
                  <div className="flex gap-1 bg-slate-950 p-1 rounded-xl border border-white/10">
                    <button
                      type="button"
                      onClick={() => setMapMode('external')}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                        mapMode === 'external' ? 'bg-amber-400 text-slate-950' : 'text-slate-300'
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>{isAr ? 'رابط خارجي' : 'External URL'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMapMode('upload')}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                        mapMode === 'upload' ? 'bg-amber-400 text-slate-950' : 'text-slate-300'
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{isAr ? 'رفع من الجهاز' : 'Upload File'}</span>
                    </button>
                  </div>
                </div>

                {/* Target Game Selector */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-300 block mb-1">
                      {isAr ? 'اللعبة المستهدفة' : 'Target Game'}
                    </label>
                    <select
                      value={mapTargetGameId}
                      onChange={(e) => setMapTargetGameId(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-slate-950 border border-white/10 text-white text-xs sm:text-sm"
                    >
                      {exploreGames.map((g) => (
                        <option key={g.id} value={g.id}>
                          {isAr ? g.nameAr : g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-300 block mb-1">
                      {isAr ? 'اسم الخريطة' : 'Map Name'}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={mapName}
                      onChange={(e) => setMapName(e.target.value)}
                      placeholder={isAr ? 'مثال: Vice Beach أو West Elizabeth' : 'e.g., West Elizabeth'}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-slate-950 border border-white/10 text-white text-base sm:text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-300 block mb-1">
                      {isAr ? 'الاسم بالعربية (اختياري)' : 'Arabic Name (optional)'}
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={mapNameAr}
                      onChange={(e) => setMapNameAr(e.target.value)}
                      placeholder={isAr ? 'اسم الخريطة بالعربية' : 'Arabic display name'}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-slate-950 border border-white/10 text-white text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-300 block mb-1">
                      {isAr ? 'وصف مختصر (اختياري)' : 'Description (optional)'}
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={mapDesc}
                      onChange={(e) => setMapDesc(e.target.value)}
                      placeholder={isAr ? 'تفاصيل المنطقة...' : 'Map overview...'}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-slate-950 border border-white/10 text-white text-base sm:text-sm"
                    />
                  </div>
                </div>

                {mapMode === 'external' ? (
                  <div className="space-y-3 pt-1">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setExternalKind('image_url')}
                        className={`min-h-[40px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                          externalKind === 'image_url'
                            ? 'bg-white text-slate-950 border-white'
                            : 'bg-slate-950 text-slate-300 border-white/10'
                        }`}
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>{isAr ? 'رابط صورة عالية الدقة' : 'High-Res Image URL'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setExternalKind('xyz_tiles')}
                        className={`min-h-[40px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                          externalKind === 'xyz_tiles'
                            ? 'bg-white text-slate-950 border-white'
                            : 'bg-slate-950 text-slate-300 border-white/10'
                        }`}
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>{isAr ? 'خرائط مقسمة XYZ Tiles' : 'XYZ Tile Layer'}</span>
                      </button>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="text-xs font-semibold text-slate-300">
                          {externalKind === 'xyz_tiles'
                            ? isAr
                              ? 'مسار البلاطات المحلي (./maps/...) أو رابط CDN'
                              : 'Local XYZ Path (./maps/...) or CDN URL'
                            : isAr
                            ? 'رابط الصورة المباشر أو مسار نسبي (./assets/...)'
                            : 'Direct Image URL or Relative Path (./assets/...)'}
                        </label>
                        {externalKind === 'xyz_tiles' && (
                          <button
                            type="button"
                            onClick={() => {
                              const cleanMapSlug =
                                mapName
                                  .toLowerCase()
                                  .trim()
                                  .replace(/[^a-z0-9_-]+/g, '_')
                                  .replace(/^_+|_+$/g, '') || 'custom_map';
                              setExternalUrl(`./maps/${mapTargetGameId}/${cleanMapSlug}/{z}/{x}/{y}.png`);
                            }}
                            className="text-[11px] font-bold text-amber-300 hover:text-amber-200 flex items-center gap-1 cursor-pointer"
                          >
                            <FolderOpen className="w-3 h-3" />
                            <span>{isAr ? 'قالب ./maps/ المحلي' : 'Use ./maps/ template'}</span>
                          </button>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          required
                          value={externalUrl}
                          onChange={(e) => setExternalUrl(e.target.value)}
                          placeholder={
                            externalKind === 'xyz_tiles'
                              ? `./maps/${mapTargetGameId}/map/{z}/{x}/{y}.png`
                              : 'https://raw.githubusercontent.com/.../map.jpg or ./assets/map.jpg'
                          }
                          dir="ltr"
                          className="flex-1 min-h-[44px] px-3 rounded-xl bg-slate-950 border border-white/10 text-white text-xs sm:text-sm font-mono"
                        />
                        {externalKind === 'image_url' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDetectExternalDimensions()}
                            className="min-h-[44px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 shrink-0 cursor-pointer"
                          >
                            {isAr ? 'ضبط الأبعاد' : 'Auto Fit'}
                          </button>
                        )}
                      </div>
                    </div>

                    {externalKind === 'xyz_tiles' ? (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div>
                          <label className="text-[11px] text-slate-400 block mb-1">Min Zoom</label>
                          <input
                            type="number"
                            value={minZoom}
                            onChange={(e) => setMinZoom(Number(e.target.value))}
                            className="w-full min-h-[40px] px-2.5 rounded-lg bg-slate-950 border border-white/10 text-white text-xs font-mono tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-400 block mb-1">Native Zoom</label>
                          <input
                            type="number"
                            value={maxNativeZoom}
                            onChange={(e) => setMaxNativeZoom(Number(e.target.value))}
                            className="w-full min-h-[40px] px-2.5 rounded-lg bg-slate-950 border border-white/10 text-white text-xs font-mono tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-400 block mb-1">Max Zoom</label>
                          <input
                            type="number"
                            value={maxZoom}
                            onChange={(e) => setMaxZoom(Number(e.target.value))}
                            className="w-full min-h-[40px] px-2.5 rounded-lg bg-slate-950 border border-white/10 text-white text-xs font-mono tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-400 block mb-1">Tile px</label>
                          <input
                            type="number"
                            value={tileSize}
                            onChange={(e) => setTileSize(Number(e.target.value))}
                            className="w-full min-h-[40px] px-2.5 rounded-lg bg-slate-950 border border-white/10 text-white text-xs font-mono tabular-nums"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-[11px] text-slate-400 block mb-1">
                            {isAr ? 'العرض الافتراضي (X)' : 'Width (X)'}
                          </label>
                          <input
                            type="number"
                            min={100}
                            max={10000}
                            value={coordW}
                            onChange={(e) => setCoordW(Number(e.target.value))}
                            className="w-full min-h-[40px] px-3 rounded-lg bg-slate-950 border border-white/10 text-white text-xs font-mono tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-400 block mb-1">
                            {isAr ? 'الارتفاع الافتراضي (Z)' : 'Height (Z)'}
                          </label>
                          <input
                            type="number"
                            min={100}
                            max={10000}
                            value={coordH}
                            onChange={(e) => setCoordH(Number(e.target.value))}
                            className="w-full min-h-[40px] px-3 rounded-lg bg-slate-950 border border-white/10 text-white text-xs font-mono tabular-nums"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3 pt-1">
                    <label className="block border border-dashed border-white/20 hover:border-amber-400/60 rounded-2xl p-5 text-center cursor-pointer bg-slate-950/60 transition-colors">
                      <Upload className="w-6 h-6 text-amber-400 mx-auto mb-2" />
                      <div className="text-xs font-bold text-white">
                        {isAr
                          ? 'اضغط لاختيار صورة خريطة (PNG / JPG / WebP)'
                          : 'Choose map image file (PNG / JPG / WebP)'}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1">
                        {isAr
                          ? 'يتم ضبط الأبعاد تلقائياً لتملأ الشاشة وحفظها سحابياً للجميع'
                          : 'Auto-scales aspect ratio to fill screen and syncs to cloud'}
                      </div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => void handleUploadFilePick(e)}
                        className="hidden"
                      />
                    </label>

                    {preparedUpload && (
                      <div className="rounded-xl bg-slate-950 border border-emerald-500/30 p-3 text-xs text-slate-200 flex items-center justify-between tabular-nums">
                        <span>
                          {preparedUpload.naturalWidth}×{preparedUpload.naturalHeight}px
                        </span>
                        <span className="text-emerald-400 font-mono">
                          {(preparedUpload.byteLength / 1024).toFixed(0)} KB · {preparedUpload.chunks.length} chunks
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[44px] rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm transition-colors cursor-pointer disabled:opacity-60"
                >
                  {busy
                    ? isAr
                      ? 'جارٍ الحفظ السحابي...'
                      : 'Saving to cloud...'
                    : isAr
                    ? 'حفظ الخريطة ونشرها للجميع'
                    : 'Publish Map to Cloud'}
                </button>
              </form>

              {/* Existing Cloud Custom Maps */}
              <div className="lg:col-span-5 space-y-3">
                <h3 className="text-sm font-bold text-white">
                  {isAr ? `الخرائط المضافة سحابياً (${customMaps.length})` : `Cloud Custom Maps (${customMaps.length})`}
                </h3>
                {customMaps.length === 0 ? (
                  <div className="rounded-2xl border border-white/10 bg-slate-900/40 p-5 text-xs text-slate-400 text-center">
                    {isAr
                      ? 'لم تُضف خرائط مخصصة بعد. استخدم النموذج لإضافة خريطة بالرابط أو رفع صورة.'
                      : 'No custom cloud maps yet. Add one via URL, XYZ tiles, or device upload.'}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {customMaps.map((m) => {
                      const canDelete =
                        m.authorUid === 'local' ||
                        (user && (user.uid === m.authorUid || user.email === 'jafar20gg@gmail.com'));
                      return (
                        <div
                          key={`${m.gameId}:${m.mapId}`}
                          className="rounded-2xl border border-white/10 bg-slate-900/55 p-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-xs sm:text-sm font-bold text-white truncate">
                              {isAr ? m.nameAr : m.name}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {m.gameId} · {m.sourceType === 'xyz_tiles' ? 'XYZ Tiles' : m.sourceType === 'uploaded_image' ? 'Image Upload' : 'External / Relative URL'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectExploreMap(m.gameId, m.mapId);
                                onClose();
                              }}
                              className="min-h-[38px] px-3 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold text-white cursor-pointer"
                            >
                              {isAr ? 'فتح' : 'Open'}
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDeleteMap(m)}
                                aria-label={isAr ? 'حذف الخريطة' : 'Delete map'}
                                className="min-w-[38px] min-h-[38px] rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: GAMES & ORDER MANAGER */}
          {tab === 'games' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleSaveGameSubmit}
                className="lg:col-span-6 space-y-4 bg-slate-900/50 border border-white/10 rounded-2xl p-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white">
                    {editingGameId
                      ? isAr
                        ? 'تعديل اللعبة'
                        : 'Edit Custom Game'
                      : isAr
                      ? 'إضافة لعبة جديدة'
                      : 'Add New Game'}
                  </h3>
                  {editingGameId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingGameId(undefined);
                        setGameName('');
                        setGameNameAr('');
                        setGameBadge('');
                        setGameDesc('');
                      }}
                      className="text-xs text-slate-400 hover:text-white cursor-pointer"
                    >
                      {isAr ? 'إلغاء التعديل' : 'Cancel Edit'}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-300 block mb-1">
                      {isAr ? 'اسم اللعبة (English)' : 'Game Name (EN)'}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={gameName}
                      onChange={(e) => setGameName(e.target.value)}
                      placeholder="Red Dead Redemption 2"
                      className="w-full min-h-[44px] px-3 rounded-xl bg-slate-950 border border-white/10 text-white text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-300 block mb-1">
                      {isAr ? 'اسم اللعبة (العربية)' : 'Game Name (AR)'}
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={gameNameAr}
                      onChange={(e) => setGameNameAr(e.target.value)}
                      placeholder="ريد ديد ريدمبشن 2"
                      className="w-full min-h-[44px] px-3 rounded-xl bg-slate-950 border border-white/10 text-white text-base sm:text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-300 block mb-1">
                      {isAr ? 'اختصار / شارة جانبية' : 'Short Tag'}
                    </label>
                    <input
                      type="text"
                      maxLength={24}
                      value={gameBadge}
                      onChange={(e) => setGameBadge(e.target.value)}
                      placeholder="RDR2"
                      className="w-full min-h-[44px] px-3 rounded-xl bg-slate-950 border border-white/10 text-white text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-300 block mb-1">
                      {isAr ? 'اللون المميز' : 'Accent Color'}
                    </label>
                    <div className="flex items-center gap-2 min-h-[44px]">
                      {ACCENT_SWATCHES.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setGameAccent(hex)}
                          className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${
                            gameAccent === hex ? 'border-white scale-110' : 'border-transparent'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-300 block mb-1">
                    {isAr ? 'وصف مختصر' : 'Description'}
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={gameDesc}
                    onChange={(e) => setGameDesc(e.target.value)}
                    placeholder={isAr ? 'كنوز، أسرار، مواقع نادرة...' : 'Treasures, secrets, rare spots...'}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-slate-950 border border-white/10 text-white text-base sm:text-sm"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[44px] rounded-xl bg-white hover:bg-slate-200 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    {editingGameId
                      ? isAr
                        ? 'تحديث اللعبة'
                        : 'Update Game'
                      : isAr
                      ? 'إضافة اللعبة سحابياً'
                      : 'Create Cloud Game'}
                  </span>
                </button>
              </form>

              {/* Reorder / Manage Existing Games */}
              <div className="lg:col-span-6 space-y-2.5">
                <h3 className="text-sm font-bold text-white">
                  {isAr ? 'ترتيب الألعاب في المنصة' : 'Platform Game Order'}
                </h3>
                {games.map((g, idx) => {
                  const isLocalGame = g.authorUid === 'local';
                  const canManage =
                    !g.isBuiltIn &&
                    (isLocalGame ||
                      (user && (user.uid === g.authorUid || user.email === 'jafar20gg@gmail.com')));

                  return (
                    <div
                      key={g.id}
                      className="rounded-2xl border border-white/10 bg-slate-900/55 p-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-2.5 h-8 rounded-full shrink-0"
                          style={{ backgroundColor: g.accentColor || '#38bdf8' }}
                        />
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-bold text-white truncate">
                            {isAr ? g.nameAr : g.name}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {g.isBuiltIn ? (isAr ? 'أساسية' : 'Built-in') : isLocalGame ? (isAr ? 'محلية' : 'Local Draft') : isAr ? 'مخصصة' : 'Custom'} · #{idx + 1}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => void handleMoveGame(idx, -1)}
                          aria-label="Move up"
                          className="min-w-[38px] min-h-[38px] rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 disabled:opacity-30 flex items-center justify-center cursor-pointer"
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === games.length - 1}
                          onClick={() => void handleMoveGame(idx, 1)}
                          aria-label="Move down"
                          className="min-w-[38px] min-h-[38px] rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 disabled:opacity-30 flex items-center justify-center cursor-pointer"
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingGameId(g.id);
                                setGameName(g.name);
                                setGameNameAr(g.nameAr);
                                setGameBadge(g.badgeText);
                                setGameDesc(g.description || '');
                                setGameAccent(g.accentColor || '#fbbf24');
                              }}
                              aria-label="Edit game"
                              className="min-w-[38px] min-h-[38px] rounded-lg bg-white/5 hover:bg-white/15 text-sky-400 flex items-center justify-center cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteGame(g.id, isLocalGame)}
                              aria-label="Delete game"
                              className="min-w-[38px] min-h-[38px] rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: GITHUB STATIC EXPORT, COPY CODE & IMPORT JSON */}
          {tab === 'backup' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* 1. Export Active Map Full JSON */}
                <div className="rounded-2xl border border-white/10 bg-slate-900/50 p-5 space-y-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5 text-white">
                      <FileJson className="w-5 h-5 text-amber-400 shrink-0" />
                      <h3 className="text-sm font-bold">
                        {isAr ? 'ملف الخريطة الكامل للرفع على GitHub' : 'Active Map Static JSON'}
                      </h3>
                    </div>
                    <p className="text-[11px] font-mono text-slate-400" dir="ltr">
                      public/data/maps/{activeGameId}_{activeMapId}.json
                    </p>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">
                    {activeGameId === 'arma_reforger'
                      ? isAr
                        ? 'بيانات Arma Reforger التكتيكية محفوظة في إعدادات Arma الخاصة. اختر أي خريطة استكشافية لتصدير ملفها.'
                        : 'Select an exploration map (e.g. GTA 6) to export its standalone static map & markers JSON.'
                      : isAr
                      ? `يتضمن إعدادات الخريطة وكل العلامات الحالية (${activeMapMarkers.length}) لتثبيتها لجميع الزوار.`
                      : `Contains full map config and ${activeMapMarkers.length} merged markers for static GitHub Pages hosting.`}
                  </p>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={activeGameId === 'arma_reforger'}
                      onClick={handleExportActiveMapJson}
                      className="min-h-[44px] px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
                    >
                      <Download className="w-4 h-4 shrink-0" />
                      <span>{isAr ? 'تصدير ملف JSON للخريطة' : 'Export Map JSON'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={activeGameId === 'arma_reforger'}
                      onClick={() => void copyJsonText('map', mapJsonText)}
                      className="min-h-[44px] px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
                    >
                      {copiedTarget === 'map' ? <Check className="w-4 h-4 text-emerald-400 shrink-0" /> : <Copy className="w-4 h-4 shrink-0" />}
                      <span>
                        {copiedTarget === 'map'
                          ? isAr
                            ? 'تم النسخ!'
                            : 'Copied!'
                          : isAr
                          ? 'نسخ الكود'
                          : 'Copy Code'}
                      </span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPreviewTarget((v) => (v === 'map' ? null : 'map'))}
                    className="text-xs font-semibold text-slate-400 hover:text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    <span>{previewTarget === 'map' ? (isAr ? 'إخفاء المعاينة' : 'Hide JSON preview') : isAr ? 'معاينة الكود' : 'Preview JSON code'}</span>
                  </button>

                  {previewTarget === 'map' && (
                    <pre
                      dir="ltr"
                      className="max-h-48 overflow-auto rounded-xl bg-slate-950 border border-white/10 p-3 text-[11px] font-mono text-slate-200 leading-relaxed"
                    >
                      {mapJsonText}
                    </pre>
                  )}
                </div>

                {/* 2. Export Master games.json Catalog */}
                <div className="rounded-2xl border border-white/10 bg-slate-900/50 p-5 space-y-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5 text-white">
                      <FileJson className="w-5 h-5 text-sky-400 shrink-0" />
                      <h3 className="text-sm font-bold">
                        {isAr ? 'ملف فهرس الألعاب والخرائط (games.json)' : 'Master Catalog (games.json)'}
                      </h3>
                    </div>
                    <p className="text-[11px] font-mono text-slate-400" dir="ltr">
                      public/data/games.json
                    </p>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">
                    {isAr
                      ? `يتضمن جميع الألعاب (${games.length}) وترتيبها المخصص وقائمة خرائطها. ارفعه إلى مستودع GitHub لتثبيت الإضافات الجديدة.`
                      : `Includes all ${games.length} games, custom ordering, and map references ready to commit to GitHub.`}
                  </p>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleExportGamesJson}
                      className="min-h-[44px] px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-4 h-4 shrink-0" />
                      <span>{isAr ? 'تصدير games.json' : 'Export games.json'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyJsonText('games', gamesJsonText)}
                      className="min-h-[44px] px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {copiedTarget === 'games' ? <Check className="w-4 h-4 text-emerald-400 shrink-0" /> : <Copy className="w-4 h-4 shrink-0" />}
                      <span>
                        {copiedTarget === 'games'
                          ? isAr
                            ? 'تم النسخ!'
                            : 'Copied!'
                          : isAr
                          ? 'نسخ الكود'
                          : 'Copy Code'}
                      </span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPreviewTarget((v) => (v === 'games' ? null : 'games'))}
                    className="text-xs font-semibold text-slate-400 hover:text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    <span>{previewTarget === 'games' ? (isAr ? 'إخفاء المعاينة' : 'Hide JSON preview') : isAr ? 'معاينة الكود' : 'Preview JSON code'}</span>
                  </button>

                  {previewTarget === 'games' && (
                    <pre
                      dir="ltr"
                      className="max-h-48 overflow-auto rounded-xl bg-slate-950 border border-white/10 p-3 text-[11px] font-mono text-slate-200 leading-relaxed"
                    >
                      {gamesJsonText}
                    </pre>
                  )}
                </div>
              </div>

              {/* 3. Import Markers JSON */}
              <div className="rounded-2xl border border-white/10 bg-slate-900/50 p-5 space-y-3">
                <div className="flex items-center gap-2.5 text-white">
                  <Upload className="w-5 h-5 text-emerald-400 shrink-0" />
                  <h3 className="text-sm font-bold">
                    {isAr ? 'استيراد علامات من ملف JSON' : 'Import Markers from JSON'}
                  </h3>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {isAr
                    ? 'يتم دمج العلامات المستوردة داخل الخريطة الاستكشافية الحالية دون حذف أي علامة موجودة.'
                    : 'Imported markers are merged into the active exploration map without overwriting existing ones.'}
                </p>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <label className="flex-1 border border-dashed border-white/20 hover:border-amber-400/50 rounded-xl p-3 text-center cursor-pointer text-xs text-slate-200 font-semibold">
                    {isAr ? 'اختر ملف JSON للاستيراد' : 'Select .json file to preview'}
                    <input
                      ref={importInputRef}
                      type="file"
                      accept="application/json,.json"
                      disabled={activeGameId === 'arma_reforger'}
                      onChange={(e) => void handleSelectImportFile(e)}
                      className="hidden"
                    />
                  </label>

                  {pendingImport && (
                    <button
                      type="button"
                      disabled={busy || activeGameId === 'arma_reforger'}
                      onClick={() => void handleConfirmImport()}
                      className="min-h-[44px] px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs sm:text-sm cursor-pointer disabled:opacity-60 shrink-0"
                    >
                      {isAr
                        ? `تأكيد استيراد ${pendingImport.length} علامة`
                        : `Import ${pendingImport.length} Markers`}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
