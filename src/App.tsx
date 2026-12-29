import { memo, useEffect, useState } from '@lynx-js/react';

import './styles/app.scss';

import { getLynxRuntime, getNativeModulesRuntime } from './api/client';
import { notifyHostChatSurfaceState } from './lib/keyboardMetrics';
import { BottomTabBar } from './components/BottomTabBar';
import { ChatBubbleManagerSheet } from './components/ChatBubbleManagerSheet';
import { ExternalShareSheet } from './components/ExternalShareSheet';
import { ForwardPostSheet } from './components/ForwardPostSheet';
import { HeaderBar } from './components/HeaderBar';
import { IncomingCallSheet } from './components/IncomingCallSheet';
import { NotificationsSheet } from './components/NotificationsSheet';
import { NotificationToast } from './components/NotificationToast';
import {
  CreateAccountScreen,
  ForgotPasswordScreen,
  LoginScreen,
  ProfileScreen,
} from './screens/AuthScreens';
import { ChatScreen } from './screens/ChatScreen';
import { HomeScreen } from './screens/HomeScreen';
import { MiniGameScreen } from './screens/MiniGameScreen';
import { AboutScreen, NewPostScreen } from './screens/NewPostAndAboutScreens';
import { PostDetailScreen } from './screens/PostDetailScreen';
import {
  AppProvider,
  useAppOverlayState,
  useAuth,
  useNavigation,
  useThemeLocale,
} from './store/AppContext';
import { CallProvider, useOptionalCall } from './store/CallContext';
import { ChatBubbleProvider, useOptionalChatBubble } from './store/ChatBubbleContext';

interface MediaQueryListLike {
  matches: boolean;
  addEventListener?: (type: 'change', listener: (event: { matches: boolean }) => void) => void;
  removeEventListener?: (type: 'change', listener: (event: { matches: boolean }) => void) => void;
  addListener?: (listener: (event: { matches: boolean }) => void) => void;
  removeListener?: (listener: (event: { matches: boolean }) => void) => void;
}

interface GlobalEventEmitterLike {
  addListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
}

interface A11yPreferences {
  reduceTransparency: boolean;
  reduceMotion: boolean;
  moreContrast: boolean;
}

const A11Y_MEDIA_QUERIES: ReadonlyArray<{
  key: keyof A11yPreferences;
  query: string;
}> = [
  { key: 'reduceTransparency', query: '(prefers-reduced-transparency: reduce)' },
  { key: 'reduceMotion', query: '(prefers-reduced-motion: reduce)' },
  { key: 'moreContrast', query: '(prefers-contrast: more)' },
];

function getSafeMatchMedia(query: string): MediaQueryListLike | null {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia(query) as unknown as MediaQueryListLike;
    }
  } catch {
    // Ignore when matchMedia is unavailable in Lynx / Web Worker / SSR
  }
  return null;
}

function extractA11yPatch(raw: unknown): Partial<A11yPreferences> {
  const payload = Array.isArray(raw) ? raw[0] : raw;
  if (!payload || typeof payload !== 'object') {
    return {};
  }
  const obj = payload as Record<string, unknown>;
  const patch: Partial<A11yPreferences> = {};
  if (typeof obj.reduceTransparency === 'boolean') {
    patch.reduceTransparency = obj.reduceTransparency;
  }
  if (typeof obj.reduceMotion === 'boolean') {
    patch.reduceMotion = obj.reduceMotion;
  }
  if (typeof obj.moreContrast === 'boolean') {
    patch.moreContrast = obj.moreContrast;
  }
  return patch;
}

function readGlobalPropsA11y(): Partial<A11yPreferences> {
  try {
    const raw = getLynxRuntime()?.__globalProps as Record<string, unknown> | undefined;
    return extractA11yPatch(raw);
  } catch {
    return {};
  }
}

function readMatchMediaA11y(): A11yPreferences {
  return {
    reduceTransparency: Boolean(getSafeMatchMedia('(prefers-reduced-transparency: reduce)')?.matches),
    reduceMotion: Boolean(getSafeMatchMedia('(prefers-reduced-motion: reduce)')?.matches),
    moreContrast: Boolean(getSafeMatchMedia('(prefers-contrast: more)')?.matches),
  };
}

function readMergedA11yPreferences(): A11yPreferences {
  const fromMedia = readMatchMediaA11y();
  const fromGlobal = readGlobalPropsA11y();
  return {
    reduceTransparency: fromGlobal.reduceTransparency ?? fromMedia.reduceTransparency,
    reduceMotion: fromGlobal.reduceMotion ?? fromMedia.reduceMotion,
    moreContrast: fromGlobal.moreContrast ?? fromMedia.moreContrast,
  };
}

function getA11yEventEmitter(): GlobalEventEmitterLike | null {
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

function useAccessibilityPreferences(): A11yPreferences {
  const [prefs, setPrefs] = useState<A11yPreferences>(() => readMergedA11yPreferences());

  useEffect(() => {
    const cleanups: Array<() => void> = [];

    // Re-read globalProps and matchMedia on mount in case host updated globalProps pre-mount
    const latest = readMergedA11yPreferences();
    setPrefs((prev) =>
      prev.reduceTransparency === latest.reduceTransparency &&
      prev.reduceMotion === latest.reduceMotion &&
      prev.moreContrast === latest.moreContrast
        ? prev
        : latest,
    );

    const emitter = getA11yEventEmitter();
    if (emitter && typeof emitter.addListener === 'function') {
      const handleA11yChanged = (...args: unknown[]) => {
        const patch = extractA11yPatch(args[0]);
        if (
          patch.reduceTransparency !== undefined ||
          patch.reduceMotion !== undefined ||
          patch.moreContrast !== undefined
        ) {
          setPrefs((prev) => ({ ...prev, ...patch }));
        }
      };
      try {
        emitter.addListener('a11yChanged', handleA11yChanged);
        cleanups.push(() => {
          try {
            emitter.removeListener?.('a11yChanged', handleA11yChanged);
          } catch {
            // Ignore emitter cleanup errors
          }
        });
      } catch {
        // Ignore emitter registration errors
      }
    }

    for (const { key, query } of A11Y_MEDIA_QUERIES) {
      const mql = getSafeMatchMedia(query);
      if (!mql) {
        continue;
      }
      const handleChange = (event: { matches: boolean }) => {
        const nextVal = Boolean(event?.matches ?? mql.matches);
        setPrefs((prev) => (prev[key] === nextVal ? prev : { ...prev, [key]: nextVal }));
      };
      try {
        if (typeof mql.addEventListener === 'function') {
          mql.addEventListener('change', handleChange);
          cleanups.push(() => {
            mql.removeEventListener?.('change', handleChange);
          });
        } else if (typeof mql.addListener === 'function') {
          mql.addListener(handleChange);
          cleanups.push(() => {
            mql.removeListener?.(handleChange);
          });
        }
      } catch {
        // Ignore listener registration errors in constrained runtimes
      }
    }

    return () => {
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, []);

  return prefs;
}

const AppOverlays = memo(function AppOverlays() {
  if (__MAIN_THREAD__) {
    return null;
  }
  const { isLoggedIn } = useAuth();
  const { isBubbleMode } = useNavigation();
  const {
    notificationsOpen,
    hasNotificationToast,
    hasForwardModalPost,
    hasExternalSharePost,
  } = useAppOverlayState();
  const callCtx = useOptionalCall();
  const chatBubble = useOptionalChatBubble();

  const hasIncomingCall = !isBubbleMode && Boolean(callCtx?.incomingCall);
  const isBubbleManagerOpen = !isBubbleMode && Boolean(chatBubble?.bubbleManagerOpen);

  return (
    <>
      {isLoggedIn && notificationsOpen && <NotificationsSheet />}
      {isLoggedIn && hasForwardModalPost && <ForwardPostSheet />}
      {hasExternalSharePost && <ExternalShareSheet />}
      {hasIncomingCall && <IncomingCallSheet />}
      {isBubbleManagerOpen && <ChatBubbleManagerSheet />}
      {isLoggedIn && hasNotificationToast && !notificationsOpen && <NotificationToast />}
    </>
  );
});

function AppShell() {
  const { theme, themePreset } = useThemeLocale();
  const {
    route,
    isChatThreadActive,
    isBubbleMode,
    safeAreaTop,
    safeAreaBottom,
  } = useNavigation();
  const { reduceTransparency, reduceMotion, moreContrast } = useAccessibilityPreferences();

  // Notify host shell once background thread (BTS) has committed its initial mount
  // so splash dismissal never races ahead of BTS hydration or safe-area inset sync.
  useEffect(() => {
    try {
      const nm = getNativeModulesRuntime();
      nm?.bridge?.call?.(
        'app.ready',
        {
          route: route.name,
          theme,
          themePreset,
          safeAreaTop: Math.max(0, Number.isFinite(safeAreaTop) ? safeAreaTop : 0),
          safeAreaBottom: Math.max(0, Number.isFinite(safeAreaBottom) ? safeAreaBottom : 0),
        },
        () => {},
      );
    } catch {
      // Ignore in runtimes without host bridge
    }
    // Intentionally run once on initial AppShell mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renderScreen = () => {
    switch (route.name) {
      case 'home':
        return <HomeScreen />;
      case 'minigame':
        return <MiniGameScreen />;
      case 'post-detail':
        return (
          <PostDetailScreen
            key={route.routeKey ?? route.slugOrTitle}
            slugOrTitle={route.slugOrTitle}
            initialPost={route.initialPost}
            highlightCommentId={route.highlightCommentId}
          />
        );
      case 'edit-post':
        return (
          <NewPostScreen
            key={`edit-${route.slugOrId}`}
            editingSlugOrId={route.slugOrId}
            initialPost={route.initialPost}
          />
        );
      case 'chat':
        return <ChatScreen initialConversationId={route.conversationId} />;
      case 'write':
        return <NewPostScreen />;
      case 'about':
        return <AboutScreen />;
      case 'login':
        return <LoginScreen initialUsername={route.prefillUsername} />;
      case 'register':
        return <CreateAccountScreen />;
      case 'forgot-password':
        return <ForgotPasswordScreen />;
      case 'profile':
        return <ProfileScreen />;
    }
  };

  const hideShellChrome = isBubbleMode || (route.name === 'chat' && isChatThreadActive);

  useEffect(() => {
    'background only';
    if (route.name !== 'chat' || !isChatThreadActive) {
      notifyHostChatSurfaceState({ inChatThread: false, trayOpen: false });
    }
  }, [route.name, isChatThreadActive]);
  const hideBottomTabBar =
    isBubbleMode ||
    hideShellChrome ||
    route.name === 'post-detail' ||
    route.name === 'edit-post' ||
    route.name === 'register' ||
    route.name === 'forgot-password' ||
    route.name === 'about';
  const safeTopPx = Math.max(0, Number.isFinite(safeAreaTop) ? safeAreaTop : 0);
  const safeBottomPx = Math.max(0, Number.isFinite(safeAreaBottom) ? safeAreaBottom : 0);
  const chromeTopExpr = hideShellChrome
    ? '0px'
    : 'calc(64px + max(var(--safe-top, 0px), env(safe-area-inset-top, 0px)))';
  const chromeBottomExpr = hideBottomTabBar
    ? '0px'
    : 'calc(80px + max(var(--safe-bottom, 0px), env(safe-area-inset-bottom, 0px)))';
  const shellStyle = `--safe-top:${safeTopPx}px;--safe-bottom:${safeBottomPx}px;--chrome-top:${chromeTopExpr};--chrome-bottom:${chromeBottomExpr};`;

  const shellClassName = [
    'app-shell',
    theme === 'dark' ? 'theme-dark' : 'theme-light',
    `preset-${themePreset}`,
    isBubbleMode ? 'app-shell--bubble' : '',
    reduceTransparency ? 'a11y-reduce-transparency' : '',
    reduceMotion ? 'a11y-reduce-motion' : '',
    moreContrast ? 'a11y-more-contrast' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <view className={shellClassName} style={shellStyle}>
      {!hideShellChrome && <HeaderBar />}
      <view className="app-main">{renderScreen()}</view>
      {!hideBottomTabBar && <BottomTabBar />}
      <AppOverlays />
    </view>
  );
}

export function App() {
  return (
    <AppProvider deferColdStartup>
      <ChatBubbleProvider>
        <CallProvider>
          <AppShell />
        </CallProvider>
      </ChatBubbleProvider>
    </AppProvider>
  );
}

export default App;
