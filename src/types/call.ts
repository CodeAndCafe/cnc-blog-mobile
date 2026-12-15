import type { ChatConversationKind } from './models';

export type CallType = 'audio' | 'video';

export type CallStatus = 'ringing' | 'active' | 'ended' | 'missed' | 'declined';

export type CallParticipantState = 'invited' | 'joined' | 'left' | 'declined' | 'missed';

export type CallEndReason =
  | 'completed'
  | 'declined'
  | 'cancelled'
  | 'timeout'
  | 'empty_timeout';

export interface ICallInitiator {
  id: string;
  username: string;
  fullName: string;
  avatarUrl: string;
}

export interface ICallParticipant {
  userId: string;
  username: string;
  fullName: string;
  avatarUrl: string;
  state: CallParticipantState;
  joinedAt?: string | null;
  leftAt?: string | null;
}

export interface IChatCall {
  id: string;
  conversationId: string;
  conversationKind: ChatConversationKind;
  conversationTitle: string;
  roomName: string;
  callType: CallType;
  status: CallStatus;
  initiator: ICallInitiator;
  participants: ICallParticipant[];
  activeParticipantCount: number;
  startedAt: string;
  answeredAt?: string | null;
  endedAt?: string | null;
  endReason?: CallEndReason | string | null;
}

export interface ICallConfigResponse {
  configured: boolean;
  livekitUrl?: string;
}

export interface IActiveCallsResponse {
  calls: IChatCall[];
}

export interface IConversationActiveCallResponse {
  call: IChatCall | null;
}

export interface ICallTokenResponse {
  call: IChatCall;
  livekitUrl: string;
  token: string;
  roomName: string;
  identity: string;
  joinedExisting: boolean;
}

export interface ICallMutationResponse {
  call: IChatCall;
}

export type CallSessionPhase =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'ended'
  | 'error';

export type CallDeepLinkAction = 'incoming' | 'start' | 'join';

export interface CallSessionStatePayload {
  callId: string;
  phase: Exclude<CallSessionPhase, 'idle'>;
  minimized: boolean;
  errorCode?: string;
  errorMessage?: string;
}

export interface CallActionRequestedPayload {
  action: 'leave' | 'end';
  callId: string;
}

export interface CallDeepLinkPayload {
  conversationId: string;
  callId?: string;
  callType?: CallType;
  action: CallDeepLinkAction;
}

export interface CallOpenInMainAppPayload {
  conversationId: string;
  callId?: string;
  callType?: CallType;
  action: CallDeepLinkAction;
}

export interface CallContextValue {
  callConfigured: boolean | null;
  activeCallsByConversation: Record<string, IChatCall>;
  incomingCall: IChatCall | null;
  activeCall: IChatCall | null;
  sessionPhase: CallSessionPhase;
  isMinimized: boolean;
  callBusy: boolean;
  callError: string | null;
  clearCallError: () => void;
  refreshActiveCalls: () => Promise<void>;
  startCall: (conversationId: string, callType: CallType) => Promise<boolean>;
  joinCall: (
    callOrId: IChatCall | string,
    options?: { initialVideo?: boolean; conversationId?: string; callType?: CallType },
  ) => Promise<boolean>;
  acceptIncomingCall: (withVideo: boolean) => Promise<boolean>;
  declineIncomingCall: (callId?: string) => Promise<void>;
  leaveActiveCall: (callId?: string) => Promise<void>;
  endActiveCall: (callId?: string) => Promise<void>;
  openCallInMainApp: (payload: CallOpenInMainAppPayload) => Promise<boolean>;
}
