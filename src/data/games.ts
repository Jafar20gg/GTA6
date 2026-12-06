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
    themePreset: 'arma_tactical',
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
    description: 'Open-world exploration map for all 6 Leonida regions with secrets, treasures, rare vehicles, and community routes.',
    descriptionAr: 'خريطة استكشاف ولاية ليونيدا بمناطقها الست للأسرار والكنوز والسيارات النادرة ومسارات الاستكشاف.',
    accentColor: '#fbbf24',
    themePreset: 'gta_vice',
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
        dataFile: './data/maps/gta6_leonida.json',
        dataFiles: ['./data/maps/gta6_leonida.json'],
        sourceType: 'image_url',
        imageUrl: `${BASE_URL}assets/leonida_map_web.jpg`,
        sourceUrl: `${BASE_URL}assets/leonida_map_web.jpg`,
        backupSources: [
          {
            sourceType: 'image_url',
            sourceUrl: `${BASE_URL}assets/previews/hero_maps.jpg`,
            label: 'Atlas Regional Fallback',
          },
        ],
        coordWidth: 5775,
        coordHeight: 7900,
        minZoom: -4,
        maxNativeZoom: 2,
        maxZoom: 3,
        description: 'Interactive exploration map covering Vice City, Leonida Keys, Grassrivers, Port Gellhorn, Ambrosia & Mount Kalaga.',
        descriptionAr: 'خريطة استكشاف تفاعلية تشمل فايس سيتي، جزر ليونيدا كيز، جراس ريفرز، بورت جيلهورن، أمبروزيا، وجبل كالاغا.',
      },
    ],
  },
  {
    id: 'rdr2',
    name: 'Red Dead Redemption 2',
    nameAr: 'Red Dead Redemption 2',
    shortName: 'RDR2',
    badgeText: 'Frontier',
    description: 'Interactive frontier map for treasures, legendary animals, Easter eggs & stranger encounters.',
    descriptionAr: 'خريطة الغرب المتوحش التفاعلية للكنوز والحيوانات الأسطورية والأسرار ونقاط المجتمع.',
    accentColor: '#ef4444',
    themePreset: 'rdr_frontier',
    sortOrder: 2,
    isBuiltIn: true,
    mode: 'community_explore',
    storageNamespace: 'game_rdr2',
    maps: [
      {
        gameId: 'rdr2',
        mapId: 'world',
        name: 'World Map',
        nameAr: 'الخريطة الكاملة',
        dataFile: './data/maps/rdr2_world.json',
        dataFiles: ['./data/maps/rdr2_world.json'],
        sourceType: 'iframe_embed',
        imageUrl: 'https://mapgenie.io/red-dead-redemption-2/maps/world?embed=light',
        sourceUrl: 'https://mapgenie.io/red-dead-redemption-2/maps/world?embed=light',
        backupSources: [
          {
            sourceType: 'iframe_embed',
            sourceUrl: 'https://rdr2map.com/',
            label: 'RDR2Map Mirror',
          },
        ],
        coordWidth: 8000,
        coordHeight: 6000,
        description: 'Interactive RDR2 world map with embedded MapGenie layers and community exploration pins.',
        descriptionAr: 'خريطة RDR2 الكاملة مع تضمين تفاعلي مباشر وقائمة نقاط ومسارات المجتمع.',
      },
    ],
  },
  {
    id: 'elden_ring',
    name: 'Elden Ring',
    nameAr: 'Elden Ring',
    shortName: 'Elden Ring',
    badgeText: 'Lands Between',
    description: 'Explore bosses, illusory walls, Sites of Grace, and Shadow of the Erdtree secrets with community routes.',
    descriptionAr: 'استكشاف الزعماء والممرات السرية ونقاط النعمة وتوسعة Shadow of the Erdtree مع مسارات اللاعبين.',
    accentColor: '#eab308',
    themePreset: 'elden_gold',
    sortOrder: 3,
    isBuiltIn: true,
    mode: 'community_explore',
    storageNamespace: 'game_elden_ring',
    maps: [
      {
        gameId: 'elden_ring',
        mapId: 'lands_between',
        name: 'The Lands Between',
        nameAr: 'الأراضي الوسطى',
        dataFile: './data/maps/elden_ring_lands_between.json',
        dataFiles: ['./data/maps/elden_ring_lands_between.json'],
        sourceType: 'iframe_embed',
        imageUrl: 'https://mapgenie.io/elden-ring/maps/the-lands-between?embed=light',
        sourceUrl: 'https://mapgenie.io/elden-ring/maps/the-lands-between?embed=light',
        backupSources: [
          {
            sourceType: 'iframe_embed',
            sourceUrl: 'https://eldenring.wiki.fextralife.com/Interactive+Map',
            label: 'Fextralife Mirror',
          },
        ],
        coordWidth: 8000,
        coordHeight: 8000,
        description: 'Complete interactive map for The Lands Between — bosses, dungeons, talismans & secrets.',
        descriptionAr: 'خريطة الأراضي الوسطى التفاعلية الكاملة — الزعماء والسراديب والتعاويذ والأسرار.',
      },
      {
        gameId: 'elden_ring',
        mapId: 'shadow_realm',
        name: 'Shadow Realm (DLC)',
        nameAr: 'أرض الظلال (DLC)',
        dataFile: './data/maps/elden_ring_shadow_realm.json',
        dataFiles: ['./data/maps/elden_ring_shadow_realm.json'],
        sourceType: 'iframe_embed',
        imageUrl: 'https://mapgenie.io/elden-ring/maps/the-shadow-realm?embed=light',
        sourceUrl: 'https://mapgenie.io/elden-ring/maps/the-shadow-realm?embed=light',
        backupSources: [
          {
            sourceType: 'iframe_embed',
            sourceUrl: 'https://eldenring.wiki.fextralife.com/Shadow+of+the+Erdtree+Interactive+Map',
            label: 'Shadow DLC Mirror',
          },
        ],
        coordWidth: 8000,
        coordHeight: 8000,
        description: 'Shadow of the Erdtree Realm of Shadow interactive map with Scadutree Fragments and boss notes.',
        descriptionAr: 'خريطة توسعة Shadow of the Erdtree لشظايا السكادوتري والزعماء والأسرار.',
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
