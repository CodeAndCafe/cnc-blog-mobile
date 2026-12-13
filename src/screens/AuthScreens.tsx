import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import {
  ApiError,
  getMyPosts,
  getProfile,
  loginUser,
  logoutAuth,
  registerUser,
  resolveMediaUrl,
} from '../api/client';
import { BrandLogo } from '../components/BrandLogo';
import { LynxInput } from '../components/LynxInput';
import { NavIcon } from '../components/NavIcons';
import { LOCALE_LABELS, SUPPORTED_LOCALES } from '../i18n';
import { useApp } from '../store/AppContext';
import { MOBILE_THEME_PRESETS } from '../styles/themePresets';
import type { IPostItem, LanguageCode, ThemePreference } from '../types/models';
import { formatPostDate, type TranslateFn } from '../utils/time';
import './AuthScreens.scss';

interface AvatarPreset {
  id: string;
  labelKey: string;
  fallbackLabel: string;
  url: string;
}

const AVATAR_PRESETS: readonly AvatarPreset[] = [
  {
    id: 'codeandcafe',
    labelKey: 'pages.register.avatarClassic',
    fallbackLabel: 'Classic',
    url: 'https://api.dicebear.com/7.x/avataaars/png?seed=codeandcafe&size=256',
  },
  {
    id: 'builder',
    labelKey: 'pages.register.avatarBuilder',
    fallbackLabel: 'Builder',
    url: 'https://api.dicebear.com/7.x/avataaars/png?seed=codeandcafe-builder&size=256',
  },
  {
    id: 'rust',
    labelKey: 'pages.register.avatarSystems',
    fallbackLabel: 'Systems',
    url: 'https://api.dicebear.com/7.x/bottts/png?seed=codeandcafe-rust&size=256',
  },
  {
    id: 'editorial',
    labelKey: 'pages.register.avatarEditorial',
    fallbackLabel: 'Editorial',
    url: 'https://api.dicebear.com/7.x/lorelei/png?seed=codeandcafe-editorial&size=256',
  },
] as const;

export const USERNAME_PATTERN = /^[a-z0-9](?:[a-z0-9._-]{0,28}[a-z0-9])$/;

export const RESERVED_USERNAMES: ReadonlySet<string> = new Set([
  'login',
  'create-account',
  'forgot-password',
  'about',
  'new-post',
  'edit-post',
  'posts',
  'blogs',
  'cv-studio',
  'interviews',
  'messenger',
  'profile',
  'settings',
  'api',
  'auth',
  'brand',
  'icons',
  'images',
  'health',
  'me',
  '_next',
  'favicon.ico',
  'robots.txt',
  'sitemap.xml',
  'manifest.webmanifest',
  'manifest.json',
  'icon.png',
  'apple-icon.png',
  'opengraph-image',
  'twitter-image',
  'runtime-env.js',
]);

const DEFAULT_DOB = '2000-01-01';
const MIN_PASSWORD_LENGTH = 6;
const RAUTHY_RECOVERY_URL = 'https://sso.codeandcafe.com';
const RAUTHY_ACCOUNT_PORTAL_URL = 'https://sso.codeandcafe.com/auth/v1/account?v=info';
const WEB_SITE_BASE_URL = 'https://codeandcafe.com';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOB_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidUsername(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return USERNAME_PATTERN.test(normalized);
}

export function isReservedUsername(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  return RESERVED_USERNAMES.has(normalized);
}

function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

export function isValidIsoDate(value: string): boolean {
  const match = DOB_PATTERN.exec(value.trim());
  if (!match) {
    return false;
  }
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function isAllowedAvatarUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }
  const lower = trimmed.toLowerCase();
  if (
    !lower.startsWith('http://') &&
    !lower.startsWith('https://') &&
    !lower.startsWith('/images/')
  ) {
    return false;
  }
  return resolveMediaUrl(trimmed).length > 0;
}

function getInitials(name?: string | null): string {
  const cleaned = (name ?? '').trim();
  if (!cleaned) {
    return 'CC';
  }
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function getFallbackAvatarUrl(seed: string): string {
  const safeSeed = encodeURIComponent(seed.trim() || 'codeandcafe');
  return `https://api.dicebear.com/7.x/avataaars/png?seed=${safeSeed}&size=256`;
}

function localizeAuthError(
  err: unknown,
  t: TranslateFn,
  fallbackKey: string,
  context: 'login' | 'register' | 'profile',
): string {
  if (err instanceof ApiError) {
    if (err.status === 0) {
      return t('pages.login.error_network');
    }
    if (err.status === 401 && context === 'login') {
      return t('pages.login.error_invalid_credentials');
    }
    if (err.status === 409) {
      return context === 'register'
        ? t('pages.register.conflict_error')
        : t('pages.login.error_account_conflict');
    }
    if (err.message.trim().length > 0) {
      const lower = err.message.toLowerCase();
      if (
        context === 'login' &&
        (lower.includes('not valid') ||
          lower.includes('invalid credentials') ||
          lower.includes('unauthorized'))
      ) {
        return t('pages.login.error_invalid_credentials');
      }
      if (lower.includes('already exists') || lower.includes('duplicate')) {
        return context === 'register'
          ? t('pages.register.conflict_error')
          : t('pages.login.error_account_conflict');
      }
      return err.message;
    }
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return t(fallbackKey);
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
              <text
                className={active ? 'auth-pill-text auth-pill-text--active' : 'auth-pill-text'}
                text-maxline="1"
              >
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
  const {
    theme,
    themePreference,
    themePreset,
    setThemePreference,
    setThemePreset,
    locale,
    setLocale,
    t,
  } = useApp();
  const selectedPillIconColor = 'var(--pill-selected-fg)';
  const mutedIconColor = 'var(--ink-muted)';

  const themeOptions: Array<{
    pref: ThemePreference;
    icon: 'monitor' | 'sun' | 'moon';
    label: string;
  }> = [
    { pref: 'system', icon: 'monitor', label: t('pages.profile.themeSystem') },
    { pref: 'light', icon: 'sun', label: t('pages.profile.themeLight') },
    { pref: 'dark', icon: 'moon', label: t('pages.profile.themeDark') },
  ];

  const activeThemeLabel =
    themePreference === 'system'
      ? t('pages.profile.themeSystem')
      : theme === 'dark'
        ? t('common.darkMode')
        : t('common.lightMode');

  return (
    <view className="card-surface auth-card">
      <view className="auth-pref-block">
        <text className="auth-pref-label">{activeThemeLabel}</text>
        <view className="auth-pill-row">
          {themeOptions.map((opt) => {
            const active = themePreference === opt.pref;
            return (
              <view
                key={opt.pref}
                className={active ? 'auth-pill auth-pill--active' : 'auth-pill'}
                bindtap={() => setThemePreference(opt.pref)}
              >
                <NavIcon
                  name={opt.icon}
                  size={14}
                  color={active ? selectedPillIconColor : mutedIconColor}
                />
                <text
                  className={active ? 'auth-pill-text auth-pill-text--active' : 'auth-pill-text'}
                  text-maxline="1"
                >
                  {opt.label}
                </text>
              </view>
            );
          })}
        </view>
      </view>

      <view className="auth-card-separator" />

      <view className="auth-pref-block">
        <view className="auth-theme-header">
          <text className="auth-pref-label">{t('pages.profile.themePaletteTitle')}</text>
          <view className="auth-theme-sync-badge">
            <text className="auth-theme-sync-badge-text" text-maxline="1">
              {t('pages.profile.themePaletteSyncBadge')}
            </text>
          </view>
        </view>

        <view className="auth-theme-grid">
          {MOBILE_THEME_PRESETS.map((preset) => {
            const active = themePreset === preset.id;
            const colors = theme === 'dark' ? preset.dark : preset.light;
            const rawLabel = t(preset.labelKey);
            const label = rawLabel === preset.labelKey ? preset.name : rawLabel;
            const rawDesc = t(preset.descKey);
            const desc = rawDesc === preset.descKey ? '' : rawDesc;

            return (
              <view
                key={preset.id}
                className={active ? 'auth-theme-card auth-theme-card--active' : 'auth-theme-card'}
                accessibility-element={true}
                accessibility-label={label}
                accessibility-traits={active ? 'selected' : 'button'}
                bindtap={() => setThemePreset(preset.id)}
              >
                <view
                  className="auth-theme-preview"
                  style={{ backgroundColor: colors.canvasBg }}
                >
                  <view
                    className="auth-theme-preview-card"
                    style={{ backgroundColor: colors.cardBg }}
                  >
                    <view className="auth-theme-preview-dots">
                      <view
                        className="auth-theme-dot-accent"
                        style={{ backgroundColor: colors.accentFill }}
                      />
                      <view
                        className="auth-theme-dot-line"
                        style={{ backgroundColor: colors.inkPrimary }}
                      />
                    </view>
                    <view className="auth-theme-preview-dots">
                      <view
                        className="auth-theme-bar-accent"
                        style={{ backgroundColor: colors.accentFill }}
                      />
                      <view
                        className="auth-theme-dot-amp"
                        style={{ backgroundColor: colors.brandAmp }}
                      />
                    </view>
                  </view>
                </view>

                <view className="auth-theme-card-meta">
                  <view className="auth-theme-card-texts">
                    <text
                      className={
                        active
                          ? 'auth-theme-card-title auth-theme-card-title--active'
                          : 'auth-theme-card-title'
                      }
                      text-maxline="1"
                    >
                      {label}
                    </text>
                    {!!desc && (
                      <text
                        className={
                          active
                            ? 'auth-theme-card-desc auth-theme-card-desc--active'
                            : 'auth-theme-card-desc'
                        }
                        text-maxline="1"
                      >
                        {desc}
                      </text>
                    )}
                  </view>
                  {active && (
                    <view
                      className="auth-theme-check"
                      style={{ backgroundColor: colors.accentFill }}
                    >
                      <NavIcon name="check" size={11} color="#ffffff" />
                    </view>
                  )}
                </view>
              </view>
            );
          })}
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
  const { t, auth, navigateAuth, navigateReplace, openAbout, openExternalUrl } = useApp();

  const primaryIconColor = 'var(--color-01)';
  const mutedIconColor = 'var(--ink-muted)';

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [usernameError, setUsernameError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [errorBanner, setErrorBanner] = useState('');
  const [ssoInfoBanner, setSsoInfoBanner] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [ssoLoading, setSsoLoading] = useState(false);

  const handleUsernameChange = useCallback(
    (val: string) => {
      setUsername(val);
      setUsernameError('');
      setErrorBanner('');
      if (auth.sessionExpired) {
        auth.dismissSessionExpired();
      }
    },
    [auth],
  );

  const handlePasswordChange = useCallback(
    (val: string) => {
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
      setErrorBanner(localizeAuthError(err, t, 'pages.login.login_failed', 'login'));
    } finally {
      setSubmitting(false);
    }
  }, [submitting, username, password, t, auth, navigateReplace]);

  const handleRauthySso = useCallback(async () => {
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
    openExternalUrl(RAUTHY_ACCOUNT_PORTAL_URL);
  }, [openExternalUrl]);

  return (
    <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container auth-screen auth-screen--centered">
        <view className="card-surface auth-card">
          <view className="auth-brand-header">
            <BrandLogo variant="auth" showTagline />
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
                accessibility-element
                accessibility-label={t('common.cancel')}
                bindtap={() => auth.dismissSessionExpired()}
              >
                <NavIcon name="close" size={16} color={primaryIconColor} />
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

          <view className="auth-sso-stack">
            <view
              className={
                ssoLoading
                  ? 'btn-outline auth-sso-btn btn-primary--disabled'
                  : 'btn-outline auth-sso-btn'
              }
              bindtap={() => {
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
              <view className="auth-text-link-hit auth-portal-link" bindtap={handleOpenAccountPortal}>
                <text className="auth-portal-link-text">{t('pages.login.accountPortal')}</text>
                <NavIcon name="external-link" size={14} color={mutedIconColor} />
              </view>
            </view>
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
              <NavIcon name="info" size={18} color={primaryIconColor} />
            </view>
            <view className="profile-about-meta">
              <text className="profile-about-title">{t('pages.profile.systemAbout')}</text>
              <text className="profile-about-desc">{t('pages.profile.systemAboutDesc')}</text>
            </view>
            <NavIcon name="chevron-right" size={18} color={mutedIconColor} />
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
  const { t, navigateReplace } = useApp();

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
    } catch (err) {
      setErrorBanner(localizeAuthError(err, t, 'pages.register.failed_message', 'register'));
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
  ]);

  const resolvedPreviewUrl = resolveMediaUrl(avatarImageUrl);
  const showAvatarImage = resolvedPreviewUrl.length > 0 && !avatarLoadError;
  const normalizedUsername = username.trim().toLowerCase();
  const usernamePreviewHelper =
    normalizedUsername && isValidUsername(normalizedUsername) && !isReservedUsername(normalizedUsername)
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
                <view className="btn-primary" bindtap={() => navigateReplace('login')}>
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
                    bindtap={() => handleAvatarUrlChange(preset.url)}
                  >
                    {presetSrc && !failedPresets[preset.id] ? (
                      <image
                        className="auth-avatar-preset-img"
                        src={presetSrc}
                        mode="aspectFill"
                        binderror={() =>
                          setFailedPresets((prev) => ({ ...prev, [preset.id]: true }))
                        }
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
                setConfirmPassword(val);
                clearFieldError('confirmPassword');
              }}
              error={fieldErrors.confirmPassword}
              disabled={submitting || registered}
              confirmType="done"
              onConfirm={() => {
                void handleRegister();
              }}
            />

            {!registered && (
              <view
                className={submitting ? 'btn-primary btn-primary--disabled' : 'btn-primary'}
                bindtap={() => {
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
            <view className="auth-text-link-hit" bindtap={() => navigateReplace('login')}>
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
  const { t, auth, navigateReplace, openExternalUrl } = useApp();
  const [ssoNotice, setSsoNotice] = useState('');

  const handleOpenSsoPortal = useCallback(async () => {
    setSsoNotice('');
    try {
      const result = await auth.openRauthySso();
      if (!result.launched) {
        const opened = openExternalUrl(RAUTHY_RECOVERY_URL);
        if (!opened) {
          const suffix = result.fallbackUrl ? `: ${result.fallbackUrl}` : `: ${RAUTHY_RECOVERY_URL}`;
          setSsoNotice(`${t('pages.login.sso_unavailable')}${suffix}`);
        }
      }
    } catch {
      setSsoNotice(`${t('pages.login.sso_unavailable')}: ${RAUTHY_RECOVERY_URL}`);
    }
  }, [auth, openExternalUrl, t]);

  return (
    <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container auth-screen auth-screen--centered">
        <view className="card-surface auth-card">
          <view className="auth-brand-header">
            <BrandLogo variant="auth" />
            <text className="auth-card-title">{t('pages.forgotPassword.title')}</text>
            <text className="auth-card-subtitle">{t('pages.forgotPassword.subtitle')}</text>
          </view>

          <view className="status-banner auth-info-banner">
            <text className="status-banner-text auth-info-banner-text">
              {t('pages.forgotPassword.infoNote')}
            </text>
          </view>

          <view
            className="auth-recovery-url-box"
            bindtap={() => openExternalUrl(RAUTHY_RECOVERY_URL)}
          >
            <text className="auth-recovery-url-label">
              {t('pages.forgotPassword.recoveryUrlLabel')}
            </text>
            <text className="auth-recovery-url-value">{RAUTHY_RECOVERY_URL}</text>
          </view>

          {!!ssoNotice && (
            <view className="status-banner auth-info-banner">
              <text className="status-banner-text auth-info-banner-text">{ssoNotice}</text>
            </view>
          )}

          <view className="auth-action-stack">
            <view
              className="btn-primary"
              bindtap={() => {
                void handleOpenSsoPortal();
              }}
            >
              <text className="btn-primary-text">{t('pages.forgotPassword.openSsoRecovery')}</text>
            </view>

            <view className="btn-outline" bindtap={() => navigateReplace('login')}>
              <text className="btn-outline-text">{t('pages.forgotPassword.backToLogin')}</text>
            </view>
          </view>
        </view>
      </view>
    </scroll-view>
  );
}

export function ProfileScreen() {
  const {
    t,
    locale,
    auth,
    navigateAuth,
    navigateReplace,
    openAbout,
    openExternalUrl,
    openPost,
    openEditPost,
    postsVersion,
  } = useApp();

  const primaryIconColor = 'var(--color-01)';
  const mutedIconColor = 'var(--ink-muted)';

  const [refreshing, setRefreshing] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [myPosts, setMyPosts] = useState<IPostItem[]>([]);
  const [myPostsLoading, setMyPostsLoading] = useState(false);
  const [myPostsError, setMyPostsError] = useState(false);
  const [myPostsReloadTick, setMyPostsReloadTick] = useState(0);
  const autoFetchedTokenRef = useRef<string | null>(null);

  const rawAvatarUrl =
    auth.user?.avatarImageUrl?.trim() ||
    getFallbackAvatarUrl(auth.user?.username || String(auth.userId ?? 'codeandcafe'));
  const profileAvatarUrl = resolveMediaUrl(rawAvatarUrl);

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

  useEffect(() => {
    if (!auth.isLoggedIn || !auth.token) {
      setMyPosts([]);
      setMyPostsLoading(false);
      setMyPostsError(false);
      return;
    }
    let cancelled = false;
    setMyPostsLoading(true);
    setMyPostsError(false);

    getMyPosts(auth.token)
      .then((res) => {
        if (cancelled) {
          return;
        }
        setMyPosts(res.posts);
        setMyPostsLoading(false);
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        setMyPostsError(true);
        setMyPostsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [auth.isLoggedIn, auth.token, postsVersion, myPostsReloadTick]);

  const handleRefreshProfile = useCallback(async () => {
    if (refreshing || !auth.isLoggedIn) {
      return;
    }
    setRefreshing(true);
    setLoadError('');
    setMyPostsReloadTick((prev) => prev + 1);
    try {
      await auth.refreshProfile();
    } catch (err) {
      setLoadError(localizeAuthError(err, t, 'pages.profile.loadError', 'profile'));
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
      navigateReplace('login');
    }
  }, [loggingOut, auth, navigateReplace]);

  const cleanUsername = auth.user?.username?.trim() || '';
  const hasPublicCv = Boolean(cleanUsername && !isReservedUsername(cleanUsername));
  const displayName =
    auth.user?.fullName?.trim() ||
    cleanUsername ||
    (auth.userId !== null ? auth.userId : t('common.anonymous'));
  const usernameHandle = cleanUsername ? `@${cleanUsername}` : '';
  const emailValue = auth.user?.email?.trim() || '-';
  const userIdValue = auth.user?.id || auth.userId || '-';

  return (
    <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container auth-screen auth-screen--centered">
        {!auth.isLoggedIn ? (
          <view className="card-surface auth-card">
            <view className="auth-brand-header">
              <BrandLogo variant="auth" />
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
                {profileAvatarUrl && !avatarLoadError ? (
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
              </view>

              <view
                className={
                  refreshing
                    ? 'profile-refresh-btn profile-refresh-btn--loading'
                    : 'profile-refresh-btn'
                }
                accessibility-element
                accessibility-label={t('pages.posts.refresh')}
                bindtap={() => {
                  void handleRefreshProfile();
                }}
              >
                <NavIcon name="refresh" size={18} color={primaryIconColor} />
              </view>
            </view>

            {/* Full-width session status row placed below profile-hero so it never warps */}
            <view className="profile-session-row">
              <view className="profile-session-badge">
                <view className="profile-session-dot" />
                <text className="profile-session-text" text-maxline="1">
                  {t('pages.profile.sessionActiveShort')}
                </text>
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

        {auth.isLoggedIn && (
          <view className="card-surface auth-card profile-posts-card">
            <view className="profile-posts-header">
              <text className="auth-pref-label">{t('pages.profile.myPostsTitle')}</text>
              {myPosts.length > 0 && (
                <view className="profile-posts-count-pill">
                  <text className="profile-posts-count-text">{String(myPosts.length)}</text>
                </view>
              )}
            </view>

            {myPostsLoading && myPosts.length === 0 ? (
              <text className="muted-text">{t('common.loading')}</text>
            ) : myPostsError && myPosts.length === 0 ? (
              <view className="profile-posts-error-row">
                <text className="profile-posts-error-text">
                  {t('pages.profile.myPostsLoadError')}
                </text>
                <view
                  className="profile-post-edit-btn"
                  bindtap={() => setMyPostsReloadTick((prev) => prev + 1)}
                >
                  <text className="profile-post-edit-text">{t('common.retry')}</text>
                </view>
              </view>
            ) : myPosts.length === 0 ? (
              <text className="muted-text">{t('pages.profile.myPostsEmpty')}</text>
            ) : (
              <view className="profile-posts-list">
                {myPosts.map((item) => {
                  const postDate = formatPostDate(item.createdAt, locale, true);
                  const postRef = item.slug || item.id || item._id;
                  return (
                    <view
                      key={item.id || item._id || item.slug}
                      className="profile-post-row"
                      bindtap={() => openPost(postRef, item)}
                    >
                      <view className="profile-post-meta">
                        <text className="profile-post-title" text-maxline="2">
                          {item.title}
                        </text>
                        {!!postDate && (
                          <text className="profile-post-date" text-maxline="1">
                            {postDate}
                          </text>
                        )}
                      </view>
                      <view
                        className="profile-post-edit-btn"
                        accessibility-element
                        accessibility-label={`${t('pages.detail.editPost')} ${item.title}`}
                        catchtap={() => openEditPost(item)}
                      >
                        <NavIcon name="edit" size={14} color={primaryIconColor} />
                        <text className="profile-post-edit-text">
                          {t('pages.profile.myPostsEditBtn')}
                        </text>
                      </view>
                    </view>
                  );
                })}
              </view>
            )}
          </view>
        )}

        <PreferencesCard />

        {/* Code & Cafe Web Ecosystem quick links when signed in */}
        {auth.isLoggedIn && (
          <view className="card-surface auth-card profile-ecosystem-card">
            <text className="auth-pref-label">{t('pages.profile.webEcosystemTitle')}</text>

            <view className="profile-ecosystem-list">
              {hasPublicCv && (
                <view
                  className="profile-ecosystem-row"
                  bindtap={() =>
                    openExternalUrl(`${WEB_SITE_BASE_URL}/${encodeURIComponent(cleanUsername)}`)
                  }
                >
                  <view className="profile-ecosystem-icon">
                    <NavIcon name="account" size={18} color={primaryIconColor} />
                  </view>
                  <view className="profile-about-meta">
                    <text className="profile-about-title" text-maxline="1">
                      {t('pages.profile.openMyCv')}
                    </text>
                    <text className="profile-about-desc" text-maxline="1">
                      {`codeandcafe.com/${cleanUsername}`}
                    </text>
                  </view>
                  <NavIcon name="external-link" size={16} color={mutedIconColor} />
                </view>
              )}

              <view
                className="profile-ecosystem-row"
                bindtap={() => openExternalUrl(`${WEB_SITE_BASE_URL}/cv-studio`)}
              >
                <view className="profile-ecosystem-icon">
                  <NavIcon name="edit" size={18} color={primaryIconColor} />
                </view>
                <view className="profile-about-meta">
                  <text className="profile-about-title" text-maxline="1">
                    {t('pages.profile.openCvStudio')}
                  </text>
                  <text className="profile-about-desc" text-maxline="1">
                    codeandcafe.com/cv-studio
                  </text>
                </view>
                <NavIcon name="external-link" size={16} color={mutedIconColor} />
              </view>

              <view
                className="profile-ecosystem-row"
                bindtap={() => openExternalUrl(`${WEB_SITE_BASE_URL}/interviews`)}
              >
                <view className="profile-ecosystem-icon">
                  <NavIcon name="globe" size={18} color={primaryIconColor} />
                </view>
                <view className="profile-about-meta">
                  <text className="profile-about-title" text-maxline="1">
                    {t('pages.profile.openInterviews')}
                  </text>
                  <text className="profile-about-desc" text-maxline="1">
                    codeandcafe.com/interviews
                  </text>
                </view>
                <NavIcon name="external-link" size={16} color={mutedIconColor} />
              </view>
            </view>
          </view>
        )}

        <view className="card-surface auth-card profile-about-card" bindtap={openAbout}>
          <view className="profile-about-row">
            <view className="profile-about-icon">
              <NavIcon name="info" size={18} color={primaryIconColor} />
            </view>
            <view className="profile-about-meta">
              <text className="profile-about-title">{t('pages.profile.systemAbout')}</text>
              <text className="profile-about-desc">{t('pages.profile.systemAboutDesc')}</text>
            </view>
            <NavIcon name="chevron-right" size={18} color={mutedIconColor} />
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
