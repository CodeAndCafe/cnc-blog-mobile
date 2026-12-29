import { MAX_MEMBER_NICKNAME_LENGTH, resolveMediaUrl } from '../../api/client';
import { LynxInput } from '../../components/LynxInput';
import { NavIcon } from '../../components/NavIcons';
import type {
  IChatParticipant,
  IChatUserDirectory,
  IChatUserPresence,
} from '../../types/models';
import { getAuthorInitials, type TranslateFn } from '../../utils/time';
import { resolveUserPresence } from './chatHelpers';
import { MAX_GROUP_MEMBERS } from './chatTypes';

export interface ChatInfoMembersSectionProps {
  t: TranslateFn;
  authUserId: string | null;
  selectedConversationId: string;
  primaryIconColor: string;
  mutedIconColor: string;
  selectedPillIconColor: string;
  effectiveGroupMemberCount: number;
  remainingGroupSlots: number;
  membersList: IChatParticipant[];
  presenceByUserId: Record<string, IChatUserPresence>;
  addMembersOpen: boolean;
  onToggleAddMembersOpen: () => void;
  onCancelAddMembers: () => void;
  addMemberSearch: string;
  onAddMemberSearchChange: (val: string) => void;
  selectedAddUsers: IChatUserDirectory[];
  selectedAddIdSet: Set<string>;
  addableGroupUsers: IChatUserDirectory[];
  directoryLoading: boolean;
  addingMembers: boolean;
  addMembersError: string | null;
  memberFeedback: string | null;
  onDismissMemberFeedback: () => void;
  onToggleAddMember: (user: IChatUserDirectory) => void;
  onRemoveSelectedAddMember: (userId: string) => void;
  onSubmitAddMembers: () => void;
  editingNicknameMemberId: string | null;
  nicknameDraft: string;
  onNicknameDraftChange: (val: string) => void;
  nicknameSaving: boolean;
  nicknameError: string | null;
  onStartEditNickname: (member: IChatParticipant) => void;
  onCancelEditNickname: () => void;
  onSaveMemberNickname: (memberId: string, clear?: boolean) => void;
  onStartDirectChat: (member: IChatParticipant) => void;
  onOpenMemberCv: (username: string) => void;
  failedImages: Record<string, boolean>;
  onImageError: (key: string) => void;
}

export function ChatInfoMembersSection({
  t,
  authUserId,
  selectedConversationId,
  primaryIconColor,
  mutedIconColor,
  selectedPillIconColor,
  effectiveGroupMemberCount,
  remainingGroupSlots,
  membersList,
  presenceByUserId,
  addMembersOpen,
  onToggleAddMembersOpen,
  onCancelAddMembers,
  addMemberSearch,
  onAddMemberSearchChange,
  selectedAddUsers,
  selectedAddIdSet,
  addableGroupUsers,
  directoryLoading,
  addingMembers,
  addMembersError,
  memberFeedback,
  onDismissMemberFeedback,
  onToggleAddMember,
  onRemoveSelectedAddMember,
  onSubmitAddMembers,
  editingNicknameMemberId,
  nicknameDraft,
  onNicknameDraftChange,
  nicknameSaving,
  nicknameError,
  onStartEditNickname,
  onCancelEditNickname,
  onSaveMemberNickname,
  onStartDirectChat,
  onOpenMemberCv,
  failedImages,
  onImageError,
}: ChatInfoMembersSectionProps) {
  if (__MAIN_THREAD__) return null;

  return (
    <view className="chat-info-section">
      <view className="chat-info-section-header">
        <text className="chat-panel-label" text-maxline="1">
          {t('chat.groupMembersTitle', { count: effectiveGroupMemberCount })}
        </text>

        <view
          className={
            addMembersOpen
              ? 'chat-add-trigger-btn chat-add-trigger-btn--active'
              : 'chat-add-trigger-btn'
          }
          accessibility-element
          accessibility-label={t('chat.addMembersAction')}
          bindtap={onToggleAddMembersOpen}
        >
          <NavIcon
            name="user-plus"
            size={15}
            color={addMembersOpen ? selectedPillIconColor : primaryIconColor}
          />
          <text
            className={
              addMembersOpen
                ? 'chat-add-trigger-text chat-add-trigger-text--active'
                : 'chat-add-trigger-text'
            }
          >
            {t('chat.addMembersAction')}
          </text>
        </view>
      </view>

      {!!memberFeedback && (
        <view className="status-banner status-banner--success chat-feedback-banner">
          <text className="status-banner-text status-banner-text--success">
            {memberFeedback}
          </text>
          <view
            className="chat-feedback-close"
            accessibility-element
            accessibility-label={t('header.close')}
            bindtap={onDismissMemberFeedback}
          >
            <NavIcon name="close" size={14} color={mutedIconColor} />
          </view>
        </view>
      )}

      {addMembersOpen && (
        <view className="chat-add-picker-card">
          {remainingGroupSlots <= 0 ? (
            <view className="status-banner">
              <text className="status-banner-text">
                {t('chat.groupFullBanner', { max: MAX_GROUP_MEMBERS })}
              </text>
            </view>
          ) : (
            <>
              <LynxInput
                id="chat-add-members-search"
                value={addMemberSearch}
                onChange={onAddMemberSearchChange}
                placeholder={t('chat.searchUsersPlaceholder')}
                confirmType="search"
                clearable
              />

              {selectedAddUsers.length > 0 && (
                <view className="chat-selected-chips-strip">
                  {selectedAddUsers.map((user) => (
                    <view
                      key={`sel-add-${user.id}`}
                      className="chat-member-chip chat-member-chip--selected"
                      accessibility-element
                      accessibility-label={user.fullName || user.username}
                      bindtap={() => {
                        'background only';
                        onRemoveSelectedAddMember(user.id);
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

              {directoryLoading && addableGroupUsers.length === 0 ? (
                <text className="muted-text">{t('common.loading')}</text>
              ) : addableGroupUsers.length === 0 ? (
                <text className="muted-text">{t('common.empty')}</text>
              ) : (
                <view className="chat-candidate-list">
                  {addableGroupUsers.map((user) => {
                    const selected = selectedAddIdSet.has(user.id);
                    const atLimit =
                      !selected && selectedAddUsers.length >= remainingGroupSlots;
                    const candAvatar = resolveMediaUrl(user.avatarUrl);
                    const candImgKey = `add-cand-${user.id}`;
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
                            onToggleAddMember(user);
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

              {!!addMembersError && (
                <view className="status-banner status-banner--error">
                  <text className="status-banner-text status-banner-text--error">
                    {addMembersError}
                  </text>
                </view>
              )}

              <view className="chat-panel-actions">
                <view
                  className="chat-secondary-btn"
                  accessibility-element
                  accessibility-label={t('common.cancel')}
                  bindtap={onCancelAddMembers}
                >
                  <text className="chat-secondary-btn-text">{t('common.cancel')}</text>
                </view>
                <view
                  className={
                    selectedAddUsers.length === 0 || addingMembers
                      ? 'btn-primary chat-compact-primary btn-primary--disabled'
                      : 'btn-primary chat-compact-primary'
                  }
                  accessibility-element
                  accessibility-label={t('chat.addSelectedCount', {
                    count: selectedAddUsers.length,
                  })}
                  bindtap={onSubmitAddMembers}
                >
                  <text className="btn-primary-text">
                    {selectedAddUsers.length > 0
                      ? t('chat.addSelectedCount', {
                          count: selectedAddUsers.length,
                        })
                      : t('chat.addSelected')}
                  </text>
                </view>
              </view>
            </>
          )}
        </view>
      )}

      {membersList.length === 0 ? (
        <text className="muted-text">{t('common.empty')}</text>
      ) : (
        <view className="chat-members-roster">
          {membersList.map((member) => {
            const memberAvatar = resolveMediaUrl(member.avatarUrl);
            const memberImgKey = `member-${selectedConversationId}-${member.id}`;
            const memberInitials = getAuthorInitials(member.fullName, member.username);
            const isAdmin = member.role === 'admin' || member.role === 'owner';
            const isSelf = Boolean(authUserId && member.id === authUserId);
            const memberNick =
              typeof member.nickname === 'string' ? member.nickname.trim() : '';
            const memberRealName = member.fullName?.trim() || '';
            const memberPrimaryName = memberNick || memberRealName || member.username;
            const memberSubLabel = memberNick
              ? memberRealName
                ? `${memberRealName} · @${member.username}`
                : `@${member.username}`
              : `@${member.username}`;
            const isEditingNick = editingNicknameMemberId === member.id;
            const memberPresence = resolveUserPresence(member, presenceByUserId);

            return (
              <view key={member.id} className="chat-member-roster-item">
                <view className="chat-member-roster-row">
                  <view className="chat-avatar-wrap">
                    {memberAvatar && !failedImages[memberImgKey] ? (
                      <image
                        className="chat-avatar chat-avatar--sm"
                        src={memberAvatar}
                        mode="aspectFill"
                        binderror={() => {
                          'background only';
                          onImageError(memberImgKey);
                        }}
                      />
                    ) : (
                      <view className="chat-avatar chat-avatar--sm chat-avatar--fallback">
                        <text className="chat-avatar-text">{memberInitials}</text>
                      </view>
                    )}
                    {memberPresence.isOnline && (
                      <view
                        className="chat-online-dot chat-online-dot--sm"
                        accessibility-label={t('chat.onlineA11y')}
                      />
                    )}
                  </view>

                  <view className="chat-member-roster-meta">
                    <view className="chat-member-name-row">
                      <text className="chat-member-roster-name" text-maxline="1">
                        {memberPrimaryName}
                      </text>
                      {isAdmin && (
                        <view className="chat-member-admin-badge">
                          <text className="chat-member-admin-badge-text">
                            {t('chat.adminBadge')}
                          </text>
                        </view>
                      )}
                    </view>
                    <view className="chat-member-status-row">
                      <text className="chat-member-roster-handle" text-maxline="1">
                        {memberSubLabel}
                      </text>
                      {memberPresence.isOnline && (
                        <text className="chat-member-online-label" text-maxline="1">
                          {`· ${t('chat.onlineNow')}`}
                        </text>
                      )}
                    </view>
                  </view>

                  <view className="chat-member-row-actions">
                    <view
                      className={
                        isEditingNick
                          ? 'chat-member-action-icon chat-member-action-icon--active'
                          : 'chat-member-action-icon'
                      }
                      accessibility-element={true}
                      accessibility-label={t('chat.editNickname')}
                      accessibility-traits="button"
                      bindtap={() => {
                        'background only';
                        onStartEditNickname(member);
                      }}
                    >
                      <NavIcon
                        name="edit"
                        size={16}
                        color={isEditingNick ? 'var(--accent-ink)' : primaryIconColor}
                      />
                    </view>
                    {!isSelf && (
                      <view
                        className="chat-member-action-icon"
                        accessibility-element
                        accessibility-label={`${t('chat.direct')} ${memberPrimaryName}`}
                        catchtap={() => {
                          'background only';
                          onStartDirectChat(member);
                        }}
                      >
                        <NavIcon name="chat" size={17} color={primaryIconColor} />
                      </view>
                    )}
                    {!!member.username && (
                      <view
                        className="chat-member-action-icon"
                        accessibility-element
                        accessibility-label={`${t('chat.viewCv')} @${member.username}`}
                        catchtap={() => {
                          'background only';
                          onOpenMemberCv(member.username);
                        }}
                      >
                        <NavIcon name="external-link" size={17} color={mutedIconColor} />
                      </view>
                    )}
                  </view>
                </view>

                {isEditingNick && (
                  <view className="chat-nickname-editor">
                    <view className="chat-nickname-editor-top">
                      <text className="chat-nickname-editor-label" text-maxline="1">
                        {t('chat.nicknameLabel')}
                      </text>
                      <text className="chat-nickname-editor-count">
                        {`${nicknameDraft.trim().length}/${MAX_MEMBER_NICKNAME_LENGTH}`}
                      </text>
                    </view>

                    <LynxInput
                      id={`chat-nickname-input-${member.id}`}
                      value={nicknameDraft}
                      onChange={onNicknameDraftChange}
                      placeholder={t('chat.nicknamePlaceholder')}
                      maxLength={MAX_MEMBER_NICKNAME_LENGTH}
                      clearable
                      onConfirm={() => {
                        'background only';
                        onSaveMemberNickname(member.id);
                      }}
                    />

                    {!!nicknameError && (
                      <view className="status-banner status-banner--error">
                        <text className="status-banner-text status-banner-text--error">
                          {nicknameError}
                        </text>
                      </view>
                    )}

                    <view className="chat-nickname-editor-actions">
                      <view
                        className="chat-secondary-btn chat-nickname-action-btn"
                        accessibility-element={true}
                        accessibility-label={t('common.cancel')}
                        accessibility-traits="button"
                        bindtap={onCancelEditNickname}
                      >
                        <text className="chat-secondary-btn-text">{t('common.cancel')}</text>
                      </view>

                      {Boolean(memberNick) && (
                        <view
                          className={
                            nicknameSaving
                              ? 'chat-secondary-btn chat-nickname-action-btn chat-nickname-clear-btn chat-info-action-btn--disabled'
                              : 'chat-secondary-btn chat-nickname-action-btn chat-nickname-clear-btn'
                          }
                          accessibility-element={true}
                          accessibility-label={t('chat.clearNickname')}
                          accessibility-traits="button"
                          bindtap={() => {
                            'background only';
                            onSaveMemberNickname(member.id, true);
                          }}
                        >
                          <text className="chat-secondary-btn-text chat-nickname-clear-text">
                            {t('chat.clearNickname')}
                          </text>
                        </view>
                      )}

                      <view
                        className={
                          nicknameSaving
                            ? 'btn-primary chat-compact-primary chat-nickname-action-btn btn-primary--disabled'
                            : 'btn-primary chat-compact-primary chat-nickname-action-btn'
                        }
                        accessibility-element={true}
                        accessibility-label={t('chat.saveNickname')}
                        accessibility-traits="button"
                        bindtap={() => {
                          'background only';
                          onSaveMemberNickname(member.id, false);
                        }}
                      >
                        <text className="btn-primary-text">
                          {nicknameSaving ? t('chat.savingNickname') : t('chat.saveNickname')}
                        </text>
                      </view>
                    </view>
                  </view>
                )}
              </view>
            );
          })}
        </view>
      )}
    </view>
  );
}
