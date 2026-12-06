import type {
  ExploreMapConfig,
  MapBackupSource,
  MapBackupSourceType,
  MapSourceType,
} from '../types/multigame';

export const MAX_CHUNK_CHARS = 350000;
export const MAX_CHUNKS_PER_MAP = 20;

const resolvedBlobCache = new Map<string, string>();

export function validateExternalMapUrl(
  rawUrl: string,
  requireXyzPlaceholders = false,
): { valid: boolean; normalized: string; error?: string } {
  const trimmed = rawUrl.trim();
  if (trimmed.length < 3 || trimmed.length > 1000) {
    return { valid: false, normalized: '', error: 'URL or path length must be between 3 and 1000 characters.' };
  }

  // Reject dangerous URI schemes and parent-directory traversal
  if (/^(javascript|data|vbscript|file):/i.test(trimmed) || trimmed.includes('..')) {
    return {
      valid: false,
      normalized: '',
      error: 'Unsafe URI scheme or path traversal is not allowed.',
    };
  }

  const isHttp = /^https?:\/\//i.test(trimmed);
  const isRelative =
    trimmed.startsWith('./') ||
    trimmed.startsWith('maps/') ||
    trimmed.startsWith('assets/') ||
    trimmed.startsWith('data/');

  if (!isHttp && !isRelative) {
    return {
      valid: false,
      normalized: '',
      error: 'Use https:// URL or a relative path such as ./maps/... or ./assets/...',
    };
  }

  const normalized = !isHttp && !trimmed.startsWith('./') ? `./${trimmed}` : trimmed;

  if (requireXyzPlaceholders) {
    const hasZ = normalized.includes('{z}');
    const hasX = normalized.includes('{x}');
    const hasY = normalized.includes('{y}');
    if (!hasZ || !hasX || !hasY) {
      return {
        valid: false,
        normalized: '',
        error: 'XYZ Tile template must include {z}, {x}, and {y} placeholders.',
      };
    }
  }
  return { valid: true, normalized };
}

function isDisallowedPrivateHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '[::1]' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  if (/^127\./.test(lower) || /^10\./.test(lower) || /^192\.168\./.test(lower)) {
    return true;
  }
  const m172 = lower.match(/^172\.(\d{1,3})\./);
  if (m172) {
    const oct = Number(m172[1]);
    if (oct >= 16 && oct <= 31) return true;
  }
  return false;
}

export function validateIframeEmbedUrl(
  rawUrl: string,
): { valid: boolean; normalized: string; error?: string } {
  const trimmed = rawUrl.trim();
  if (trimmed.length < 10 || trimmed.length > 1000) {
    return {
      valid: false,
      normalized: '',
      error: 'Iframe URL must be between 10 and 1000 characters.',
    };
  }
  if (!/^https:\/\//i.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      error: 'Iframe embed URLs must use https:// for security.',
    };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || isDisallowedPrivateHost(parsed.hostname)) {
      return {
        valid: false,
        normalized: '',
        error: 'Private or loopback hosts are not allowed for iframe embeds.',
      };
    }
    return { valid: true, normalized: parsed.toString() };
  } catch {
    return {
      valid: false,
      normalized: '',
      error: 'Invalid https:// URL format.',
    };
  }
}

export function buildDataUrlFromChunks(chunks: string[], mimeType = 'image/jpeg'): string {
  return `data:${mimeType};base64,${chunks.join('')}`;
}

export function computeNormalizedBounds(
  naturalWidth: number,
  naturalHeight: number,
  targetLongSide = 8000,
): { coordWidth: number; coordHeight: number } {
  const w = Math.max(100, Math.round(naturalWidth));
  const h = Math.max(100, Math.round(naturalHeight));
  const clampedLong = Math.min(9500, Math.max(1000, targetLongSide));

  if (w >= h) {
    return {
      coordWidth: clampedLong,
      coordHeight: Math.max(100, Math.round(clampedLong * (h / w))),
    };
  }
  return {
    coordWidth: Math.max(100, Math.round(clampedLong * (w / h))),
    coordHeight: clampedLong,
  };
}

export interface PreparedUploadedImage {
  chunks: string[];
  mimeType: string;
  naturalWidth: number;
  naturalHeight: number;
  coordWidth: number;
  coordHeight: number;
  byteLength: number;
}

function loadImageElement(objectUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image file.'));
    img.src = objectUrl;
  });
}

function canvasToBase64(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): string {
  const dataUrl = canvas.toDataURL(mimeType, quality);
  const commaIdx = dataUrl.indexOf(',');
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
}

export async function prepareUploadedMapImage(file: File): Promise<PreparedUploadedImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selected file is not a supported image.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const naturalWidth = img.naturalWidth || 2048;
    const naturalHeight = img.naturalHeight || 2048;
    const { coordWidth, coordHeight } = computeNormalizedBounds(naturalWidth, naturalHeight);

    const maxRenderDim = 3072;
    const scale = Math.min(1, maxRenderDim / Math.max(naturalWidth, naturalHeight));
    const targetW = Math.max(200, Math.round(naturalWidth * scale));
    const targetH = Math.max(200, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas is unavailable.');
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Try high-quality WebP first, fallback to JPEG if unsupported or too large
    const preferredMime = 'image/jpeg';
    let quality = 0.86;
    let base64 = canvasToBase64(canvas, preferredMime, quality);

    while (base64.length > MAX_CHUNK_CHARS * MAX_CHUNKS_PER_MAP && quality > 0.52) {
      quality -= 0.08;
      base64 = canvasToBase64(canvas, preferredMime, quality);
    }

    if (base64.length > MAX_CHUNK_CHARS * MAX_CHUNKS_PER_MAP) {
      throw new Error('Image is still too large after compression. Try a smaller resolution.');
    }

    const chunks: string[] = [];
    for (let i = 0; i < base64.length; i += MAX_CHUNK_CHARS) {
      chunks.push(base64.slice(i, i + MAX_CHUNK_CHARS));
    }

    return {
      chunks,
      mimeType: preferredMime,
      naturalWidth,
      naturalHeight,
      coordWidth,
      coordHeight,
      byteLength: Math.round((base64.length * 3) / 4),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function reassembleChunksToObjectUrl(
  cacheKey: string,
  chunks: string[],
  mimeType: string,
): string {
  const existing = resolvedBlobCache.get(cacheKey);
  if (existing) return existing;

  const fullBase64 = chunks.join('');
  const binary = atob(fullBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'image/jpeg' });
  const url = URL.createObjectURL(blob);
  resolvedBlobCache.set(cacheKey, url);
  return url;
}

export function getCachedMapBlobUrl(cacheKey: string): string | null {
  return resolvedBlobCache.get(cacheKey) || null;
}

export function getExternalImageNaturalSize(
  imageUrl: string,
): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
}

export const MAX_MARKER_IMAGE_LENGTH = 120000;

export function validateMarkerImageUrl(
  rawUrl: string,
): { valid: boolean; normalized: string; error?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }

  if (trimmed.includes('..') || /^(javascript|vbscript|file):/i.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      error: 'Unsafe image URI is not allowed.',
    };
  }

  if (/^data:image\/(jpeg|jpg|png|webp);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) {
    if (trimmed.length > MAX_MARKER_IMAGE_LENGTH) {
      return {
        valid: false,
        normalized: '',
        error: 'Compressed preview image exceeds size limit.',
      };
    }
    return { valid: true, normalized: trimmed };
  }

  const extCheck = validateExternalMapUrl(trimmed, false);
  if (!extCheck.valid) {
    return {
      valid: false,
      normalized: '',
      error: extCheck.error || 'Use an https:// image URL or upload a preview.',
    };
  }
  return { valid: true, normalized: extCheck.normalized };
}

export async function prepareMarkerThumbnailImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selected file is not an image.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const naturalWidth = img.naturalWidth || 640;
    const naturalHeight = img.naturalHeight || 480;
    const maxDim = 640;
    const scale = Math.min(1, maxDim / Math.max(naturalWidth, naturalHeight));
    const targetW = Math.max(80, Math.round(naturalWidth * scale));
    const targetH = Math.max(80, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas is unavailable.');
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const tryWebp = canvas.toDataURL('image/webp', 0.8);
    const mimeType = tryWebp.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';
    let quality = 0.82;
    let dataUrl = canvas.toDataURL(mimeType, quality);
    while (dataUrl.length > MAX_MARKER_IMAGE_LENGTH && quality > 0.35) {
      quality -= 0.1;
      dataUrl = canvas.toDataURL(mimeType, quality);
    }

    if (dataUrl.length > MAX_MARKER_IMAGE_LENGTH && mimeType === 'image/webp') {
      quality = 0.72;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
      while (dataUrl.length > MAX_MARKER_IMAGE_LENGTH && quality > 0.35) {
        quality -= 0.1;
        dataUrl = canvas.toDataURL('image/jpeg', quality);
      }
    }

    if (dataUrl.length > MAX_MARKER_IMAGE_LENGTH) {
      throw new Error('Image is still too large after compression.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function sanitizeBackupSources(rawList: unknown): MapBackupSource[] {
  if (!Array.isArray(rawList)) return [];
  const out: MapBackupSource[] = [];
  const seen = new Set<string>();

  for (const item of rawList.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Partial<MapBackupSource>;
    const kind: MapBackupSourceType =
      candidate.sourceType === 'xyz_tiles' || candidate.sourceType === 'iframe_embed'
        ? candidate.sourceType
        : 'image_url';
    const rawUrl = typeof candidate.sourceUrl === 'string' ? candidate.sourceUrl.trim() : '';
    if (!rawUrl) continue;

    const check =
      kind === 'iframe_embed'
        ? validateIframeEmbedUrl(rawUrl)
        : validateExternalMapUrl(rawUrl, kind === 'xyz_tiles');

    if (!check.valid || !check.normalized) continue;
    const dedupKey = `${kind}:${check.normalized}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    out.push({
      sourceType: kind,
      sourceUrl: check.normalized,
      ...(typeof candidate.label === 'string' && candidate.label.trim()
        ? { label: candidate.label.trim().slice(0, 60) }
        : {}),
    });
  }
  return out;
}

export function probeImageSource(url: string, timeoutMs = 2500): Promise<boolean> {
  if (!url) return Promise.resolve(false);
  if (typeof Image === 'undefined') {
    return Promise.resolve(validateExternalMapUrl(url, false).valid || url.startsWith('data:') || url.startsWith('blob:'));
  }
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(false);
      }
    }, timeoutMs);

    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(img.naturalWidth > 0);
      }
    };
    img.onerror = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(false);
      }
    };
    img.src = url;
  });
}

export function normalizeXyzProbeUrl(templateUrl: string): string {
  return templateUrl
    .replace(/\{s\}/g, 'a')
    .replace(/\{z\}/g, '0')
    .replace(/\{x\}/g, '0')
    .replace(/\{y\}/g, '0');
}

export function probeXyzTileSource(templateUrl: string, timeoutMs = 2500): Promise<boolean> {
  const check = validateExternalMapUrl(templateUrl, true);
  if (!check.valid) return Promise.resolve(false);
  return probeImageSource(normalizeXyzProbeUrl(check.normalized), timeoutMs);
}

/**
 * Strict pre-flight iframe probe: rejects HTTP 404/403, blocked CORS/X-Frame-Options,
 * or slow timeouts (> 2.5s) instead of falsely passing blind no-cors requests.
 */
export async function probeIframeSource(url: string, timeoutMs = 2500): Promise<boolean> {
  const check = validateIframeEmbedUrl(url);
  if (!check.valid) return false;
  if (typeof fetch !== 'function') return false;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetch(check.normalized, {
      method: 'HEAD',
      mode: 'cors',
      cache: 'no-cache',
      ...(controller ? { signal: controller.signal } : {}),
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface ResolvedFallbackSource {
  sourceType: MapSourceType;
  sourceUrl: string;
  usedBackupIndex: number; // -1 = primary, 0+ = backup index
}

export async function resolveBestMapSourceWithFallback(
  mapConfig: ExploreMapConfig,
  resolveUrl: (raw: string) => string,
  primaryResolvedUrl?: string,
): Promise<ResolvedFallbackSource | null> {
  const candidates: Array<{ sourceType: MapSourceType; rawUrl: string; resolvedUrl: string; backupIdx: number }> = [];

  const primaryRaw = primaryResolvedUrl || mapConfig.sourceUrl || mapConfig.imageUrl || '';
  const primaryType: MapSourceType = mapConfig.sourceType || 'image_url';
  if (primaryRaw) {
    candidates.push({
      sourceType: primaryType,
      rawUrl: primaryRaw,
      resolvedUrl: primaryType === 'uploaded_image' ? primaryRaw : resolveUrl(primaryRaw),
      backupIdx: -1,
    });
  }

  const backups = sanitizeBackupSources(mapConfig.backupSources || []);
  backups.forEach((b, idx) => {
    candidates.push({
      sourceType: b.sourceType,
      rawUrl: b.sourceUrl,
      resolvedUrl: resolveUrl(b.sourceUrl),
      backupIdx: idx,
    });
  });

  for (const cand of candidates) {
    if (cand.sourceType === 'uploaded_image') {
      if (cand.resolvedUrl.startsWith('blob:') || cand.resolvedUrl.startsWith('data:')) {
        return {
          sourceType: 'uploaded_image',
          sourceUrl: cand.resolvedUrl,
          usedBackupIndex: cand.backupIdx,
        };
      }
      continue;
    }

    if (cand.sourceType === 'xyz_tiles') {
      const ok = await probeXyzTileSource(cand.resolvedUrl);
      if (ok) {
        return {
          sourceType: 'xyz_tiles',
          sourceUrl: cand.resolvedUrl,
          usedBackupIndex: cand.backupIdx,
        };
      }
      continue;
    }

    if (cand.sourceType === 'iframe_embed') {
      const ok = await probeIframeSource(cand.resolvedUrl);
      if (ok) {
        return {
          sourceType: 'iframe_embed',
          sourceUrl: cand.resolvedUrl,
          usedBackupIndex: cand.backupIdx,
        };
      }
      continue;
    }

    const ok = await probeImageSource(cand.resolvedUrl);
    if (ok) {
      return {
        sourceType: 'image_url',
        sourceUrl: cand.resolvedUrl,
        usedBackupIndex: cand.backupIdx,
      };
    }
  }

  return null;
}


