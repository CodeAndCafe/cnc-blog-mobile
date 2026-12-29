import { useEffect, type MutableRefObject } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import {
  flushPendingShellEvents,
  type BootPendingQueues,
} from '../../../android-web-shell/src/shell/useAndroidBootLifecycle';
import { BUNDLE_PATH, extractPreviewErrorMessage, type BundleStatus } from './previewBoot';

export function usePreviewBoot(params: {
  reloadKey: number;
  lynxViewRef: MutableRefObject<LynxViewElement | null>;
  lynxReadyRef: MutableRefObject<boolean>;
  callReadyRef: MutableRefObject<boolean>;
  keyboardMetricsRef: MutableRefObject<{ heightDp: number; visible: boolean; measured: boolean }>;
  maxViewportHeightRef: MutableRefObject<number>;
  lastViewportHeightRef: MutableRefObject<number>;
  lastViewportWidthRef: MutableRefObject<number>;
  queues: BootPendingQueues;
  setStatus: (status: BundleStatus) => void;
  setStatusDetail: (detail: string) => void;
}): void {
  const {
    reloadKey,
    lynxViewRef,
    lynxReadyRef,
    callReadyRef,
    keyboardMetricsRef,
    maxViewportHeightRef,
    lastViewportHeightRef,
    lastViewportWidthRef,
    queues,
    setStatus,
    setStatusDetail,
  } = params;

  useEffect(() => {
    const el = lynxViewRef.current;
    if (!el) return;

    lynxReadyRef.current = false;
    callReadyRef.current = false;
    setStatus('loading');
    setStatusDetail('Loading /main.web.bundle...');

    let observer: MutationObserver | null = null;
    let pollTimer: number | null = null;
    let fallbackTimer: number | null = null;

    const flushPendingEvents = () => {
      if (lynxReadyRef.current) return;
      lynxReadyRef.current = true;
      flushPendingShellEvents(lynxViewRef.current, queues);
      if (keyboardMetricsRef.current.heightDp > 0 || keyboardMetricsRef.current.visible) {
        lynxViewRef.current?.sendGlobalEvent('keyboardMetricsChanged', [
          {
            ...keyboardMetricsRef.current,
            viewportHeight: maxViewportHeightRef.current || lastViewportHeightRef.current,
            viewportWidth: lastViewportWidthRef.current,
          },
        ]);
      }
      observer?.disconnect();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
    };

    const hasRenderedContent = (): boolean => {
      const sr = el.shadowRoot;
      if (!sr) return false;
      const hasCompiledStyles =
        (Array.isArray(sr.adoptedStyleSheets) && sr.adoptedStyleSheets.length > 0) ||
        Array.from(sr.querySelectorAll('style')).some(
          (styleEl) => (styleEl.textContent?.length ?? 0) > 100,
        );
      if (!hasCompiledStyles) return false;
      const shell = sr.querySelector('.app-shell') ?? sr.querySelector('[part="page"] > *');
      if (!shell) return false;
      const rect = shell.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const attachShadowObserver = () => {
      if (lynxReadyRef.current) return;
      if (hasRenderedContent()) {
        flushPendingEvents();
        return;
      }
      if (el.shadowRoot && !observer) {
        observer = new MutationObserver(() => {
          if (hasRenderedContent()) flushPendingEvents();
        });
        observer.observe(el.shadowRoot, { childList: true, subtree: true });
      }
    };

    const handleError = (evt: Event) => {
      setStatus('error');
      setStatusDetail(extractPreviewErrorMessage(evt));
    };

    el.addEventListener('error', handleError);
    attachShadowObserver();
    pollTimer = window.setInterval(() => attachShadowObserver(), 60);
    fallbackTimer = window.setTimeout(() => {
      if (!lynxReadyRef.current && el.shadowRoot) flushPendingEvents();
    }, 2500);

    let cancelled = false;
    fetch(BUNDLE_PATH, { method: 'HEAD' })
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setStatus('ready');
          const sizeBytes = Number(res.headers.get('content-length') || 0);
          const kbLabel = sizeBytes > 0 ? ` (${(sizeBytes / 1024).toFixed(1)} kB)` : '';
          setStatusDetail(`main.web.bundle${kbLabel}`);
        } else {
          setStatus('error');
          setStatusDetail(`HTTP ${res.status} loading /main.web.bundle. Run npm run build.`);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : 'Network error';
        setStatus('error');
        setStatusDetail(`Failed to fetch /main.web.bundle (${msg})`);
      });

    return () => {
      cancelled = true;
      el.removeEventListener('error', handleError);
      observer?.disconnect();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
    };
  }, [
    callReadyRef,
    keyboardMetricsRef,
    lastViewportHeightRef,
    lastViewportWidthRef,
    lynxReadyRef,
    lynxViewRef,
    maxViewportHeightRef,
    queues,
    reloadKey,
    setStatus,
    setStatusDetail,
  ]);
}
