import { GoogleGenAI, Type } from '@google/genai';
import {
  CommunityMarkerCategory,
  GameNewsItem,
  GeminiSuggestionResult,
  MapBackupSource,
  NewsCategory,
} from '../types/multigame';
import { sanitizeBackupSources } from './mapImageService';
import { normalizeNewsItem } from './staticDataService';

const GEMINI_FREE_MODEL = 'gemini-4-hydrogen';

const ALLOWED_CATEGORIES: readonly CommunityMarkerCategory[] = [
  'secret',
  'treasure',
  'mystery',
  'rare_vehicle',
  'container_poi',
];

const ALLOWED_NEWS_CATS: readonly NewsCategory[] = [
  'update',
  'event',
  'promo',
  'secret',
  'guide',
];

function createGeminiClient(apiKey: string): GoogleGenAI {
  const cleanKey = apiKey.trim();
  if (cleanKey.length < 10) {
    throw new Error('Please enter a valid Gemini API key first.');
  }
  return new GoogleGenAI({ apiKey: cleanKey });
}

export interface GenerateNewsParams {
  apiKey: string;
  gameId: string;
  gameName: string;
  topicPrompt: string;
  count?: number;
}

export async function generateGameNewsWithGemini(
  params: GenerateNewsParams,
): Promise<GameNewsItem[]> {
  const ai = createGeminiClient(params.apiKey);
  const count = Math.max(1, Math.min(4, params.count || 2));
  const today = new Date().toISOString().slice(0, 10);

  const response = await ai.models.generateContent({
    model: GEMINI_FREE_MODEL,
    contents: [
      `You are an editorial assistant for an interactive game-maps platform.`,
      `Create ${count} crisp, headline-only game news/update items for "${params.gameName}" (gameId: "${params.gameId}").`,
      `Topic / Focus: ${params.topicPrompt || 'Recent secret locations, treasures, rare vehicles/mounts, and player map guides.'}`,
      `Date: ${today}.`,
      `Translate EVERY title and summary accurately into ALL 5 languages: ar (Arabic), en (English), fr (French), es (Spanish), tr (Turkish).`,
      `Keep titles under 70 characters (punchy headline style) and summaries as a single compact brief note under 95 characters (no long articles). Strictly omit linkUrl and never include external URLs.`,
    ].join('\n'),
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                category: {
                  type: Type.STRING,
                  enum: ['update', 'event', 'promo', 'secret', 'guide'],
                },
                title: {
                  type: Type.OBJECT,
                  properties: {
                    ar: { type: Type.STRING },
                    en: { type: Type.STRING },
                    fr: { type: Type.STRING },
                    es: { type: Type.STRING },
                    tr: { type: Type.STRING },
                  },
                  required: ['ar', 'en', 'fr', 'es', 'tr'],
                },
                summary: {
                  type: Type.OBJECT,
                  properties: {
                    ar: { type: Type.STRING },
                    en: { type: Type.STRING },
                    fr: { type: Type.STRING },
                    es: { type: Type.STRING },
                    tr: { type: Type.STRING },
                  },
                  required: ['ar', 'en', 'fr', 'es', 'tr'],
                },
              },
              required: ['category', 'title', 'summary'],
            },
          },
        },
        required: ['items'],
      },
    },
  });

  const text = response.text?.trim() || '{}';
  const parsed = JSON.parse(text) as { items?: Array<Record<string, unknown>> };
  const rawList = Array.isArray(parsed.items) ? parsed.items : [];

  const out: GameNewsItem[] = [];
  rawList.forEach((raw, idx) => {
    const category = ALLOWED_NEWS_CATS.includes(raw.category as NewsCategory)
      ? (raw.category as NewsCategory)
      : 'update';
    const item = normalizeNewsItem(
      {
        id: `ai_${params.gameId}_${Date.now().toString(36)}_${idx}`,
        gameId: params.gameId,
        category,
        title: raw.title as GameNewsItem['title'],
        summary: raw.summary as GameNewsItem['summary'],
        publishedAt: today,
        aiGenerated: true,
        sourceScope: 'local',
      },
      idx,
    );
    if (item) out.push(item);
  });

  if (out.length === 0) {
    throw new Error('Gemini returned no valid news items.');
  }
  return out;
}

export interface SuggestMapUpdatesParams {
  apiKey: string;
  gameId: string;
  gameName: string;
  mapId: string;
  mapName: string;
  coordWidth: number;
  coordHeight: number;
  promptHint: string;
}

export async function suggestMarkersAndSourcesWithGemini(
  params: SuggestMapUpdatesParams,
): Promise<GeminiSuggestionResult> {
  const ai = createGeminiClient(params.apiKey);

  const response = await ai.models.generateContent({
    model: GEMINI_FREE_MODEL,
    contents: [
      `You assist the owner of a game discovery map platform.`,
      `Game: "${params.gameName}" (id: "${params.gameId}"), Map: "${params.mapName}" (id: "${params.mapId}").`,
      `Map coordinate space: x in [0, ${Math.min(10000, params.coordWidth)}], z in [0, ${Math.min(10000, params.coordHeight)}].`,
      `Owner request: ${params.promptHint || 'Suggest 3 to 5 interesting exploration markers (secrets, treasures, rare spots) with clear descriptions and how-to-reach guides.'}`,
      `Return valid JSON with suggestedMarkers (category in secret|treasure|mystery|rare_vehicle|container_poi) and optional suggestedSources (only well-known HTTPS community map URLs if relevant, otherwise empty array).`,
    ].join('\n'),
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          suggestedMarkers: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                accessGuide: { type: Type.STRING },
                category: {
                  type: Type.STRING,
                  enum: ['secret', 'treasure', 'mystery', 'rare_vehicle', 'container_poi'],
                },
                x: { type: Type.NUMBER },
                z: { type: Type.NUMBER },
              },
              required: ['title', 'description', 'category', 'x', 'z'],
            },
          },
          suggestedSources: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sourceType: {
                  type: Type.STRING,
                  enum: ['image_url', 'xyz_tiles', 'iframe_embed'],
                },
                sourceUrl: { type: Type.STRING },
                label: { type: Type.STRING },
              },
              required: ['sourceType', 'sourceUrl'],
            },
          },
        },
        required: ['suggestedMarkers'],
      },
    },
  });

  const text = response.text?.trim() || '{}';
  const parsed = JSON.parse(text) as {
    suggestedMarkers?: Array<Record<string, unknown>>;
    suggestedSources?: MapBackupSource[];
  };

  const maxX = Math.max(100, Math.min(10000, params.coordWidth || 8000));
  const maxZ = Math.max(100, Math.min(10000, params.coordHeight || 8000));

  const suggestedMarkers = (Array.isArray(parsed.suggestedMarkers) ? parsed.suggestedMarkers : [])
    .slice(0, 10)
    .map((m) => {
      const title = typeof m.title === 'string' ? m.title.trim().slice(0, 100) : '';
      const rawCat = typeof m.category === 'string' ? (m.category as CommunityMarkerCategory) : 'secret';
      const category = ALLOWED_CATEGORIES.includes(rawCat) ? rawCat : 'secret';
      const rawX = Number(m.x);
      const rawZ = Number(m.z);
      if (title.length < 2 || !Number.isFinite(rawX) || !Number.isFinite(rawZ)) return null;
      return {
        title,
        description: typeof m.description === 'string' ? m.description.trim().slice(0, 600) : '',
        ...(typeof m.accessGuide === 'string' && m.accessGuide.trim()
          ? { accessGuide: m.accessGuide.trim().slice(0, 500) }
          : {}),
        category,
        x: Math.round(Math.max(0, Math.min(maxX, rawX)) * 100) / 100,
        z: Math.round(Math.max(0, Math.min(maxZ, rawZ)) * 100) / 100,
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const suggestedSources = sanitizeBackupSources(parsed.suggestedSources || []);

  return {
    suggestedMarkers,
    suggestedSources,
  };
}
