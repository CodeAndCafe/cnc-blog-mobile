import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from '@lynx-js/react';

import {
  ApiError,
  declineChatCall,
  endChatCall,
  getCallConfig,
  getConversationActiveCall,
  joinChatCall,
  leaveChatCall,
  listActiveCalls,
  startConversationCall,
} from '../api/client';
import type {
  CallContextValue,
  CallDeepLinkPayload,
  CallOpenInMainAppPayload,
  CallSessionPhase,
  CallType,
  ChatStreamPayload,
  IChatCall,
} from '../types/models';
import {
  useAuth,
  useCallBridgeCallbacks,
  useNavigation,
  useStartupServicesReady,
  useThemeLocale,
} from './AppContext';
import {
  INCOMING_RING_TIMEOUT_MS,
  MAIN_THREAD_CALL_CONTEXT,
  callBridgeBoolean,
  callBridgeFireAndForget,
  formatCallErrorText,
  getGlobalEventEmitter,
  isCallIncomingForUser,
  isLiveCallStatus,
  parseActionRequestedEvent,
  parseDeepLinkEvent,
  parseSessionStateEvent,
} from './call/helpers';

const CallContext = createContext<CallContextValue | null>(null);

export type { CallContextValue };

export interface CallProviderProps {
  children: ReactNode;
}

export function CallProvider({ children }: CallProviderProps) {
  if (__MAIN_THREAD__) {
    return (
      <CallContext.Provider value={MAIN_THREAD_CALL_CONTEXT}>{children}</CallContext.Provider>
    );
  }

  const auth = useAuth();
  const { theme, themePreset, locale, t } = useThemeLocale();
  const { isBubbleMode, openChat, navigateAuth } = useNavigation();
  const { subscribeCallEvents, subscribeCallResync } = useCallBridgeCallbacks();
  const startupServicesReady = useStartupServicesReady();

  const [callConfigured, setCallConfigured] = useState<boolean | null>(null);
  const [activeCallsByConversation, setActiveCallsByConversation] = useState<
    Record<string, IChatCall>
  >({});
  const [incomingCall, setIncomingCall] = useState<IChatCall | null>(null);
  const [activeCall, setActiveCall] = useState<IChatCall | null>(null);
  const [sessionPhase, setSessionPhase] = useState<CallSessionPhase>('idle');
  const [isMinimized, setIsMinimized] = useState<boolean>(false);
  const [callBusy, setCallBusy] = useState<boolean>(false);
  const [callError, setCallError] = useState<string | null>(null);

  const activeCallsRef = useRef<Record<string, IChatCall>>(activeCallsByConversation);
  activeCallsRef.current = activeCallsByConversation;
  const incomingCallRef = useRef<IChatCall | null>(incomingCall);
  incomingCallRef.current = incomingCall;
  const activeCallRef = useRef<IChatCall | null>(activeCall);
  activeCallRef.current = activeCall;
  const callBusyRef = useRef<boolean>(callBusy);
  callBusyRef.current = callBusy;
  const dismissedIncomingIdsRef = useRef<Set<string>>(new Set());
  const pendingDeepLinkRef = useRef<CallDeepLinkPayload | null>(null);
  const leavingCallIdsRef = useRef<Set<string>>(new Set());
  const callStateSeqRef = useRef<number>(0);
  const incomingAlertActiveRef = useRef<boolean>(false);

  const tokenRef = useRef<string | null>(auth.token);
  tokenRef.current = auth.token;
  const userIdRef = useRef<string | null>(auth.userId ?? auth.user?.id ?? null);
  userIdRef.current = auth.userId ?? auth.user?.id ?? null;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const themePresetRef = useRef(themePreset);
  themePresetRef.current = themePreset;
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const tRef = useRef(t);
  tRef.current = t;
  const isBubbleModeRef = useRef(isBubbleMode);
  isBubbleModeRef.current = isBubbleMode;

  const clearCallError = useCallback(() => {
    setCallError(null);
  }, []);

  const stopIncomingAlertNow = useCallback(() => {
    if (incomingAlertActiveRef.current) {
      incomingAlertActiveRef.current = false;
      callBridgeFireAndForget('call.setIncomingAlert', { active: false });
    }
  }, []);

  const formatCallApiError = useCallback(
    (err: unknown, fallbackKey: string): string => formatCallErrorText(err, fallbackKey, tRef.current),
    [],
  );

  const applyCallUpdate = useCallback((call: IChatCall | null | undefined, ended = false) => {
    if (!call || !call.id) {
      return;
    }
    callStateSeqRef.current += 1;
    const live = !ended && isLiveCallStatus(call.status);
    const convId = call.conversationId;

    if (live && convId) {
      setActiveCallsByConversation((prev) => ({
        ...prev,
        [convId]: call,
      }));
    } else if (convId) {
      setActiveCallsByConversation((prev) => {
        const existing = prev[convId];
        if (!existing || (existing.id && existing.id !== call.id)) {
          return prev;
        }
        const next = { ...prev };
        delete next[convId];
        return next;
      });
    }

    const currentActive = activeCallRef.current;
    if (currentActive && currentActive.id === call.id) {
      if (live) {
        activeCallRef.current = call;
        setActiveCall(call);
        callBridgeFireAndForget('call.updateState', { call });
      } else {
        activeCallRef.current = null;
        setActiveCall(null);
        setSessionPhase('idle');
        setIsMinimized(false);
        callBridgeFireAndForget('call.updateState', { call });
        callBridgeFireAndForget('call.endSession', {
          callId: call.id,
          reason: call.endReason || call.status || 'ended',
        });
      }
      return;
    }

    const currentIncoming = incomingCallRef.current;
    if (!live) {
      if (currentIncoming && currentIncoming.id === call.id) {
        incomingCallRef.current = null;
        setIncomingCall(null);
      }
      return;
    }

    if (isBubbleModeRef.current) {
      return;
    }

    const myUserId = userIdRef.current;
    if (currentIncoming && currentIncoming.id === call.id) {
      if (isCallIncomingForUser(call, myUserId) && !dismissedIncomingIdsRef.current.has(call.id)) {
        incomingCallRef.current = call;
        setIncomingCall(call);
      } else {
        incomingCallRef.current = null;
        setIncomingCall(null);
      }
      return;
    }

    if (
      !currentActive &&
      isCallIncomingForUser(call, myUserId) &&
      !dismissedIncomingIdsRef.current.has(call.id)
    ) {
      incomingCallRef.current = call;
      setIncomingCall(call);
    }
  }, []);

  const refreshActiveCalls = useCallback(async (): Promise<void> => {
    const activeToken = tokenRef.current;
    if (!activeToken) {
      setActiveCallsByConversation({});
      return;
    }
    const requestSeq = ++callStateSeqRef.current;
    try {
      const res = await listActiveCalls(activeToken);
      if (tokenRef.current !== activeToken || callStateSeqRef.current !== requestSeq) {
        return;
      }
      const nextMap: Record<string, IChatCall> = {};
      for (const call of res.calls) {
        if (call.id && call.conversationId && isLiveCallStatus(call.status)) {
          nextMap[call.conversationId] = call;
        }
      }
      activeCallsRef.current = nextMap;
      setActiveCallsByConversation(nextMap);

      const currentActive = activeCallRef.current;
      if (currentActive) {
        const matched = Object.values(nextMap).find((c) => c.id === currentActive.id);
        if (matched) {
          activeCallRef.current = matched;
          setActiveCall(matched);
          callBridgeFireAndForget('call.updateState', { call: matched });
        } else {
          activeCallRef.current = null;
          setActiveCall(null);
          setSessionPhase('idle');
          setIsMinimized(false);
          callBridgeFireAndForget('call.endSession', {
            callId: currentActive.id,
            reason: 'ended',
          });
        }
      }

      if (!isBubbleModeRef.current && !activeCallRef.current) {
        const myUserId = userIdRef.current;
        const currentIncoming = incomingCallRef.current;
        if (currentIncoming) {
          const matchedIncoming = Object.values(nextMap).find((c) => c.id === currentIncoming.id);
          if (
            matchedIncoming &&
            isCallIncomingForUser(matchedIncoming, myUserId) &&
            !dismissedIncomingIdsRef.current.has(matchedIncoming.id)
          ) {
            incomingCallRef.current = matchedIncoming;
            setIncomingCall(matchedIncoming);
          } else {
            incomingCallRef.current = null;
            setIncomingCall(null);
          }
        } else {
          const nextIncoming = Object.values(nextMap).find(
            (c) =>
              isCallIncomingForUser(c, myUserId) && !dismissedIncomingIdsRef.current.has(c.id),
          );
          if (nextIncoming) {
            incomingCallRef.current = nextIncoming;
            setIncomingCall(nextIncoming);
          }
        }
      }
    } catch {
      // Non-fatal if active calls resync temporarily fails
    }
  }, []);

  const openCallInMainApp = useCallback(
    async (payload: CallOpenInMainAppPayload): Promise<boolean> => {
      const cleanConvId = payload.conversationId?.trim() || '';
      const cleanCallId = payload.callId?.trim() || undefined;
      if (!cleanConvId && !cleanCallId) {
        return false;
      }
      return callBridgeBoolean('call.openInMainApp', {
        conversationId: cleanConvId,
        ...(cleanCallId ? { callId: cleanCallId } : {}),
        ...(payload.callType ? { callType: payload.callType } : {}),
        action: payload.action,
      });
    },
    [],
  );

  const launchHostSession = useCallback(
    (
      tokenRes: {
        call: IChatCall;
        livekitUrl: string;
        token: string;
        identity: string;
      },
      initialVideo: boolean,
    ) => {
      const call = tokenRes.call;
      callStateSeqRef.current += 1;
      if (call.id && call.conversationId && isLiveCallStatus(call.status)) {
        setActiveCallsByConversation((prev) => ({
          ...prev,
          [call.conversationId]: call,
        }));
      }
      incomingCallRef.current = null;
      setIncomingCall(null);
      stopIncomingAlertNow();
      activeCallRef.current = call;
      setActiveCall(call);
      setSessionPhase('connecting');
      setIsMinimized(false);
      setCallError(null);

      callBridgeFireAndForget('call.joinSession', {
        livekitUrl: tokenRes.livekitUrl,
        token: tokenRes.token,
        call,
        initialVideo,
        theme: themeRef.current,
        themePreset: themePresetRef.current,
        locale: localeRef.current,
        currentUserId: userIdRef.current || tokenRes.identity,
      });
    },
    [stopIncomingAlertNow],
  );

  const startCall = useCallback(
    async (conversationId: string, callType: CallType): Promise<boolean> => {
      const cleanId = conversationId.trim();
      if (!cleanId) {
        return false;
      }
      const activeToken = tokenRef.current;
      if (!activeToken) {
        navigateAuth('login');
        return false;
      }

      if (isBubbleModeRef.current) {
        return openCallInMainApp({
          conversationId: cleanId,
          callType,
          action: 'start',
        });
      }

      if (callBusyRef.current) {
        return false;
      }

      callBusyRef.current = true;
      setCallBusy(true);
      setCallError(null);
      try {
        const res = await startConversationCall(cleanId, callType, activeToken);
        if (tokenRef.current !== activeToken) {
          return false;
        }
        launchHostSession(res, callType === 'video');
        return true;
      } catch (err: unknown) {
        setCallError(formatCallApiError(err, 'call.startError'));
        return false;
      } finally {
        callBusyRef.current = false;
        setCallBusy(false);
      }
    },
    [formatCallApiError, launchHostSession, navigateAuth, openCallInMainApp],
  );

  const joinCall = useCallback(
    async (
      callOrId: IChatCall | string,
      options?: { initialVideo?: boolean; conversationId?: string; callType?: CallType },
    ): Promise<boolean> => {
      const callObj = typeof callOrId === 'string' ? null : callOrId;
      const callId = (typeof callOrId === 'string' ? callOrId : callOrId.id).trim();
      const conversationId = (
        options?.conversationId ??
        callObj?.conversationId ??
        ''
      ).trim();
      const inferredCallType: CallType =
        options?.callType ??
        callObj?.callType ??
        (options?.initialVideo ? 'video' : 'audio');

      if (!callId) {
        return false;
      }
      const activeToken = tokenRef.current;
      if (!activeToken) {
        navigateAuth('login');
        return false;
      }

      if (isBubbleModeRef.current) {
        return openCallInMainApp({
          conversationId,
          callId,
          callType:
            options?.initialVideo !== undefined
              ? options.initialVideo
                ? 'video'
                : 'audio'
              : inferredCallType,
          action: 'join',
        });
      }

      if (callBusyRef.current) {
        return false;
      }

      callBusyRef.current = true;
      setCallBusy(true);
      setCallError(null);
      try {
        const res = await joinChatCall(callId, activeToken);
        if (tokenRef.current !== activeToken) {
          return false;
        }
        const initialVideo =
          options?.initialVideo !== undefined
            ? options.initialVideo
            : res.call.callType === 'video';
        launchHostSession(res, initialVideo);
        return true;
      } catch (err: unknown) {
        if (err instanceof ApiError && (err.status === 409 || err.code === 'CALL_ALREADY_ENDED')) {
          if (conversationId) {
            setActiveCallsByConversation((prev) => {
              if (prev[conversationId]?.id !== callId) {
                return prev;
              }
              const next = { ...prev };
              delete next[conversationId];
              return next;
            });
          }
          if (incomingCallRef.current?.id === callId) {
            incomingCallRef.current = null;
            setIncomingCall(null);
          }
        }
        setCallError(formatCallApiError(err, 'call.joinError'));
        return false;
      } finally {
        callBusyRef.current = false;
        setCallBusy(false);
      }
    },
    [formatCallApiError, launchHostSession, navigateAuth, openCallInMainApp],
  );

  const acceptIncomingCall = useCallback(
    async (withVideo: boolean): Promise<boolean> => {
      const target = incomingCallRef.current;
      if (!target) {
        return false;
      }
      return joinCall(target, {
        initialVideo: withVideo,
        conversationId: target.conversationId,
        callType: target.callType,
      });
    },
    [joinCall],
  );

  const declineIncomingCall = useCallback(
    async (overrideCallId?: string): Promise<void> => {
      const targetId = (overrideCallId ?? incomingCallRef.current?.id ?? '').trim();
      if (!targetId) {
        return;
      }
      dismissedIncomingIdsRef.current.add(targetId);
      if (incomingCallRef.current?.id === targetId) {
        incomingCallRef.current = null;
        setIncomingCall(null);
        stopIncomingAlertNow();
      }
      const activeToken = tokenRef.current;
      if (!activeToken) {
        return;
      }
      try {
        const res = await declineChatCall(targetId, activeToken);
        if (res.call.id) {
          applyCallUpdate(res.call, !isLiveCallStatus(res.call.status));
        }
      } catch {
        // Non-fatal if call already ended
      }
    },
    [applyCallUpdate, stopIncomingAlertNow],
  );

  const leaveOrEndActiveCall = useCallback(
    async (mode: 'leave' | 'end', overrideCallId?: string): Promise<void> => {
      const targetId = (overrideCallId ?? activeCallRef.current?.id ?? '').trim();
      if (!targetId || leavingCallIdsRef.current.has(targetId)) {
        return;
      }
      leavingCallIdsRef.current.add(targetId);

      if (activeCallRef.current?.id === targetId) {
        activeCallRef.current = null;
        setActiveCall(null);
        setSessionPhase('idle');
        setIsMinimized(false);
      }
      callBridgeFireAndForget('call.endSession', {
        callId: targetId,
        reason: mode === 'end' ? 'ended' : 'left',
      });

      const activeToken = tokenRef.current;
      try {
        if (activeToken) {
          const res =
            mode === 'end'
              ? await endChatCall(targetId, activeToken)
              : await leaveChatCall(targetId, activeToken);
          if (res.call.id) {
            applyCallUpdate(res.call, !isLiveCallStatus(res.call.status));
          }
        }
      } catch {
        // Non-fatal if call already ended
      } finally {
        leavingCallIdsRef.current.delete(targetId);
      }
    },
    [applyCallUpdate],
  );

  const leaveActiveCall = useCallback(
    (overrideCallId?: string) => leaveOrEndActiveCall('leave', overrideCallId),
    [leaveOrEndActiveCall],
  );

  const endActiveCall = useCallback(
    (overrideCallId?: string) => leaveOrEndActiveCall('end', overrideCallId),
    [leaveOrEndActiveCall],
  );

  const handleDeepLinkAction = useCallback(
    async (payload: CallDeepLinkPayload): Promise<void> => {
      if (isBubbleModeRef.current) {
        await openCallInMainApp(payload);
        return;
      }
      const activeToken = tokenRef.current;
      if (!activeToken) {
        pendingDeepLinkRef.current = payload;
        return;
      }

      if (payload.conversationId) {
        openChat(payload.conversationId);
      }

      if (payload.callId && (payload.action === 'join' || payload.action === 'incoming')) {
        dismissedIncomingIdsRef.current.delete(payload.callId);
      }

      if (payload.action === 'start') {
        if (payload.conversationId) {
          await startCall(payload.conversationId, payload.callType ?? 'audio');
        }
        return;
      }

      if (payload.action === 'join') {
        if (payload.callId) {
          await joinCall(payload.callId, {
            conversationId: payload.conversationId || undefined,
            callType: payload.callType,
            initialVideo: payload.callType ? payload.callType === 'video' : undefined,
          });
          return;
        }
        if (payload.conversationId) {
          try {
            const activeRes = await getConversationActiveCall(payload.conversationId, activeToken);
            if (activeRes.call && isLiveCallStatus(activeRes.call.status)) {
              await joinCall(activeRes.call, {
                initialVideo:
                  payload.callType !== undefined
                    ? payload.callType === 'video'
                    : activeRes.call.callType === 'video',
              });
            } else {
              setCallError(tRef.current('call.alreadyEnded'));
            }
          } catch (err: unknown) {
            setCallError(formatCallApiError(err, 'call.joinError'));
          }
        }
        return;
      }

      if (payload.conversationId) {
        const cached = activeCallsRef.current[payload.conversationId];
        if (
          cached &&
          isLiveCallStatus(cached.status) &&
          (!payload.callId || cached.id === payload.callId)
        ) {
          dismissedIncomingIdsRef.current.delete(cached.id);
          if (activeCallRef.current?.id !== cached.id) {
            incomingCallRef.current = cached;
            setIncomingCall(cached);
          }
          return;
        }
        try {
          const activeRes = await getConversationActiveCall(payload.conversationId, activeToken);
          const fetched = activeRes.call;
          if (
            fetched &&
            isLiveCallStatus(fetched.status) &&
            (!payload.callId || fetched.id === payload.callId)
          ) {
            dismissedIncomingIdsRef.current.delete(fetched.id);
            setActiveCallsByConversation((prev) => ({
              ...prev,
              [fetched.conversationId]: fetched,
            }));
            if (activeCallRef.current?.id !== fetched.id) {
              incomingCallRef.current = fetched;
              setIncomingCall(fetched);
            }
          }
        } catch {
          // Non-fatal if call ended before notification tap opened app
        }
      }
    },
    [formatCallApiError, joinCall, openCallInMainApp, openChat, startCall],
  );

  useEffect(() => {
    if (!auth.token) {
      stopIncomingAlertNow();
      if (activeCallRef.current) {
        callBridgeFireAndForget('call.endSession', {
          callId: activeCallRef.current.id,
          reason: 'logout',
        });
      }
      activeCallsRef.current = {};
      incomingCallRef.current = null;
      activeCallRef.current = null;
      dismissedIncomingIdsRef.current.clear();
      setCallConfigured(null);
      setActiveCallsByConversation({});
      setIncomingCall(null);
      setActiveCall(null);
      setSessionPhase('idle');
      setIsMinimized(false);
      setCallError(null);
      return;
    }

    if (!startupServicesReady && !pendingDeepLinkRef.current) {
      return;
    }

    let cancelled = false;
    getCallConfig(auth.token)
      .then((cfg) => {
        if (!cancelled) {
          setCallConfigured(cfg.configured);
        }
      })
      .catch(() => {});

    void refreshActiveCalls();

    if (pendingDeepLinkRef.current) {
      const queued = pendingDeepLinkRef.current;
      pendingDeepLinkRef.current = null;
      void handleDeepLinkAction(queued);
    }

    return () => {
      cancelled = true;
    };
  }, [
    auth.token,
    startupServicesReady,
    handleDeepLinkAction,
    refreshActiveCalls,
    stopIncomingAlertNow,
  ]);

  const hasIncomingAlert = Boolean(!isBubbleMode && incomingCall && !activeCall);
  useEffect(() => {
    if (hasIncomingAlert) {
      incomingAlertActiveRef.current = true;
      callBridgeFireAndForget('call.setIncomingAlert', { active: true });
      return () => {
        stopIncomingAlertNow();
      };
    }
    stopIncomingAlertNow();
    return undefined;
  }, [hasIncomingAlert, stopIncomingAlertNow]);

  useEffect(() => {
    if (isBubbleMode || !incomingCall) {
      return;
    }
    const callId = incomingCall.id;
    const convId = incomingCall.conversationId;
    const startedMs = incomingCall.startedAt ? Date.parse(incomingCall.startedAt) : NaN;
    const remainingMs = Number.isNaN(startedMs)
      ? INCOMING_RING_TIMEOUT_MS
      : Math.max(
          1_000,
          Math.min(
            INCOMING_RING_TIMEOUT_MS,
            startedMs + INCOMING_RING_TIMEOUT_MS - Date.now(),
          ),
        );

    const timer = setTimeout(() => {
      dismissedIncomingIdsRef.current.add(callId);
      stopIncomingAlertNow();
      if (incomingCallRef.current?.id === callId) {
        incomingCallRef.current = null;
        setIncomingCall(null);
      }
      if (convId) {
        setActiveCallsByConversation((prev) => {
          if (prev[convId]?.id === callId && prev[convId]?.status === 'ringing') {
            const next = { ...prev };
            delete next[convId];
            return next;
          }
          return prev;
        });
      }
      void refreshActiveCalls();
    }, remainingMs);

    return () => {
      clearTimeout(timer);
    };
  }, [incomingCall, isBubbleMode, refreshActiveCalls, stopIncomingAlertNow]);

  useEffect(() => {
    const unsubEvents = subscribeCallEvents((payload: ChatStreamPayload) => {
      if (payload.kind === 'call_started' || payload.kind === 'call_updated') {
        if (payload.call) {
          applyCallUpdate(payload.call, false);
        }
      } else if (payload.kind === 'call_ended') {
        if (payload.call) {
          applyCallUpdate(payload.call, true);
        } else if (payload.conversationId) {
          const existing = activeCallsRef.current[payload.conversationId];
          if (existing) {
            applyCallUpdate({ ...existing, status: 'ended' }, true);
          }
        }
      }
    });

    const unsubResync = subscribeCallResync(() => {
      void refreshActiveCalls();
    });

    return () => {
      unsubEvents();
      unsubResync();
    };
  }, [applyCallUpdate, refreshActiveCalls, subscribeCallEvents, subscribeCallResync]);

  useEffect(() => {
    const emitter = getGlobalEventEmitter();
    if (!emitter || typeof emitter.addListener !== 'function') {
      return;
    }

    const handleSessionState = (...args: unknown[]) => {
      const parsed = parseSessionStateEvent(args[0]);
      if (!parsed) {
        return;
      }
      setIsMinimized(parsed.minimized);

      if (parsed.phase === 'ended') {
        if (!parsed.callId || activeCallRef.current?.id === parsed.callId) {
          activeCallRef.current = null;
          setActiveCall(null);
          setSessionPhase('idle');
          setIsMinimized(false);
        }
        return;
      }

      if (parsed.phase === 'error') {
        setSessionPhase('error');
        const message =
          parsed.errorCode === 'PERMISSION_DENIED'
            ? tRef.current('call.permissionDenied')
            : parsed.errorMessage || tRef.current('call.connectionError');
        setCallError(message);

        const failedCallId = parsed.callId || activeCallRef.current?.id;
        if (failedCallId && activeCallRef.current?.id === failedCallId) {
          activeCallRef.current = null;
          setActiveCall(null);
          setIsMinimized(false);
          const activeToken = tokenRef.current;
          if (activeToken && !leavingCallIdsRef.current.has(failedCallId)) {
            leavingCallIdsRef.current.add(failedCallId);
            void leaveChatCall(failedCallId, activeToken)
              .then((res) => {
                if (res.call.id) {
                  applyCallUpdate(res.call, !isLiveCallStatus(res.call.status));
                }
              })
              .catch(() => {})
              .finally(() => {
                leavingCallIdsRef.current.delete(failedCallId);
              });
          }
        }
        return;
      }

      setSessionPhase(parsed.phase);
    };

    const handleActionRequested = (...args: unknown[]) => {
      const parsed = parseActionRequestedEvent(args[0]);
      if (!parsed) {
        return;
      }
      if (parsed.action === 'end') {
        void endActiveCall(parsed.callId);
      } else {
        void leaveActiveCall(parsed.callId);
      }
    };

    const handleDeepLink = (...args: unknown[]) => {
      const parsed = parseDeepLinkEvent(args[0]);
      if (!parsed) {
        return;
      }
      void handleDeepLinkAction(parsed);
    };

    emitter.addListener('callSessionState', handleSessionState);
    emitter.addListener('callActionRequested', handleActionRequested);
    emitter.addListener('callDeepLink', handleDeepLink);
    callBridgeFireAndForget('call.ready', { ready: true });

    return () => {
      try {
        emitter.removeListener?.('callSessionState', handleSessionState);
        emitter.removeListener?.('callActionRequested', handleActionRequested);
        emitter.removeListener?.('callDeepLink', handleDeepLink);
      } catch {
        // Ignore emitter cleanup errors
      }
    };
  }, [applyCallUpdate, endActiveCall, handleDeepLinkAction, leaveActiveCall]);

  const value = useMemo<CallContextValue>(
    () => ({
      callConfigured,
      activeCallsByConversation,
      incomingCall: isBubbleMode ? null : incomingCall,
      activeCall,
      sessionPhase,
      isMinimized,
      callBusy,
      callError,
      clearCallError,
      refreshActiveCalls,
      startCall,
      joinCall,
      acceptIncomingCall,
      declineIncomingCall,
      leaveActiveCall,
      endActiveCall,
      openCallInMainApp,
    }),
    [
      callConfigured,
      activeCallsByConversation,
      isBubbleMode,
      incomingCall,
      activeCall,
      sessionPhase,
      isMinimized,
      callBusy,
      callError,
      clearCallError,
      refreshActiveCalls,
      startCall,
      joinCall,
      acceptIncomingCall,
      declineIncomingCall,
      leaveActiveCall,
      endActiveCall,
      openCallInMainApp,
    ],
  );

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}

export function useOptionalCall(): CallContextValue | null {
  return useContext(CallContext);
}

export function useCall(): CallContextValue {
  const ctx = useContext(CallContext);
  if (!ctx) {
    throw new Error('useCall must be used within a CallProvider');
  }
  return ctx;
}
