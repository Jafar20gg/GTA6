export type GameId = 'arma_reforger' | 'gta6' | (string & {});

export type GameWorkspaceMode = 'tactical_fcs' | 'community_explore';

export type MapSourceType = 'image_url' | 'xyz_tiles' | 'uploaded_image';

export type CommunityMarkerCategory =
  | 'secret'
  | 'treasure'
  | 'mystery'
  | 'rare_vehicle'
  | 'container_poi';

export type MarkerVerificationStatus = 'verified' | 'pending' | 'disputed';

export type VoteChoice = 'confirm' | 'reject';

export interface ExploreMapConfig {
  gameId: string;
  mapId: string;
  name: string;
  nameAr: string;
  dataFile?: string;
  sourceType?: MapSourceType;
  imageUrl: string;
  sourceUrl?: string;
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

export interface GameDefinition {
  id: GameId;
  name: string;
  nameAr: string;
  shortName: string;
  badgeText: string;
  description?: string;
  descriptionAr?: string;
  accentColor?: string;
  sortOrder?: number;
  isBuiltIn?: boolean;
  authorUid?: string;
  mode: GameWorkspaceMode;
  storageNamespace: string;
  maps?: ExploreMapConfig[];
}

export interface CommunityMarkerRecord {
  id: string;
  gameId: string;
  mapId: string;
  title: string;
  description: string;
  category: CommunityMarkerCategory;
  x: number;
  z: number;
  authorUid: string;
  authorName: string;
  confirmCount: number;
  rejectCount: number;
  createdAtMs: number;
  updatedAtMs: number;
  sourceScope?: 'static' | 'local' | 'cloud' | 'supabase';
}

export interface StaticGamesCatalogFile {
  schemaVersion: 1;
  gameOrder: string[];
  games: GameDefinition[];
}

export interface StaticMapFile {
  schemaVersion: 1;
  gameId: string;
  mapId: string;
  mapConfig: ExploreMapConfig;
  markers: CommunityMarkerRecord[];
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
