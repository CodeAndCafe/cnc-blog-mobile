import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';

import {
  MAX_MEMBER_NICKNAME_LENGTH,
  addGroupMembers,
  createGroupChat,
  getChatUsers,
  openDirectChat,
} from '../../api/client';
import type { ChatBubbleContextValue } from '../../store/ChatBubbleContext';
import type {
  IChatConversation,
  IChatParticipant,
  IChatUserDirectory,
} from '../../types/models';
import type { TranslateFn } from '../../utils/time';
import {
  MAX_GROUP_MEMBERS,
  MEMBER_FEEDBACK_DURATION_MS,
  PUBLIC_WEB_ORIGIN,
  USER_PICKER_DEBOUNCE_MS,
} from './chatTypes';

export interface UseChatGroupAndBubbleActionsOptions {
  authToken: string | null;
  authUserId: string | null;
  isBubbleMode: boolean;
  t: TranslateFn;
  selectedConversationId: string | null;
  selectedConversationIdRef: { current: string | null };
  activeConversation: IChatConversation | null;
  chatBubble: ChatBubbleContextValue | null;
  upsertChatConversation: (conv: IChatConversation) => void;
  uploadGroupAvatar: (
    conversationId: string,
  ) => Promise<{ ok: boolean; cancelled?: boolean; error?: string }>;
  removeGroupAvatar: (conversationId: string) => Promise<unknown>;
  updateGroupMemberNickname: (
    conversationId: string,
    memberId: string,
    nickname: string | null,
  ) => Promise<unknown>;
  openExternalUrl: (url: string) => void;
  setSelectedConversationId: (id: string | null) => void;
  setListError: (err: string | null) => void;
  setSearchQuery: (q: string) => void;
  setSearchUsers: (users: IChatUserDirectory[]) => void;
  setMoreMenuOpen: (open: boolean) => void;
}

export function useChatGroupAndBubbleActions({
  authToken,
  authUserId,
  isBubbleMode,
  t,
  selectedConversationId,
  selectedConversationIdRef,
  activeConversation,
  chatBubble,
  upsertChatConversation,
  uploadGroupAvatar,
  removeGroupAvatar,
  updateGroupMemberNickname,
  openExternalUrl,
  setSelectedConversationId,
  setListError,
  setSearchQuery,
  setSearchUsers,
  setMoreMenuOpen,
}: UseChatGroupAndBubbleActionsOptions) {
  // Floating New Group sheet state
  const [newGroupOpen, setNewGroupOpen] = useState<boolean>(false);
  const [newGroupMemberSearch, setNewGroupMemberSearch] = useState<string>('');
  const [directoryUsers, setDirectoryUsers] = useState<IChatUserDirectory[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState<boolean>(false);
  const [newGroupTitle, setNewGroupTitle] = useState<string>('');
  const [newGroupSelectedUsers, setNewGroupSelectedUsers] = useState<IChatUserDirectory[]>([]);
  const [newGroupSubmitting, setNewGroupSubmitting] = useState<boolean>(false);
  const [newGroupError, setNewGroupError] = useState<string | null>(null);

  // Unified Floating Chat Info & Members sheet + embedded Add Members picker
  const [chatInfoOpen, setChatInfoOpen] = useState<boolean>(false);
  const [addMembersOpen, setAddMembersOpen] = useState<boolean>(false);
  const [addMemberSearch, setAddMemberSearch] = useState<string>('');
  const [selectedAddUsers, setSelectedAddUsers] = useState<IChatUserDirectory[]>([]);
  const [addingMembers, setAddingMembers] = useState<boolean>(false);
  const [addMembersError, setAddMembersError] = useState<string | null>(null);
  const [memberFeedback, setMemberFeedback] = useState<string | null>(null);
  const [bubbleFeedback, setBubbleFeedback] = useState<string | null>(null);
  const [groupAvatarUploading, setGroupAvatarUploading] = useState<boolean>(false);
  const [groupAvatarRemoving, setGroupAvatarRemoving] = useState<boolean>(false);
  const [groupAvatarError, setGroupAvatarError] = useState<string | null>(null);
  const [editingNicknameMemberId, setEditingNicknameMemberId] = useState<string | null>(null);
  const [nicknameDraft, setNicknameDraft] = useState<string>('');
  const [nicknameSaving, setNicknameSaving] = useState<boolean>(false);
  const [nicknameError, setNicknameError] = useState<string | null>(null);

  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bubbleFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showBubbleFeedback = useCallback((message: string) => {
    'background only';
    if (bubbleFeedbackTimerRef.current !== null) {
      clearTimeout(bubbleFeedbackTimerRef.current);
    }
    setBubbleFeedback(message);
    bubbleFeedbackTimerRef.current = setTimeout(() => {
      'background only';
      setBubbleFeedback(null);
      bubbleFeedbackTimerRef.current = null;
    }, MEMBER_FEEDBACK_DURATION_MS);
  }, []);

  const showMemberFeedback = useCallback((message: string) => {
    'background only';
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current);
    }
    setMemberFeedback(message);
    feedbackTimerRef.current = setTimeout(() => {
      'background only';
      setMemberFeedback(null);
      feedbackTimerRef.current = null;
    }, MEMBER_FEEDBACK_DURATION_MS);
  }, []);

  const closeNewGroupSheet = useCallback(() => {
    'background only';
    setNewGroupOpen(false);
    setNewGroupMemberSearch('');
    setNewGroupError(null);
  }, []);

  const handleOpenChatInfo = useCallback(() => {
    'background only';
    setMoreMenuOpen(false);
    setChatInfoOpen(true);
  }, [setMoreMenuOpen]);

  const closeChatInfoSheet = useCallback(() => {
    'background only';
    setChatInfoOpen(false);
    setAddMembersOpen(false);
    setAddMemberSearch('');
    setSelectedAddUsers([]);
    setAddMembersError(null);
    setGroupAvatarError(null);
    setEditingNicknameMemberId(null);
    setNicknameDraft('');
    setNicknameError(null);
    setBubbleFeedback(null);
    if (bubbleFeedbackTimerRef.current !== null) {
      clearTimeout(bubbleFeedbackTimerRef.current);
      bubbleFeedbackTimerRef.current = null;
    }
  }, []);

  const resetThreadInfoOnSwitch = useCallback((hasConversation: boolean) => {
    'background only';
    setChatInfoOpen(false);
    setAddMembersOpen(false);
    setSelectedAddUsers([]);
    setAddMemberSearch('');
    setAddMembersError(null);
    setMemberFeedback(null);
    if (hasConversation) {
      setBubbleFeedback(null);
      if (bubbleFeedbackTimerRef.current !== null) {
        clearTimeout(bubbleFeedbackTimerRef.current);
        bubbleFeedbackTimerRef.current = null;
      }
    }
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  }, []);

  const resetAllOnLogout = useCallback(() => {
    'background only';
    setNewGroupOpen(false);
    setNewGroupSelectedUsers([]);
    setChatInfoOpen(false);
    setAddMembersOpen(false);
    setSelectedAddUsers([]);
    setMemberFeedback(null);
  }, []);

  useEffect(() => {
    'background only';
    return () => {
      'background only';
      if (feedbackTimerRef.current !== null) {
        clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
      if (bubbleFeedbackTimerRef.current !== null) {
        clearTimeout(bubbleFeedbackTimerRef.current);
        bubbleFeedbackTimerRef.current = null;
      }
    };
  }, []);

  // Debounced user directory search when creating a group or adding group members
  const activePickerQuery = addMembersOpen ? addMemberSearch : newGroupMemberSearch;
  useEffect(() => {
    'background only';
    if (!authToken || (!newGroupOpen && !addMembersOpen)) {
      return;
    }
    let cancelled = false;
    setDirectoryLoading(true);
    const trimmed = activePickerQuery.trim();
    const delay = trimmed ? USER_PICKER_DEBOUNCE_MS : 0;

    const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
      'background only';
      getChatUsers(trimmed, 30, authToken ?? undefined)
        .then((res) => {
          'background only';
          if (!cancelled) {
            setDirectoryUsers(res.users);
          }
        })
        .catch(() => {
          'background only';
          // Keep existing directory snapshot on transient search error
        })
        .finally(() => {
          'background only';
          if (!cancelled) {
            setDirectoryLoading(false);
          }
        });
    }, delay);

    return () => {
      'background only';
      cancelled = true;
      clearTimeout(timer);
    };
  }, [authToken, newGroupOpen, addMembersOpen, activePickerQuery]);

  const existingMemberIds = useMemo(() => {
    const ids = new Set<string>();
    if (authUserId) {
      ids.add(authUserId);
    }
    for (const member of activeConversation?.members ?? []) {
      if (member.id) {
        ids.add(member.id);
      }
    }
    return ids;
  }, [activeConversation?.members, authUserId]);

  const effectiveGroupMemberCount = useMemo(() => {
    if (!activeConversation) {
      return 0;
    }
    return Math.max(activeConversation.members.length, activeConversation.memberCount || 0);
  }, [activeConversation]);

  const remainingGroupSlots = useMemo(
    () => Math.max(0, MAX_GROUP_MEMBERS - effectiveGroupMemberCount),
    [effectiveGroupMemberCount],
  );

  // Prune users who were concurrently added to the group via SSE
  useEffect(() => {
    'background only';
    if (!activeConversation || activeConversation.kind !== 'group') {
      return;
    }
    setSelectedAddUsers((prev) => {
      const pruned = prev.filter((u) => !existingMemberIds.has(u.id));
      return pruned.length === prev.length ? prev : pruned;
    });
  }, [activeConversation, existingMemberIds]);

  const addableGroupUsers = useMemo(() => {
    if (!activeConversation || activeConversation.kind !== 'group') {
      return [];
    }
    return directoryUsers.filter((u) => !existingMemberIds.has(u.id));
  }, [activeConversation, directoryUsers, existingMemberIds]);

  const newGroupCandidates = useMemo(() => {
    if (!authUserId) {
      return directoryUsers;
    }
    return directoryUsers.filter((u) => u.id !== authUserId);
  }, [directoryUsers, authUserId]);

  const selectedAddIdSet = useMemo(
    () => new Set(selectedAddUsers.map((u) => u.id)),
    [selectedAddUsers],
  );

  const newGroupSelectedIdSet = useMemo(
    () => new Set(newGroupSelectedUsers.map((u) => u.id)),
    [newGroupSelectedUsers],
  );

  const handleToggleNewGroupMember = useCallback(
    (user: IChatUserDirectory) => {
      'background only';
      setNewGroupError(null);
      setNewGroupSelectedUsers((prev) => {
        if (prev.some((item) => item.id === user.id)) {
          return prev.filter((item) => item.id !== user.id);
        }
        if (prev.length + 1 >= MAX_GROUP_MEMBERS) {
          setNewGroupError(t('chat.maxMembersReached', { max: MAX_GROUP_MEMBERS }));
          return prev;
        }
        return [...prev, user];
      });
    },
    [t],
  );

  const handleRemoveNewGroupMember = useCallback((userId: string) => {
    'background only';
    setNewGroupError(null);
    setNewGroupSelectedUsers((prev) => prev.filter((item) => item.id !== userId));
  }, []);

  const handleCreateGroup = useCallback(async () => {
    'background only';
    if (!authToken || newGroupSubmitting) {
      return;
    }
    const trimmedTitle = newGroupTitle.trim();
    if (!trimmedTitle) {
      setNewGroupError(t('chat.validationGroupTitle'));
      return;
    }
    if (newGroupSelectedUsers.length === 0) {
      setNewGroupError(t('chat.validationGroupMembers'));
      return;
    }
    if (newGroupSelectedUsers.length + 1 > MAX_GROUP_MEMBERS) {
      setNewGroupError(t('chat.maxMembersReached', { max: MAX_GROUP_MEMBERS }));
      return;
    }

    const memberIds = newGroupSelectedUsers.map((u) => u.id);
    setNewGroupSubmitting(true);
    setNewGroupError(null);
    try {
      const res = await createGroupChat(trimmedTitle, memberIds, authToken);
      if (res.conversation.id) {
        upsertChatConversation(res.conversation);
        setNewGroupTitle('');
        setNewGroupSelectedUsers([]);
        setNewGroupMemberSearch('');
        setNewGroupOpen(false);
        setSelectedConversationId(res.conversation.id);
      }
    } catch (err: unknown) {
      setNewGroupError(err instanceof Error && err.message ? err.message : t('common.error'));
    } finally {
      setNewGroupSubmitting(false);
    }
  }, [
    authToken,
    newGroupSubmitting,
    newGroupTitle,
    newGroupSelectedUsers,
    t,
    upsertChatConversation,
    setSelectedConversationId,
  ]);

  const handleStartDirectChat = useCallback(
    async (user: IChatUserDirectory | IChatParticipant) => {
      'background only';
      if (!authToken || !user.id) {
        return;
      }
      setListError(null);
      try {
        const res = await openDirectChat({ recipientUserId: user.id }, authToken);
        if (res.conversation.id) {
          upsertChatConversation(res.conversation);
          setSearchQuery('');
          setSearchUsers([]);
          setChatInfoOpen(false);
          setAddMembersOpen(false);
          setSelectedConversationId(res.conversation.id);
        }
      } catch (err: unknown) {
        setListError(
          err instanceof Error && err.message ? err.message : t('chat.startDirectError'),
        );
      }
    },
    [
      authToken,
      upsertChatConversation,
      setListError,
      setSearchQuery,
      setSearchUsers,
      setSelectedConversationId,
      t,
    ],
  );

  const handleOpenMemberCv = useCallback(
    (username: string) => {
      'background only';
      const clean = username.trim();
      if (!clean) {
        return;
      }
      openExternalUrl(`${PUBLIC_WEB_ORIGIN}/${encodeURIComponent(clean)}`);
    },
    [openExternalUrl],
  );

  const handleToggleAddMember = useCallback(
    (user: IChatUserDirectory) => {
      'background only';
      setAddMembersError(null);
      setSelectedAddUsers((prev) => {
        if (prev.some((item) => item.id === user.id)) {
          return prev.filter((item) => item.id !== user.id);
        }
        if (prev.length >= remainingGroupSlots) {
          setAddMembersError(t('chat.maxMembersReached', { max: MAX_GROUP_MEMBERS }));
          return prev;
        }
        return [...prev, user];
      });
    },
    [remainingGroupSlots, t],
  );

  const handleRemoveSelectedAddMember = useCallback((userId: string) => {
    'background only';
    setAddMembersError(null);
    setSelectedAddUsers((prev) => prev.filter((item) => item.id !== userId));
  }, []);

  const handleSubmitAddMembers = useCallback(async () => {
    'background only';
    if (!authToken || !selectedConversationId || selectedAddUsers.length === 0 || addingMembers) {
      return;
    }
    if (selectedAddUsers.length > remainingGroupSlots) {
      setAddMembersError(t('chat.maxMembersReached', { max: MAX_GROUP_MEMBERS }));
      return;
    }

    const memberIds = selectedAddUsers.map((u) => u.id);
    setAddingMembers(true);
    setAddMembersError(null);
    try {
      const res = await addGroupMembers(selectedConversationId, memberIds, authToken);
      if (res.conversation.id) {
        upsertChatConversation(res.conversation);
      }
      setSelectedAddUsers([]);
      setAddMemberSearch('');
      setAddMembersOpen(false);
      showMemberFeedback(t('chat.addedMembersSuccess', { count: memberIds.length }));
    } catch (err: unknown) {
      setAddMembersError(
        err instanceof Error && err.message ? err.message : t('chat.addMembersError'),
      );
    } finally {
      setAddingMembers(false);
    }
  }, [
    authToken,
    selectedConversationId,
    selectedAddUsers,
    addingMembers,
    remainingGroupSlots,
    upsertChatConversation,
    showMemberFeedback,
    t,
  ]);

  const handleOpenNativeBubble = useCallback(
    async (conversationId: string) => {
      'background only';
      if (!chatBubble || !conversationId) {
        return;
      }
      const alreadyActive = chatBubble.activeBubbleIds.includes(conversationId);
      const willReplaceOldest =
        !alreadyActive && chatBubble.activeBubbleIds.length >= chatBubble.maxActiveBubbles;
      const result = await chatBubble.openNativeBubble(conversationId);
      if (result === 'opened') {
        if (!isBubbleMode) {
          closeChatInfoSheet();
          setSelectedConversationId(null);
        }
        showBubbleFeedback(
          willReplaceOldest
            ? t('chatBubble.openBubbleReplacedOldest')
            : t('chatBubble.openBubbleSuccess'),
        );
      } else if (result === 'needs_notification_permission') {
        showBubbleFeedback(t('chatBubble.openBubbleNeedsNotification'));
      } else if (result === 'needs_bubble_setting') {
        showBubbleFeedback(t('chatBubble.openBubbleNeedsSetting'));
      }
    },
    [chatBubble, closeChatInfoSheet, isBubbleMode, setSelectedConversationId, showBubbleFeedback, t],
  );

  const handleCloseNativeBubble = useCallback(
    async (conversationId: string) => {
      'background only';
      if (!chatBubble || !conversationId) {
        return;
      }
      const closed = await chatBubble.dismissSystemBubble(conversationId);
      if (closed) {
        showBubbleFeedback(t('chatBubble.closeBubbleSuccess'));
      }
    },
    [chatBubble, showBubbleFeedback, t],
  );

  const handleUploadGroupAvatar = useCallback(async () => {
    'background only';
    const targetId = selectedConversationIdRef.current;
    if (!targetId || groupAvatarUploading || groupAvatarRemoving) {
      return;
    }
    setGroupAvatarUploading(true);
    setGroupAvatarError(null);
    try {
      const res = await uploadGroupAvatar(targetId);
      if (res.cancelled) {
        return;
      }
      if (!res.ok) {
        const mappedError =
          res.error === 'file_too_large'
            ? t('chat.groupAvatarTooLarge')
            : res.error === 'bridge_unavailable'
              ? t('chat.attachmentUnsupported')
              : res.error && res.error !== 'upload_failed' && res.error !== 'invalid_response'
                ? res.error
                : t('chat.groupAvatarError');
        setGroupAvatarError(mappedError);
        return;
      }
      showMemberFeedback(t('chat.groupAvatarUpdated'));
    } catch (err: unknown) {
      setGroupAvatarError(
        err instanceof Error && err.message ? err.message : t('chat.groupAvatarError'),
      );
    } finally {
      setGroupAvatarUploading(false);
    }
  }, [
    selectedConversationIdRef,
    groupAvatarRemoving,
    groupAvatarUploading,
    showMemberFeedback,
    t,
    uploadGroupAvatar,
  ]);

  const handleRemoveGroupAvatar = useCallback(async () => {
    'background only';
    const targetId = selectedConversationIdRef.current;
    if (!targetId || groupAvatarUploading || groupAvatarRemoving) {
      return;
    }
    setGroupAvatarRemoving(true);
    setGroupAvatarError(null);
    try {
      await removeGroupAvatar(targetId);
      showMemberFeedback(t('chat.groupAvatarRemoved'));
    } catch (err: unknown) {
      setGroupAvatarError(
        err instanceof Error && err.message ? err.message : t('chat.groupAvatarError'),
      );
    } finally {
      setGroupAvatarRemoving(false);
    }
  }, [
    selectedConversationIdRef,
    groupAvatarRemoving,
    groupAvatarUploading,
    removeGroupAvatar,
    showMemberFeedback,
    t,
  ]);

  const handleStartEditNickname = useCallback(
    (member: IChatParticipant) => {
      'background only';
      setNicknameError(null);
      if (editingNicknameMemberId === member.id) {
        setEditingNicknameMemberId(null);
        setNicknameDraft('');
        return;
      }
      setEditingNicknameMemberId(member.id);
      setNicknameDraft(typeof member.nickname === 'string' ? member.nickname.trim() : '');
    },
    [editingNicknameMemberId],
  );

  const handleSaveMemberNickname = useCallback(
    async (memberId: string, clear = false) => {
      'background only';
      const targetId = selectedConversationIdRef.current;
      if (!targetId || !memberId || nicknameSaving) {
        return;
      }
      const nextNick = clear ? null : nicknameDraft.trim();
      if (!clear && nextNick && nextNick.length > MAX_MEMBER_NICKNAME_LENGTH) {
        setNicknameError(t('chat.nicknameTooLong', { max: MAX_MEMBER_NICKNAME_LENGTH }));
        return;
      }
      setNicknameSaving(true);
      setNicknameError(null);
      try {
        await updateGroupMemberNickname(
          targetId,
          memberId,
          nextNick && nextNick.length > 0 ? nextNick : null,
        );
        setEditingNicknameMemberId(null);
        setNicknameDraft('');
        showMemberFeedback(
          nextNick && nextNick.length > 0
            ? t('chat.nicknameSaved')
            : t('chat.nicknameCleared'),
        );
      } catch (err: unknown) {
        setNicknameError(
          err instanceof Error && err.message ? err.message : t('chat.nicknameSaveError'),
        );
      } finally {
        setNicknameSaving(false);
      }
    },
    [
      selectedConversationIdRef,
      nicknameDraft,
      nicknameSaving,
      showMemberFeedback,
      t,
      updateGroupMemberNickname,
    ],
  );

  return {
    newGroupOpen,
    setNewGroupOpen,
    newGroupMemberSearch,
    setNewGroupMemberSearch,
    directoryLoading,
    newGroupTitle,
    setNewGroupTitle,
    newGroupSelectedUsers,
    newGroupSubmitting,
    newGroupError,
    setNewGroupError,
    newGroupCandidates,
    newGroupSelectedIdSet,
    closeNewGroupSheet,
    handleToggleNewGroupMember,
    handleRemoveNewGroupMember,
    handleCreateGroup,
    chatInfoOpen,
    handleOpenChatInfo,
    closeChatInfoSheet,
    addMembersOpen,
    setAddMembersOpen,
    addMemberSearch,
    setAddMemberSearch,
    selectedAddUsers,
    setSelectedAddUsers,
    addingMembers,
    addMembersError,
    setAddMembersError,
    memberFeedback,
    setMemberFeedback,
    bubbleFeedback,
    groupAvatarUploading,
    groupAvatarRemoving,
    groupAvatarError,
    editingNicknameMemberId,
    setEditingNicknameMemberId,
    nicknameDraft,
    setNicknameDraft,
    nicknameSaving,
    nicknameError,
    setNicknameError,
    effectiveGroupMemberCount,
    remainingGroupSlots,
    addableGroupUsers,
    selectedAddIdSet,
    handleStartDirectChat,
    handleOpenMemberCv,
    handleToggleAddMember,
    handleRemoveSelectedAddMember,
    handleSubmitAddMembers,
    handleOpenNativeBubble,
    handleCloseNativeBubble,
    handleUploadGroupAvatar,
    handleRemoveGroupAvatar,
    handleStartEditNickname,
    handleSaveMemberNickname,
    resetThreadInfoOnSwitch,
    resetAllOnLogout,
  };
}
