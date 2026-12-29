import type { NavIconName } from '../../components/NavIcons';

export interface ChatScreenProps {
  initialConversationId?: string;
}

export type ConversationFilter = 'all' | 'groups' | 'unread';

export const MAX_GROUP_MEMBERS = 50;
export const CHAT_BOTTOM_THRESHOLD_PX = 72;
export const USER_PICKER_DEBOUNCE_MS = 200;
export const SHEET_SWIPE_DISMISS_THRESHOLD_PX = 72;
export const MEMBER_FEEDBACK_DURATION_MS = 4000;
export const MESSAGE_BURST_WINDOW_MS = 5 * 60 * 1000;
export const SHRINK_GUARD_WINDOW_MS = 450;
export const KEYBOARD_REPIN_DELAYS_MS = [120, 280] as const;
export const LONG_PRESS_DURATION_MS = 380;
export const LONG_PRESS_MOVE_CANCEL_PX = 10;
export const LONG_PRESS_TAP_SUPPRESS_MS = 550;
export const LONG_PRESS_TOUCH_MOUSE_GUARD_MS = 700;
export const SWIPE_QUOTE_LOCK_MIN_PX = 10;
export const SWIPE_QUOTE_RATIO = 1.35;
export const SWIPE_QUOTE_TRIGGER_PX = 52;
export const SWIPE_QUOTE_MAX_OFFSET_PX = 68;
export const QUOTED_HIGHLIGHT_DURATION_MS = 1800;
export const TOP_FLIP_THRESHOLD_PX = 140;
export const PUBLIC_WEB_ORIGIN = 'https://codeandcafe.com';
export const MAX_CHAT_ATTACHMENT_BYTES = 52_428_800;

export interface SelectorQueryInvokeArgs {
  method: string;
  params?: Record<string, unknown>;
  success?: (res: unknown) => void;
  fail?: (err: unknown) => void;
}

export interface SelectorQueryRuntimeLike {
  createSelectorQuery?: () => {
    select: (selector: string) => {
      invoke: (args: SelectorQueryInvokeArgs) => {
        exec: () => void;
      };
    };
  };
}

export interface GlobalEventEmitterLike {
  addListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
}

export interface ScrollContainerElementLike {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  addEventListener?: (type: string, listener: EventListener) => void;
  removeEventListener?: (type: string, listener: EventListener) => void;
}

export interface ScrollMetricsLike {
  scrollTop?: number;
  scrollHeight?: number;
  clientHeight?: number;
}

export interface ChatScrollEventLike {
  detail?: {
    scrollTop?: number;
    scrollHeight?: number;
    clientHeight?: number;
    height?: number;
    deltaY?: number;
  };
  target?: unknown;
  currentTarget?: unknown;
}

export interface ImeInsetsPayload {
  imeBottom: number;
  imeVisible: boolean;
  viewportHeight?: number;
  previousViewportHeight?: number;
  shrunk?: boolean;
}

export interface ChatViewportWindowLike {
  innerHeight?: number;
  __cncImeInsets?: (imeBottomDp: number, imeVisible: boolean) => void;
  addEventListener?: (event: string, listener: () => void) => void;
  removeEventListener?: (event: string, listener: () => void) => void;
  visualViewport?: {
    height?: number;
    addEventListener?: (event: string, listener: () => void) => void;
    removeEventListener?: (event: string, listener: () => void) => void;
  };
}

export interface TouchPointLike {
  clientX?: number;
  clientY?: number;
  pageX?: number;
  pageY?: number;
  x?: number;
  y?: number;
}

export interface SheetTouchEventLike {
  touches?: TouchPointLike[];
  changedTouches?: TouchPointLike[];
  detail?: { x?: number; y?: number };
}

export interface MessagePressEventLike extends SheetTouchEventLike {
  button?: number;
  buttons?: number;
  clientX?: number;
  clientY?: number;
  pageX?: number;
  pageY?: number;
  x?: number;
  y?: number;
}

export interface ReplyPreviewDisplaySummary {
  snippet: string;
  iconName: NavIconName | null;
  thumbUrl: string;
}

export interface ActiveSwipeState {
  msgId: string;
  offsetX: number;
  ready: boolean;
}
