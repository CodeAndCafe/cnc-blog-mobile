import {
  ApiError,
  getLynxRuntime,
  getNativeModulesRuntime,
} from '../../api/client';
import type {
  CallActionRequestedPayload,
  CallContextValue,
  CallDeepLinkAction,
  CallDeepLinkPayload,
  CallSessionStatePayload,
  CallStatus,
  CallType,
  IChatCall,
} from '../../types/models';

const BRIDGE_CALL_TIMEOUT_MS = 600;
export const INCOMING_RING_TIMEOUT_MS = 45_000;

export interface NativeBridgeLike {
  call?: (
    name: string,
    data: Record<string, unknown>,
    callback?: (...args: unknown[]) => void,
  ) => void;
}

export interface GlobalEventEmitterLike {
  addListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
}

export function getNativeBridge(): NativeBridgeLike | null {
  'background only';
  try {
    const nm = getNativeModulesRuntime();
    if (nm && nm.bridge && typeof nm.bridge.call === 'function') {
      return nm.bridge;
    }
  } catch {
    // Ignore when NativeModules is unavailable
  }
  return null;
}

export function getGlobalEventEmitter(): GlobalEventEmitterLike | null {
  'background only';
  try {
    const lynxRuntime = getLynxRuntime();
    if (!lynxRuntime) {
      return null;
    }
    if (typeof lynxRuntime.getJSModule === 'function') {
      const emitter = lynxRuntime.getJSModule('GlobalEventEmitter') as
        | GlobalEventEmitterLike
        | undefined;
      if (emitter && typeof emitter.addListener === 'function') {
        return emitter;
      }
    }
    const directEmitter = lynxRuntime.GlobalEventEmitter as GlobalEventEmitterLike | undefined;
    if (directEmitter && typeof directEmitter.addListener === 'function') {
      return directEmitter;
    }
  } catch {
    // Ignore when GlobalEventEmitter is unavailable
  }
  return null;
}

export function callBridgeFireAndForget(name: string, data: Record<string, unknown>): boolean {
  'background only';
  const bridge = getNativeBridge();
  if (!bridge || typeof bridge.call !== 'function') {
    return false;
  }
  try {
    bridge.call(name, data, () => {});
    return true;
  } catch {
    return false;
  }
}

export function callBridgeBoolean(name: string, data: Record<string, unknown>): Promise<boolean> {
  'background only';
  const bridge = getNativeBridge();
  if (!bridge || typeof bridge.call !== 'function') {
    return Promise.resolve(false);
  }
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (value: boolean) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    const timer = setTimeout(() => finish(false), BRIDGE_CALL_TIMEOUT_MS);
    try {
      bridge.call?.(name, data, (raw: unknown) => {
        clearTimeout(timer);
        const value = Array.isArray(raw) ? raw[0] : raw;
        if (typeof value === 'boolean') {
          finish(value);
          return;
        }
        if (value && typeof value === 'object') {
          const rec = value as Record<string, unknown>;
          for (const key of ['ok', 'opened', 'launched', 'success', 'result']) {
            if (typeof rec[key] === 'boolean') {
              finish(rec[key] as boolean);
              return;
            }
          }
        }
        finish(true);
      });
    } catch {
      clearTimeout(timer);
      finish(false);
    }
  });
}

export function isLiveCallStatus(status: CallStatus | string | undefined): boolean {
  return status === 'ringing' || status === 'active';
}

export function isCallIncomingForUser(call: IChatCall, userId: string | null): boolean {
  'background only';
  if (!call.id || call.status !== 'ringing') {
    return false;
  }
  if (userId && call.initiator.id && call.initiator.id === userId) {
    return false;
  }
  if (userId && call.participants.length > 0) {
    const mine = call.participants.find((p) => p.userId === userId);
    if (mine) {
      return mine.state === 'invited';
    }
  }
  return true;
}

export function unwrapEventPayload(raw: unknown): Record<string, unknown> | null {
  'background only';
  let candidate = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (!trimmed) {
      return null;
    }
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!candidate || typeof candidate !== 'object') {
    return null;
  }
  return candidate as Record<string, unknown>;
}

export function parseSessionStateEvent(raw: unknown): CallSessionStatePayload | null {
  'background only';
  const rec = unwrapEventPayload(raw);
  if (!rec) {
    return null;
  }
  const callId = typeof rec.callId === 'string' ? rec.callId.trim() : '';
  const phase = rec.phase;
  if (
    phase !== 'connecting' &&
    phase !== 'connected' &&
    phase !== 'reconnecting' &&
    phase !== 'ended' &&
    phase !== 'error'
  ) {
    return null;
  }
  return {
    callId,
    phase,
    minimized: Boolean(rec.minimized),
    ...(typeof rec.errorCode === 'string' && rec.errorCode.trim()
      ? { errorCode: rec.errorCode.trim() }
      : {}),
    ...(typeof rec.errorMessage === 'string' && rec.errorMessage.trim()
      ? { errorMessage: rec.errorMessage.trim() }
      : {}),
  };
}

export function parseActionRequestedEvent(raw: unknown): CallActionRequestedPayload | null {
  'background only';
  const rec = unwrapEventPayload(raw);
  if (!rec) {
    return null;
  }
  const action = rec.action === 'end' ? 'end' : rec.action === 'leave' ? 'leave' : null;
  const callId = typeof rec.callId === 'string' ? rec.callId.trim() : '';
  if (!action || !callId) {
    return null;
  }
  return { action, callId };
}

export function parseDeepLinkEvent(raw: unknown): CallDeepLinkPayload | null {
  'background only';
  const rec = unwrapEventPayload(raw);
  if (!rec) {
    return null;
  }
  const conversationId =
    typeof rec.conversationId === 'string' ? rec.conversationId.trim() : '';
  const callId =
    typeof rec.callId === 'string' && rec.callId.trim().length > 0
      ? rec.callId.trim()
      : undefined;
  const callType: CallType | undefined =
    rec.callType === 'video' ? 'video' : rec.callType === 'audio' ? 'audio' : undefined;
  const rawAction = rec.action;
  const action: CallDeepLinkAction =
    rawAction === 'start' || rawAction === 'join' || rawAction === 'incoming'
      ? rawAction
      : callId
        ? 'incoming'
        : 'start';
  if (!conversationId && !callId) {
    return null;
  }
  return {
    conversationId,
    ...(callId ? { callId } : {}),
    ...(callType ? { callType } : {}),
    action,
  };
}

export function formatCallErrorText(
  err: unknown,
  fallbackKey: string,
  t: (key: string) => string,
): string {
  'background only';
  if (err instanceof ApiError) {
    if (err.status === 503 || err.code === 'LIVEKIT_NOT_CONFIGURED') {
      return t('call.notConfigured');
    }
    if (err.status === 409 || err.code === 'CALL_ALREADY_ENDED') {
      return t('call.alreadyEnded');
    }
    if (err.message && err.message.trim().length > 0) {
      return err.message.trim();
    }
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message.trim();
  }
  return t(fallbackKey);
}

const NOOP = () => {};
const ASYNC_VOID = async () => {};
const ASYNC_FALSE = async () => false;

export const MAIN_THREAD_CALL_CONTEXT: CallContextValue = {
  callConfigured: null,
  activeCallsByConversation: {},
  incomingCall: null,
  activeCall: null,
  sessionPhase: 'idle',
  isMinimized: false,
  callBusy: false,
  callError: null,
  clearCallError: NOOP,
  refreshActiveCalls: ASYNC_VOID,
  startCall: ASYNC_FALSE,
  joinCall: ASYNC_FALSE,
  acceptIncomingCall: ASYNC_FALSE,
  declineIncomingCall: ASYNC_VOID,
  leaveActiveCall: ASYNC_VOID,
  endActiveCall: ASYNC_VOID,
  openCallInMainApp: ASYNC_FALSE,
};
