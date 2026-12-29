import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type TouchEvent,
} from 'react';
import {
  resolveAuthenticatedInlineUrl,
  type MediaViewerItem,
  type MediaViewerLocaleCode,
  type MediaViewerState,
} from './mediaBridgeTypes';
import './MediaViewerOverlay.css';

export interface MediaViewerOverlayProps {
  state: MediaViewerState | null;
  onClose: () => void;
  onDownload: (item: MediaViewerItem) => Promise<{ ok: boolean; error?: string }>;
  containerMode?: 'viewport' | 'contained';
  safeAreaTop?: number;
  safeAreaBottom?: number;
}

interface MediaViewerCopy {
  close: string;
  download: string;
  downloading: string;
  downloadStarted: string;
  downloadError: string;
  zoomIn: string;
  zoomOut: string;
  prev: string;
  next: string;
  loadErrorImage: string;
  loadErrorVideo: string;
  retry: string;
  viewerLabel: string;
}

const COPY_BY_LOCALE: Record<MediaViewerLocaleCode, MediaViewerCopy> = {
  vi: {
    close: 'Đóng',
    download: 'Tải xuống',
    downloading: 'Đang tải xuống...',
    downloadStarted: 'Đã bắt đầu tải xuống',
    downloadError: 'Không tải được tệp xuống',
    zoomIn: 'Phóng to 2x',
    zoomOut: 'Thu về 1x',
    prev: 'Trước',
    next: 'Tiếp',
    loadErrorImage: 'Không tải được ảnh này',
    loadErrorVideo: 'Không phát được video này',
    retry: 'Thử lại',
    viewerLabel: 'Trình xem ảnh và video',
  },
  en: {
    close: 'Close',
    download: 'Download',
    downloading: 'Downloading...',
    downloadStarted: 'Download started',
    downloadError: 'Could not download file',
    zoomIn: 'Zoom 2x',
    zoomOut: 'Reset 1x',
    prev: 'Previous',
    next: 'Next',
    loadErrorImage: 'Could not load this photo',
    loadErrorVideo: 'Could not play this video',
    retry: 'Retry',
    viewerLabel: 'Media viewer',
  },
  ja: {
    close: '閉じる',
    download: 'ダウンロード',
    downloading: 'ダウンロード中...',
    downloadStarted: 'ダウンロードを開始しました',
    downloadError: 'ファイルをダウンロードできませんでした',
    zoomIn: '2倍に拡大',
    zoomOut: '1倍に戻す',
    prev: '前へ',
    next: '次へ',
    loadErrorImage: '画像を読み込めませんでした',
    loadErrorVideo: '動画を再生できませんでした',
    retry: '再試行',
    viewerLabel: 'メディアビューアー',
  },
};

function formatMediaSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const MAX_VIDEO_BLOB_FALLBACK_BYTES = 52_428_800;

function CloseIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M18 6L6 18M6 6l12 12"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 3.75v11.5M7.5 11.25L12 15.75l4.5-4.5M4.25 16.75v2a1.75 1.75 0 0 0 1.75 1.75h12a1.75 1.75 0 0 0 1.75-1.75v-2"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronLeftIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M15 18l-6-6 6-6"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M9 18l6-6-6-6"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PlayBadgeIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M7.5 5.25L19 12L7.5 18.75V5.25Z" />
    </svg>
  );
}

export function MediaViewerOverlay({
  state,
  onClose,
  onDownload,
  containerMode = 'viewport',
  safeAreaTop = 0,
  safeAreaBottom = 0,
}: MediaViewerOverlayProps) {
  const [prevState, setPrevState] = useState<MediaViewerState | null>(state);
  const [activeIndex, setActiveIndex] = useState<number>(() =>
    state && state.items.length > 0
      ? Math.max(0, Math.min(state.initialIndex, state.items.length - 1))
      : 0,
  );
  const [retryKey, setRetryKey] = useState<number>(0);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [zoomedKey, setZoomedKey] = useState<string | null>(null);
  const [blobVideoFallback, setBlobVideoFallback] = useState<{ key: string; url: string } | null>(
    null,
  );
  const [downloading, setDownloading] = useState<boolean>(false);
  const [toast, setToast] = useState<{ text: string; isError: boolean } | null>(null);

  if (state !== prevState) {
    setPrevState(state);
    setActiveIndex(
      state && state.items.length > 0
        ? Math.max(0, Math.min(state.initialIndex, state.items.length - 1))
        : 0,
    );
    setRetryKey(0);
    setLoadedKey(null);
    setErrorKey(null);
    setZoomedKey(null);
  }

  const imgRef = useRef<HTMLImageElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const blobFallbackAttemptedRef = useRef<Set<string>>(new Set());
  const blobFetchAbortRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastImageTapRef = useRef<number>(0);

  const clearToastTimer = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const showToast = useCallback(
    (text: string, isError = false, durationMs = 2400) => {
      clearToastTimer();
      setToast({ text, isError });
      if (durationMs > 0) {
        toastTimerRef.current = window.setTimeout(() => {
          toastTimerRef.current = null;
          setToast(null);
        }, durationMs);
      }
    },
    [clearToastTimer],
  );

  useEffect(() => {
    return () => {
      clearToastTimer();
    };
  }, [clearToastTimer]);

  // Clear transient download toast/busy state when opening or closing the viewer
  useEffect(() => {
    setDownloading(false);
    setToast(null);
    clearToastTimer();
  }, [state, clearToastTimer]);

  const items = state?.items ?? [];
  const totalCount = items.length;
  const safeIndex = totalCount > 0 ? Math.max(0, Math.min(activeIndex, totalCount - 1)) : 0;
  const activeItem: MediaViewerItem | null = totalCount > 0 ? items[safeIndex] : null;
  const copy = COPY_BY_LOCALE[state?.locale ?? 'vi'] ?? COPY_BY_LOCALE.vi;

  const mediaInstanceKey = activeItem
    ? `${activeItem.id}|${activeItem.inlineUrl}|${retryKey}`
    : '';
  const effectiveInlineUrl = activeItem ? resolveAuthenticatedInlineUrl(activeItem) : '';
  const activeVideoSrc =
    activeItem?.kind === 'video'
      ? blobVideoFallback && blobVideoFallback.key === mediaInstanceKey
        ? blobVideoFallback.url
        : effectiveInlineUrl
      : '';
  const mediaLoaded = Boolean(mediaInstanceKey) && loadedKey === mediaInstanceKey;
  const mediaError = Boolean(mediaInstanceKey) && errorKey === mediaInstanceKey;
  const zoomed = Boolean(mediaInstanceKey) && zoomedKey === mediaInstanceKey;

  useEffect(() => {
    return () => {
      if (blobVideoFallback?.url) {
        URL.revokeObjectURL(blobVideoFallback.url);
      }
    };
  }, [blobVideoFallback]);

  useEffect(() => {
    blobFetchAbortRef.current?.abort();
    blobFetchAbortRef.current = null;
    setBlobVideoFallback((prev) => (prev && prev.key === mediaInstanceKey ? prev : null));
  }, [mediaInstanceKey]);

  const handleVideoElementError = useCallback(() => {
    if (!activeItem || activeItem.kind !== 'video' || !mediaInstanceKey) {
      return;
    }
    const alreadyUsingBlob = blobVideoFallback?.key === mediaInstanceKey;
    const alreadyTried = blobFallbackAttemptedRef.current.has(mediaInstanceKey);
    const canTryBlobFallback =
      !alreadyUsingBlob &&
      !alreadyTried &&
      (activeItem.sizeBytes <= 0 || activeItem.sizeBytes <= MAX_VIDEO_BLOB_FALLBACK_BYTES);

    if (!canTryBlobFallback) {
      setLoadedKey((prev) => (prev === mediaInstanceKey ? null : prev));
      setErrorKey(mediaInstanceKey);
      return;
    }

    blobFallbackAttemptedRef.current.add(mediaInstanceKey);
    const fetchUrl = activeItem.token ? activeItem.downloadUrl || effectiveInlineUrl : effectiveInlineUrl;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    blobFetchAbortRef.current?.abort();
    blobFetchAbortRef.current = controller;

    const headers: Record<string, string> = {};
    if (activeItem.token) {
      headers.Authorization = `Bearer ${activeItem.token}`;
    }

    void fetch(fetchUrl, {
      method: 'GET',
      headers,
      ...(controller ? { signal: controller.signal } : {}),
    })
      .then((res) => {
        if (!res.ok) {
          throw new Error(`http_${res.status}`);
        }
        return res.blob();
      })
      .then((rawBlob) => {
        if (controller?.signal.aborted) {
          return;
        }
        const typedBlob =
          rawBlob.type || !activeItem.mimeType
            ? rawBlob
            : new Blob([rawBlob], { type: activeItem.mimeType });
        const objectUrl = URL.createObjectURL(typedBlob);
        setBlobVideoFallback({ key: mediaInstanceKey, url: objectUrl });
        setErrorKey((prev) => (prev === mediaInstanceKey ? null : prev));
      })
      .catch(() => {
        if (controller?.signal.aborted) {
          return;
        }
        setLoadedKey((prev) => (prev === mediaInstanceKey ? null : prev));
        setErrorKey(mediaInstanceKey);
      });
  }, [activeItem, blobVideoFallback, effectiveInlineUrl, mediaInstanceKey]);

  const syncCachedMediaReady = useCallback(
    (key: string) => {
      if (!key) return;
      const imgEl = imgRef.current;
      if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
        setLoadedKey(key);
        setErrorKey((prev) => (prev === key ? null : prev));
        return;
      }
      const videoEl = videoRef.current;
      if (videoEl && videoEl.readyState >= 2) {
        setLoadedKey(key);
        setErrorKey((prev) => (prev === key ? null : prev));
      }
    },
    [],
  );

  // Immediately mark already-cached <img> / <video> elements ready before first paint
  useLayoutEffect(() => {
    if (!mediaInstanceKey) {
      return;
    }
    syncCachedMediaReady(mediaInstanceKey);
  }, [mediaInstanceKey, syncCachedMediaReady]);

  const handleImageRef = useCallback(
    (el: HTMLImageElement | null) => {
      imgRef.current = el;
      if (el && mediaInstanceKey && el.complete && el.naturalWidth > 0) {
        setLoadedKey(mediaInstanceKey);
        setErrorKey((prev) => (prev === mediaInstanceKey ? null : prev));
      }
    },
    [mediaInstanceKey],
  );

  const handleVideoRef = useCallback(
    (el: HTMLVideoElement | null) => {
      videoRef.current = el;
      if (el && mediaInstanceKey && el.readyState >= 2) {
        setLoadedKey(mediaInstanceKey);
        setErrorKey((prev) => (prev === mediaInstanceKey ? null : prev));
      }
    },
    [mediaInstanceKey],
  );

  const toggleZoom = useCallback(() => {
    if (!mediaInstanceKey) return;
    setZoomedKey((prev) => (prev === mediaInstanceKey ? null : mediaInstanceKey));
  }, [mediaInstanceKey]);

  const goPrev = useCallback(() => {
    if (totalCount <= 1) return;
    setActiveIndex((prev) => (prev > 0 ? prev - 1 : prev));
  }, [totalCount]);

  const goNext = useCallback(() => {
    if (totalCount <= 1) return;
    setActiveIndex((prev) => (prev < totalCount - 1 ? prev + 1 : prev));
  }, [totalCount]);

  useEffect(() => {
    if (!state) return;
    const handleKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') {
        evt.preventDefault();
        onClose();
      } else if (evt.key === 'ArrowLeft') {
        evt.preventDefault();
        goPrev();
      } else if (evt.key === 'ArrowRight') {
        evt.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [state, onClose, goPrev, goNext]);

  const handleDownloadClick = useCallback(async () => {
    if (!activeItem || downloading) {
      return;
    }
    setDownloading(true);
    showToast(copy.downloading, false, 0);
    try {
      const result = await onDownload(activeItem);
      if (result.ok) {
        showToast(copy.downloadStarted, false, 2400);
      } else {
        showToast(copy.downloadError, true, 3000);
      }
    } catch {
      showToast(copy.downloadError, true, 3000);
    } finally {
      setDownloading(false);
    }
  }, [activeItem, downloading, onDownload, showToast, copy]);

  const handleRetry = useCallback(() => {
    blobFetchAbortRef.current?.abort();
    blobFetchAbortRef.current = null;
    setBlobVideoFallback(null);
    setErrorKey(null);
    setLoadedKey(null);
    setRetryKey((prev) => prev + 1);
  }, []);

  const handleImageTap = useCallback(
    (evt: MouseEvent<HTMLImageElement>) => {
      evt.stopPropagation();
      const now = Date.now();
      if (now - lastImageTapRef.current < 300) {
        lastImageTapRef.current = 0;
        toggleZoom();
      } else {
        lastImageTapRef.current = now;
      }
    },
    [toggleZoom],
  );

  const handleStageTouchStart = useCallback(
    (evt: TouchEvent<HTMLDivElement>) => {
      if (zoomed || totalCount <= 1 || evt.touches.length !== 1) {
        touchStartRef.current = null;
        return;
      }
      const touch = evt.touches[0];
      touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    },
    [zoomed, totalCount],
  );

  const handleStageTouchEnd = useCallback(
    (evt: TouchEvent<HTMLDivElement>) => {
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!start || zoomed || totalCount <= 1 || evt.changedTouches.length === 0) {
        return;
      }
      const touch = evt.changedTouches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        if (dx < 0) {
          goNext();
        } else {
          goPrev();
        }
      }
    },
    [zoomed, totalCount, goNext, goPrev],
  );

  const subtitle = useMemo(() => {
    if (!activeItem) return '';
    const sizeText = formatMediaSize(activeItem.sizeBytes);
    if (totalCount > 1) {
      const counter = `${safeIndex + 1} / ${totalCount}`;
      return sizeText ? `${counter} · ${sizeText}` : counter;
    }
    return sizeText;
  }, [activeItem, safeIndex, totalCount]);

  if (!state || !activeItem) {
    return null;
  }

  const rootStyle: CSSProperties = {
    '--mv-safe-top': `${Math.max(0, safeAreaTop)}px`,
    '--mv-safe-bottom': `${Math.max(0, safeAreaBottom)}px`,
  } as CSSProperties;

  const rootClassName =
    containerMode === 'contained' ? 'mv-root mv-root--contained' : 'mv-root';

  return (
    <div
      className={rootClassName}
      style={rootStyle}
      role="dialog"
      aria-modal="true"
      aria-label={copy.viewerLabel}
    >
      <header className="mv-topbar">
        <div className="mv-topbar-left">
          <button
            type="button"
            className="mv-icon-orb mv-close-btn"
            aria-label={copy.close}
            onClick={onClose}
          >
            <CloseIcon />
          </button>

          <div className="mv-meta">
            <div className="mv-filename" title={activeItem.fileName}>
              {activeItem.fileName}
            </div>
            {subtitle && <div className="mv-subtitle">{subtitle}</div>}
          </div>
        </div>

        <div className="mv-topbar-right">
          {activeItem.kind === 'image' && (
            <button
              type="button"
              className={zoomed ? 'mv-pill-btn mv-zoom-btn mv-zoom-btn--active' : 'mv-pill-btn mv-zoom-btn'}
              aria-label={zoomed ? copy.zoomOut : copy.zoomIn}
              onClick={toggleZoom}
            >
              {zoomed ? '2x' : '1x'}
            </button>
          )}

          <button
            type="button"
            className={downloading ? 'mv-download-btn mv-download-btn--busy' : 'mv-download-btn'}
            disabled={downloading}
            aria-label={copy.download}
            onClick={() => {
              void handleDownloadClick();
            }}
          >
            <DownloadIcon />
            <span className="mv-download-label">{copy.download}</span>
          </button>
        </div>
      </header>

      {toast && (
        <div
          className={toast.isError ? 'mv-toast mv-toast--error' : 'mv-toast'}
          role="status"
          aria-live="polite"
        >
          {toast.text}
        </div>
      )}

      <div
        className="mv-stage"
        onTouchStart={handleStageTouchStart}
        onTouchEnd={handleStageTouchEnd}
        onClick={(evt) => {
          if (evt.target === evt.currentTarget && !zoomed && activeItem.kind === 'image') {
            onClose();
          }
        }}
      >
        {!mediaLoaded && !mediaError && (
          <div className="mv-spinner-wrap" aria-hidden="true">
            <div className="mv-spinner" />
          </div>
        )}

        {mediaError ? (
          <div className="mv-error-card">
            <p className="mv-error-text">
              {activeItem.kind === 'video' ? copy.loadErrorVideo : copy.loadErrorImage}
            </p>
            <div className="mv-error-actions">
              <button type="button" className="mv-retry-btn" onClick={handleRetry}>
                {copy.retry}
              </button>
              <button
                type="button"
                className="mv-download-btn"
                onClick={() => {
                  void handleDownloadClick();
                }}
              >
                <DownloadIcon />
                <span>{copy.download}</span>
              </button>
            </div>
          </div>
        ) : activeItem.kind === 'video' ? (
          <div className="mv-video-frame" onClick={(evt) => evt.stopPropagation()}>
            <video
              key={`${mediaInstanceKey}|${activeVideoSrc}`}
              ref={handleVideoRef}
              src={activeVideoSrc}
              controls
              autoPlay
              playsInline
              preload="metadata"
              className="mv-video"
              onLoadedMetadata={() => {
                setLoadedKey(mediaInstanceKey);
                setErrorKey((prev) => (prev === mediaInstanceKey ? null : prev));
              }}
              onLoadedData={() => {
                setLoadedKey(mediaInstanceKey);
                setErrorKey((prev) => (prev === mediaInstanceKey ? null : prev));
              }}
              onCanPlay={() => {
                setLoadedKey(mediaInstanceKey);
                setErrorKey((prev) => (prev === mediaInstanceKey ? null : prev));
              }}
              onPlaying={() => {
                setLoadedKey(mediaInstanceKey);
                setErrorKey((prev) => (prev === mediaInstanceKey ? null : prev));
              }}
              onError={handleVideoElementError}
            />
          </div>
        ) : (
          <div className={zoomed ? 'mv-image-scroll mv-image-scroll--zoomed' : 'mv-image-scroll'}>
            <img
              key={mediaInstanceKey}
              ref={handleImageRef}
              src={effectiveInlineUrl}
              alt={activeItem.fileName}
              className={
                zoomed
                  ? 'mv-image mv-image--zoomed'
                  : mediaLoaded
                    ? 'mv-image mv-image--ready'
                    : 'mv-image'
              }
              onLoad={() => {
                setLoadedKey(mediaInstanceKey);
                setErrorKey((prev) => (prev === mediaInstanceKey ? null : prev));
              }}
              onError={() => {
                setLoadedKey((prev) => (prev === mediaInstanceKey ? null : prev));
                setErrorKey(mediaInstanceKey);
              }}
              onClick={handleImageTap}
            />
          </div>
        )}

        {totalCount > 1 && (
          <>
            <button
              type="button"
              className="mv-nav-btn mv-nav-btn--prev"
              disabled={safeIndex <= 0}
              aria-label={copy.prev}
              onClick={(evt) => {
                evt.stopPropagation();
                goPrev();
              }}
            >
              <ChevronLeftIcon />
            </button>
            <button
              type="button"
              className="mv-nav-btn mv-nav-btn--next"
              disabled={safeIndex >= totalCount - 1}
              aria-label={copy.next}
              onClick={(evt) => {
                evt.stopPropagation();
                goNext();
              }}
            >
              <ChevronRightIcon />
            </button>
          </>
        )}
      </div>

      {totalCount > 1 && (
        <footer className="mv-bottombar">
          {totalCount <= 10 ? (
            <div className="mv-thumbs-strip" role="tablist">
              {items.map((item, idx) => {
                const isActive = idx === safeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-label={item.fileName}
                    className={
                      isActive ? 'mv-thumb-btn mv-thumb-btn--active' : 'mv-thumb-btn'
                    }
                    onClick={() => setActiveIndex(idx)}
                  >
                    {item.kind === 'image' ? (
                      <img src={item.inlineUrl} alt="" className="mv-thumb-img" />
                    ) : (
                      <span className="mv-thumb-video">
                        <PlayBadgeIcon />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="mv-dots-strip">
              {items.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  aria-label={item.fileName}
                  className={idx === safeIndex ? 'mv-dot mv-dot--active' : 'mv-dot'}
                  onClick={() => setActiveIndex(idx)}
                />
              ))}
            </div>
          )}
        </footer>
      )}
    </div>
  );
}

export default MediaViewerOverlay;
