import { useEffect, type MutableRefObject } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import type { KeyboardMetricsSnapshot } from '../../../android-web-shell/src/shell/shellTypes';
import {
  flushPendingShellEvents,
  type BootPendingQueues,
} from '../../../android-web-shell/src/shell/useAndroidBootLifecycle';
import { BUNDLE_PATH, extractPreviewErrorMessage, type BundleStatus } from './previewBoot';

export function hasPreviewShadowCompiledStyles(sr: ShadowRoot): boolean {
  return (
    (Array.isArray(sr.adoptedStyleSheets) && sr.adoptedStyleSheets.length > 0) ||
    Array.from(sr.querySelectorAll('style')).some(
      (styleEl) => (styleEl.textContent?.length ?? 0) > 100,
    )
  );
}

export function usePreviewBoot(params: {
  reloadKey: number;
  lynxViewRef: MutableRefObject<LynxViewElement | null>;
  lynxReadyRef: MutableRefObject<boolean>;
  btsReadyRef: MutableRefObject<boolean>;
  callReadyRef: MutableRefObject<boolean>;
  checkReadyRef: MutableRefObject<(() => void) | null>;
  keyboardMetricsRef: MutableRefObject<KeyboardMetricsSnapshot>;
  maxViewportHeightRef: MutableRefObject<number>;
  lastViewportHeightRef: MutableRefObject<number>;
  lastViewportWidthRef: MutableRefObject<number>;
  queues: BootPendingQueues;
  setStatus: (status: BundleStatus) => void;
  setStatusDetail: (detail: string) => void;
  setViewportReady: (ready: boolean) => void;
  setCurtainMounted: (mounted: boolean) => void;
}): void {
  const {
    reloadKey,
    lynxViewRef,
    lynxReadyRef,
    btsReadyRef,
    callReadyRef,
    checkReadyRef,
    keyboardMetricsRef,
    maxViewportHeightRef,
    lastViewportHeightRef,
    lastViewportWidthRef,
    queues,
    setStatus,
    setStatusDetail,
    setViewportReady,
    setCurtainMounted,
  } = params;

  useEffect(() => {
    const el = lynxViewRef.current;
    if (!el) return;

    lynxReadyRef.current = false;
    btsReadyRef.current = false;
    callReadyRef.current = false;
    setViewportReady(false);
    setCurtainMounted(true);
    setStatus('loading');
    setStatusDetail('Loading /main.web.bundle...');

    let settled = false;
    let cancelled = false;
    let bundleKbLabel = '';
    let observer: MutationObserver | null = null;
    let pollTimer: number | null = null;
    let btsFallbackTimer: number | null = null;
    let fallbackTimer: number | null = null;
    let hardFailsafeTimer: number | null = null;
    let curtainUnmountTimer: number | null = null;
    let readyRafId: number | null = null;

    const clearBootPoll = () => {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const cancelScheduledReady = () => {
      if (readyRafId !== null) {
        window.cancelAnimationFrame(readyRafId);
        readyRafId = null;
      }
    };

    const clearTimers = () => {
      observer?.disconnect();
      clearBootPoll();
      if (btsFallbackTimer !== null) window.clearTimeout(btsFallbackTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      if (hardFailsafeTimer !== null) window.clearTimeout(hardFailsafeTimer);
      cancelScheduledReady();
    };

    const markReady = () => {
      if (settled) return;
      settled = true;
      lynxReadyRef.current = true;
      checkReadyRef.current = null;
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

      setStatus('ready');
      setStatusDetail(`main.web.bundle${bundleKbLabel}`);
      setViewportReady(true);

      const prefersReduced =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced) {
        setCurtainMounted(false);
      } else {
        curtainUnmountTimer = window.setTimeout(() => setCurtainMounted(false), 210);
      }
      clearTimers();
    };

    const hasRenderedContent = (allowWithoutBts = false): boolean => {
      const sr = el.shadowRoot;
      if (!sr) return false;
      if (!hasPreviewShadowCompiledStyles(sr)) return false;

      const shadowLinks = Array.from(sr.querySelectorAll('link[rel="stylesheet"]'));
      if (shadowLinks.some((link) => !(link as HTMLLinkElement).sheet)) {
        return false;
      }

      const shell = sr.querySelector('.app-shell') ?? sr.querySelector('[part="page"] > *');
      if (!shell) return false;
      const rect = shell.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;

      const hasPaintedChildren =
        shell.childElementCount > 0 &&
        ((shell.textContent?.trim().length ?? 0) > 0 ||
          Array.from(
            shell.querySelectorAll('.header-bar, .app-main > *, .bottom-tab-bar, .skeleton-block'),
          ).some((child) => {
            const cr = child.getBoundingClientRect();
            return cr.width > 0 && cr.height > 0;
          }));
      if (!hasPaintedChildren) return false;

      if (!allowWithoutBts && !btsReadyRef.current) {
        if (btsFallbackTimer === null) {
          btsFallbackTimer = window.setTimeout(() => {
            if (!settled && hasRenderedContent(true)) {
              markReady();
            }
          }, 1400);
        }
        return false;
      }
      return true;
    };

    const scheduleMarkReady = () => {
      if (settled || readyRafId !== null) return;
      clearBootPoll();
      if (typeof window.requestAnimationFrame === 'function') {
        readyRafId = window.requestAnimationFrame(() => {
          readyRafId = null;
          if (settled || !hasRenderedContent()) return;
          markReady();
        });
      } else {
        markReady();
      }
    };

    const markError = (msg: string) => {
      settled = true;
      checkReadyRef.current = null;
      setStatus('error');
      setStatusDetail(msg);
      setViewportReady(false);
      setCurtainMounted(false);
      if (curtainUnmountTimer !== null) window.clearTimeout(curtainUnmountTimer);
      clearTimers();
    };

    const attachShadowObserver = () => {
      if (settled) return;
      if (hasRenderedContent()) {
        scheduleMarkReady();
        return;
      }
      if (el.shadowRoot && !observer) {
        observer = new MutationObserver(() => {
          if (hasRenderedContent()) scheduleMarkReady();
        });
        observer.observe(el.shadowRoot, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['style', 'class'],
        });
      }
    };

    checkReadyRef.current = () => {
      if (btsReadyRef.current) {
        clearBootPoll();
      }
      attachShadowObserver();
    };

    const handleError = (evt: Event) => {
      markError(extractPreviewErrorMessage(evt));
    };

    el.addEventListener('error', handleError);
    attachShadowObserver();
    pollTimer = window.setInterval(() => attachShadowObserver(), 50);
    fallbackTimer = window.setTimeout(() => {
      if (!settled && hasRenderedContent(true)) {
        markReady();
      }
    }, 2600);
    hardFailsafeTimer = window.setTimeout(() => {
      if (!settled && el.shadowRoot) {
        const shell =
          el.shadowRoot.querySelector('.app-shell') ??
          el.shadowRoot.querySelector('[part="page"] > *');
        if (shell) {
          markReady();
        }
      }
    }, 10000);

    fetch(BUNDLE_PATH, { method: 'HEAD' })
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          const sizeBytes = Number(res.headers.get('content-length') || 0);
          bundleKbLabel = sizeBytes > 0 ? ` (${(sizeBytes / 1024).toFixed(1)} kB)` : '';
          if (settled) {
            setStatusDetail(`main.web.bundle${bundleKbLabel}`);
          }
        } else {
          markError(`HTTP ${res.status} loading /main.web.bundle. Run npm run build.`);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : 'Network error';
        markError(`Failed to fetch /main.web.bundle (${msg})`);
      });

    return () => {
      cancelled = true;
      checkReadyRef.current = null;
      el.removeEventListener('error', handleError);
      if (curtainUnmountTimer !== null) window.clearTimeout(curtainUnmountTimer);
      clearTimers();
    };
  }, [
    btsReadyRef,
    callReadyRef,
    checkReadyRef,
    keyboardMetricsRef,
    lastViewportHeightRef,
    lastViewportWidthRef,
    lynxReadyRef,
    lynxViewRef,
    maxViewportHeightRef,
    queues,
    reloadKey,
    setCurtainMounted,
    setStatus,
    setStatusDetail,
    setViewportReady,
  ]);
}
