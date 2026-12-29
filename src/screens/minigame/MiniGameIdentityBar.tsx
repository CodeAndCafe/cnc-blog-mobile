import { memo } from '@lynx-js/react';

import { LynxInput } from '../../components/LynxInput';
import { NavIcon } from '../../components/NavIcons';
import type { TranslateFn } from '../../utils/time';

export interface MiniGameIdentityBarProps {
  t: TranslateFn;
  isLoggedIn: boolean;
  avatarImageUrl?: string | null;
  username?: string | null;
  selfDisplayName: string;
  editingGuestName: boolean;
  guestNameDraft: string;
  savingGuestName: boolean;
  hasClaimableGuest: boolean;
  claimingGuest: boolean;
  onChangeGuestNameDraft: (next: string) => void;
  onStartEditGuestName: () => void;
  onCancelEditGuestName: () => void;
  onSaveGuestName: () => void;
  onNavigateLogin: () => void;
  onClaimGuestStats: () => void;
}

function getAvatarInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return 'TP';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export const MiniGameIdentityBar = memo(function MiniGameIdentityBar({
  t,
  isLoggedIn,
  avatarImageUrl,
  username,
  selfDisplayName,
  editingGuestName,
  guestNameDraft,
  savingGuestName,
  hasClaimableGuest,
  claimingGuest,
  onChangeGuestNameDraft,
  onStartEditGuestName,
  onCancelEditGuestName,
  onSaveGuestName,
  onNavigateLogin,
  onClaimGuestStats,
}: MiniGameIdentityBarProps) {
  if (__MAIN_THREAD__) return null;

  return (
    <view className="card-surface minigame-identity-card">
      <view className="minigame-identity-top">
        <view className="minigame-identity-left">
          <view className="minigame-avatar-circle">
            {isLoggedIn && avatarImageUrl ? (
              <image className="minigame-avatar-img" src={avatarImageUrl} mode="aspectFill" />
            ) : (
              <text className="minigame-avatar-initials">
                {getAvatarInitials(selfDisplayName)}
              </text>
            )}
          </view>
          <view className="minigame-identity-meta">
            <view className="minigame-identity-name-row">
              <text className="minigame-identity-name" text-maxline="1">
                {selfDisplayName}
              </text>
              <view
                className={
                  isLoggedIn
                    ? 'minigame-role-pill minigame-role-pill--member'
                    : 'minigame-role-pill minigame-role-pill--guest'
                }
              >
                <text
                  className={
                    isLoggedIn
                      ? 'minigame-role-pill-text minigame-role-pill-text--member'
                      : 'minigame-role-pill-text minigame-role-pill-text--guest'
                  }
                >
                  {isLoggedIn ? t('minigame.memberBadge') : t('minigame.guestBadge')}
                </text>
              </view>
            </view>
            <text className="minigame-identity-sub" text-maxline="1">
              {isLoggedIn ? `@${username || 'member'}` : t('minigame.guestWelcome')}
            </text>
          </view>
        </view>
      </view>

      {!isLoggedIn && editingGuestName ? (
        <view className="minigame-rename-row">
          <LynxInput
            label={t('minigame.guestNameLabel')}
            placeholder={t('minigame.guestNamePlaceholder')}
            value={guestNameDraft}
            onChange={onChangeGuestNameDraft}
            confirmType="done"
            onConfirm={onSaveGuestName}
          />
          <view className="minigame-rename-actions">
            <view
              className={savingGuestName ? 'btn-primary btn-primary--disabled' : 'btn-primary'}
              bindtap={onSaveGuestName}
            >
              <text className="btn-primary-text">
                {savingGuestName ? t('minigame.savingName') : t('minigame.saveName')}
              </text>
            </view>
            <view className="btn-outline" bindtap={onCancelEditGuestName}>
              <text className="btn-outline-text">{t('common.cancel')}</text>
            </view>
          </view>
        </view>
      ) : (
        <view className="minigame-identity-actions">
          {!isLoggedIn ? (
            <>
              <view
                className="minigame-mini-btn"
                accessibility-element={true}
                accessibility-label={t('minigame.editName')}
                accessibility-traits="button"
                bindtap={onStartEditGuestName}
              >
                <NavIcon name="edit" size={14} color="var(--color-01)" />
                <text className="minigame-mini-btn-text">{t('minigame.editName')}</text>
              </view>
              <view
                className="minigame-mini-btn minigame-mini-btn--accent"
                accessibility-element={true}
                accessibility-label={t('minigame.signInToClaim')}
                accessibility-traits="button"
                bindtap={onNavigateLogin}
              >
                <NavIcon name="account" size={14} color="var(--accent-ink)" />
                <text className="minigame-mini-btn-text minigame-mini-btn-text--accent">
                  {t('minigame.signInToClaim')}
                </text>
              </view>
            </>
          ) : hasClaimableGuest ? (
            <view
              className="minigame-mini-btn minigame-mini-btn--accent"
              accessibility-element={true}
              accessibility-label={t('minigame.claimGuestStats')}
              accessibility-traits="button"
              bindtap={onClaimGuestStats}
            >
              <NavIcon name="trophy" size={14} color="var(--accent-ink)" />
              <text className="minigame-mini-btn-text minigame-mini-btn-text--accent">
                {claimingGuest ? t('minigame.claimingStats') : t('minigame.claimGuestStats')}
              </text>
            </view>
          ) : null}
        </view>
      )}
    </view>
  );
});
