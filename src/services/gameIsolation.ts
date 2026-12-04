import { GameId, MarkerVerificationStatus } from '../types/multigame';

export const ACTIVE_GAME_STORAGE_KEY = 'multigame_active_game_v1';
export const DEFAULT_GAME_ID: GameId = 'arma_reforger';

/** Existing Arma Reforger storage prefix — never modified or overwritten by multi-game additions. */
export const ARMA_STORAGE_PREFIX = 'arma_reforger_fcs_';

function sanitizeSlug(raw: string): string {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return cleaned.length > 0 ? cleaned.slice(0, 40) : 'default';
}

/**
 * Generates an isolated LocalStorage key scoped strictly to (gameId, mapId, feature).
 * Guarantees future games and maps can never collide with Arma Reforger keys (`arma_reforger_fcs_*`)
 * or with one another.
 */
export function getScopedStorageKey(gameId: string, mapId: string, featureKey: string): string {
  const safeGame = sanitizeSlug(gameId);
  const safeMap = sanitizeSlug(mapId);
  const safeFeature = sanitizeSlug(featureKey);
  return `game_${safeGame}_map_${safeMap}_${safeFeature}_v1`;
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadActiveGameId(validGameIds: readonly string[]): GameId {
  try {
    const storage = getStorage();
    if (!storage) return DEFAULT_GAME_ID;
    const stored = storage.getItem(ACTIVE_GAME_STORAGE_KEY);
    if (stored && validGameIds.includes(stored)) {
      return stored as GameId;
    }
  } catch {
    // ignore storage read errors
  }
  return DEFAULT_GAME_ID;
}

export function saveActiveGameId(gameId: GameId): void {
  try {
    const storage = getStorage();
    if (!storage) return;
    storage.setItem(ACTIVE_GAME_STORAGE_KEY, gameId);
  } catch {
    // ignore storage write errors
  }
}

export function loadScopedJson<T>(gameId: string, mapId: string, featureKey: string, fallback: T): T {
  try {
    const storage = getStorage();
    if (!storage) return fallback;
    const raw = storage.getItem(getScopedStorageKey(gameId, mapId, featureKey));
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function saveScopedJson<T>(gameId: string, mapId: string, featureKey: string, value: T): void {
  try {
    const storage = getStorage();
    if (!storage) return;
    storage.setItem(getScopedStorageKey(gameId, mapId, featureKey), JSON.stringify(value));
  } catch {
    // ignore storage write errors
  }
}

/**
 * Computes community trust status from player confirmation and false-report counts.
 * - Verified: >= 5 confirm votes AND >= 70% acceptance ratio.
 * - Disputed: >= 2 reject votes and rejects >= confirms (before reaching auto-delete threshold).
 * - Pending: initial state ("قيد التحقق").
 */
export function getMarkerVerificationStatus(
  confirmCount: number,
  rejectCount: number,
): MarkerVerificationStatus {
  const confirms = Number.isFinite(confirmCount) ? Math.max(0, confirmCount) : 0;
  const rejects = Number.isFinite(rejectCount) ? Math.max(0, rejectCount) : 0;
  const total = confirms + rejects;

  if (confirms >= 5 && total > 0 && confirms * 10 >= total * 7) {
    return 'verified';
  }
  if (rejects >= 2 && rejects >= confirms) {
    return 'disputed';
  }
  return 'pending';
}

/**
 * Returns true when a marker reaches >= 3 false votes with a net score <= -3
 * (confirmCount - rejectCount <= -3), triggering automatic removal.
 */
export function shouldAutoDeleteMarker(
  confirmCount: number,
  rejectCount: number,
  pinned?: boolean,
): boolean {
  if (pinned) return false;
  const confirms = Number.isFinite(confirmCount) ? Math.max(0, confirmCount) : 0;
  const rejects = Number.isFinite(rejectCount) ? Math.max(0, rejectCount) : 0;
  return rejects >= 3 && confirms - rejects <= -3;
}

