import { resolveMediaUrl } from '../../api/client';
import { LynxInput } from '../../components/LynxInput';
import { NavIcon } from '../../components/NavIcons';
import type { IChatUserDirectory } from '../../types/models';
import { getAuthorInitials, type TranslateFn } from '../../utils/time';
import { useSheetSwipeDismiss } from './chatHelpers';
import { MAX_GROUP_MEMBERS } from './chatTypes';

export interface ChatNewGroupSheetProps {
  t: TranslateFn;
  primaryIconColor: string;
  newGroupTitle: string;
  onTitleChange: (val: string) => void;
  newGroupMemberSearch: string;
  onMemberSearchChange: (val: string) => void;
  newGroupSelectedUsers: IChatUserDirectory[];
  newGroupCandidates: IChatUserDirectory[];
  newGroupSelectedIdSet: Set<string>;
  directoryLoading: boolean;
  newGroupError: string | null;
  newGroupSubmitting: boolean;
  failedImages: Record<string, boolean>;
  onImageError: (key: string) => void;
  onToggleMember: (user: IChatUserDirectory) => void;
  onRemoveMember: (userId: string) => void;
  onCreateGroup: () => void;
  onClose: () => void;
}

export function ChatNewGroupSheet({
  t,
  primaryIconColor,
  newGroupTitle,
  onTitleChange,
  newGroupMemberSearch,
  onMemberSearchChange,
  newGroupSelectedUsers,
  newGroupCandidates,
  newGroupSelectedIdSet,
  directoryLoading,
  newGroupError,
  newGroupSubmitting,
  failedImages,
  onImageError,
  onToggleMember,
  onRemoveMember,
  onCreateGroup,
  onClose,
}: ChatNewGroupSheetProps) {
  if (__MAIN_THREAD__) return null;

  const newGroupSwipe = useSheetSwipeDismiss(onClose);

  return (
    <view className="chat-sheet-overlay">
      <view className="chat-sheet-backdrop" bindtap={onClose} />
      <view
        className="chat-sheet-card"
        catchtap={() => {
          'background only';
        }}
      >
        <view
          className="chat-sheet-grabber-area"
          bindtouchstart={newGroupSwipe.onTouchStart}
          bindtouchmove={newGroupSwipe.onTouchMove}
          bindtouchend={newGroupSwipe.onTouchEnd}
        >
          <view className="chat-sheet-grabber" />
        </view>

        <view className="chat-sheet-header">
          <text className="chat-sheet-title" text-maxline="1">
            {t('chat.createGroup')}
          </text>
          <view
            className="chat-sheet-close-btn"
            accessibility-element
            accessibility-label={t('header.close')}
            bindtap={onClose}
          >
            <NavIcon name="close" size={18} color={primaryIconColor} />
          </view>
        </view>

        <scroll-view className="chat-sheet-scroll" scroll-orientation="vertical">
          <view className="chat-sheet-body">
            <LynxInput
              id="chat-new-group-name"
              value={newGroupTitle}
              onChange={onTitleChange}
              placeholder={t('chat.groupNamePlaceholder')}
              maxLength={80}
              clearable
            />

            <text className="chat-panel-label">
              {`${t('chat.selectMembers')} (${newGroupSelectedUsers.length + 1}/${MAX_GROUP_MEMBERS})`}
            </text>

            <LynxInput
              id="chat-new-group-member-search"
              value={newGroupMemberSearch}
              onChange={onMemberSearchChange}
              placeholder={t('chat.searchUsersPlaceholder')}
              confirmType="search"
              clearable
            />

            {newGroupSelectedUsers.length > 0 && (
              <view className="chat-selected-chips-strip">
                {newGroupSelectedUsers.map((user) => (
                  <view
                    key={`ng-sel-${user.id}`}
                    className="chat-member-chip chat-member-chip--selected"
                    accessibility-element
                    accessibility-label={user.fullName || user.username}
                    bindtap={() => {
                      'background only';
                      onRemoveMember(user.id);
                    }}
                  >
                    <text className="chat-member-name" text-maxline="1">
                      {user.fullName || `@${user.username}`}
                    </text>
                    <NavIcon name="close" size={13} color={primaryIconColor} />
                  </view>
                ))}
              </view>
            )}

            {directoryLoading && newGroupCandidates.length === 0 ? (
              <text className="muted-text">{t('common.loading')}</text>
            ) : newGroupCandidates.length === 0 ? (
              <text className="muted-text">{t('common.empty')}</text>
            ) : (
              <view className="chat-candidate-list">
                {newGroupCandidates.map((user) => {
                  const selected = newGroupSelectedIdSet.has(user.id);
                  const atLimit =
                    !selected && newGroupSelectedUsers.length + 1 >= MAX_GROUP_MEMBERS;
                  const candAvatar = resolveMediaUrl(user.avatarUrl);
                  const candImgKey = `ng-cand-${user.id}`;
                  const candInitials = getAuthorInitials(user.fullName, user.username);

                  return (
                    <view
                      key={user.id}
                      className={
                        selected
                          ? 'chat-candidate-row chat-candidate-row--selected'
                          : atLimit
                            ? 'chat-candidate-row chat-candidate-row--disabled'
                            : 'chat-candidate-row'
                      }
                      accessibility-element
                      accessibility-label={user.fullName || user.username}
                      bindtap={() => {
                        'background only';
                        if (!atLimit) {
                          onToggleMember(user);
                        }
                      }}
                    >
                      {candAvatar && !failedImages[candImgKey] ? (
                        <image
                          className="chat-avatar chat-avatar--xs"
                          src={candAvatar}
                          mode="aspectFill"
                          binderror={() => {
                            'background only';
                            onImageError(candImgKey);
                          }}
                        />
                      ) : (
                        <view className="chat-avatar chat-avatar--xs chat-avatar--fallback">
                          <text className="chat-avatar-text chat-avatar-text--xs">
                            {candInitials}
                          </text>
                        </view>
                      )}

                      <view className="chat-member-roster-meta">
                        <text className="chat-member-roster-name" text-maxline="1">
                          {user.fullName || user.username}
                        </text>
                        <text className="chat-member-roster-handle" text-maxline="1">
                          {`@${user.username}`}
                        </text>
                      </view>

                      <view
                        className={
                          selected
                            ? 'chat-check-box chat-check-box--checked'
                            : 'chat-check-box'
                        }
                      >
                        {selected && <NavIcon name="check" size={14} color="#ffffff" />}
                      </view>
                    </view>
                  );
                })}
              </view>
            )}

            {!!newGroupError && (
              <view className="status-banner status-banner--error">
                <text className="status-banner-text status-banner-text--error">
                  {newGroupError}
                </text>
              </view>
            )}
          </view>
        </scroll-view>

        <view className="chat-sheet-footer">
          <view
            className="chat-secondary-btn"
            accessibility-element
            accessibility-label={t('common.cancel')}
            bindtap={onClose}
          >
            <text className="chat-secondary-btn-text">{t('common.cancel')}</text>
          </view>
          <view
            className={
              newGroupSubmitting
                ? 'btn-primary chat-compact-primary btn-primary--disabled'
                : 'btn-primary chat-compact-primary'
            }
            accessibility-element
            accessibility-label={t('chat.createGroup')}
            bindtap={() => {
              'background only';
              onCreateGroup();
            }}
          >
            <text className="btn-primary-text">
              {newGroupSubmitting ? t('chat.creatingGroup') : t('chat.createGroup')}
            </text>
          </view>
        </view>
      </view>
    </view>
  );
}
