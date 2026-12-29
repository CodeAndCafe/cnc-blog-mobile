import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import {
  ApiError,
  registerUser,
  resendVerificationEmail,
  resolveMediaUrl,
} from '../../api/client';
import { BrandLogo } from '../../components/BrandLogo';
import { LynxInput } from '../../components/LynxInput';
import { NavIcon } from '../../components/NavIcons';
import { useApp } from '../../store/AppContext';
import {
  AVATAR_PRESETS,
  DEFAULT_ACTIVATION_EXPIRY_HOURS,
  DEFAULT_DOB,
  MIN_PASSWORD_LENGTH,
  RESEND_COOLDOWN_SECONDS,
  getInitials,
  isAllowedAvatarUrl,
  isEmailNotVerifiedError,
  isReservedUsername,
  isValidEmail,
  isValidIsoDate,
  isValidUsername,
  localizeAuthError,
  useCooldownSeconds,
} from './authValidation';

interface RegisterFieldErrors {
  username?: string;
  fullName?: string;
  email?: string;
  dateOfBirth?: string;
  avatarImageUrl?: string;
  password?: string;
  confirmPassword?: string;
}

interface PendingActivationState {
  email: string;
  username: string;
  expiresInHours: number;
  alreadyRegisteredUnverified: boolean;
}

export function CreateAccountScreen() {
  if (__MAIN_THREAD__) return null;
  const { t, locale, navigateReplace } = useApp();

  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState(DEFAULT_DOB);
  const [avatarImageUrl, setAvatarImageUrl] = useState(AVATAR_PRESETS[0].url);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [failedPresets, setFailedPresets] = useState<Record<string, boolean>>({});
  const [fieldErrors, setFieldErrors] = useState<RegisterFieldErrors>({});
  const [errorBanner, setErrorBanner] = useState('');
  const [successBanner, setSuccessBanner] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [pendingActivation, setPendingActivation] = useState<PendingActivationState | null>(null);
  const [resendingActivation, setResendingActivation] = useState(false);
  const [resendCooldown, setResendCooldown] = useCooldownSeconds();
  const [resendSuccess, setResendSuccess] = useState('');
  const [resendError, setResendError] = useState('');
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const clearFieldError = useCallback((field: keyof RegisterFieldErrors) => {
    'background only';
    setFieldErrors((prev) => {
      if (!prev[field]) {
        return prev;
      }
      const next = { ...prev };
      delete next[field];
      return next;
    });
    setErrorBanner('');
  }, []);

  const handleAvatarUrlChange = useCallback(
    (nextUrl: string) => {
      'background only';
      setAvatarImageUrl(nextUrl);
      setAvatarLoadError(false);
      clearFieldError('avatarImageUrl');
    },
    [clearFieldError],
  );

  const handleRegister = useCallback(async () => {
    'background only';
    if (submitting || registered || pendingActivation) {
      return;
    }

    const trimmedUsername = username.trim();
    const trimmedFullName = fullName.trim();
    const trimmedEmail = email.trim();
    const trimmedDob = dateOfBirth.trim();
    const trimmedAvatarUrl = avatarImageUrl.trim();

    const nextErrors: RegisterFieldErrors = {};
    const requiredMsg = t('pages.register.validation_required');

    if (!trimmedUsername) {
      nextErrors.username = requiredMsg;
    } else if (!isValidUsername(trimmedUsername)) {
      nextErrors.username = t('pages.register.usernameInvalid');
    } else if (isReservedUsername(trimmedUsername)) {
      nextErrors.username = t('pages.register.usernameReserved');
    }
    if (!trimmedFullName) {
      nextErrors.fullName = requiredMsg;
    }
    if (!trimmedEmail) {
      nextErrors.email = requiredMsg;
    } else if (!isValidEmail(trimmedEmail)) {
      nextErrors.email = t('pages.register.validation_email');
    }
    if (!trimmedDob) {
      nextErrors.dateOfBirth = requiredMsg;
    } else if (!isValidIsoDate(trimmedDob)) {
      nextErrors.dateOfBirth = t('pages.register.validation_dob');
    }
    if (!trimmedAvatarUrl) {
      nextErrors.avatarImageUrl = requiredMsg;
    } else if (!isAllowedAvatarUrl(trimmedAvatarUrl)) {
      nextErrors.avatarImageUrl = t('pages.register.validation_avatar_url');
    }
    if (!password) {
      nextErrors.password = requiredMsg;
    } else if (password.length < MIN_PASSWORD_LENGTH) {
      nextErrors.password = t('pages.register.validation_password_length');
    }
    if (!confirmPassword) {
      nextErrors.confirmPassword = requiredMsg;
    } else if (password && password !== confirmPassword) {
      nextErrors.confirmPassword = t('pages.register.validation_password_match');
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      const firstSpecificError =
        nextErrors.username && nextErrors.username !== requiredMsg
          ? nextErrors.username
          : nextErrors.password === t('pages.register.validation_password_length')
            ? nextErrors.password
            : nextErrors.confirmPassword === t('pages.register.validation_password_match')
              ? nextErrors.confirmPassword
              : nextErrors.dateOfBirth === t('pages.register.validation_dob')
                ? nextErrors.dateOfBirth
                : nextErrors.email === t('pages.register.validation_email')
                  ? nextErrors.email
                  : nextErrors.avatarImageUrl === t('pages.register.validation_avatar_url')
                    ? nextErrors.avatarImageUrl
                    : requiredMsg;
      setErrorBanner(firstSpecificError);
      return;
    }

    setSubmitting(true);
    setFieldErrors({});
    setErrorBanner('');
    setSuccessBanner('');

    try {
      const res = await registerUser({
        username: trimmedUsername,
        fullName: trimmedFullName,
        email: trimmedEmail,
        dateOfBirth: trimmedDob,
        avatarImageUrl: trimmedAvatarUrl,
        password,
        confirmPassword,
        locale,
      });

      if (!isMountedRef.current) {
        return;
      }

      if (res.requiresVerification) {
        const verifiedTargetEmail =
          res.email && !res.email.includes('*') ? res.email : trimmedEmail;
        setPendingActivation({
          email: verifiedTargetEmail || trimmedEmail,
          username: trimmedUsername,
          expiresInHours:
            typeof res.expiresInHours === 'number' && res.expiresInHours > 0
              ? res.expiresInHours
              : DEFAULT_ACTIVATION_EXPIRY_HOURS,
          alreadyRegisteredUnverified: false,
        });
        setResendSuccess('');
        setResendError('');
        setResendCooldown(0);
      } else {
        setRegistered(true);
        setSuccessBanner(t('pages.register.success_message'));
      }
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      if (isEmailNotVerifiedError(err, 409)) {
        setErrorBanner('');
        setPendingActivation({
          email: trimmedEmail || err.email || '',
          username: trimmedUsername,
          expiresInHours: DEFAULT_ACTIVATION_EXPIRY_HOURS,
          alreadyRegisteredUnverified: true,
        });
        setResendSuccess('');
        setResendError('');
        setResendCooldown(0);
      } else {
        setErrorBanner(localizeAuthError(err, t, 'pages.register.failed_message', 'register'));
      }
    } finally {
      if (isMountedRef.current) {
        setSubmitting(false);
      }
    }
  }, [
    submitting,
    registered,
    pendingActivation,
    username,
    fullName,
    email,
    dateOfBirth,
    avatarImageUrl,
    password,
    confirmPassword,
    locale,
    t,
    setResendCooldown,
  ]);

  const handleResendActivation = useCallback(async () => {
    'background only';
    if (!pendingActivation || resendingActivation || resendCooldown > 0) {
      return;
    }
    setResendingActivation(true);
    setResendError('');
    setResendSuccess('');
    try {
      await resendVerificationEmail({
        email: pendingActivation.email,
        locale,
      });
      if (!isMountedRef.current) {
        return;
      }
      setResendSuccess(
        t('pages.register.resendSuccess', { email: pendingActivation.email }),
      );
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      if (err instanceof ApiError && err.retryAfterMs && err.retryAfterMs > 0) {
        setResendCooldown(Math.max(1, Math.ceil(err.retryAfterMs / 1000)));
      }
      setResendError(localizeAuthError(err, t, 'pages.register.resendFailed', 'register'));
    } finally {
      if (isMountedRef.current) {
        setResendingActivation(false);
      }
    }
  }, [pendingActivation, resendingActivation, resendCooldown, locale, t, setResendCooldown]);

  if (pendingActivation) {
    return (
      <scroll-view className="screen-scroll" scroll-orientation="vertical">
        <view className="screen-container auth-screen auth-screen--centered">
          <view className="card-surface auth-card auth-verify-card">
            <view className="auth-brand-header auth-verify-header">
              <view className="auth-verify-badge">
                <NavIcon name="mail" size={28} color="var(--accent-ink)" />
              </view>
              <text className="auth-card-title">{t('pages.register.verifyTitle')}</text>
              <text className="auth-card-subtitle">{t('pages.register.verifySubtitle')}</text>
            </view>

            {pendingActivation.alreadyRegisteredUnverified && (
              <view className="status-banner auth-verify-notice">
                <view className="auth-verify-notice-row">
                  <NavIcon name="alert-circle" size={16} color="var(--warning-ink)" />
                  <text className="status-banner-text auth-verify-notice-text">
                    {t('pages.register.verifyAlreadyPendingNotice')}
                  </text>
                </view>
              </view>
            )}

            <view className="auth-verify-email-box">
              <text className="auth-verify-email-label">
                {t('pages.register.verifyEmailLabel')}
              </text>
              <text className="auth-verify-email-value">{pendingActivation.email}</text>
            </view>

            <view className="auth-verify-hints">
              <view className="auth-verify-hint-row">
                <view className="auth-verify-hint-dot" />
                <text className="auth-verify-hint-text">
                  {t('pages.register.verifyExpiryHint', {
                    hours: pendingActivation.expiresInHours,
                  })}
                </text>
              </view>
              <view className="auth-verify-hint-row">
                <view className="auth-verify-hint-dot" />
                <text className="auth-verify-hint-text">{t('pages.register.verifySpamHint')}</text>
              </view>
            </view>

            {!!resendSuccess && (
              <view className="status-banner status-banner--success auth-verify-feedback">
                <NavIcon name="check" size={15} color="var(--success-ink)" />
                <text className="status-banner-text status-banner-text--success auth-verify-feedback-text">
                  {resendSuccess}
                </text>
              </view>
            )}

            {!!resendError && (
              <view className="status-banner status-banner--error auth-verify-feedback">
                <NavIcon name="alert-circle" size={15} color="var(--danger-ink)" />
                <text className="status-banner-text status-banner-text--error auth-verify-feedback-text">
                  {resendError}
                </text>
              </view>
            )}

            <view className="auth-action-stack">
              <view
                className="btn-primary"
                accessibility-element={true}
                accessibility-label={t('pages.register.activatedSignInBtn')}
                accessibility-traits="button"
                bindtap={() => {
                  'background only';
                  navigateReplace(
                    pendingActivation.username
                      ? { name: 'login', prefillUsername: pendingActivation.username }
                      : 'login',
                  );
                }}
              >
                <text className="btn-primary-text" text-maxline="1">
                  {t('pages.register.activatedSignInBtn')}
                </text>
              </view>

              <view
                className={
                  resendingActivation || resendCooldown > 0
                    ? 'btn-outline auth-verify-resend-btn btn-primary--disabled'
                    : 'btn-outline auth-verify-resend-btn'
                }
                accessibility-element={true}
                accessibility-label={t('pages.register.resendActivationBtn')}
                accessibility-traits="button"
                bindtap={() => {
                  'background only';
                  void handleResendActivation();
                }}
              >
                <NavIcon name="mail" size={16} color="var(--color-01)" />
                <text className="btn-outline-text" text-maxline="1">
                  {resendingActivation
                    ? t('pages.register.resendingActivation')
                    : resendCooldown > 0
                      ? t('pages.register.resendCooldown', { seconds: resendCooldown })
                      : t('pages.register.resendActivationBtn')}
                </text>
              </view>
            </view>

            <view className="auth-footer-row">
              <view
                className="auth-text-link-hit"
                accessibility-element={true}
                accessibility-label={t('pages.register.useAnotherEmail')}
                accessibility-traits="button"
                bindtap={() => {
                  'background only';
                  setPendingActivation(null);
                  setResendSuccess('');
                  setResendError('');
                  setResendCooldown(0);
                }}
              >
                <text className="auth-text-link">{t('pages.register.useAnotherEmail')}</text>
              </view>
            </view>
          </view>
        </view>
      </scroll-view>
    );
  }

  const resolvedPreviewUrl = resolveMediaUrl(avatarImageUrl);
  const showAvatarImage = resolvedPreviewUrl.length > 0 && !avatarLoadError;
  const normalizedUsername = username.trim().toLowerCase();
  const usernamePreviewHelper =
    normalizedUsername &&
    isValidUsername(normalizedUsername) &&
    !isReservedUsername(normalizedUsername)
      ? t('pages.register.cvPreviewHint', { username: normalizedUsername })
      : undefined;

  return (
    <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container auth-screen auth-screen--centered">
        <view className="card-surface auth-card">
          <view className="auth-brand-header">
            <BrandLogo variant="auth" />
            <text className="auth-card-title">{t('pages.register.title')}</text>
            <text className="auth-card-subtitle">{t('pages.register.subtitle')}</text>
          </view>

          {!!errorBanner && (
            <view className="status-banner status-banner--error">
              <text className="status-banner-text status-banner-text--error">{errorBanner}</text>
            </view>
          )}

          {!!successBanner && (
            <view className="status-banner status-banner--success auth-success-stack">
              <text className="status-banner-text status-banner-text--success">
                {successBanner}
              </text>
              {registered && (
                <view
                  className="btn-primary"
                  bindtap={() => {
                    'background only';
                    navigateReplace('login');
                  }}
                >
                  <text className="btn-primary-text">{t('pages.register.signInNow')}</text>
                </view>
              )}
            </view>
          )}

          <view className="auth-avatar-section">
            <view className="auth-avatar-preview-ring">
              {showAvatarImage ? (
                <image
                  className="auth-avatar-preview-img"
                  src={resolvedPreviewUrl}
                  mode="aspectFill"
                  binderror={() => {
                    'background only';
                    setAvatarLoadError(true);
                  }}
                />
              ) : (
                <view className="auth-avatar-fallback">
                  <text className="auth-avatar-fallback-text">
                    {getInitials(fullName || username)}
                  </text>
                </view>
              )}
            </view>

            <view className="auth-avatar-presets">
              {AVATAR_PRESETS.map((preset) => {
                const selected = avatarImageUrl.trim() === preset.url;
                const presetSrc = resolveMediaUrl(preset.url);
                const translatedLabel = t(preset.labelKey);
                const presetLabel =
                  translatedLabel === preset.labelKey ? preset.fallbackLabel : translatedLabel;
                return (
                  <view
                    key={preset.id}
                    className={
                      selected
                        ? 'auth-avatar-preset auth-avatar-preset--active'
                        : 'auth-avatar-preset'
                    }
                    bindtap={() => {
                      'background only';
                      handleAvatarUrlChange(preset.url);
                    }}
                  >
                    {presetSrc && !failedPresets[preset.id] ? (
                      <image
                        className="auth-avatar-preset-img"
                        src={presetSrc}
                        mode="aspectFill"
                        binderror={() => {
                          'background only';
                          setFailedPresets((prev) => ({ ...prev, [preset.id]: true }));
                        }}
                      />
                    ) : (
                      <view className="auth-avatar-preset-img auth-avatar-preset-fallback">
                        <text className="auth-avatar-preset-fallback-text">
                          {presetLabel.slice(0, 2).toUpperCase()}
                        </text>
                      </view>
                    )}
                    <text
                      className={
                        selected
                          ? 'auth-avatar-preset-label auth-avatar-preset-label--active'
                          : 'auth-avatar-preset-label'
                      }
                      text-maxline="1"
                    >
                      {presetLabel}
                    </text>
                  </view>
                );
              })}
            </view>
          </view>

          <view className="auth-form">
            <LynxInput
              label={t('pages.register.avatarUrl')}
              placeholder={t('pages.register.avatarPlaceholder')}
              value={avatarImageUrl}
              onChange={handleAvatarUrlChange}
              error={fieldErrors.avatarImageUrl}
              disabled={submitting || registered}
              confirmType="next"
            />

            <LynxInput
              label={t('pages.register.username')}
              placeholder={t('pages.register.username')}
              value={username}
              onChange={(val) => {
                'background only';
                setUsername(val);
                clearFieldError('username');
              }}
              error={fieldErrors.username}
              helperText={usernamePreviewHelper}
              disabled={submitting || registered}
              confirmType="next"
            />

            <LynxInput
              label={t('pages.register.fullName')}
              placeholder={t('pages.register.fullName')}
              value={fullName}
              onChange={(val) => {
                'background only';
                setFullName(val);
                clearFieldError('fullName');
              }}
              error={fieldErrors.fullName}
              disabled={submitting || registered}
              confirmType="next"
            />

            <LynxInput
              label={t('pages.register.email')}
              placeholder="you@example.com"
              type="email"
              value={email}
              onChange={(val) => {
                'background only';
                setEmail(val);
                clearFieldError('email');
              }}
              error={fieldErrors.email}
              disabled={submitting || registered}
              confirmType="next"
            />

            <LynxInput
              label={t('pages.register.dateOfBirth')}
              placeholder={t('pages.register.dobPlaceholder')}
              value={dateOfBirth}
              onChange={(val) => {
                'background only';
                setDateOfBirth(val);
                clearFieldError('dateOfBirth');
              }}
              error={fieldErrors.dateOfBirth}
              disabled={submitting || registered}
              confirmType="next"
            />

            <LynxInput
              label={t('pages.register.password')}
              placeholder={t('pages.register.password')}
              type="password"
              showPasswordToggle
              value={password}
              onChange={(val) => {
                'background only';
                setPassword(val);
                clearFieldError('password');
                clearFieldError('confirmPassword');
              }}
              error={fieldErrors.password}
              disabled={submitting || registered}
              confirmType="next"
            />

            <LynxInput
              label={t('pages.register.confirmPassword')}
              placeholder={t('pages.register.confirmPassword')}
              type="password"
              showPasswordToggle
              value={confirmPassword}
              onChange={(val) => {
                'background only';
                setConfirmPassword(val);
                clearFieldError('confirmPassword');
              }}
              error={fieldErrors.confirmPassword}
              disabled={submitting || registered}
              confirmType="done"
              onConfirm={() => {
                'background only';
                void handleRegister();
              }}
            />

            {!registered && (
              <view
                className={submitting ? 'btn-primary btn-primary--disabled' : 'btn-primary'}
                bindtap={() => {
                  'background only';
                  void handleRegister();
                }}
              >
                <text className="btn-primary-text">
                  {submitting ? t('pages.register.submitting') : t('pages.register.submitBtn')}
                </text>
              </view>
            )}
          </view>

          <view className="auth-footer-row">
            <text className="auth-footer-muted">{t('pages.register.hasAccount')}</text>
            <view
              className="auth-text-link-hit"
              bindtap={() => {
                'background only';
                navigateReplace('login');
              }}
            >
              <text className="auth-text-link auth-text-link--bold">
                {t('pages.register.signIn')}
              </text>
            </view>
          </view>
        </view>
      </view>
    </scroll-view>
  );
}
