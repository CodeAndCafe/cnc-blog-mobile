import { useEffect } from '@lynx-js/react';

import type { ChatStreamSubscription } from '../../api/callsAndStream';
import { sendPresenceHeartbeat } from '../../api/chatActions';
import { extractForegroundFlagFromPayload, getGlobalEventEmitter } from './bootHelpers';
import { PRESENCE_HEARTBEAT_INTERVAL_MS, type SystemThemeWindowLike } from './types';

export interface UseAppPresenceAndResumeParams {
  token: string | null;
  tokenRef: { current: string | null };
  startupReady: boolean;
  presenceSessionIdRef: { current: string };
  isForegroundRef: { current: boolean };
  hasSentActivePresenceRef: { current: boolean };
  chatStreamSubRef: { current: ChatStreamSubscription | null };
  lastAppResumedSyncRef: { current: number };
  chatListErrorRef: { current: string | null };
  callResyncListenersRef: { current: Set<() => void> };
  loadChatConversations: (activeToken: string, options?: { force?: boolean }) => Promise<void>;
}

export function useAppPresenceAndResume({
  token,
  tokenRef,
  startupReady,
  presenceSessionIdRef,
  isForegroundRef,
  hasSentActivePresenceRef,
  chatStreamSubRef,
  lastAppResumedSyncRef,
  chatListErrorRef,
  callResyncListenersRef,
  loadChatConversations,
}: UseAppPresenceAndResumeParams) {
  useEffect(() => {
    if (!token) {
      hasSentActivePresenceRef.current = false;
      return;
    }
    if (!startupReady) {
      return;
    }

    let disposed = false;
    const sessionId = presenceSessionIdRef.current;

    const sendHeartbeat = (active: boolean) => {
      if (disposed || tokenRef.current !== token) {
        return;
      }
      hasSentActivePresenceRef.current = active;
      void sendPresenceHeartbeat(sessionId, active, token, {
        keepalive: !active,
        client: 'mobile',
      }).catch(() => {});
    };

    const handleForegroundChanged = (nextForeground: boolean) => {
      const wasForeground = isForegroundRef.current;
      isForegroundRef.current = nextForeground;
      if (nextForeground) {
        sendHeartbeat(true);
      } else if (wasForeground || hasSentActivePresenceRef.current) {
        sendHeartbeat(false);
      }
    };

    if (typeof document !== 'undefined' && typeof document.visibilityState === 'string') {
      isForegroundRef.current = document.visibilityState !== 'hidden';
    }
    if (isForegroundRef.current) {
      sendHeartbeat(true);
    }

    const heartbeatTimer = setInterval(() => {
      if (!disposed && isForegroundRef.current && tokenRef.current === token) {
        sendHeartbeat(true);
      }
    }, PRESENCE_HEARTBEAT_INTERVAL_MS);

    const cleanups: Array<() => void> = [];
    const emitter = getGlobalEventEmitter();
    if (emitter && typeof emitter.addListener === 'function') {
      const onForegroundEvent = (...args: unknown[]) => {
        const parsed = extractForegroundFlagFromPayload(args[0]);
        if (parsed !== null) {
          handleForegroundChanged(parsed);
        }
      };
      emitter.addListener('appForegroundChanged', onForegroundEvent);
      cleanups.push(() => {
        try {
          emitter.removeListener?.('appForegroundChanged', onForegroundEvent);
        } catch {}
      });
    }

    try {
      const win =
        typeof window !== 'undefined' ? (window as unknown as SystemThemeWindowLike) : undefined;
      if (win) {
        const previousHook = win.__cncAppForegroundChanged;
        const wrappedHook = (isForeground: boolean) => {
          handleForegroundChanged(Boolean(isForeground));
          if (typeof previousHook === 'function') {
            previousHook(isForeground);
          }
        };
        win.__cncAppForegroundChanged = wrappedHook;
        cleanups.push(() => {
          if (win.__cncAppForegroundChanged === wrappedHook) {
            if (previousHook) {
              win.__cncAppForegroundChanged = previousHook;
            } else {
              delete win.__cncAppForegroundChanged;
            }
          }
        });
      }

      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        const onVisibility = () => {
          handleForegroundChanged(document.visibilityState === 'visible');
        };
        document.addEventListener('visibilitychange', onVisibility);
        cleanups.push(() => {
          document.removeEventListener('visibilitychange', onVisibility);
        });
      }

      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        const onPageHide = () => {
          handleForegroundChanged(false);
        };
        window.addEventListener('pagehide', onPageHide);
        cleanups.push(() => {
          window.removeEventListener('pagehide', onPageHide);
        });
      }
    } catch {}

    return () => {
      disposed = true;
      clearInterval(heartbeatTimer);
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {}
      }
    };
  }, [
    hasSentActivePresenceRef,
    isForegroundRef,
    presenceSessionIdRef,
    startupReady,
    token,
    tokenRef,
  ]);

  useEffect(() => {
    const handleAppResumed = () => {
      const now = Date.now();
      if (now - lastAppResumedSyncRef.current < 800) {
        return;
      }
      lastAppResumedSyncRef.current = now;
      const activeToken = tokenRef.current;
      if (!activeToken) {
        return;
      }
      chatStreamSubRef.current?.reconnect();
      for (const listener of Array.from(callResyncListenersRef.current)) {
        try {
          listener();
        } catch {}
      }
      if (chatListErrorRef.current !== null) {
        void loadChatConversations(activeToken, { force: true });
      }
    };

    const emitter = getGlobalEventEmitter();
    if (emitter && typeof emitter.addListener === 'function') {
      emitter.addListener('appResumed', handleAppResumed);
    }

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        handleAppResumed();
      }
    };
    const handleOnline = () => {
      handleAppResumed();
    };
    try {
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('online', handleOnline);
      }
    } catch {}

    return () => {
      try {
        emitter?.removeListener?.('appResumed', handleAppResumed);
      } catch {}
      try {
        if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
          document.removeEventListener('visibilitychange', handleVisibilityChange);
        }
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
          window.removeEventListener('online', handleOnline);
        }
      } catch {}
    };
  }, [
    callResyncListenersRef,
    chatListErrorRef,
    chatStreamSubRef,
    lastAppResumedSyncRef,
    loadChatConversations,
    tokenRef,
  ]);
}
