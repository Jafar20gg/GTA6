export type PlatformLocale = 'ar' | 'en' | 'fr' | 'es' | 'tr';

export type GameId = 'arma_reforger' | 'gta6' | 'rdr2' | 'elden_ring' | (string & {});

export type GameWorkspaceMode = 'tactical_fcs' | 'community_explore';

export type GameGenreCategory = 'open_world' | 'action_rpg' | 'survival_classic';

export type MapSourceType = 'image_url' | 'xyz_tiles' | 'uploaded_image' | 'iframe_embed';

export type MapBackupSourceType = 'image_url' | 'xyz_tiles' | 'iframe_embed';

export interface MapBackupSource {
  sourceType: MapBackupSourceType;
  sourceUrl: string;
  label?: string;
}

export type CommunityMarkerCategory =
  | 'secret'
  | 'treasure'
  | 'mystery'
  | 'rare_vehicle'
  | 'container_poi';

export type MarkerVerificationStatus = 'verified' | 'pending' | 'disputed';

export type ModerationStatus = 'verified' | 'pending_review' | 'rejected';

export type VoteChoice = 'confirm' | 'reject';

export type SettingsPresetKey = 'max_fps' | 'best_visuals' | 'console' | 'low_spec';

export interface GameSecretGuide {
  id: string;
  title: string;
  titleAr: string;
  description: string;
  descriptionAr: string;
  unlockSteps: string;
  unlockStepsAr: string;
  imageUrl?: string;
  difficulty: 'easy' | 'medium' | 'hard';
  category: CommunityMarkerCategory;
  mapId: string;
  x: number;
  z: number;
  verified?: boolean;
}

export interface GameSettingEntry {
  id: string;
  group: 'graphics' | 'sensitivity' | 'audio' | 'controls';
  label: string;
  labelAr: string;
  explanation: string;
  explanationAr: string;
  presets: Record<SettingsPresetKey, string>;
}

export interface ExploreMapConfig {
  gameId: string;
  mapId: string;
  name: string;
  nameAr: string;
  dataFile?: string;
  dataFiles?: string[];
  sourceType?: MapSourceType;
  imageUrl: string;
  sourceUrl?: string;
  backupSources?: MapBackupSource[];
  coordWidth: number;
  coordHeight: number;
  minZoom?: number;
  maxNativeZoom?: number;
  maxZoom?: number;
  tileSize?: number;
  chunkCount?: number;
  mimeType?: string;
  description: string;
  descriptionAr: string;
  isCustom?: boolean;
  authorUid?: string;
  updatedAtMs?: number;
}

export type GameThemePreset =
  | 'auto'
  | 'arma_tactical'
  | 'gta_vice'
  | 'rdr_frontier'
  | 'elden_gold'
  | 'witcher_steel'
  | 'cyberpunk_amber'
  | 'skyrim_nordic'
  | 'zelda_zonai'
  | 'survival_tactical';

export type QuickMenuCorner = 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';

export interface ExploreQuickUiSettings {
  showTopBar: boolean;
  showFilterBar: boolean;
  showZoomControls: boolean;
  showRoutesBar: boolean;
  showBottomControls: boolean;
  showCompanionDrawer: boolean;
  menuButtonPosition: QuickMenuCorner;
  menuButtonSize: 'sm' | 'md' | 'lg';
}

export interface GameThemeTokens {
  preset: GameThemePreset;
  accent: string;
  accentSecondary: string;
  accentContrast: string;
  surface: string;
  surfaceElevated: string;
  surfaceTint: string;
  border: string;
  borderSubtle: string;
  isDoubleFrame: boolean;
  isTacticalGrid: boolean;
  radiusCard: string;
  radiusControl: string;
  radiusDrawer: string;
  cardShadow: string;
}

export interface GameDefinition {
  id: GameId;
  name: string;
  nameAr: string;
  shortName: string;
  badgeText: string;
  description?: string;
  descriptionAr?: string;
  accentColor?: string;
  themePreset?: GameThemePreset;
  genre?: GameGenreCategory;
  releaseYear?: number;
  sortOrder?: number;
  isBuiltIn?: boolean;
  authorUid?: string;
  mode: GameWorkspaceMode;
  storageNamespace: string;
  maps?: ExploreMapConfig[];
  secrets?: GameSecretGuide[];
  settingsGuide?: GameSettingEntry[];
}

export interface CommunityMarkerRecord {
  id: string;
  gameId: string;
  mapId: string;
  title: string;
  description: string;
  accessGuide?: string;
  imageUrl?: string;
  pinned?: boolean;
  tipsCount?: number;
  category: CommunityMarkerCategory;
  x: number;
  z: number;
  authorUid: string;
  authorName: string;
  confirmCount: number;
  rejectCount: number;
  moderationStatus?: ModerationStatus;
  moderationReason?: string;
  localizedTitle?: Partial<Record<PlatformLocale, string>>;
  localizedDescription?: Partial<Record<PlatformLocale, string>>;
  createdAtMs: number;
  updatedAtMs: number;
  sourceScope?: 'static' | 'local' | 'cloud' | 'supabase';
}

export interface MarkerTipRecord {
  id: string;
  markerId: string;
  gameId: string;
  mapId: string;
  authorUid: string;
  authorName: string;
  text: string;
  createdAtMs: number;
  sourceScope?: 'local' | 'cloud';
}

export interface GameAnswerRecord {
  id: string;
  text: string;
  authorUid: string;
  authorName: string;
  isVerified?: boolean;
  isAiAssisted?: boolean;
  createdAtMs: number;
}

export interface GameQuestionRecord {
  id: string;
  gameId: string;
  question: string;
  authorUid: string;
  authorName: string;
  answers: GameAnswerRecord[];
  helpfulCount: number;
  createdAtMs: number;
  updatedAtMs: number;
  sourceScope?: 'static' | 'local' | 'cloud';
}

export interface ExplorationRoute {
  id: string;
  gameId: string;
  mapId: string;
  title: string;
  description: string;
  markerIds: string[];
  authorUid: string;
  authorName: string;
  createdAtMs: number;
  sourceScope?: 'static' | 'local' | 'cloud';
}

export interface ExplorerLeaderboardEntry {
  authorKey: string;
  authorName: string;
  points: number;
  verifiedCount: number;
  markersCount: number;
}

export interface PlatformStats {
  visitsCount: number;
  autoDeletedCount: number;
  updatedAtMs?: number;
}

export type AdBannerMode = 'banner' | 'adsense';
export type AdBannerPlacement = 'landing' | 'bottom_strip' | 'top_strip' | 'game_hub';

export interface AdSlotItem {
  id: string;
  enabled: boolean;
  mode: AdBannerMode;
  placement: AdBannerPlacement;
  title: string;
  imageUrl: string;
  linkUrl: string;
  adClient: string;
  adSlot: string;
  updatedAtMs?: number;
}

export interface AdsConfig {
  enabled: boolean;
  mode: AdBannerMode;
  placement: AdBannerPlacement;
  title: string;
  imageUrl: string;
  linkUrl: string;
  adClient: string;
  adSlot: string;
  ads?: AdSlotItem[];
  updatedAtMs?: number;
}

export interface ModerationStats {
  autoDeletedCount: number;
  updatedAtMs?: number;
}

export interface StaticGamesCatalogFile {
  schemaVersion: 1;
  gameOrder: string[];
  games: GameDefinition[];
  adsConfig?: AdsConfig;
  ads?: AdSlotItem[];
}

export interface StaticMapFile {
  schemaVersion: 1;
  gameId: string;
  mapId: string;
  mapConfig: ExploreMapConfig;
  markers: CommunityMarkerRecord[];
  routes?: ExplorationRoute[];
}

export interface PlatformSearchResult {
  id: string;
  title: string;
  subtitle: string;
  x: number;
  z: number;
  kind: 'poi' | 'tactical_marker' | 'community_marker';
  category?: CommunityMarkerCategory;
}

export type NewsCategory = 'update' | 'event' | 'promo' | 'secret' | 'guide';

export type LocalizedTextMap = Partial<Record<PlatformLocale, string>> & {
  en: string;
  ar: string;
};

export interface GameNewsItem {
  id: string;
  gameId: string;
  category: NewsCategory;
  title: LocalizedTextMap;
  summary: LocalizedTextMap;
  imageUrl?: string;
  linkUrl?: string;
  publishedAt: string;
  pinned?: boolean;
  aiGenerated?: boolean;
  sourceScope?: 'static' | 'local' | 'cloud';
}

export interface StaticNewsFile {
  schemaVersion: 1;
  updatedAt: string;
  items: GameNewsItem[];
}

export interface GitHubSyncSettings {
  owner: string;
  repo: string;
  branch: string;
  autoSyncOnSave: boolean;
}

export interface GitHubSyncStatusRecord {
  status: 'idle' | 'success' | 'error';
  triggerMode: 'auto' | 'manual';
  timestampMs: number;
  lastSuccessTimestampMs?: number;
  commitSha?: string;
  commitUrl?: string;
  filesCount?: number;
  commitMessage?: string;
  repoFullName?: string;
  branch?: string;
  error?: string;
}

export type GitHubSyncHealthState =
  | 'syncing'
  | 'synced'
  | 'pending'
  | 'error'
  | 'unconfigured';

export interface GitHubSyncHealth {
  state: GitHubSyncHealthState;
  hasUnsyncedChanges: boolean;
  lastPushMs: number | null;
  lastSuccessMs: number | null;
}

export type MediaCdnProvider = 'none' | 'imgbb' | 'cloudinary';

export interface MediaCdnSettings {
  provider: MediaCdnProvider;
  imgbbApiKey: string;
  cloudinaryCloudName: string;
  cloudinaryUploadPreset: string;
}

export interface AtlasDriveSnapshot {
  schemaVersion: 1;
  exportedAtIso: string;
  games: GameDefinition[];
  newsItems: GameNewsItem[];
  markers: CommunityMarkerRecord[];
  questions: GameQuestionRecord[];
}

export interface DriveBackupFileEntry {
  id: string;
  name: string;
  modifiedTime: string;
  sizeBytes: number;
}

export interface GeminiSuggestionResult {
  newsItems?: GameNewsItem[];
  suggestedMarkers?: Array<{
    title: string;
    description: string;
    accessGuide?: string;
    category: CommunityMarkerCategory;
    x: number;
    z: number;
  }>;
  suggestedSources?: MapBackupSource[];
}
