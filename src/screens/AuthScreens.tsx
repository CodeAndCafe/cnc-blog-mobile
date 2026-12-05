import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import {
  ApiError,
  getAuthentikUrl,
  getProfile,
  loginUser,
  logoutAuth,
  registerUser,
} from '../api/client';
import { LynxInput } from '../components/LynxInput';
import { LOCALE_LABELS, SUPPORTED_LOCALES } from '../i18n';
import { useApp } from '../store/AppContext';
import type { LanguageCode } from '../types/models';
import './AuthScreens.scss';

interface AvatarPreset {
  id: string;
  label: string;
  url: string;
}

const AVATAR_PRESETS: readonly AvatarPreset[] = [
  {
    id: 'cnc',
    label: 'Classic',
    url: 'https://api.dicebear.com/7.x/avataaars/svg?seed=cnc',
  },
  {
    id: 'builder',
    label: 'Builder',
    url: 'https://api.dicebear.com/7.x/avataaars/svg?seed=builder',
  },
  {
    id: 'rust',
    label: 'Systems',
    url: 'https://api.dicebear.com/7.x/bottts/svg?seed=rust',
  },
  {
    id: 'lynx',
    label: 'Editorial',
    url: 'https://api.dicebear.com/7.x/lorelei/svg?seed=lynx',
  },
] as const;

const DEFAULT_DOB = '2000-01-01';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

function getInitials(name?: string | null): string {
  const cleaned = (name ?? '').trim();
  if (!cleaned) {
    return 'CN';
  }
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function getFallbackAvatarUrl(seed: string): string {
  const safeSeed = encodeURIComponent(seed.trim() || 'cnc');
  return `https://api.dicebear.com/7.x/avataaars/svg?seed=${safeSeed}`;
}

function resolveDisplaySsoUrl(ssoUrl: string): string {
  if (/^https?:\/\//i.test(ssoUrl)) {
    return ssoUrl;
  }
  try {
    const gLoc = (globalThis as unknown as { location?: { origin?: string } }).location;
    if (typeof gLoc?.origin === 'string' && gLoc.origin.startsWith('http')) {
      return `${gLoc.origin}${ssoUrl}`;
    }
  } catch {
    // Ignore when location is unavailable
  }
  return ssoUrl;
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.message.trim().length > 0) {
    return err.message;
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return fallback;
}

interface LanguagePillBarProps {
  locale: LanguageCode;
  onSelect: (next: LanguageCode) => void;
  label?: string;
}

function LanguagePillBar({ locale, onSelect, label }: LanguagePillBarProps) {
  return (
    <view className="auth-pref-block">
      {!!label && <text className="auth-pref-label">{label}</text>}
      <view className="auth-pill-row">
        {SUPPORTED_LOCALES.map((code) => {
          const active = locale === code;
          return (
            <view
              key={code}
              className={active ? 'auth-pill auth-pill--active' : 'auth-pill'}
              bindtap={() => onSelect(code)}
            >
              <text className={active ? 'auth-pill-text auth-pill-text--active' : 'auth-pill-text'}>
                {LOCALE_LABELS[code]}
              </text>
            </view>
          );
        })}
      </view>
    </view>
  );
}

function PreferencesCard() {
  const { theme, setTheme, locale, setLocale, t } = useApp();

  return (
    <view className="card-surface auth-card">
      <view className="auth-pref-block">
        <text className="auth-pref-label">
          {theme === 'dark' ? t('common.darkMode') : t('common.lightMode')}
        </text>
        <view className="auth-pill-row">
          <view
            className={theme === 'dark' ? 'auth-pill auth-pill--active' : 'auth-pill'}
            bindtap={() => setTheme('dark')}
          >
            <text
              className={
                theme === 'dark' ? 'auth-pill-text auth-pill-text--active' : 'auth-pill-text'
              }
            >
              {`☾ ${t('common.darkMode')}`}
            </text>
          </view>

          <view
            className={theme === 'light' ? 'auth-pill auth-pill--active' : 'auth-pill'}
            bindtap={() => setTheme('light')}
          >
            <text
              className={
                theme === 'light' ? 'auth-pill-text auth-pill-text--active' : 'auth-pill-text'
              }
            >
              {`☀ ${t('common.lightMode')}`}
            </text>
          </view>
        </view>
      </view>

      <view className="auth-card-separator" />

      <LanguagePillBar
        locale={locale}
        onSelect={setLocale}
        label={t('pages.login.language')}
      />
    </view>
  );
}

export function LoginScreen() {
  const { t, auth, navigateAuth, openAbout } = useApp();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [usernameError, setUsernameError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [errorBanner, setErrorBanner] = useState('');
  const [ssoInfoBanner, setSsoInfoBanner] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleUsernameChange = useCallback((val: string) => {
    setUsername(val);
    setUsernameError('');
    setErrorBanner('');
  }, []);

  const handlePasswordChange = useCallback((val: string) => {
    setPassword(val);
    setPasswordError('');
    setErrorBanner('');
  }, []);

  const handleLogin = useCallback(async () => {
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
      return;
    }

    setSubmitting(true);
    setUsernameError('');
    setPasswordError('');
    setErrorBanner('');
    setSsoInfoBanner('');

    try {
      const res = await loginUser({
        username: trimmedUsername,
        password,
      });

      auth.setSession(res.token, res.userId);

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

      navigateAuth('profile');
    } catch (err) {
      setErrorBanner(extractErrorMessage(err, t('pages.login.login_failed')));
    } finally {
      setSubmitting(false);
    }
  }, [submitting, username, password, t, auth, navigateAuth]);

  const handleAuthentikSso = useCallback(() => {
    setErrorBanner('');
    const ssoUrl = getAuthentikUrl();

    try {
      if (
        typeof window !== 'undefined' &&
        window.location &&
        typeof window.location.assign === 'function' &&
        typeof window.location.origin === 'string' &&
        window.location.origin.startsWith('http')
      ) {
        window.location.assign(ssoUrl);
        return;
      }
    } catch {
      // Fallback to informational banner when direct browser navigation is unavailable
    }

    const displayUrl = resolveDisplaySsoUrl(ssoUrl);
    setSsoInfoBanner(
      `${t('pages.login.sso_unavailable')} ${t('pages.login.sso_hint')}: ${displayUrl}`,
    );
  }, [t]);

  return (
    <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container auth-screen auth-screen--centered">
        <view className="card-surface auth-card">
          <view className="auth-brand-header">
            <view className="auth-brand-badge">
              <view className="auth-brand-dot" />
              <text className="auth-brand-eyebrow">CNC BLOG</text>
            </view>
            <text className="auth-card-title">{t('pages.login.title')}</text>
            <text className="auth-card-subtitle">{t('pages.login.subtitle')}</text>
          </view>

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
              value={password}
              onChange={handlePasswordChange}
              error={passwordError}
              disabled={submitting}
              confirmType="done"
              onConfirm={() => {
                void handleLogin();
              }}
            />

            <view className="auth-inline-end">
              <view className="auth-text-link-hit" bindtap={() => navigateAuth('forgot-password')}>
                <text className="auth-text-link">{t('pages.login.forgot_password')}</text>
              </view>
            </view>

            <view
              className={submitting ? 'btn-primary btn-primary--disabled' : 'btn-primary'}
              bindtap={() => {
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

          <view className="btn-outline auth-sso-btn" bindtap={handleAuthentikSso}>
            <view className="auth-sso-badge">
              <text className="auth-sso-badge-text">ID</text>
            </view>
            <text className="btn-outline-text">{t('pages.login.sso_login')}</text>
          </view>

          <view className="auth-footer-row">
            <text className="auth-footer-muted">{t('pages.login.no_account')}</text>
            <view className="auth-text-link-hit" bindtap={() => navigateAuth('register')}>
              <text className="auth-text-link auth-text-link--bold">
                {t('pages.login.sign_up')}
              </text>
            </view>
          </view>
        </view>

        <PreferencesCard />

        <view className="card-surface auth-card profile-about-card" bindtap={openAbout}>
          <view className="profile-about-row">
            <view className="profile-about-icon">
              <text className="profile-about-icon-text">ⓘ</text>
            </view>
            <view className="profile-about-meta">
              <text className="profile-about-title">{t('pages.profile.systemAbout')}</text>
              <text className="profile-about-desc">{t('pages.profile.systemAboutDesc')}</text>
            </view>
            <text className="profile-about-chevron">→</text>
          </view>
        </view>
      </view>
    </scroll-view>
  );
}

interface RegisterFieldErrors {
  username?: string;
  fullName?: string;
  email?: string;
  dateOfBirth?: string;
  avatarImageUrl?: string;
  password?: string;
  confirmPassword?: string;
}

export function CreateAccountScreen() {
  const { t, navigateAuth } = useApp();

  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState(DEFAULT_DOB);
  const [avatarImageUrl, setAvatarImageUrl] = useState(AVATAR_PRESETS[0].url);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<RegisterFieldErrors>({});
  const [errorBanner, setErrorBanner] = useState('');
  const [successBanner, setSuccessBanner] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [registered, setRegistered] = useState(false);

  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current !== null) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  const clearFieldError = useCallback((field: keyof RegisterFieldErrors) => {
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
      setAvatarImageUrl(nextUrl);
      setAvatarLoadError(false);
      clearFieldError('avatarImageUrl');
    },
    [clearFieldError],
  );

  const handleRegister = useCallback(async () => {
    if (submitting || registered) {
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
    }
    if (!trimmedAvatarUrl) {
      nextErrors.avatarImageUrl = requiredMsg;
    }
    if (!password) {
      nextErrors.password = requiredMsg;
    }
    if (!confirmPassword) {
      nextErrors.confirmPassword = requiredMsg;
    } else if (password && password !== confirmPassword) {
      nextErrors.confirmPassword = t('pages.register.validation_password_match');
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      if (nextErrors.confirmPassword === t('pages.register.validation_password_match')) {
        setErrorBanner(t('pages.register.validation_password_match'));
      } else if (nextErrors.email === t('pages.register.validation_email')) {
        setErrorBanner(t('pages.register.validation_email'));
      } else {
        setErrorBanner(requiredMsg);
      }
      return;
    }

    setSubmitting(true);
    setFieldErrors({});
    setErrorBanner('');
    setSuccessBanner('');

    try {
      await registerUser({
        username: trimmedUsername,
        fullName: trimmedFullName,
        email: trimmedEmail,
        dateOfBirth: trimmedDob,
        avatarImageUrl: trimmedAvatarUrl,
        password,
        confirmPassword,
      });

      setRegistered(true);
      setSuccessBanner(t('pages.register.success_message'));
      if (redirectTimerRef.current !== null) {
        clearTimeout(redirectTimerRef.current);
      }
      redirectTimerRef.current = setTimeout(() => {
        navigateAuth('login');
      }, 600);
    } catch (err) {
      setErrorBanner(extractErrorMessage(err, t('pages.register.failed_message')));
    } finally {
      setSubmitting(false);
    }
  }, [
    submitting,
    registered,
    username,
    fullName,
    email,
    dateOfBirth,
    avatarImageUrl,
    password,
    confirmPassword,
    t,
    navigateAuth,
  ]);

  const trimmedPreviewUrl = avatarImageUrl.trim();
  const showAvatarImage = trimmedPreviewUrl.length > 0 && !avatarLoadError;

  return (
    <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container auth-screen auth-screen--centered">
        <view className="card-surface auth-card">
          <view className="auth-brand-header">
            <view className="auth-brand-badge">
              <view className="auth-brand-dot" />
              <text className="auth-brand-eyebrow">CNC BLOG</text>
            </view>
            <text className="auth-card-title">{t('pages.register.title')}</text>
            <text className="auth-card-subtitle">{t('pages.register.subtitle')}</text>
          </view>

          {!!errorBanner && (
            <view className="status-banner status-banner--error">
              <text className="status-banner-text status-banner-text--error">{errorBanner}</text>
            </view>
          )}

          {!!successBanner && (
            <view className="status-banner status-banner--success">
              <text className="status-banner-text status-banner-text--success">
                {successBanner}
              </text>
            </view>
          )}

          <view className="auth-avatar-section">
            <view className="auth-avatar-preview-ring">
              {showAvatarImage ? (
                <image
                  className="auth-avatar-preview-img"
                  src={trimmedPreviewUrl}
                  mode="aspectFill"
                  binderror={() => setAvatarLoadError(true)}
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
                const selected = trimmedPreviewUrl === preset.url;
                return (
                  <view
                    key={preset.id}
                    className={
                      selected
                        ? 'auth-avatar-preset auth-avatar-preset--active'
                        : 'auth-avatar-preset'
                    }
                    bindtap={() => handleAvatarUrlChange(preset.url)}
                  >
                    <image
                      className="auth-avatar-preset-img"
                      src={preset.url}
                      mode="aspectFill"
                    />
                    <text
                      className={
                        selected
                          ? 'auth-avatar-preset-label auth-avatar-preset-label--active'
                          : 'auth-avatar-preset-label'
                      }
                    >
                      {preset.label}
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
              disabled={submitting}
              confirmType="next"
            />

            <LynxInput
              label={t('pages.register.username')}
              placeholder={t('pages.register.username')}
              value={username}
              onChange={(val) => {
                setUsername(val);
                clearFieldError('username');
              }}
              error={fieldErrors.username}
              disabled={submitting}
              confirmType="next"
            />

            <LynxInput
              label={t('pages.register.fullName')}
              placeholder={t('pages.register.fullName')}
              value={fullName}
              onChange={(val) => {
                setFullName(val);
                clearFieldError('fullName');
              }}
              error={fieldErrors.fullName}
              disabled={submitting}
              confirmType="next"
            />

            <LynxInput
              label={t('pages.register.email')}
              placeholder="you@example.com"
              type="email"
              value={email}
              onChange={(val) => {
                setEmail(val);
                clearFieldError('email');
              }}
              error={fieldErrors.email}
              disabled={submitting}
              confirmType="next"
            />

            <LynxInput
              label={t('pages.register.dateOfBirth')}
              placeholder={t('pages.register.dobPlaceholder')}
              value={dateOfBirth}
              onChange={(val) => {
                setDateOfBirth(val);
                clearFieldError('dateOfBirth');
              }}
              error={fieldErrors.dateOfBirth}
              disabled={submitting}
              confirmType="next"
            />

            <LynxInput
              label={t('pages.register.password')}
              placeholder={t('pages.register.password')}
              type="password"
              value={password}
              onChange={(val) => {
                setPassword(val);
                clearFieldError('password');
                clearFieldError('confirmPassword');
              }}
              error={fieldErrors.password}
              disabled={submitting}
              confirmType="next"
            />

            <LynxInput
              label={t('pages.register.confirmPassword')}
              placeholder={t('pages.register.confirmPassword')}
              type="password"
              value={confirmPassword}
              onChange={(val) => {
                setConfirmPassword(val);
                clearFieldError('confirmPassword');
              }}
              error={fieldErrors.confirmPassword}
              disabled={submitting}
              confirmType="done"
              onConfirm={() => {
                void handleRegister();
              }}
            />

            <view
              className={
                submitting || registered ? 'btn-primary btn-primary--disabled' : 'btn-primary'
              }
              bindtap={() => {
                void handleRegister();
              }}
            >
              <text className="btn-primary-text">
                {submitting ? t('pages.register.submitting') : t('pages.register.submitBtn')}
              </text>
            </view>
          </view>

          <view className="auth-footer-row">
            <text className="auth-footer-muted">{t('pages.register.hasAccount')}</text>
            <view className="auth-text-link-hit" bindtap={() => navigateAuth('login')}>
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

export function ForgotPasswordScreen() {
  const { t } = useApp();

  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [submittedEmail, setSubmittedEmail] = useState('');

  const handleEmailChange = useCallback((val: string) => {
    setEmail(val);
    setEmailError('');
    setSubmittedEmail('');
  }, []);

  const handleSubmit = useCallback(() => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !isValidEmail(trimmedEmail)) {
      setEmailError(t('pages.forgotPassword.validation_email'));
      setSubmittedEmail('');
      return;
    }

    setEmailError('');
    setSubmittedEmail(trimmedEmail);
  }, [email, t]);

  return (
    <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container auth-screen auth-screen--centered">
        <view className="card-surface auth-card">
          <view className="auth-brand-header">
            <view className="auth-brand-badge">
              <view className="auth-brand-dot" />
              <text className="auth-brand-eyebrow">CNC BLOG</text>
            </view>
            <text className="auth-card-title">{t('pages.forgotPassword.title')}</text>
            <text className="auth-card-subtitle">{t('pages.forgotPassword.subtitle')}</text>
          </view>

          {!!submittedEmail && (
            <view className="status-banner status-banner--success">
              <text className="status-banner-text status-banner-text--success">
                {t('pages.forgotPassword.sentMessage', { email: submittedEmail })}
              </text>
            </view>
          )}

          <view className="auth-form">
            <LynxInput
              label={t('pages.forgotPassword.email')}
              placeholder={t('pages.forgotPassword.emailPlaceholder')}
              type="email"
              value={email}
              onChange={handleEmailChange}
              error={emailError}
              confirmType="send"
              onConfirm={handleSubmit}
            />

            <view className="btn-primary" bindtap={handleSubmit}>
              <text className="btn-primary-text">{t('pages.forgotPassword.submitBtn')}</text>
            </view>
          </view>

          <view className="status-banner auth-info-banner">
            <text className="status-banner-text auth-info-banner-text">
              {t('pages.forgotPassword.infoNote')}
            </text>
          </view>
        </view>
      </view>
    </scroll-view>
  );
}

export function ProfileScreen() {
  const { t, auth, navigateAuth, openAbout } = useApp();

  const [refreshing, setRefreshing] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const autoFetchedTokenRef = useRef<string | null>(null);

  const profileAvatarUrl =
    auth.user?.avatarImageUrl?.trim() ||
    getFallbackAvatarUrl(auth.user?.username || String(auth.userId ?? 'cnc'));

  useEffect(() => {
    setAvatarLoadError(false);
  }, [profileAvatarUrl]);

  useEffect(() => {
    if (!auth.isLoggedIn || !auth.token) {
      autoFetchedTokenRef.current = null;
      return;
    }
    if (auth.user || autoFetchedTokenRef.current === auth.token) {
      return;
    }
    autoFetchedTokenRef.current = auth.token;
    let active = true;
    setRefreshing(true);
    setLoadError('');
    auth
      .refreshProfile()
      .catch(() => {
        if (active) {
          setLoadError(t('pages.profile.loadError'));
        }
      })
      .finally(() => {
        if (active) {
          setRefreshing(false);
        }
      });

    return () => {
      active = false;
    };
  }, [auth, t]);

  const handleRefreshProfile = useCallback(async () => {
    if (refreshing || !auth.isLoggedIn) {
      return;
    }
    setRefreshing(true);
    setLoadError('');
    try {
      await auth.refreshProfile();
    } catch (err) {
      setLoadError(extractErrorMessage(err, t('pages.profile.loadError')));
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, auth, t]);

  const handleLogout = useCallback(async () => {
    if (loggingOut) {
      return;
    }
    setLoggingOut(true);
    try {
      await logoutAuth().catch(() => {});
    } finally {
      auth.clearSession();
      setLoggingOut(false);
      navigateAuth('login');
    }
  }, [loggingOut, auth, navigateAuth]);

  const displayName =
    auth.user?.fullName?.trim() ||
    auth.user?.username?.trim() ||
    (auth.userId !== null ? auth.userId : t('common.anonymous'));
  const usernameHandle = auth.user?.username?.trim() ? `@${auth.user.username.trim()}` : '';
  const emailValue = auth.user?.email?.trim() || '—';
  const userIdValue = auth.user?.id || auth.userId || '—';

  return (
    <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container auth-screen auth-screen--centered">
        {!auth.isLoggedIn ? (
          <view className="card-surface auth-card">
            <view className="auth-brand-header">
              <view className="auth-brand-badge">
                <view className="auth-brand-dot" />
                <text className="auth-brand-eyebrow">CNC BLOG</text>
              </view>
              <text className="auth-card-title">{t('pages.profile.notSignedIn')}</text>
              <text className="auth-card-subtitle">{t('pages.profile.signInPrompt')}</text>
            </view>

            <view className="auth-action-stack">
              <view className="btn-primary" bindtap={() => navigateAuth('login')}>
                <text className="btn-primary-text">{t('common.signIn')}</text>
              </view>
              <view className="btn-outline" bindtap={() => navigateAuth('register')}>
                <text className="btn-outline-text">{t('pages.register.submitBtn')}</text>
              </view>
            </view>
          </view>
        ) : (
          <view className="card-surface auth-card">
            <view className="profile-hero">
              <view className="auth-avatar-preview-ring">
                {!avatarLoadError ? (
                  <image
                    className="auth-avatar-preview-img"
                    src={profileAvatarUrl}
                    mode="aspectFill"
                    binderror={() => setAvatarLoadError(true)}
                  />
                ) : (
                  <view className="auth-avatar-fallback">
                    <text className="auth-avatar-fallback-text">{getInitials(displayName)}</text>
                  </view>
                )}
              </view>

              <view className="profile-hero-info">
                <text className="profile-name" text-maxline="1">
                  {displayName}
                </text>
                {!!usernameHandle && (
                  <text className="profile-handle" text-maxline="1">
                    {usernameHandle}
                  </text>
                )}
                <text className="profile-email" text-maxline="1">
                  {emailValue}
                </text>
                <view className="profile-session-badge">
                  <view className="profile-session-dot" />
                  <text className="profile-session-text">{t('pages.profile.sessionActive')}</text>
                </view>
              </view>

              <view
                className={
                  refreshing
                    ? 'profile-refresh-btn profile-refresh-btn--loading'
                    : 'profile-refresh-btn'
                }
                bindtap={() => {
                  void handleRefreshProfile();
                }}
              >
                <text className="profile-refresh-icon">↻</text>
              </view>
            </view>

            {!!loadError && (
              <view className="status-banner status-banner--error">
                <text className="status-banner-text status-banner-text--error">{loadError}</text>
              </view>
            )}

            <view className="profile-id-row">
              <text className="profile-id-label">{t('pages.profile.userId')}</text>
              <text className="profile-id-value" text-maxline="1">
                {userIdValue}
              </text>
            </view>
          </view>
        )}

        <PreferencesCard />

        <view className="card-surface auth-card profile-about-card" bindtap={openAbout}>
          <view className="profile-about-row">
            <view className="profile-about-icon">
              <text className="profile-about-icon-text">ⓘ</text>
            </view>
            <view className="profile-about-meta">
              <text className="profile-about-title">{t('pages.profile.systemAbout')}</text>
              <text className="profile-about-desc">{t('pages.profile.systemAboutDesc')}</text>
            </view>
            <text className="profile-about-chevron">→</text>
          </view>
        </view>

        {auth.isLoggedIn && (
          <view className="auth-logout-wrap">
            <view
              className={loggingOut ? 'btn-danger btn-primary--disabled' : 'btn-danger'}
              bindtap={() => {
                void handleLogout();
              }}
            >
              <text className="btn-danger-text">
                {loggingOut ? t('pages.profile.loggingOut') : t('pages.profile.logout')}
              </text>
            </view>
          </view>
        )}
      </view>
    </scroll-view>
  );
}
