import { resolveMediaUrl } from '../../api/client';
import { LynxInput } from '../../components/LynxInput';
import { NavIcon } from '../../components/NavIcons';
import { localizeStickerPreview } from '../../lib/chatStickers';
import type { ChatBubbleContextValue } from '../../store/ChatBubbleContext';
import type {
  IChatConversation,
  IChatStickerPack,
  IChatUserDirectory,
  IChatUserPresence,
  LanguageCode,
} from '../../types/models';
import { formatRelativeTime, getAuthorInitials, type TranslateFn } from '../../utils/time';
import { ChatNewGroupSheet } from './ChatNewGroupSheet';
import { resolveConversationDisplay, resolveUserPresence } from './chatHelpers';
import type { ConversationFilter } from './chatTypes';

export interface ChatConversationListProps {
  t: TranslateFn;
  locale: LanguageCode;
  primaryIconColor: string;
  isBubbleMode: boolean;
  chatBubble: ChatBubbleContextValue | null;
  chatConnected: boolean;
  chatLoading: boolean;
  chatListError: string | null;
  listError: string | null;
  bubbleFeedback: string | null;
  chatConversations: IChatConversation[];
  filteredConversations: IChatConversation[];
  groupCount: number;
  unreadConvCount: number;
  filter: ConversationFilter;
  onFilterChange: (next: ConversationFilter) => void;
  searchQuery: string;
  onSearchQueryChange: (next: string) => void;
  searchUsers: IChatUserDirectory[];
  searchingUsers: boolean;
  presenceByUserId: Record<string, IChatUserPresence>;
  stickerPacks: IChatStickerPack[];
  failedImages: Record<string, boolean>;
  onImageError: (key: string) => void;
  onRefreshConversations: () => void;
  onOpenNewGroup: () => void;
  onStartDirectChat: (user: IChatUserDirectory) => void;
  onSelectConversation: (conversationId: string) => void;
  // New group sheet props
  newGroupOpen: boolean;
  newGroupTitle: string;
  onNewGroupTitleChange: (val: string) => void;
  newGroupMemberSearch: string;
  onNewGroupMemberSearchChange: (val: string) => void;
  newGroupSelectedUsers: IChatUserDirectory[];
  newGroupCandidates: IChatUserDirectory[];
  newGroupSelectedIdSet: Set<string>;
  directoryLoading: boolean;
  newGroupError: string | null;
  newGroupSubmitting: boolean;
  onToggleNewGroupMember: (user: IChatUserDirectory) => void;
  onRemoveNewGroupMember: (userId: string) => void;
  onCreateGroup: () => void;
  onCloseNewGroup: () => void;
}

export function ChatConversationList({
  t,
  locale,
  primaryIconColor,
  isBubbleMode,
  chatBubble,
  chatConnected,
  chatLoading,
  chatListError,
  listError,
  bubbleFeedback,
  chatConversations,
  filteredConversations,
  groupCount,
  unreadConvCount,
  filter,
  onFilterChange,
  searchQuery,
  onSearchQueryChange,
  searchUsers,
  searchingUsers,
  presenceByUserId,
  stickerPacks,
  failedImages,
  onImageError,
  onRefreshConversations,
  onOpenNewGroup,
  onStartDirectChat,
  onSelectConversation,
  newGroupOpen,
  newGroupTitle,
  onNewGroupTitleChange,
  newGroupMemberSearch,
  onNewGroupMemberSearchChange,
  newGroupSelectedUsers,
  newGroupCandidates,
  newGroupSelectedIdSet,
  directoryLoading,
  newGroupError,
  newGroupSubmitting,
  onToggleNewGroupMember,
  onRemoveNewGroupMember,
  onCreateGroup,
  onCloseNewGroup,
}: ChatConversationListProps) {
  return (
    <view className="chat-list-shell">
      <view className="chat-list-toolbar">
        <view className="chat-toolbar-search">
          <LynxInput
            id="chat-search-input"
            variant="glass-pill"
            leadingIcon="search"
            value={searchQuery}
            onChange={onSearchQueryChange}
            placeholder={t('chat.searchPlaceholder')}
            confirmType="search"
            clearable
          />
        </view>

        {!isBubbleMode && chatBubble && chatBubble.nativeBubbleStatus.bubblesSupported && (
          <view
            className={
              chatBubble.activeBubbleIds.length > 0
                ? 'chat-toolbar-icon-btn chat-toolbar-bubble-btn chat-toolbar-bubble-btn--active'
                : 'chat-toolbar-icon-btn chat-toolbar-bubble-btn'
            }
            accessibility-element={true}
            accessibility-label={t('chatBubble.managerOpenAction', {
              active: chatBubble.activeBubbleIds.length,
              max: chatBubble.maxActiveBubbles,
            })}
            accessibility-traits="button"
            bindtap={() => {
              'background only';
              chatBubble.openBubbleManager();
            }}
          >
            <NavIcon
              name="bubble"
              size={17}
              color={chatBubble.activeBubbleIds.length > 0 ? 'var(--accent-ink)' : primaryIconColor}
              filled={chatBubble.activeBubbleIds.length > 0}
            />
            <text
              className={
                chatBubble.activeBubbleIds.length > 0
                  ? 'chat-toolbar-bubble-count chat-toolbar-bubble-count--active'
                  : 'chat-toolbar-bubble-count'
              }
            >
              {`${chatBubble.activeBubbleIds.length}/${chatBubble.maxActiveBubbles}`}
            </text>
          </view>
        )}

        <view
          className={
            chatLoading
              ? 'chat-toolbar-icon-btn chat-toolbar-icon-btn--loading'
              : 'chat-toolbar-icon-btn'
          }
          accessibility-element={true}
          accessibility-label={t('chat.refresh')}
          accessibility-traits="button"
          bindtap={onRefreshConversations}
        >
          <NavIcon name="refresh" size={18} color={primaryIconColor} />
        </view>

        <view
          className="chat-toolbar-primary-btn"
          accessibility-element={true}
          accessibility-label={t('chat.newGroup')}
          accessibility-traits="button"
          bindtap={onOpenNewGroup}
        >
          <NavIcon name="plus" size={20} color={primaryIconColor} />
        </view>
      </view>

      <scroll-view className="screen-scroll" scroll-orientation="vertical">
        <view className="screen-container chat-list-container">
          {!!listError && (
            <view className="status-banner status-banner--error">
              <text className="status-banner-text status-banner-text--error">{listError}</text>
            </view>
          )}
          {!listError && !!chatListError && chatConversations.length > 0 && (
            <view className="status-banner status-banner--error chat-thread-error-banner">
              <text className="status-banner-text status-banner-text--error">
                {chatListError}
              </text>
              <view
                className="chat-secondary-btn chat-error-retry-btn"
                accessibility-element={true}
                accessibility-label={t('common.retry')}
                accessibility-traits="button"
                bindtap={onRefreshConversations}
              >
                <text className="chat-secondary-btn-text">{t('common.retry')}</text>
              </view>
            </view>
          )}

          <view className="chat-filter-row">
            <view
              className={
                filter === 'all' ? 'chat-filter-pill chat-filter-pill--active' : 'chat-filter-pill'
              }
              accessibility-element
              accessibility-label={t('chat.all')}
              bindtap={() => {
                'background only';
                onFilterChange('all');
              }}
            >
              <text
                className={
                  filter === 'all'
                    ? 'chat-filter-text chat-filter-text--active'
                    : 'chat-filter-text'
                }
              >
                {t('chat.all')}
              </text>
            </view>

            <view
              className={
                filter === 'groups'
                  ? 'chat-filter-pill chat-filter-pill--active'
                  : 'chat-filter-pill'
              }
              accessibility-element
              accessibility-label={t('chat.groups')}
              bindtap={() => {
                'background only';
                onFilterChange('groups');
              }}
            >
              <text
                className={
                  filter === 'groups'
                    ? 'chat-filter-text chat-filter-text--active'
                    : 'chat-filter-text'
                }
              >
                {groupCount > 0 ? `${t('chat.groups')} (${groupCount})` : t('chat.groups')}
              </text>
            </view>

            <view
              className={
                filter === 'unread'
                  ? 'chat-filter-pill chat-filter-pill--active'
                  : 'chat-filter-pill'
              }
              accessibility-element
              accessibility-label={t('chat.unread')}
              bindtap={() => {
                'background only';
                onFilterChange('unread');
              }}
            >
              <text
                className={
                  filter === 'unread'
                    ? 'chat-filter-text chat-filter-text--active'
                    : 'chat-filter-text'
                }
              >
                {unreadConvCount > 0
                  ? `${t('chat.unread')} (${unreadConvCount})`
                  : t('chat.unread')}
              </text>
            </view>

            {!chatConnected && (
              <view className="chat-offline-chip">
                <view className="chat-offline-dot" />
                <text className="chat-offline-text" text-maxline="1">
                  {t('chat.offlineStatus')}
                </text>
              </view>
            )}
          </view>

          {!!bubbleFeedback && (
            <view className="status-banner chat-bubble-feedback-banner">
              <text className="status-banner-text">{bubbleFeedback}</text>
            </view>
          )}

          {searchQuery.trim().length > 0 && (
            <view className="card-surface chat-people-box">
              <text className="chat-panel-label">{t('chat.peopleResults')}</text>
              {searchingUsers ? (
                <text className="muted-text">{t('common.loading')}</text>
              ) : searchUsers.length === 0 ? (
                <text className="muted-text">{t('common.empty')}</text>
              ) : (
                <view className="chat-people-list">
                  {searchUsers.map((user) => {
                    const initials = getAuthorInitials(user.fullName, user.username);
                    const userAvatar = resolveMediaUrl(user.avatarUrl);
                    const userImgKey = `search-user-${user.id}`;
                    const userPresence = resolveUserPresence(user, presenceByUserId);
                    return (
                      <view
                        key={user.id}
                        className="chat-person-row"
                        accessibility-element
                        accessibility-label={user.fullName || user.username}
                        bindtap={() => {
                          'background only';
                          onStartDirectChat(user);
                        }}
                      >
                        <view className="chat-avatar-wrap">
                          {userAvatar && !failedImages[userImgKey] ? (
                            <image
                              className="chat-avatar chat-avatar--sm"
                              src={userAvatar}
                              mode="aspectFill"
                              binderror={() => {
                                'background only';
                                onImageError(userImgKey);
                              }}
                            />
                          ) : (
                            <view className="chat-avatar chat-avatar--sm chat-avatar--fallback">
                              <text className="chat-avatar-text">{initials}</text>
                            </view>
                          )}
                          {userPresence.isOnline && (
                            <view
                              className="chat-online-dot chat-online-dot--sm"
                              accessibility-label={t('chat.onlineA11y')}
                            />
                          )}
                        </view>
                        <view className="chat-person-meta">
                          <text className="chat-person-name" text-maxline="1">
                            {user.fullName || user.username}
                          </text>
                          <text className="chat-person-handle" text-maxline="1">
                            {`@${user.username}`}
                          </text>
                        </view>
                        <text className="chat-person-cta">{t('chat.direct')}</text>
                      </view>
                    );
                  })}
                </view>
              )}
            </view>
          )}

          {chatLoading && chatConversations.length === 0 ? (
            <view className="chat-empty-box">
              <text className="muted-text">{t('chat.loadingConversations')}</text>
            </view>
          ) : chatListError && chatConversations.length === 0 ? (
            <view className="empty-state chat-list-error-state">
              <view className="status-banner status-banner--error chat-thread-error-banner">
                <text className="status-banner-text status-banner-text--error">
                  {chatListError}
                </text>
              </view>
              <view
                className="btn-primary chat-empty-new-group-btn"
                accessibility-element={true}
                accessibility-label={t('common.retry')}
                accessibility-traits="button"
                bindtap={onRefreshConversations}
              >
                <text className="btn-primary-text">{t('common.retry')}</text>
              </view>
            </view>
          ) : filteredConversations.length === 0 ? (
            <view className="empty-state">
              <text className="muted-text">{t('chat.emptyConversations')}</text>
              <view
                className="btn-primary chat-empty-new-group-btn"
                accessibility-element
                accessibility-label={t('chat.newGroup')}
                bindtap={onOpenNewGroup}
              >
                <text className="btn-primary-text">{t('chat.newGroup')}</text>
              </view>
            </view>
          ) : (
            <view className="chat-conv-list">
              {filteredConversations.map((conv) => {
                const display = resolveConversationDisplay(conv, t);
                const isGroup = conv.kind === 'group';
                const timeLabel = formatRelativeTime(conv.lastMessageAt || conv.updatedAt, t);
                const unreadText = conv.unreadCount > 99 ? '99+' : String(conv.unreadCount);
                const convAvatar = resolveMediaUrl(display.avatarUrl);
                const convImgKey = `conv-${conv.id}-${convAvatar}`;
                const convPeerPresence =
                  !isGroup && conv.peerUser
                    ? resolveUserPresence(conv.peerUser, presenceByUserId)
                    : null;

                return (
                  <view
                    key={conv.id}
                    className={
                      conv.unreadCount > 0
                        ? 'chat-conv-item chat-conv-card chat-conv-item--unread'
                        : 'chat-conv-item chat-conv-card'
                    }
                    accessibility-element
                    accessibility-label={display.title}
                    bindtap={() => {
                      'background only';
                      onSelectConversation(conv.id);
                    }}
                  >
                    <view className="chat-avatar-wrap">
                      {convAvatar && !failedImages[convImgKey] ? (
                        <image
                          className="chat-avatar"
                          src={convAvatar}
                          mode="aspectFill"
                          binderror={() => {
                            'background only';
                            onImageError(convImgKey);
                          }}
                        />
                      ) : (
                        <view
                          className={
                            isGroup
                              ? 'chat-avatar chat-avatar--group'
                              : 'chat-avatar chat-avatar--fallback'
                          }
                        >
                          <text className="chat-avatar-text">{display.initials}</text>
                        </view>
                      )}
                      {!isGroup && convPeerPresence?.isOnline && (
                        <view
                          className="chat-online-dot"
                          accessibility-label={t('chat.onlineA11y')}
                        />
                      )}
                    </view>

                    <view className="chat-conv-body">
                      <view className="chat-conv-top-row">
                        <view className="chat-conv-title-group">
                          <text className="chat-conv-title" text-maxline="1">
                            {display.title}
                          </text>
                          {isGroup && (
                            <view className="chat-kind-pill">
                              <text className="chat-kind-pill-text">
                                {t('chat.membersCount', { count: conv.memberCount })}
                              </text>
                            </view>
                          )}
                        </view>
                        {!!timeLabel && <text className="chat-conv-time">{timeLabel}</text>}
                      </view>

                      <view className="chat-conv-bottom-row">
                        <text
                          className={
                            conv.unreadCount > 0
                              ? 'chat-conv-preview chat-conv-preview--unread'
                              : 'chat-conv-preview'
                          }
                          text-maxline="1"
                        >
                          {conv.lastMessagePreview
                            ? localizeStickerPreview(
                                conv.lastMessagePreview,
                                locale,
                                stickerPacks,
                                (label) => t('chat.stickerPreview', { label }),
                              )
                            : t('chat.emptyMessages')}
                        </text>

                        {conv.unreadCount > 0 && (
                          <view className="chat-unread-badge">
                            <text className="chat-unread-badge-text">{unreadText}</text>
                          </view>
                        )}
                      </view>
                    </view>
                  </view>
                );
              })}
            </view>
          )}
        </view>
      </scroll-view>

      {newGroupOpen && (
        <ChatNewGroupSheet
          t={t}
          primaryIconColor={primaryIconColor}
          newGroupTitle={newGroupTitle}
          onTitleChange={onNewGroupTitleChange}
          newGroupMemberSearch={newGroupMemberSearch}
          onMemberSearchChange={onNewGroupMemberSearchChange}
          newGroupSelectedUsers={newGroupSelectedUsers}
          newGroupCandidates={newGroupCandidates}
          newGroupSelectedIdSet={newGroupSelectedIdSet}
          directoryLoading={directoryLoading}
          newGroupError={newGroupError}
          newGroupSubmitting={newGroupSubmitting}
          failedImages={failedImages}
          onImageError={onImageError}
          onToggleMember={onToggleNewGroupMember}
          onRemoveMember={onRemoveNewGroupMember}
          onCreateGroup={onCreateGroup}
          onClose={onCloseNewGroup}
        />
      )}
    </view>
  );
}
