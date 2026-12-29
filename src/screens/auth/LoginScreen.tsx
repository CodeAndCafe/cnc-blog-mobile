import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import {
  ApiError,
  getProfile,
  loginUser,
  resendVerificationEmail,
} from '../../api/client';
import { LynxInput } from '../../components/LynxInput';
import { NavIcon } from '../../components/NavIcons';
import { useApp } from '../../store/AppContext';
import {
  AccountDivider,
  AccountGroupCard,
  AccountListRow,
  AccountRowIcon,
  AccountScrollFrame,
  useSuppressSnowfallOnSurface,
} from './AccountPrimitives';
import {
  AccountPaletteSwatch,
  AppearanceLanguageSheet,
  useAppearanceSummary,
} from './AppearanceLanguageSheet';
import {
  RAUTHY_ACCOUNT_PORTAL_URL,
  RESEND_COOLDOWN_SECONDS,
  isEmailNotVerifiedError,
  localizeAuthError,
  useCooldownSeconds,
} from './authValidation';

interface UnverifiedLoginNotice {
  identifier: string;
  maskedEmail?: string;
}

export interface LoginScreenProps {
  initialUsername?: string;
}

export function LoginScreen({ initialUsername }: LoginScreenProps = {}) {
  if (__MAIN_THREAD__) return null;
  useSuppressSnowfallOnSurface('auth');

  const { t, locale, auth, navigateAuth, navigateReplace, openAbout, openExternalUrl } = useApp();
  const appearanceSummary = useAppearanceSummary();

  const primaryIconColor = 'var(--color-01)';
  const mutedIconColor = 'var(--ink-muted)';

  const [username, setUsername] = useState(initialUsername ?? '');
  const [password, setPassword] = useState('');
  const [usernameError, setUsernameError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [errorBanner, setErrorBanner] = useState('');
  const [ssoInfoBanner, setSsoInfoBanner] = useState('');
  const [unverifiedBanner, setUnverifiedBanner] = useState<UnverifiedLoginNotice | null>(null);
  const [resendingActivation, setResendingActivation] = useState(false);
  const [resendCooldown, setResendCooldown] = useCooldownSeconds();
  const [resendSuccess, setResendSuccess] = useState('');
  const [resendError, setResendError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [ssoLoading, setSsoLoading] = useState(false);
  const [appearanceSheetOpen, setAppearanceSheetOpen] = useState(false);

  const isMountedRef = useRef(true);
  const lastPrefillRef = useRef<string | undefined>(initialUsername);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (initialUsername && initialUsername !== lastPrefillRef.current) {
      lastPrefillRef.current = initialUsername;
      setUsername(initialUsername);
      setUsernameError('');
      setErrorBanner('');
      setUnverifiedBanner(null);
      setResendSuccess('');
      setResendError('');
      setResendCooldown(0);
    }
  }, [initialUsername, setResendCooldown]);

  const handleUsernameChange = useCallback(
    (val: string) => {
      'background only';
      setUsername(val);
      setUsernameError('');
      setErrorBanner('');
      setUnverifiedBanner(null);
      setResendSuccess('');
      setResendError('');
      setResendCooldown(0);
      if (auth.sessionExpired) {
        auth.dismissSessionExpired();
      }
    },
    [auth, setResendCooldown],
  );

  const handlePasswordChange = useCallback(
    (val: string) => {
      'background only';
      setPassword(val);
      setPasswordError('');
      setErrorBanner('');
      if (auth.sessionExpired) {
        auth.dismissSessionExpired();
      }
    },
    [auth],
  );

  const handleLogin = useCallback(async () => {
    'background only';
    if (submitting) {
      return;
    }

    const trimmedUsername = username.trim();
    const hasUsername = trimmedUsername.length > 0;
    const hasPassword = password.length > 0;

    if (!hasUsername || !hasPassword) {
      setUsernameError(hasUsername ? '' : t('pages.login.validation_required'));
      setPasswordError(hasPassword ? '' : t('pages.login.validation_required'));
      setErrorBanner(t('pages.login.validation_required'));
      setUnverifiedBanner(null);
      return;
    }

    setSubmitting(true);
    setUsernameError('');
    setPasswordError('');
    setErrorBanner('');
    setSsoInfoBanner('');
    setUnverifiedBanner(null);
    setResendSuccess('');
    setResendError('');

    try {
      const res = await loginUser({
        username: trimmedUsername,
        password,
      });

      auth.setSession(res.token, res.userId);
      auth.dismissSessionExpired();

      try {
        const profile = await getProfile(res.token);
        auth.setSession(res.token, profile.id ?? res.userId, profile);
      } catch {
        auth.setSession(res.token, res.userId, {
          id: res.userId,
          username: trimmedUsername,
          email: '',
        });
      }

      navigateReplace('profile');
    } catch (err) {
      if (isEmailNotVerifiedError(err, 403)) {
        setErrorBanner('');
        setUnverifiedBanner({
          identifier: trimmedUsername,
          ...(err.email ? { maskedEmail: err.email } : {}),
        });
      } else {
        setErrorBanner(localizeAuthError(err, t, 'pages.login.login_failed', 'login'));
      }
    } finally {
      if (isMountedRef.current) {
        setSubmitting(false);
      }
    }
  }, [submitting, username, password, t, auth, navigateReplace]);

  const handleResendActivation = useCallback(async () => {
    'background only';
    if (!unverifiedBanner || resendingActivation || resendCooldown > 0) {
      return;
    }
    const identifier = username.trim() || unverifiedBanner.identifier;
    if (!identifier) {
      return;
    }

    setResendingActivation(true);
    setResendError('');
    setResendSuccess('');
    try {
      await resendVerificationEmail({
        identifier,
        locale,
      });
      if (!isMountedRef.current) {
        return;
      }
      setResendSuccess(t('pages.login.resend_success'));
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      if (err instanceof ApiError && err.retryAfterMs && err.retryAfterMs > 0) {
        setResendCooldown(Math.max(1, Math.ceil(err.retryAfterMs / 1000)));
      }
      setResendError(localizeAuthError(err, t, 'pages.login.resend_failed', 'login'));
    } finally {
      if (isMountedRef.current) {
        setResendingActivation(false);
      }
    }
  }, [
    unverifiedBanner,
    resendingActivation,
    resendCooldown,
    username,
    locale,
    t,
    setResendCooldown,
  ]);

  const handleRauthySso = useCallback(async () => {
    'background only';
    if (ssoLoading) {
      return;
    }
    setSsoLoading(true);
    setErrorBanner('');
    setSsoInfoBanner('');
    try {
      const result = await auth.openRauthySso();
      if (!result.launched) {
        const suffix = result.fallbackUrl ? `: ${result.fallbackUrl}` : '';
        setSsoInfoBanner(`${t('pages.login.sso_unavailable')}${suffix}`);
      }
    } catch (err) {
      setErrorBanner(localizeAuthError(err, t, 'pages.login.sso_error', 'login'));
    } finally {
      setSsoLoading(false);
    }
  }, [ssoLoading, auth, t]);

  const handleOpenAccountPortal = useCallback(() => {
    'background only';
    openExternalUrl(RAUTHY_ACCOUNT_PORTAL_URL);
  }, [openExternalUrl]);

  return (
    <>
      <AccountScrollFrame>
        <view className="screen-container auth-screen auth-screen--centered account-screen">
          <view className="card-surface auth-card">
            <view className="auth-brand-header">
              <text className="auth-card-title">{t('pages.login.title')}</text>
              <text className="auth-card-subtitle">{t('pages.login.subtitle')}</text>
            </view>

            {auth.sessionExpired && (
              <view className="status-banner auth-session-banner">
                <text className="status-banner-text auth-session-banner-text">
                  {t('pages.login.session_expired')}
                </text>
                <view
                  className="auth-session-dismiss"
                  accessibility-element={true}
                  accessibility-label={t('common.cancel')}
                  accessibility-traits="button"
                  bindtap={() => {
                    'background only';
                    auth.dismissSessionExpired();
                  }}
                >
                  <NavIcon name="close" size={16} color={primaryIconColor} />
                </view>
              </view>
            )}

            {unverifiedBanner && (
              <view className="status-banner auth-unverified-banner">
                <view className="auth-unverified-header">
                  <view className="auth-unverified-icon">
                    <NavIcon name="alert-circle" size={17} color="var(--warning-ink)" />
                  </view>
                  <text className="auth-unverified-title">{t('pages.login.unverified_title')}</text>
                </view>

                <text className="auth-unverified-desc">
                  {unverifiedBanner.maskedEmail
                    ? t('pages.login.unverified_desc_with_email', {
                        email: unverifiedBanner.maskedEmail,
                      })
                    : t('pages.login.unverified_desc')}
                </text>

                {!!resendSuccess && (
                  <view className="auth-unverified-feedback auth-unverified-feedback--success">
                    <NavIcon name="check" size={14} color="var(--success-ink)" />
                    <text className="auth-unverified-feedback-text auth-unverified-feedback-text--success">
                      {resendSuccess}
                    </text>
                  </view>
                )}

                {!!resendError && (
                  <view className="auth-unverified-feedback auth-unverified-feedback--error">
                    <NavIcon name="alert-circle" size={14} color="var(--danger-ink)" />
                    <text className="auth-unverified-feedback-text auth-unverified-feedback-text--error">
                      {resendError}
                    </text>
                  </view>
                )}

                <view
                  className={
                    resendingActivation || resendCooldown > 0
                      ? 'auth-unverified-resend-btn auth-unverified-resend-btn--disabled'
                      : 'auth-unverified-resend-btn'
                  }
                  accessibility-element={true}
                  accessibility-label={t('pages.login.resend_activation_btn')}
                  accessibility-traits="button"
                  bindtap={() => {
                    'background only';
                    void handleResendActivation();
                  }}
                >
                  <NavIcon name="mail" size={15} color="var(--warning-ink)" />
                  <text className="auth-unverified-resend-text" text-maxline="1">
                    {resendingActivation
                      ? t('pages.login.resending_activation')
                      : resendCooldown > 0
                        ? t('pages.login.resend_cooldown', { seconds: resendCooldown })
                        : t('pages.login.resend_activation_btn')}
                  </text>
                </view>
              </view>
            )}

            {!!errorBanner && (
              <view className="status-banner status-banner--error">
                <text className="status-banner-text status-banner-text--error">{errorBanner}</text>
              </view>
            )}

            {!!ssoInfoBanner && (
              <view className="status-banner auth-info-banner">
                <text className="status-banner-text auth-info-banner-text">{ssoInfoBanner}</text>
              </view>
            )}

            <view className="auth-form">
              <LynxInput
                label={t('pages.login.user_name')}
                placeholder={t('pages.login.user_name')}
                value={username}
                onChange={handleUsernameChange}
                error={usernameError}
                disabled={submitting}
                confirmType="next"
              />

              <LynxInput
                label={t('pages.login.password')}
                placeholder={t('pages.login.password')}
                type="password"
                showPasswordToggle
                value={password}
                onChange={handlePasswordChange}
                error={passwordError}
                disabled={submitting}
                confirmType="done"
                onConfirm={() => {
                  'background only';
                  void handleLogin();
                }}
              />

              <view className="auth-inline-end">
                <view
                  className="auth-text-link-hit"
                  bindtap={() => {
                    'background only';
                    navigateAuth('forgot-password');
                  }}
                >
                  <text className="auth-text-link">{t('pages.login.forgot_password')}</text>
                </view>
              </view>

              <view
                className={submitting ? 'btn-primary btn-primary--disabled' : 'btn-primary'}
                bindtap={() => {
                  'background only';
                  void handleLogin();
                }}
              >
                <text className="btn-primary-text">
                  {submitting ? t('pages.login.signing_in') : t('pages.login.submitBtn')}
                </text>
              </view>
            </view>

            <view className="auth-divider">
              <view className="auth-divider-line" />
              <text className="auth-divider-text">{t('pages.login.or_continue_with')}</text>
              <view className="auth-divider-line" />
            </view>

            <view className="auth-sso-stack">
              <view
                className={
                  ssoLoading
                    ? 'btn-outline auth-sso-btn btn-primary--disabled'
                    : 'btn-outline auth-sso-btn'
                }
                bindtap={() => {
                  'background only';
                  void handleRauthySso();
                }}
              >
                <view className="auth-sso-badge">
                  <text className="auth-sso-badge-text">ID</text>
                </view>
                <text className="btn-outline-text">
                  {ssoLoading ? t('pages.login.ssoRedirecting') : t('pages.login.sso_login')}
                </text>
              </view>

              <view className="auth-portal-row">
                <view
                  className="auth-text-link-hit auth-portal-link"
                  bindtap={handleOpenAccountPortal}
                >
                  <text className="auth-portal-link-text">{t('pages.login.accountPortal')}</text>
                  <NavIcon name="external-link" size={14} color={mutedIconColor} />
                </view>
              </view>
            </view>

            <view className="auth-footer-row">
              <text className="auth-footer-muted">{t('pages.login.no_account')}</text>
              <view
                className="auth-text-link-hit"
                bindtap={() => {
                  'background only';
                  navigateAuth('register');
                }}
              >
                <text className="auth-text-link auth-text-link--bold">
                  {t('pages.login.sign_up')}
                </text>
              </view>
            </view>
          </view>

          {/* Compact Guest Utility Group */}
          <AccountGroupCard className="auth-guest-utility-card">
            <AccountListRow
              className="account-palette-row"
              leading={<AccountPaletteSwatch />}
              title={t('pages.profile.sectionPreferences')}
              subtitle={appearanceSummary.compactSummaryText}
              trailing={<NavIcon name="chevron-right" size={16} color={mutedIconColor} />}
              accessibilityLabel={`${t('pages.profile.sectionPreferences')}: ${appearanceSummary.summaryText}`}
              onTap={() => {
                'background only';
                setAppearanceSheetOpen(true);
              }}
            />

            <AccountDivider />

            <AccountListRow
              leading={<AccountRowIcon name="info" />}
              title={t('pages.profile.systemAbout')}
              trailing={<NavIcon name="chevron-right" size={16} color={mutedIconColor} />}
              onTap={() => {
                'background only';
                openAbout();
              }}
            />
          </AccountGroupCard>
        </view>
      </AccountScrollFrame>

      <AppearanceLanguageSheet
        open={appearanceSheetOpen}
        onClose={() => setAppearanceSheetOpen(false)}
      />
    </>
  );
}
