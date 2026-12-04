import React, { useEffect, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { AdsConfig, AdBannerPlacement } from '../types/multigame';
import { validateMarkerImageUrl } from '../services/mapImageService';
import { resolveRelativeAssetUrl } from '../services/staticDataService';

declare global {
  interface Window {
    adsbygoogle?: Array<Record<string, unknown>>;
  }
}

interface AdBannerBarProps {
  config: AdsConfig;
  variant: AdBannerPlacement;
  lang: 'en' | 'ar';
  dismissed?: boolean;
  onDismiss?: () => void;
}

function isSafeTargetHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^\.\/[a-zA-Z0-9_\-./?=&#%]+$/.test(trimmed) && !trimmed.includes('..')) {
    return resolveRelativeAssetUrl(trimmed);
  }
  return null;
}

export const AdBannerBar: React.FC<AdBannerBarProps> = ({
  config,
  variant,
  lang,
  dismissed = false,
  onDismiss,
}) => {
  const isAr = lang === 'ar';
  const [imgFailed, setImgFailed] = useState(false);

  const isAdSense =
    config.mode === 'adsense' &&
    /^ca-pub-\d{8,20}$/.test(config.adClient) &&
    /^\d{4,20}$/.test(config.adSlot);

  const validImageSrc = React.useMemo(() => {
    if (!config.imageUrl) return null;
    const check = validateMarkerImageUrl(config.imageUrl);
    if (!check.valid || !check.normalized) return null;
    return check.normalized.startsWith('./')
      ? resolveRelativeAssetUrl(check.normalized)
      : check.normalized;
  }, [config.imageUrl]);

  const safeHref = React.useMemo(() => isSafeTargetHref(config.linkUrl), [config.linkUrl]);

  useEffect(() => {
    setImgFailed(false);
  }, [config.imageUrl]);

  useEffect(() => {
    if (!config.enabled || dismissed || config.placement !== variant || !isAdSense) return;
    try {
      const existingScript = document.querySelector(
        'script[data-adsense-client]',
      ) as HTMLScriptElement | null;
      if (!existingScript) {
        const script = document.createElement('script');
        script.async = true;
        script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(
          config.adClient,
        )}`;
        script.crossOrigin = 'anonymous';
        script.dataset.adsenseClient = config.adClient;
        document.head.appendChild(script);
      }
      window.adsbygoogle = window.adsbygoogle || [];
      window.adsbygoogle.push({});
    } catch {
      // Ignore AdSense blocked / adblocker exceptions cleanly
    }
  }, [config.enabled, config.placement, config.adClient, config.adSlot, dismissed, variant, isAdSense]);

  if (!config.enabled || dismissed || config.placement !== variant) {
    return null;
  }

  const isHub = variant === 'game_hub';

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className={
        isHub
          ? 'rounded-2xl bg-slate-900/80 border border-white/10 p-3 flex items-center justify-between gap-3'
          : 'w-full bg-[#090e16]/95 border-white/10 px-3 py-1.5 flex items-center justify-between gap-3 shrink-0 z-[1040] ' +
            (variant === 'top_strip' ? 'border-b' : 'border-t')
      }
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 shrink-0">
          {isAr ? 'إعلان' : 'Ad'}
        </span>

        {isAdSense ? (
          <div className="flex-1 min-w-0 max-h-[56px] overflow-hidden flex items-center">
            <ins
              className="adsbygoogle block w-full"
              style={{ display: 'block', minHeight: '44px', maxHeight: '56px' }}
              data-ad-client={config.adClient}
              data-ad-slot={config.adSlot}
              data-ad-format="horizontal"
              data-full-width-responsive="true"
            />
          </div>
        ) : (
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {validImageSrc && !imgFailed && (
              <img
                src={validImageSrc}
                alt={config.title || (isAr ? 'بانر إعلاني' : 'Sponsored banner')}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-9 sm:h-11 max-w-[180px] sm:max-w-[260px] object-cover rounded-lg border border-white/10 shrink-0"
              />
            )}
            <div className="min-w-0 flex-1">
              {safeHref ? (
                <a
                  href={safeHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-semibold text-slate-100 hover:text-amber-300 inline-flex items-center gap-1.5 truncate max-w-full"
                >
                  <span className="truncate">
                    {config.title || (isAr ? 'عرض المحتوى الموصى به' : 'Sponsored Content')}
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                </a>
              ) : (
                <span className="text-xs font-semibold text-slate-200 truncate block">
                  {config.title || (isAr ? 'مساحة إعلانية' : 'Sponsored Space')}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={isAr ? 'إخفاء الإعلان' : 'Dismiss ad'}
          className="min-w-[34px] min-h-[34px] rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};
