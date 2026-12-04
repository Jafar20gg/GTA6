import { CommunityMarkerCategory, GameDefinition } from '../types/multigame';

const BASE_URL = typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL ? import.meta.env.BASE_URL : './';

export const GAMES_REGISTRY: GameDefinition[] = [
  {
    id: 'arma_reforger',
    name: 'Arma Reforger',
    nameAr: 'Arma Reforger',
    shortName: 'Arma FCS',
    badgeText: 'FCS',
    description: 'Tactical ballistic fire control, grid coordinates & artillery planner for Everon, Arland, and Kolguyev.',
    descriptionAr: 'منظومة حسابات الهاون التكتيكية وإحداثيات الشبكة لخرائط Everon و Arland و Kolguyev.',
    accentColor: '#38bdf8',
    sortOrder: 0,
    isBuiltIn: true,
    mode: 'tactical_fcs',
    storageNamespace: 'arma_reforger_fcs',
  },
  {
    id: 'gta6',
    name: 'GTA 6',
    nameAr: 'GTA 6',
    shortName: 'GTA 6',
    badgeText: 'Leonida',
    description: 'Open-world exploration map for Leonida with community secrets, treasures, vehicles, and live voting.',
    descriptionAr: 'خريطة استكشاف ولاية ليونيدا للأسرار والكنوز والسيارات النادرة بتصويت اللاعبين الفوري.',
    accentColor: '#fbbf24',
    sortOrder: 1,
    isBuiltIn: true,
    mode: 'community_explore',
    storageNamespace: 'game_gta6',
    maps: [
      {
        gameId: 'gta6',
        mapId: 'leonida',
        name: 'Leonida',
        nameAr: 'ليونيدا',
        sourceType: 'image_url',
        imageUrl: `${BASE_URL}assets/leonida_map_web.jpg`,
        sourceUrl: `${BASE_URL}assets/leonida_map_web.jpg`,
        coordWidth: 5775,
        coordHeight: 7900,
        minZoom: -4,
        maxNativeZoom: 2,
        maxZoom: 3,
        description: 'Interactive community exploration map for Leonida — secrets, treasures, mysteries, rare vehicles, and key locations.',
        descriptionAr: 'خريطة استكشاف مجتمعية تفاعلية لولاية ليونيدا — الأسرار، الكنوز، الألغاز، السيارات النادرة، والمواقع المهمة.',
      },
    ],
  },
];

export const GAMES_BY_ID: Record<string, GameDefinition> = Object.fromEntries(
  GAMES_REGISTRY.map((g) => [g.id, g]),
);

export interface CategoryMeta {
  id: CommunityMarkerCategory;
  labelEn: string;
  labelAr: string;
  color: string;
  glyph: string;
}

export const COMMUNITY_CATEGORIES: CategoryMeta[] = [
  {
    id: 'secret',
    labelEn: 'Secrets',
    labelAr: 'أسرار',
    color: '#a855f7',
    glyph: 'S',
  },
  {
    id: 'treasure',
    labelEn: 'Treasures',
    labelAr: 'كنوز',
    color: '#f59e0b',
    glyph: 'T',
  },
  {
    id: 'mystery',
    labelEn: 'Mysteries',
    labelAr: 'ألغاز',
    color: '#06b6d4',
    glyph: '?',
  },
  {
    id: 'rare_vehicle',
    labelEn: 'Rare Vehicles',
    labelAr: 'سيارات نادرة',
    color: '#ec4899',
    glyph: 'V',
  },
  {
    id: 'container_poi',
    labelEn: 'Containers & POIs',
    labelAr: 'حاويات ومواقع مهمة',
    color: '#10b981',
    glyph: 'C',
  },
];

export const CATEGORY_META_BY_ID: Record<CommunityMarkerCategory, CategoryMeta> = Object.fromEntries(
  COMMUNITY_CATEGORIES.map((c) => [c.id, c]),
) as Record<CommunityMarkerCategory, CategoryMeta>;
