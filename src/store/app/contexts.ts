import { createContext, useContext, type Context } from '@lynx-js/react';

import type {
  AppContextValue,
  AppOverlayStateValue,
  AuthState,
  CallBridgeCallbacksValue,
  ChatStoreContextValue,
  NavigationContextValue,
  NotificationsContextValue,
  ThemeLocaleContextValue,
} from './types';

const NOOP = () => {};

export const AppContext = createContext<AppContextValue | null>(null);
export const ThemeLocaleContext = createContext<ThemeLocaleContextValue | null>(null);
export const AuthContext = createContext<AuthState | null>(null);
export const NavigationContext = createContext<NavigationContextValue | null>(null);
export const NotificationsContext = createContext<NotificationsContextValue | null>(null);
export const ChatStoreContext = createContext<ChatStoreContextValue | null>(null);
export const ChatUnreadContext = createContext<number>(0);
export const AppOverlayStateContext = createContext<AppOverlayStateValue>({
  notificationsOpen: false,
  hasNotificationToast: false,
  hasForwardModalPost: false,
  hasExternalSharePost: false,
});
export const StartupReadyContext = createContext<boolean>(true);
export const MarkStartupReadyContext = createContext<() => void>(NOOP);
export const CallBridgeCallbacksContext = createContext<CallBridgeCallbacksValue | null>(null);

function requireCtx<T>(ctx: Context<T | null>, hookName: string): T {
  const val = useContext(ctx);
  if (!val) {
    throw new Error(`${hookName} must be used within an AppProvider`);
  }
  return val;
}

export const useOptionalApp = (): AppContextValue | null => useContext(AppContext);
export const useApp = (): AppContextValue => requireCtx(AppContext, 'useApp');

export const useOptionalThemeLocale = (): ThemeLocaleContextValue | null =>
  useContext(ThemeLocaleContext);
export const useThemeLocale = (): ThemeLocaleContextValue =>
  requireCtx(ThemeLocaleContext, 'useThemeLocale');

export const useOptionalAuth = (): AuthState | null => useContext(AuthContext);
export const useAuth = (): AuthState => requireCtx(AuthContext, 'useAuth');

export const useOptionalNavigation = (): NavigationContextValue | null =>
  useContext(NavigationContext);
export const useNavigation = (): NavigationContextValue =>
  requireCtx(NavigationContext, 'useNavigation');

export const useOptionalNotifications = (): NotificationsContextValue | null =>
  useContext(NotificationsContext);
export const useNotifications = (): NotificationsContextValue =>
  requireCtx(NotificationsContext, 'useNotifications');

export const useOptionalChatStore = (): ChatStoreContextValue | null =>
  useContext(ChatStoreContext);
export const useChatStore = (): ChatStoreContextValue =>
  requireCtx(ChatStoreContext, 'useChatStore');

export const useChatUnreadCount = (): number => useContext(ChatUnreadContext);
export const useAppOverlayState = (): AppOverlayStateValue => useContext(AppOverlayStateContext);
export const useStartupServicesReady = (): boolean => useContext(StartupReadyContext);
export const useMarkStartupServicesReady = (): (() => void) =>
  useContext(MarkStartupReadyContext);
export const useCallBridgeCallbacks = (): CallBridgeCallbacksValue =>
  requireCtx(CallBridgeCallbacksContext, 'useCallBridgeCallbacks');
