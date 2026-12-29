import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import type {
  AuthScreenName,
  IPostItem,
  IUserProfile,
  ReplaceableRoute,
  ScreenRoute,
  SsoSessionEventPayload,
  TabKey,
} from '../../types/models';
import {
  createInitialTabStacks,
  getGlobalEventEmitter,
  isAuthFlowRoute,
  rootRouteForTab,
  routeToTab,
} from './bootHelpers';
import type { BackHandler, RegisteredBackHandler } from './types';

export interface UseAppNavigationParams {
  resolvedInitialRoute: ScreenRoute;
  initialLoggedIn: boolean;
  isBubbleMode: boolean;
  isLoggedInRef: { current: boolean };
  setNotificationsOpen: (open: boolean) => void;
  setExternalSharePost: (post: IPostItem | null) => void;
  setForwardModalPost: (post: IPostItem | null) => void;
  setForwardModalHint: (hint: string | null) => void;
  setPostsVersion: (updater: (prev: number) => number) => void;
  setChatNavigationNonce: (updater: (prev: number) => number) => void;
  setSession: (token: string, userId: string, user?: IUserProfile | null) => void;
  refreshProfileInternal: (overrideToken?: string) => Promise<IUserProfile | null>;
}

export function useAppNavigation({
  resolvedInitialRoute,
  initialLoggedIn,
  isBubbleMode,
  isLoggedInRef,
  setNotificationsOpen,
  setExternalSharePost,
  setForwardModalPost,
  setForwardModalHint,
  setPostsVersion,
  setChatNavigationNonce,
  setSession,
  refreshProfileInternal,
}: UseAppNavigationParams) {
  const [activeTab, setActiveTab] = useState<TabKey>(() => routeToTab(resolvedInitialRoute));
  const [tabStacks, setTabStacks] = useState<Record<TabKey, ScreenRoute[]>>(() =>
    createInitialTabStacks(resolvedInitialRoute, initialLoggedIn),
  );
  const backHandlersRef = useRef<Map<string, RegisteredBackHandler>>(new Map());
  const [backHandlerCount, setBackHandlerCount] = useState<number>(0);

  const activeTabRef = useRef<TabKey>(activeTab);
  activeTabRef.current = activeTab;
  const tabStacksRef = useRef<Record<TabKey, ScreenRoute[]>>(tabStacks);
  tabStacksRef.current = tabStacks;

  const navigateTab = useCallback(
    (tab: TabKey) => {
      setNotificationsOpen(false);
      setExternalSharePost(null);
      const currentTab = activeTabRef.current;
      const loggedIn = isLoggedInRef.current;

      if (tab === currentTab) {
        setTabStacks((prev) => {
          const nextRoot = rootRouteForTab(tab, loggedIn);
          const existing = prev[tab];
          const alreadyAtCleanRoot =
            existing.length === 1 &&
            existing[0]?.name === nextRoot.name &&
            !(existing[0]?.name === 'chat' && existing[0].conversationId);
          if (alreadyAtCleanRoot) {
            return prev;
          }
          return {
            ...prev,
            [tab]: [nextRoot],
          };
        });
        return;
      }

      activeTabRef.current = tab;
      setActiveTab(tab);

      if (tab === 'chat' && !isBubbleMode) {
        setTabStacks((prev) => {
          const stack = prev.chat ?? [{ name: 'chat' }];
          let changed = false;
          const cleaned = stack.map((entry) => {
            if (entry.name === 'chat' && entry.conversationId) {
              changed = true;
              return { name: 'chat' as const };
            }
            return entry;
          });
          return changed ? { ...prev, chat: cleaned } : prev;
        });
      }

      if (tab === 'account') {
        setTabStacks((prev) => {
          const stack = prev.account;
          const top = stack[stack.length - 1];
          if (loggedIn && isAuthFlowRoute(top?.name)) {
            return { ...prev, account: [{ name: 'profile' }] };
          }
          if (!loggedIn && top?.name === 'profile') {
            return { ...prev, account: [{ name: 'login' }] };
          }
          return prev;
        });
      }
    },
    [isBubbleMode, isLoggedInRef, setExternalSharePost, setNotificationsOpen],
  );

  const navigateReplace = useCallback(
    (target: ReplaceableRoute) => {
      setNotificationsOpen(false);
      const nextRoute: ScreenRoute =
        typeof target === 'string' ? ({ name: target } as ScreenRoute) : target;

      const currentTab = activeTabRef.current;

      if (nextRoute.name === 'profile' && currentTab !== 'account') {
        setTabStacks((prev) => {
          const cur = prev[currentTab];
          let trimIdx = cur.length;
          while (trimIdx > 0 && isAuthFlowRoute(cur[trimIdx - 1]?.name)) {
            trimIdx -= 1;
          }
          const cleanedCurrent =
            trimIdx > 0
              ? cur.slice(0, trimIdx)
              : [rootRouteForTab(currentTab, isLoggedInRef.current)];
          return {
            ...prev,
            [currentTab]: cleanedCurrent,
            account: [{ name: 'profile' }],
          };
        });
        activeTabRef.current = 'account';
        setActiveTab('account');
        return;
      }

      if (nextRoute.name === 'login' && currentTab !== 'account') {
        setTabStacks((prev) => {
          const cur = prev[currentTab];
          let trimIdx = cur.length;
          while (trimIdx > 0 && isAuthFlowRoute(cur[trimIdx - 1]?.name)) {
            trimIdx -= 1;
          }
          const cleanedCurrent =
            trimIdx > 0 ? cur.slice(0, trimIdx) : [rootRouteForTab(currentTab, false)];
          return {
            ...prev,
            [currentTab]: cleanedCurrent,
            account: [nextRoute],
          };
        });
        activeTabRef.current = 'account';
        setActiveTab('account');
        return;
      }

      setTabStacks((prev) => {
        const stack = prev[currentTab] ?? [rootRouteForTab(currentTab, isLoggedInRef.current)];
        if (stack.length <= 1) {
          return { ...prev, [currentTab]: [nextRoute] };
        }
        const base = stack.slice(0, -1);
        const newTop = base[base.length - 1];
        if (
          newTop &&
          newTop.name === nextRoute.name &&
          nextRoute.name !== 'post-detail' &&
          nextRoute.name !== 'edit-post' &&
          nextRoute.name !== 'chat'
        ) {
          if (nextRoute.name === 'login' && nextRoute.prefillUsername) {
            return { ...prev, [currentTab]: [...base.slice(0, -1), nextRoute] };
          }
          return { ...prev, [currentTab]: base };
        }
        if (nextRoute.name === 'profile') {
          let trimIdx = base.length;
          while (trimIdx > 0 && isAuthFlowRoute(base[trimIdx - 1]?.name)) {
            trimIdx -= 1;
          }
          return { ...prev, [currentTab]: [...base.slice(0, trimIdx), nextRoute] };
        }
        return { ...prev, [currentTab]: [...base, nextRoute] };
      });
    },
    [isLoggedInRef, setNotificationsOpen],
  );

  const openPost = useCallback(
    (slugOrTitle: string, post?: IPostItem, highlightCommentId?: string) => {
      setNotificationsOpen(false);
      const tab = activeTabRef.current;
      setTabStacks((prev) => {
        const stack = prev[tab] ?? [rootRouteForTab(tab, isLoggedInRef.current)];
        return {
          ...prev,
          [tab]: [
            ...stack,
            { name: 'post-detail', slugOrTitle, initialPost: post, highlightCommentId },
          ],
        };
      });
    },
    [isLoggedInRef, setNotificationsOpen],
  );

  const openEditPost = useCallback(
    (post: IPostItem) => {
      setNotificationsOpen(false);
      const slugOrId = post.id || post.slug || post._id;
      if (!slugOrId) {
        return;
      }
      const tab = activeTabRef.current;
      setTabStacks((prev) => {
        const stack = prev[tab] ?? [rootRouteForTab(tab, isLoggedInRef.current)];
        const top = stack[stack.length - 1];
        if (top && top.name === 'edit-post' && top.slugOrId === slugOrId) {
          return prev;
        }
        return {
          ...prev,
          [tab]: [...stack, { name: 'edit-post', slugOrId, initialPost: post }],
        };
      });
    },
    [isLoggedInRef, setNotificationsOpen],
  );

  const finishEditPost = useCallback(
    (updatedPost: IPostItem) => {
      setNotificationsOpen(false);
      setPostsVersion((prev) => prev + 1);
      const canonicalRef = updatedPost.slug || updatedPost.id || updatedPost._id;
      const tab = activeTabRef.current;
      setTabStacks((prev) => {
        const stack = prev[tab] ?? [rootRouteForTab(tab, isLoggedInRef.current)];
        const top = stack[stack.length - 1];
        const below = stack.length >= 2 ? stack[stack.length - 2] : undefined;

        if (top?.name === 'edit-post' && below?.name === 'post-detail') {
          return {
            ...prev,
            [tab]: [
              ...stack.slice(0, -2),
              {
                ...below,
                slugOrTitle: canonicalRef || below.slugOrTitle,
                initialPost: updatedPost,
              },
            ],
          };
        }

        if (top?.name === 'edit-post') {
          const base = stack.slice(0, -1);
          return {
            ...prev,
            [tab]: [
              ...base,
              {
                name: 'post-detail',
                slugOrTitle: canonicalRef,
                initialPost: updatedPost,
              },
            ],
          };
        }

        return {
          ...prev,
          [tab]: [
            ...stack,
            {
              name: 'post-detail',
              slugOrTitle: canonicalRef,
              initialPost: updatedPost,
            },
          ],
        };
      });
    },
    [isLoggedInRef, setNotificationsOpen, setPostsVersion],
  );

  const finishDeletePost = useCallback(
    (deletedIdOrSlug?: string) => {
      setNotificationsOpen(false);
      setExternalSharePost(null);
      setForwardModalPost(null);
      setForwardModalHint(null);
      setPostsVersion((prev) => prev + 1);

      const normalizedTarget =
        typeof deletedIdOrSlug === 'string' && deletedIdOrSlug.trim().length > 0
          ? deletedIdOrSlug.trim().toLowerCase()
          : null;
      const originTab = activeTabRef.current;

      const matchesDeleted = (entry: ScreenRoute): boolean => {
        if (entry.name !== 'post-detail' && entry.name !== 'edit-post') {
          return false;
        }
        if (!normalizedTarget) {
          return true;
        }
        const candidates: Array<string | undefined> =
          entry.name === 'post-detail'
            ? [
                entry.slugOrTitle,
                entry.initialPost?.id,
                entry.initialPost?._id,
                entry.initialPost?.slug,
              ]
            : [
                entry.slugOrId,
                entry.initialPost?.id,
                entry.initialPost?._id,
                entry.initialPost?.slug,
              ];
        return candidates.some(
          (candidate) =>
            typeof candidate === 'string' && candidate.trim().toLowerCase() === normalizedTarget,
        );
      };

      const scrubStack = (tabKey: TabKey, stack: ScreenRoute[]): ScreenRoute[] => {
        const cleaned = stack.filter((entry) => !matchesDeleted(entry));
        if (tabKey === originTab) {
          while (
            cleaned.length > 0 &&
            (cleaned[cleaned.length - 1]?.name === 'edit-post' ||
              cleaned[cleaned.length - 1]?.name === 'post-detail')
          ) {
            cleaned.pop();
          }
        }
        return cleaned.length > 0 ? cleaned : [rootRouteForTab(tabKey, isLoggedInRef.current)];
      };

      setTabStacks((prev) => ({
        home: [{ name: 'home' }],
        chat: scrubStack('chat', prev.chat ?? []),
        write: scrubStack('write', prev.write ?? []),
        account: scrubStack('account', prev.account ?? []),
      }));
      activeTabRef.current = 'home';
      setActiveTab('home');
    },
    [
      isLoggedInRef,
      setExternalSharePost,
      setForwardModalHint,
      setForwardModalPost,
      setNotificationsOpen,
      setPostsVersion,
    ],
  );

  const openChat = useCallback(
    (conversationId?: string) => {
      setNotificationsOpen(false);
      activeTabRef.current = 'chat';
      setActiveTab('chat');
      setTabStacks((prev) => ({
        ...prev,
        chat: [{ name: 'chat', conversationId }],
      }));
      setChatNavigationNonce((prev) => prev + 1);
    },
    [setChatNavigationNonce, setNotificationsOpen],
  );

  const clearChatRouteConversation = useCallback(() => {
    if (isBubbleMode) {
      return;
    }
    setTabStacks((prev) => {
      const stack = prev.chat ?? [{ name: 'chat' }];
      let changed = false;
      const cleaned = stack.map((entry) => {
        if (entry.name === 'chat' && entry.conversationId) {
          changed = true;
          return { name: 'chat' as const };
        }
        return entry;
      });
      return changed ? { ...prev, chat: cleaned } : prev;
    });
  }, [isBubbleMode]);

  const openAbout = useCallback(() => {
    setNotificationsOpen(false);
    const tab = activeTabRef.current;
    setTabStacks((prev) => {
      const stack = prev[tab] ?? [rootRouteForTab(tab, isLoggedInRef.current)];
      const top = stack[stack.length - 1];
      if (top && top.name === 'about') {
        return prev;
      }
      return {
        ...prev,
        [tab]: [...stack, { name: 'about' }],
      };
    });
  }, [isLoggedInRef, setNotificationsOpen]);

  const navigateAuth = useCallback(
    (screen: AuthScreenName) => {
      setNotificationsOpen(false);
      const tab = activeTabRef.current;
      setTabStacks((prev) => {
        const stack = prev[tab] ?? [rootRouteForTab(tab, isLoggedInRef.current)];
        const top = stack[stack.length - 1];
        if (top && top.name === screen) {
          return prev;
        }
        return {
          ...prev,
          [tab]: [...stack, { name: screen }],
        };
      });
    },
    [isLoggedInRef, setNotificationsOpen],
  );

  const goBack = useCallback(() => {
    const tab = activeTabRef.current;
    const stack = tabStacksRef.current[tab] ?? [];
    if (stack.length > 1) {
      setTabStacks((prev) => {
        const cur = prev[tab] ?? [];
        if (cur.length <= 1) {
          return prev;
        }
        return {
          ...prev,
          [tab]: cur.slice(0, -1),
        };
      });
      return;
    }

    if (isBubbleMode) {
      return;
    }

    if (tab !== 'home') {
      activeTabRef.current = 'home';
      setActiveTab('home');
      return;
    }

    setTabStacks((prev) => ({
      ...prev,
      home: [{ name: 'home' }],
    }));
  }, [isBubbleMode]);

  const registerBackHandler = useCallback(
    (id: string, priority: number, handler: BackHandler): (() => void) => {
      const entry: RegisteredBackHandler = { id, priority, handler };
      backHandlersRef.current.set(id, entry);
      setBackHandlerCount(backHandlersRef.current.size);

      return () => {
        if (backHandlersRef.current.get(id) === entry) {
          backHandlersRef.current.delete(id);
          setBackHandlerCount(backHandlersRef.current.size);
        }
      };
    },
    [],
  );

  useEffect(() => {
    const emitter = getGlobalEventEmitter();
    if (!emitter || typeof emitter.addListener !== 'function') {
      return;
    }

    const handleAndroidBack = () => {
      const entries = Array.from(backHandlersRef.current.values()).sort(
        (a, b) => b.priority - a.priority,
      );
      for (const entry of entries) {
        try {
          if (entry.handler()) {
            return;
          }
        } catch {
          // Continue to next handler if a back handler throws
        }
      }
      const curTab = activeTabRef.current;
      const curStack = tabStacksRef.current[curTab] ?? [];
      if (curStack.length > 1) {
        goBack();
        return;
      }
      if (!isBubbleMode && curTab !== 'home') {
        activeTabRef.current = 'home';
        setActiveTab('home');
      }
    };

    const handleSsoSession = (...args: unknown[]) => {
      const first = args[0];
      const raw = Array.isArray(first) ? first[0] : first;
      if (!raw || typeof raw !== 'object') {
        return;
      }
      const payload = raw as Partial<SsoSessionEventPayload>;
      const nextToken = typeof payload.token === 'string' ? payload.token.trim() : '';
      const nextUserId = typeof payload.userId === 'string' ? payload.userId.trim() : '';
      if (!nextToken) {
        return;
      }

      setSession(nextToken, nextUserId);
      void refreshProfileInternal(nextToken).catch(() => {});

      const curTab = activeTabRef.current;
      const curStack = tabStacksRef.current[curTab] ?? [];
      const top = curStack[curStack.length - 1];
      if (!top || !isAuthFlowRoute(top.name)) {
        return;
      }

      let trimIdx = curStack.length;
      while (trimIdx > 0 && isAuthFlowRoute(curStack[trimIdx - 1]?.name)) {
        trimIdx -= 1;
      }
      const below = curStack.slice(0, trimIdx);
      if (below.length > 0 && below[below.length - 1]?.name !== 'home') {
        setTabStacks((prev) => ({
          ...prev,
          [curTab]: below,
        }));
        return;
      }

      setTabStacks((prev) => ({
        ...prev,
        ...(curTab !== 'account'
          ? { [curTab]: below.length > 0 ? below : [rootRouteForTab(curTab, true)] }
          : {}),
        account: [{ name: 'profile' }],
      }));
      activeTabRef.current = 'account';
      setActiveTab('account');
    };

    const handleOpenConversation = (...args: unknown[]) => {
      const first = args[0];
      const raw = Array.isArray(first) ? first[0] : first;
      let conversationId = '';
      if (typeof raw === 'string') {
        conversationId = raw.trim();
      } else if (raw && typeof raw === 'object') {
        const payload = raw as { conversationId?: unknown };
        if (typeof payload.conversationId === 'string') {
          conversationId = payload.conversationId.trim();
        }
      }
      if (!conversationId) {
        return;
      }
      openChat(conversationId);
    };

    emitter.addListener('androidBack', handleAndroidBack);
    emitter.addListener('ssoSession', handleSsoSession);
    emitter.addListener('openConversation', handleOpenConversation);

    return () => {
      try {
        emitter.removeListener?.('androidBack', handleAndroidBack);
        emitter.removeListener?.('ssoSession', handleSsoSession);
        emitter.removeListener?.('openConversation', handleOpenConversation);
      } catch {
        // ignore listener cleanup errors
      }
    };
  }, [goBack, isBubbleMode, setSession, refreshProfileInternal, openChat]);

  return {
    activeTab,
    setActiveTab,
    activeTabRef,
    tabStacks,
    setTabStacks,
    tabStacksRef,
    backHandlerCount,
    navigateTab,
    navigateReplace,
    openPost,
    openEditPost,
    finishEditPost,
    finishDeletePost,
    openChat,
    clearChatRouteConversation,
    openAbout,
    navigateAuth,
    goBack,
    registerBackHandler,
  };
}
