import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import { NavIcon } from '../../components/NavIcons';
import { useApp } from '../../store/AppContext';
import { USER_ID_COPIED_DURATION_MS } from './authValidation';

export interface SystemSectionCardProps {
  userId?: string | null;
}

export function SystemSectionCard({ userId }: SystemSectionCardProps) {
  if (__MAIN_THREAD__) return null;
  const { t, openAbout, copyTextToClipboard } = useApp();
  const [userIdCopied, setUserIdCopied] = useState(false);
  const copyResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  const primaryIconColor = 'var(--color-01)';
  const mutedIconColor = 'var(--ink-muted)';

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (copyResetTimerRef.current !== null) {
        clearTimeout(copyResetTimerRef.current);
        copyResetTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    setUserIdCopied(false);
    if (copyResetTimerRef.current !== null) {
      clearTimeout(copyResetTimerRef.current);
      copyResetTimerRef.current = null;
    }
  }, [userId]);

  const handleCopyUserId = useCallback(async () => {
    'background only';
    const rawId = String(userId ?? '').trim();
    if (!rawId || rawId === '-') {
      return;
    }
    try {
      await copyTextToClipboard(rawId);
    } catch {
      // Non-fatal in restricted clipboard environments
    }
    if (!isMountedRef.current) {
      return;
    }
    setUserIdCopied(true);
    if (copyResetTimerRef.current !== null) {
      clearTimeout(copyResetTimerRef.current);
    }
    copyResetTimerRef.current = setTimeout(() => {
      if (isMountedRef.current) {
        setUserIdCopied(false);
      }
      copyResetTimerRef.current = null;
    }, USER_ID_COPIED_DURATION_MS);
  }, [copyTextToClipboard, userId]);

  const showUserIdRow = userId !== undefined && userId !== null;
  const formattedUserId = showUserIdRow ? String(userId) : '';

  return (
    <view className="account-section">
      <text className="account-section-label">{t('pages.profile.sectionSystem')}</text>
      <view className="card-surface account-group-card">
        <view
          className="account-list-row"
          accessibility-element={true}
          accessibility-label={t('pages.profile.systemAbout')}
          accessibility-traits="button"
          bindtap={() => {
            'background only';
            openAbout();
          }}
        >
          <view className="account-row-icon">
            <NavIcon name="info" size={16} color={primaryIconColor} />
          </view>
          <view className="account-row-content">
            <text className="account-row-title account-row-title--single" text-maxline="1">
              {t('pages.profile.systemAbout')}
            </text>
            <text className="account-row-subtitle account-row-subtitle--single" text-maxline="1">
              {t('pages.profile.systemAboutDesc')}
            </text>
          </view>
          <NavIcon name="chevron-right" size={16} color={mutedIconColor} />
        </view>

        {showUserIdRow && (
          <view className="account-userid-wrap">
            <view className="account-row-divider account-row-divider--inset" />
            <view
              className="account-list-row account-userid-row"
              accessibility-element={true}
              accessibility-label={`${t('pages.profile.userId')}: ${formattedUserId}`}
              accessibility-traits="button"
              bindtap={() => {
                'background only';
                void handleCopyUserId();
              }}
            >
              <text className="account-userid-label" text-maxline="1">
                {t('pages.profile.userId')}
              </text>
              <view className="account-userid-trailing">
                <text
                  className={
                    userIdCopied
                      ? 'account-userid-value account-userid-value--copied'
                      : 'account-userid-value'
                  }
                  text-maxline="1"
                >
                  {userIdCopied ? t('pages.profile.userIdCopied') : formattedUserId}
                </text>
                <NavIcon
                  name={userIdCopied ? 'check' : 'copy'}
                  size={15}
                  color={userIdCopied ? 'var(--success-ink)' : mutedIconColor}
                />
              </view>
            </view>
          </view>
        )}
      </view>
    </view>
  );
}
