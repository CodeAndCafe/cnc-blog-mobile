import type { MutableRefObject } from 'react';
import {
  DEFAULT_BUBBLE_STATUS,
  type BubblePreferenceMode,
  type NativeChatBubbleStatus,
} from '../../../android-web-shell/src/shell/shellTypes';

export interface MockBubbleStateRefs {
  enabledRef: MutableRefObject<boolean>;
  statusRef: MutableRefObject<NativeChatBubbleStatus>;
  systemEnabledRef: MutableRefObject<boolean>;
  activeIdsRef: MutableRefObject<string[]>;
}

export function mockRequestNotificationPermission(refs: MockBubbleStateRefs) {
  if (!refs.enabledRef.current) return { requested: false };
  const next: NativeChatBubbleStatus = {
    ...refs.statusRef.current,
    permissionGranted: true,
    notificationsEnabled: true,
    serviceRunning: refs.systemEnabledRef.current && refs.statusRef.current.bubblesAllowed,
  };
  refs.statusRef.current = next;
  window.__cncBubbleStatusChanged?.(JSON.stringify(next));
  return { requested: true };
}

export function mockOpenBubbleSettings(refs: MockBubbleStateRefs) {
  if (!refs.enabledRef.current) return { opened: false };
  const nextPreference: BubblePreferenceMode =
    refs.statusRef.current.bubblePreference === 'all' ? 'selected' : 'all';
  const next: NativeChatBubbleStatus = {
    ...refs.statusRef.current,
    bubblesAllowed: true,
    bubblePreference: nextPreference,
    serviceRunning:
      refs.systemEnabledRef.current &&
      refs.statusRef.current.permissionGranted &&
      refs.statusRef.current.notificationsEnabled,
  };
  refs.statusRef.current = next;
  window.__cncBubbleStatusChanged?.(JSON.stringify(next));
  return { opened: true };
}

export function mockSetSystemBubbleEnabled(refs: MockBubbleStateRefs, enabled: boolean) {
  refs.systemEnabledRef.current = enabled;
  if (!refs.enabledRef.current) {
    return { enabled, status: { ...DEFAULT_BUBBLE_STATUS } };
  }
  const cur = refs.statusRef.current;
  const next: NativeChatBubbleStatus = {
    ...cur,
    serviceRunning:
      enabled && cur.permissionGranted && cur.notificationsEnabled && cur.bubblesAllowed,
  };
  refs.statusRef.current = next;
  window.__cncBubbleStatusChanged?.(JSON.stringify(next));
  return { enabled, status: next };
}

export function mockShowBubble(
  refs: MockBubbleStateRefs,
  data: Record<string, unknown> | undefined,
) {
  if (!refs.enabledRef.current) return { shown: false };
  const cur = refs.statusRef.current;
  const convId = typeof data?.conversationId === 'string' ? data.conversationId.trim() : '';
  const shown =
    Boolean(convId) &&
    cur.bubblesSupported &&
    cur.permissionGranted &&
    cur.notificationsEnabled &&
    cur.bubblesAllowed;
  if (shown) {
    const nextIds = [...refs.activeIdsRef.current.filter((id) => id !== convId), convId].slice(-3);
    refs.activeIdsRef.current = nextIds;
    window.__cncActiveBubblesChanged?.(JSON.stringify(nextIds));
  }
  return { shown };
}

export function mockDismissBubble(
  refs: MockBubbleStateRefs,
  data: Record<string, unknown> | undefined,
) {
  const convId = typeof data?.conversationId === 'string' ? data.conversationId.trim() : '';
  const dismissed = refs.enabledRef.current && convId.length > 0;
  if (dismissed) {
    const nextIds =
      convId === '*' ? [] : refs.activeIdsRef.current.filter((id) => id !== convId);
    refs.activeIdsRef.current = nextIds;
    window.__cncActiveBubblesChanged?.(JSON.stringify(nextIds));
  }
  return { dismissed };
}
