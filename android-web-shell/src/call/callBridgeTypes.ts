export type CallType = 'audio' | 'video';

export type CallStatus = 'ringing' | 'active' | 'ended' | 'missed' | 'declined';

export type CallParticipantState = 'invited' | 'joined' | 'left' | 'declined' | 'missed';

export type CallDeepLinkAction = 'incoming' | 'start' | 'join';

export type CallThemeMode = 'dark' | 'light';

export type CallLocaleCode = 'vi' | 'en' | 'ja';

export interface CallInitiatorDto {
  id: string;
  username: string;
  fullName: string;
  avatarUrl: string;
}

export interface CallParticipantDto {
  userId: string;
  username: string;
  fullName: string;
  avatarUrl: string;
  state: CallParticipantState;
  joinedAt?: string | null;
  leftAt?: string | null;
}

export interface ChatCallDto {
  id: string;
  conversationId: string;
  conversationKind: 'direct' | 'group';
  conversationTitle: string;
  roomName: string;
  callType: CallType;
  status: CallStatus;
  initiator: CallInitiatorDto;
  participants: CallParticipantDto[];
  activeParticipantCount: number;
  startedAt: string;
  answeredAt?: string | null;
  endedAt?: string | null;
  endReason?: string | null;
}

export interface CallJoinSessionPayload {
  livekitUrl: string;
  token: string;
  call: ChatCallDto;
  initialVideo: boolean;
  theme?: CallThemeMode;
  themePreset?: string;
  locale?: CallLocaleCode;
  currentUserId?: string;
}

export interface CallEndSessionPayload {
  callId?: string;
  reason?: string;
}

export interface CallUpdateStatePayload {
  call: ChatCallDto;
}

export type CallOpenInMainAppPayload = {
  conversationId: string;
  callId?: string;
  callType?: CallType;
  action: CallDeepLinkAction;
};

export type CallDeepLinkPayload = {
  conversationId: string;
  callId?: string;
  callType?: CallType;
  action: CallDeepLinkAction;
};

export type CallSessionStatePayload = {
  callId: string;
  phase: 'connecting' | 'connected' | 'reconnecting' | 'ended' | 'error';
  minimized: boolean;
  errorCode?: string;
  errorMessage?: string;
};

export type CallActionRequestedPayload = {
  action: 'leave' | 'end';
  callId: string;
};

export interface NativeCallPermissionsStatus {
  camera: boolean;
  microphone: boolean;
  bluetoothConnect: boolean;
}

export interface AndroidCallBridgeLike {
  getCallPermissionsStatus?: () => string;
  requestCallPermissions?: (requireCamera: boolean) => boolean;
  setCallAudioMode?: (active: boolean, speakerOn: boolean) => boolean;
  setSpeakerphone?: (enabled: boolean) => boolean;
  setKeepScreenOn?: (enabled: boolean) => boolean;
  setIncomingCallAlert?: (active: boolean) => boolean;
  openCallInMainApp?: (payloadJson: string) => boolean;
  isCallPictureInPictureSupported?: () => boolean;
  enterCallPictureInPicture?: () => boolean;
  setCallSurfaceState?: (
    isVideo: boolean,
    micEnabled: boolean,
    videoWidth: number,
    videoHeight: number,
  ) => boolean;
}

export function isTerminalCallStatus(status: CallStatus | string | undefined): boolean {
  return status === 'ended' || status === 'missed' || status === 'declined';
}

export function parseCallPermissionsStatus(raw: unknown): NativeCallPermissionsStatus {
  try {
    const obj =
      typeof raw === 'string' && raw.trim().length > 0
        ? (JSON.parse(raw) as Record<string, unknown>)
        : raw && typeof raw === 'object'
          ? (raw as Record<string, unknown>)
          : null;
    if (!obj) {
      return { camera: false, microphone: false, bluetoothConnect: false };
    }
    return {
      camera: Boolean(obj.camera),
      microphone: Boolean(obj.microphone),
      bluetoothConnect: Boolean(obj.bluetoothConnect),
    };
  } catch {
    return { camera: false, microphone: false, bluetoothConnect: false };
  }
}

export function parseCallDeepLinkPayload(raw: unknown): CallDeepLinkPayload | null {
  try {
    const obj =
      typeof raw === 'string' && raw.trim().length > 0
        ? (JSON.parse(raw) as Record<string, unknown>)
        : raw && typeof raw === 'object'
          ? (raw as Record<string, unknown>)
          : null;
    if (!obj) {
      return null;
    }
    const conversationId =
      typeof obj.conversationId === 'string' ? obj.conversationId.trim() : '';
    const callId =
      typeof obj.callId === 'string' && obj.callId.trim().length > 0
        ? obj.callId.trim()
        : undefined;
    const callType: CallType | undefined =
      obj.callType === 'video' ? 'video' : obj.callType === 'audio' ? 'audio' : undefined;
    const action: CallDeepLinkAction =
      obj.action === 'start' || obj.action === 'join' || obj.action === 'incoming'
        ? obj.action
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
  } catch {
    return null;
  }
}

export function parseCallJoinSessionPayload(
  raw: Record<string, unknown> | undefined,
): CallJoinSessionPayload | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const livekitUrl = typeof raw.livekitUrl === 'string' ? raw.livekitUrl.trim() : '';
  const token = typeof raw.token === 'string' ? raw.token.trim() : '';
  const callObj = raw.call && typeof raw.call === 'object' ? (raw.call as ChatCallDto) : null;
  if (!livekitUrl || !token || !callObj || typeof callObj.id !== 'string' || !callObj.id) {
    return null;
  }
  const theme: CallThemeMode | undefined =
    raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : undefined;
  const locale: CallLocaleCode | undefined =
    raw.locale === 'vi' || raw.locale === 'en' || raw.locale === 'ja' ? raw.locale : undefined;
  return {
    livekitUrl,
    token,
    call: callObj,
    initialVideo: Boolean(raw.initialVideo),
    ...(theme ? { theme } : {}),
    ...(typeof raw.themePreset === 'string' ? { themePreset: raw.themePreset } : {}),
    ...(locale ? { locale } : {}),
    ...(typeof raw.currentUserId === 'string' ? { currentUserId: raw.currentUserId } : {}),
  };
}

type PermissionWaiter = (status: NativeCallPermissionsStatus) => void;
const pendingPermissionWaiters = new Set<PermissionWaiter>();

export function deliverCallPermissionsResult(statusJson: string): void {
  const status = parseCallPermissionsStatus(statusJson);
  const waiters = Array.from(pendingPermissionWaiters);
  pendingPermissionWaiters.clear();
  for (const resolve of waiters) {
    try {
      resolve(status);
    } catch {
      // Isolate waiter errors
    }
  }
}

export function requestNativeCallPermissions(
  bridge: AndroidCallBridgeLike | undefined,
  requireCamera: boolean,
  timeoutMs = 30_000,
): Promise<NativeCallPermissionsStatus | null> {
  if (!bridge || typeof bridge.requestCallPermissions !== 'function') {
    return Promise.resolve(null);
  }

  if (typeof bridge.getCallPermissionsStatus === 'function') {
    try {
      const current = parseCallPermissionsStatus(bridge.getCallPermissionsStatus());
      if (current.microphone && (!requireCamera || current.camera)) {
        return Promise.resolve(current);
      }
    } catch {
      // Fall through to interactive permission request
    }
  }

  return new Promise<NativeCallPermissionsStatus>((resolve) => {
    let settled = false;
    const finish = (status: NativeCallPermissionsStatus) => {
      if (settled) return;
      settled = true;
      pendingPermissionWaiters.delete(onResult);
      window.clearTimeout(timer);
      resolve(status);
    };

    const onResult: PermissionWaiter = (status) => {
      finish(status);
    };

    const timer = window.setTimeout(() => {
      let fallback: NativeCallPermissionsStatus = {
        camera: false,
        microphone: false,
        bluetoothConnect: false,
      };
      if (typeof bridge.getCallPermissionsStatus === 'function') {
        try {
          fallback = parseCallPermissionsStatus(bridge.getCallPermissionsStatus());
        } catch {
          // Keep default denied fallback
        }
      }
      finish(fallback);
    }, timeoutMs);

    pendingPermissionWaiters.add(onResult);

    try {
      const launched = bridge.requestCallPermissions?.(requireCamera);
      if (launched === false) {
        if (typeof bridge.getCallPermissionsStatus === 'function') {
          try {
            finish(parseCallPermissionsStatus(bridge.getCallPermissionsStatus()));
            return;
          } catch {
            // Fall through
          }
        }
        finish({ camera: false, microphone: false, bluetoothConnect: false });
      }
    } catch {
      finish({ camera: false, microphone: false, bluetoothConnect: false });
    }
  });
}
