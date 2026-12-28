import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import {
  ApiError,
  deletePost,
  getMyPosts,
  getProfile,
  loginUser,
  logoutAuth,
  registerUser,
  requestPasswordReset,
  resendVerificationEmail,
  resolveMediaUrl,
} from '../api/client';
import { BrandLogo } from '../components/BrandLogo';
import { DeletePostSheet } from '../components/DeletePostSheet';
import { LynxInput } from '../components/LynxInput';
import { NavIcon } from '../components/NavIcons';
import { LOCALE_LABELS, SUPPORTED_LOCALES } from '../i18n';
import { useApp } from '../store/AppContext';
import { useOptionalChatBubble } from '../store/ChatBubbleContext';
import {
  MOBILE_THEME_PRESETS,
  getMobileThemePreset,
  getPresetPaletteColors,
  type MobileThemePresetCategory,
} from '../styles/themePresets';
import type { IPostItem, LanguageCode, ThemePreference } from '../types/models';
import { formatPostLocalesIndicator, resolveLocalizedPost } from '../utils/postLocalization';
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
  'verify-email',
  'activate',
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
const INITIAL_VISIBLE_POSTS = 4;
const USER_ID_COPIED_DURATION_MS = 2000;
const RESEND_COOLDOWN_SECONDS = 60;
const DEFAULT_ACTIVATION_EXPIRY_HOURS = 24;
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

function isEmailNotVerifiedError(err: unknown, expectedStatus: 403 | 409): err is ApiError {
  return (
    err instanceof ApiError &&
    err.status === expectedStatus &&
    (err.code === 'EMAIL_NOT_VERIFIED' || err.requiresVerification === true)
  );
}

function useCooldownSeconds() {
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    if (secondsLeft <= 0) {
      return;
    }
    const timer = setTimeout(() => {
      setSecondsLeft((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => {
      clearTimeout(timer);
    };
  }, [secondsLeft]);

  return [secondsLeft, setSecondsLeft] as const;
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
    if (err.status === 403 && isEmailNotVerifiedError(err, 403)) {
      return t('pages.login.unverified_title');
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

interface LanguageSegmentedRowProps {
  locale: LanguageCode;
  onSelect: (next: LanguageCode) => void;
  label: string;
}

function LanguageSegmentedRow({ locale, onSelect, label }: LanguageSegmentedRowProps) {
  return (
    <view className="account-control-row">
      <text className="account-control-label">{label}</text>
      <view className="account-segment-track">
        {SUPPORTED_LOCALES.map((code) => {
          const active = locale === code;
          return (
            <view
              key={code}
              className={
                active
                  ? 'account-segment-item account-segment-item--active'
                  : 'account-segment-item'
              }
              accessibility-element={true}
              accessibility-label={LOCALE_LABELS[code]}
              accessibility-traits={active ? 'selected' : 'button'}
              bindtap={() => onSelect(code)}
            >
              <text
                className={
                  active
                    ? 'account-segment-text account-segment-text--active'
                    : 'account-segment-text'
                }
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

const SIGNATURE_THEME_PRESETS = MOBILE_THEME_PRESETS.filter(
  (preset) => preset.category === 'signature',
);
const ICONIC_THEME_PRESETS = MOBILE_THEME_PRESETS.filter((preset) => preset.category === 'iconic');

function PreferencesCard() {
  const {
    theme,
    themePreference,
    themePreset,
    setThemePreference,
    setThemePreset,
    isWinterSeason,
    snowfallEnabled,
    toggleSnowfall,
    locale,
    setLocale,
    t,
  } = useApp();
  const [paletteExpanded, setPaletteExpanded] = useState(false);

  const selectedSegmentIconColor = 'var(--pill-selected-fg)';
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

  const activePresetMeta = getMobileThemePreset(themePreset);
  const activePresetColors = getPresetPaletteColors(themePreset, theme);
  const [selectedCategory, setSelectedCategory] = useState<MobileThemePresetCategory>(
    activePresetMeta.category,
  );

  useEffect(() => {
    setSelectedCategory(activePresetMeta.category);
  }, [activePresetMeta.category]);

  const rawActivePresetLabel = t(activePresetMeta.labelKey);
  const activePresetLabel =
    rawActivePresetLabel === activePresetMeta.labelKey
      ? activePresetMeta.name
      : rawActivePresetLabel;

  const categoryTabs: Array<{
    id: MobileThemePresetCategory;
    label: string;
    count: number;
  }> = [
    {
      id: 'signature',
      label: t('pages.profile.themeCategorySignature'),
      count: SIGNATURE_THEME_PRESETS.length,
    },
    {
      id: 'iconic',
      label: t('pages.profile.themeCategoryIconic'),
      count: ICONIC_THEME_PRESETS.length,
    },
  ];
  const visiblePresets =
    selectedCategory === 'iconic' ? ICONIC_THEME_PRESETS : SIGNATURE_THEME_PRESETS;

  return (
    <view className="account-section">
      <text className="account-section-label">{t('pages.profile.sectionPreferences')}</text>
      <view className="card-surface account-group-card">
        <view className="account-control-row">
          <text className="account-control-label">{t('pages.profile.appearanceMode')}</text>
          <view className="account-segment-track">
            {themeOptions.map((opt) => {
              const active = themePreference === opt.pref;
              return (
                <view
                  key={opt.pref}
                  className={
                    active
                      ? 'account-segment-item account-segment-item--active'
                      : 'account-segment-item'
                  }
                  accessibility-element={true}
                  accessibility-label={opt.label}
                  accessibility-traits={active ? 'selected' : 'button'}
                  bindtap={() => setThemePreference(opt.pref)}
                >
                  <NavIcon
                    name={opt.icon}
                    size={14}
                    color={active ? selectedSegmentIconColor : mutedIconColor}
                  />
                  <text
                    className={
                      active
                        ? 'account-segment-text account-segment-text--active'
                        : 'account-segment-text'
                    }
                    text-maxline="1"
                  >
                    {opt.label}
                  </text>
                </view>
              );
            })}
          </view>
        </view>

        <view className="account-row-divider account-row-divider--inset" />

        <view
          className="account-list-row account-palette-row"
          accessibility-element={true}
          accessibility-label={`${t('pages.profile.themePaletteTitle')}: ${activePresetLabel}`}
          accessibility-traits={paletteExpanded ? 'selected' : 'button'}
          bindtap={() => {
            setPaletteExpanded((prev) => {
              const next = !prev;
              if (next) {
                setSelectedCategory(activePresetMeta.category);
              }
              return next;
            });
          }}
        >
          <view
            className="account-palette-swatch"
            style={{ backgroundColor: activePresetColors.canvasBg }}
          >
            <view
              className="account-palette-swatch-accent"
              style={{ backgroundColor: activePresetColors.accentFill }}
            />
            <view
              className="account-palette-swatch-amp"
              style={{ backgroundColor: activePresetColors.brandAmp }}
            />
          </view>

          <view className="account-row-content">
            <text className="account-row-title account-row-title--single" text-maxline="1">
              {t('pages.profile.themePaletteTitle')}
            </text>
          </view>

          <view className="account-row-trailing">
            <text className="account-row-value" text-maxline="1">
              {activePresetLabel}
            </text>
            <NavIcon
              name={paletteExpanded ? 'chevron-up' : 'chevron-down'}
              size={16}
              color={mutedIconColor}
            />
          </view>
        </view>

        {paletteExpanded && (
          <view className="account-palette-drawer-wrap">
            <view className="account-row-divider account-row-divider--inset" />
            <view className="account-palette-drawer">
              <view className="auth-theme-header">
                <view className="account-palette-drawer-meta">
                  <NavIcon name="palette" size={14} color="var(--accent-ink)" />
                  <text className="account-palette-drawer-label" text-maxline="1">
                    {activePresetLabel}
                  </text>
                </view>
                <view className="auth-theme-sync-badge">
                  <text className="auth-theme-sync-badge-text" text-maxline="1">
                    {t('pages.profile.themePaletteSyncBadge')}
                  </text>
                </view>
              </view>

              <view className="auth-theme-cat-track">
                {categoryTabs.map((tab) => {
                  const isCatActive = selectedCategory === tab.id;
                  return (
                    <view
                      key={tab.id}
                      className={
                        isCatActive
                          ? 'auth-theme-cat-tab auth-theme-cat-tab--active'
                          : 'auth-theme-cat-tab'
                      }
                      accessibility-element={true}
                      accessibility-label={`${tab.label} (${tab.count})`}
                      accessibility-traits={isCatActive ? 'selected' : 'button'}
                      bindtap={() => setSelectedCategory(tab.id)}
                    >
                      <text
                        className={
                          isCatActive
                            ? 'auth-theme-cat-label auth-theme-cat-label--active'
                            : 'auth-theme-cat-label'
                        }
                        text-maxline="1"
                      >
                        {tab.label}
                      </text>
                      <view
                        className={
                          isCatActive
                            ? 'auth-theme-cat-count auth-theme-cat-count--active'
                            : 'auth-theme-cat-count'
                        }
                      >
                        <text
                          className={
                            isCatActive
                              ? 'auth-theme-cat-count-text auth-theme-cat-count-text--active'
                              : 'auth-theme-cat-count-text'
                          }
                          text-maxline="1"
                        >
                          {String(tab.count)}
                        </text>
                      </view>
                    </view>
                  );
                })}
              </view>

              <view className="auth-theme-grid">
                {visiblePresets.map((preset) => {
                  const active = themePreset === preset.id;
                  const colors = theme === 'dark' ? preset.dark : preset.light;
                  const rawLabel = t(preset.labelKey);
                  const label = rawLabel === preset.labelKey ? preset.name : rawLabel;
                  const rawDesc = t(preset.descKey);
                  const desc = rawDesc === preset.descKey ? '' : rawDesc;

                  return (
                    <view
                      key={preset.id}
                      className={
                        active ? 'auth-theme-card auth-theme-card--active' : 'auth-theme-card'
                      }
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
                            <NavIcon name="check" size={11} color={colors.accentFg} />
                          </view>
                        )}
                      </view>
                    </view>
                  );
                })}
              </view>
            </view>
          </view>
        )}

        <view className="account-row-divider account-row-divider--inset" />

        {isWinterSeason && (
          <>
            <view
              className="account-list-row account-snowfall-row"
              accessibility-element={true}
              accessibility-label={t('pages.profile.winterSnowfallTitle')}
              accessibility-traits={snowfallEnabled ? 'selected' : 'button'}
              bindtap={toggleSnowfall}
            >
              <view className="account-row-icon account-row-icon--accent">
                <NavIcon name="snowflake" size={16} color="var(--accent-ink)" />
              </view>

              <view className="account-row-content">
                <text className="account-row-title account-row-title--single" text-maxline="1">
                  {t('pages.profile.winterSnowfallTitle')}
                </text>
                <text className="account-row-subtitle account-row-subtitle--single" text-maxline="1">
                  {t('pages.profile.winterSnowfallSubtitle')}
                </text>
              </view>

              <view
                className={
                  snowfallEnabled
                    ? 'profile-bubble-switch profile-bubble-switch--on account-snowfall-switch'
                    : 'profile-bubble-switch account-snowfall-switch'
                }
              >
                <view
                  className={
                    snowfallEnabled
                      ? 'profile-bubble-switch-thumb profile-bubble-switch-thumb--on'
                      : 'profile-bubble-switch-thumb'
                  }
                />
              </view>
            </view>

            <view className="account-row-divider account-row-divider--inset" />
          </>
        )}

        <LanguageSegmentedRow
          locale={locale}
          onSelect={setLocale}
          label={t('pages.login.language')}
        />
      </view>
    </view>
  );
}

interface SupportedChatBubbleCardProps {
  systemBubbleEnabled: boolean;
  setSystemBubbleEnabled: (enabled: boolean) => Promise<boolean>;
  notifGranted: boolean;
  bubblesAllowed: boolean;
  isReady: boolean;
  isActive: boolean;
  bubblePreferenceDetail: string;
  isSelectedMode: boolean;
  activeBubbleCount: number;
  maxActiveBubbles: number;
  selectedConversationCount: number;
  openBubbleManager: () => void;
  requestNativeNotificationPermission: () => Promise<boolean>;
  openNativeBubbleSettings: () => Promise<boolean>;
}

function SupportedChatBubbleCard({
  systemBubbleEnabled,
  setSystemBubbleEnabled,
  notifGranted,
  bubblesAllowed,
  isReady,
  isActive,
  bubblePreferenceDetail,
  isSelectedMode,
  activeBubbleCount,
  maxActiveBubbles,
  selectedConversationCount,
  openBubbleManager,
  requestNativeNotificationPermission,
  openNativeBubbleSettings,
}: SupportedChatBubbleCardProps) {
  const { t } = useApp();
  const [bubbleDetailsOpen, setBubbleDetailsOpen] = useState<boolean>(() => !isReady);
  const mutedIconColor = 'var(--ink-muted)';

  const statusPillClass =
    isActive || isReady
      ? 'profile-bubble-status-pill profile-bubble-status-pill--ready'
      : 'profile-bubble-status-pill profile-bubble-status-pill--warn';
  const statusDotClass =
    isActive || isReady
      ? 'profile-bubble-status-dot profile-bubble-status-dot--ready'
      : 'profile-bubble-status-dot profile-bubble-status-dot--warn';
  const statusTextClass =
    isActive || isReady
      ? 'profile-bubble-status-text profile-bubble-status-text--ready'
      : 'profile-bubble-status-text profile-bubble-status-text--warn';
  const statusLabel = isActive
    ? t('chatBubble.systemStatusActive')
    : isReady
      ? t('chatBubble.systemStatusReady')
      : t('chatBubble.systemStatusNeedsSetup');

  return (
    <view className="account-section">
      <text className="account-section-label">{t('pages.profile.sectionMessaging')}</text>
      <view className="card-surface account-group-card profile-bubble-card">
        <view
          className="account-list-row profile-bubble-toggle-row"
          accessibility-element={true}
          accessibility-label={t('chatBubble.settingsToggleSystem')}
          accessibility-traits={systemBubbleEnabled ? 'selected' : 'button'}
          bindtap={() => {
            void setSystemBubbleEnabled(!systemBubbleEnabled);
          }}
        >
          <view className="account-row-icon account-row-icon--accent">
            <NavIcon name="bubble" size={17} color="var(--accent-ink)" />
          </view>

          <view className="account-row-content profile-bubble-toggle-content">
            <text className="account-row-title account-row-title--single" text-maxline="1">
              {t('chatBubble.settingsTitle')}
            </text>
            <text className="profile-bubble-toggle-label">
              {t('chatBubble.settingsToggleSystem')}
            </text>
            <view className="profile-bubble-status-row">
              <view className={statusPillClass}>
                <view className={statusDotClass} />
                <text className={statusTextClass} text-maxline="1">
                  {statusLabel}
                </text>
              </view>
            </view>
          </view>

          <view
            className={
              systemBubbleEnabled
                ? 'profile-bubble-switch profile-bubble-switch--on'
                : 'profile-bubble-switch'
            }
          >
            <view
              className={
                systemBubbleEnabled
                  ? 'profile-bubble-switch-thumb profile-bubble-switch-thumb--on'
                  : 'profile-bubble-switch-thumb'
              }
            />
          </view>
        </view>

        <view className="account-row-divider account-row-divider--inset" />

        <view
          className="account-list-row profile-bubble-manager-row"
          accessibility-element={true}
          accessibility-label={t('chatBubble.settingsManageChatsTitle')}
          accessibility-traits="button"
          bindtap={openBubbleManager}
        >
          <view className="account-row-content">
            <text className="account-row-title account-row-title--single" text-maxline="1">
              {t('chatBubble.settingsManageChatsTitle')}
            </text>
            <text className="account-row-subtitle account-row-subtitle--single" text-maxline="1">
              {isSelectedMode
                ? t('chatBubble.settingsManageChatsSelectedSub', {
                    active: activeBubbleCount,
                    max: maxActiveBubbles,
                    selected: selectedConversationCount,
                  })
                : t('chatBubble.settingsManageChatsSub', {
                    active: activeBubbleCount,
                    max: maxActiveBubbles,
                  })}
            </text>
          </view>
          <NavIcon name="chevron-right" size={16} color={mutedIconColor} />
        </view>

        <view className="account-row-divider account-row-divider--inset" />

        <view
          className="account-list-row profile-bubble-setup-toggle"
          accessibility-element={true}
          accessibility-label={t('pages.profile.bubbleSystemSetup')}
          accessibility-traits={bubbleDetailsOpen ? 'selected' : 'button'}
          bindtap={() => setBubbleDetailsOpen((prev) => !prev)}
        >
          <view className="account-row-content">
            <text className="account-row-title account-row-title--single" text-maxline="1">
              {t('pages.profile.bubbleSystemSetup')}
            </text>
            {!bubbleDetailsOpen && (
              <text className="account-row-subtitle account-row-subtitle--single" text-maxline="1">
                {bubblePreferenceDetail}
              </text>
            )}
          </view>
          <NavIcon
            name={bubbleDetailsOpen ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={mutedIconColor}
          />
        </view>

        {bubbleDetailsOpen && (
          <view className="profile-bubble-system-section">
            <view className="account-row-divider account-row-divider--full" />

            <view className="profile-bubble-perm-row">
              <view className="profile-bubble-perm-top">
                <text className="profile-bubble-perm-label">
                  {t('chatBubble.stepNotificationsLabel')}
                </text>
                <view
                  className={
                    notifGranted
                      ? 'profile-bubble-status-pill profile-bubble-status-pill--ready'
                      : 'profile-bubble-status-pill profile-bubble-status-pill--warn'
                  }
                >
                  <view
                    className={
                      notifGranted
                        ? 'profile-bubble-status-dot profile-bubble-status-dot--ready'
                        : 'profile-bubble-status-dot profile-bubble-status-dot--warn'
                    }
                  />
                  <text
                    className={
                      notifGranted
                        ? 'profile-bubble-status-text profile-bubble-status-text--ready'
                        : 'profile-bubble-status-text profile-bubble-status-text--warn'
                    }
                    text-maxline="1"
                  >
                    {notifGranted
                      ? t('chatBubble.statusGranted')
                      : t('chatBubble.statusNeeded')}
                  </text>
                </view>
              </view>

              {!notifGranted && (
                <view
                  className="btn-primary profile-bubble-action-btn"
                  accessibility-element={true}
                  accessibility-label={t('chatBubble.grantNotificationPermissionBtn')}
                  accessibility-traits="button"
                  bindtap={() => {
                    void requestNativeNotificationPermission();
                  }}
                >
                  <text className="btn-primary-text" text-maxline="1">
                    {t('chatBubble.grantNotificationPermissionBtn')}
                  </text>
                </view>
              )}
            </view>

            <view className="account-row-divider account-row-divider--inset" />

            <view className="profile-bubble-perm-row">
              <view className="profile-bubble-perm-top">
                <text className="profile-bubble-perm-label">
                  {t('chatBubble.stepAndroidBubblesLabel')}
                </text>
                <view
                  className={
                    bubblesAllowed
                      ? 'profile-bubble-status-pill profile-bubble-status-pill--ready'
                      : 'profile-bubble-status-pill profile-bubble-status-pill--warn'
                  }
                >
                  <view
                    className={
                      bubblesAllowed
                        ? 'profile-bubble-status-dot profile-bubble-status-dot--ready'
                        : 'profile-bubble-status-dot profile-bubble-status-dot--warn'
                    }
                  />
                  <text
                    className={
                      bubblesAllowed
                        ? 'profile-bubble-status-text profile-bubble-status-text--ready'
                        : 'profile-bubble-status-text profile-bubble-status-text--warn'
                    }
                    text-maxline="1"
                  >
                    {bubblesAllowed
                      ? t('chatBubble.statusEnabled')
                      : t('chatBubble.statusDisabled')}
                  </text>
                </view>
              </view>

              <text className="profile-bubble-perm-detail">{bubblePreferenceDetail}</text>

              <view
                className={
                  bubblesAllowed
                    ? 'btn-outline profile-bubble-action-btn'
                    : 'btn-primary profile-bubble-action-btn'
                }
                accessibility-element={true}
                accessibility-label={t('chatBubble.openBubbleSettingsBtn')}
                accessibility-traits="button"
                bindtap={() => {
                  void openNativeBubbleSettings();
                }}
              >
                <text
                  className={bubblesAllowed ? 'btn-outline-text' : 'btn-primary-text'}
                  text-maxline="1"
                >
                  {t('chatBubble.openBubbleSettingsBtn')}
                </text>
              </view>

              {isSelectedMode && (
                <view
                  className="btn-outline profile-bubble-action-btn"
                  accessibility-element={true}
                  accessibility-label={t('chatBubble.settingsPickSelectedBtn')}
                  accessibility-traits="button"
                  bindtap={openBubbleManager}
                >
                  <text className="btn-outline-text" text-maxline="1">
                    {t('chatBubble.settingsPickSelectedBtn')}
                  </text>
                </view>
              )}
            </view>
          </view>
        )}
      </view>
    </view>
  );
}

function ChatBubbleSettingsCard() {
  const { t } = useApp();
  const chatBubble = useOptionalChatBubble();

  if (!chatBubble) {
    return null;
  }

  const {
    preferences,
    setSystemBubbleEnabled,
    activeBubbleIds,
    maxActiveBubbles,
    openBubbleManager,
    nativeBubbleStatus,
    requestNativeNotificationPermission,
    openNativeBubbleSettings,
  } = chatBubble;

  const isSupported = nativeBubbleStatus.bubblesSupported;

  if (!isSupported) {
    return (
      <view className="account-section">
        <text className="account-section-label">{t('pages.profile.sectionMessaging')}</text>
        <view className="card-surface account-group-card profile-bubble-card">
          <view className="account-list-row account-list-row--static profile-bubble-unsupported-row">
            <view className="account-row-icon account-row-icon--accent">
              <NavIcon name="bubble" size={17} color="var(--accent-ink)" />
            </view>
            <view className="account-row-content">
              <text className="account-row-title account-row-title--single" text-maxline="1">
                {t('chatBubble.settingsTitle')}
              </text>
              <view className="profile-bubble-notice-pill">
                <text className="profile-bubble-notice-text">
                  {t('chatBubble.androidOnlyNotice')}
                </text>
              </view>
            </view>
          </view>
        </view>
      </view>
    );
  }

  const notifGranted =
    nativeBubbleStatus.permissionGranted && nativeBubbleStatus.notificationsEnabled;
  const bubblesAllowed = nativeBubbleStatus.bubblesAllowed;
  const isReady = notifGranted && bubblesAllowed;
  const isActive =
    isReady && preferences.systemBubbleEnabled && nativeBubbleStatus.serviceRunning;

  const bubblePreferenceDetail =
    !bubblesAllowed &&
    nativeBubbleStatus.bubblePreference !== 'none' &&
    !nativeBubbleStatus.globalBubblesEnabled
      ? t('chatBubble.preferenceGlobalDisabled')
      : nativeBubbleStatus.bubblePreference === 'all'
        ? t('chatBubble.preferenceAll')
        : nativeBubbleStatus.bubblePreference === 'selected'
          ? t('chatBubble.preferenceSelected')
          : t('chatBubble.preferenceNone');

  return (
    <SupportedChatBubbleCard
      systemBubbleEnabled={preferences.systemBubbleEnabled}
      setSystemBubbleEnabled={setSystemBubbleEnabled}
      notifGranted={notifGranted}
      bubblesAllowed={bubblesAllowed}
      isReady={isReady}
      isActive={isActive}
      bubblePreferenceDetail={bubblePreferenceDetail}
      isSelectedMode={nativeBubbleStatus.bubblePreference === 'selected'}
      activeBubbleCount={activeBubbleIds.length}
      maxActiveBubbles={maxActiveBubbles}
      selectedConversationCount={preferences.selectedConversationIds.length}
      openBubbleManager={openBubbleManager}
      requestNativeNotificationPermission={requestNativeNotificationPermission}
      openNativeBubbleSettings={openNativeBubbleSettings}
    />
  );
}

interface SystemSectionCardProps {
  userId?: string | null;
}

function SystemSectionCard({ userId }: SystemSectionCardProps) {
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
          bindtap={openAbout}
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

interface UnverifiedLoginNotice {
  identifier: string;
  maskedEmail?: string;
}

export interface LoginScreenProps {
  initialUsername?: string;
}

export function LoginScreen({ initialUsername }: LoginScreenProps = {}) {
  const { t, locale, auth, navigateAuth, navigateReplace, openExternalUrl } = useApp();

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

        <SystemSectionCard />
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

interface PendingActivationState {
  email: string;
  username: string;
  expiresInHours: number;
  alreadyRegisteredUnverified: boolean;
}

export function CreateAccountScreen() {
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
                bindtap={() =>
                  navigateReplace(
                    pendingActivation.username
                      ? { name: 'login', prefillUsername: pendingActivation.username }
                      : 'login',
                  )
                }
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
  const { t, locale, auth, navigateReplace, openExternalUrl } = useApp();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sentNotice, setSentNotice] = useState('');
  const [errorNotice, setErrorNotice] = useState('');
  const [ssoNotice, setSsoNotice] = useState('');

  const handleEmailChange = useCallback((value: string) => {
    setEmail(value);
    setEmailError('');
    setErrorNotice('');
  }, []);

  const handleSendResetEmail = useCallback(async () => {
    if (submitting) return;
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setEmailError(t('pages.forgotPassword.validation_email'));
      return;
    }

    setSubmitting(true);
    setEmailError('');
    setErrorNotice('');
    setSentNotice('');
    try {
      await requestPasswordReset(trimmed, locale);
      setSentNotice(t('pages.forgotPassword.sentMessage', { email: trimmed }));
    } catch (err) {
      if (err instanceof ApiError && err.message) {
        setErrorNotice(err.message);
      } else {
        setErrorNotice(t('pages.forgotPassword.errorGeneric'));
      }
    } finally {
      setSubmitting(false);
    }
  }, [email, locale, submitting, t]);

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

          {!!sentNotice && (
            <view className="status-banner auth-info-banner">
              <text className="status-banner-text auth-info-banner-text">{sentNotice}</text>
            </view>
          )}

          {!!errorNotice && (
            <view className="status-banner status-banner--error">
              <text className="status-banner-text status-banner-text--error">{errorNotice}</text>
            </view>
          )}

          <view className="auth-form">
            <LynxInput
              label={t('pages.forgotPassword.email')}
              placeholder={t('pages.forgotPassword.emailPlaceholder')}
              value={email}
              onChange={handleEmailChange}
              error={emailError}
              disabled={submitting}
              confirmType="send"
              onConfirm={() => {
                void handleSendResetEmail();
              }}
            />

            <view
              className={submitting ? 'btn-primary btn-primary--disabled' : 'btn-primary'}
              bindtap={() => {
                void handleSendResetEmail();
              }}
            >
              <text className="btn-primary-text">
                {submitting ? t('pages.forgotPassword.sending') : t('pages.forgotPassword.submitBtn')}
              </text>
            </view>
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
              className="btn-outline"
              bindtap={() => {
                void handleOpenSsoPortal();
              }}
            >
              <text className="btn-outline-text">{t('pages.forgotPassword.openSsoRecovery')}</text>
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
    openExternalUrl,
    openPost,
    openEditPost,
    postsVersion,
    bumpPostsVersion,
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
  const [myPostsExpanded, setMyPostsExpanded] = useState(false);
  const [showAllPosts, setShowAllPosts] = useState(false);
  const [pendingDeletePost, setPendingDeletePost] = useState<IPostItem | null>(null);
  const [deletingPost, setDeletingPost] = useState(false);
  const [deletePostError, setDeletePostError] = useState<string | null>(null);
  const autoFetchedTokenRef = useRef<string | null>(null);

  const rawAvatarUrl = auth.user?.avatarImageUrl?.trim() || '';
  const profileAvatarUrl = resolveMediaUrl(rawAvatarUrl);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [profileAvatarUrl]);

  useEffect(() => {
    if (!auth.isLoggedIn || !auth.token) {
      autoFetchedTokenRef.current = null;
      return;
    }
    if ((auth.user && auth.user.avatarImageUrl) || autoFetchedTokenRef.current === auth.token) {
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
      setMyPostsExpanded(false);
      setShowAllPosts(false);
      setPendingDeletePost(null);
      setDeletePostError(null);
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

  const handleOpenDeletePost = useCallback(
    (item: IPostItem) => {
      if (deletingPost) {
        return;
      }
      setDeletePostError(null);
      setPendingDeletePost(item);
    },
    [deletingPost],
  );

  const handleCancelDeletePost = useCallback(() => {
    if (deletingPost) {
      return;
    }
    setPendingDeletePost(null);
    setDeletePostError(null);
  }, [deletingPost]);

  const handleConfirmDeletePost = useCallback(async () => {
    if (!pendingDeletePost || deletingPost) {
      return;
    }
    const target = pendingDeletePost;
    const postRef = target.slug || target.id || target._id;
    if (!postRef) {
      return;
    }
    setDeletingPost(true);
    setDeletePostError(null);
    try {
      await deletePost(postRef, auth.token);
      setMyPosts((prev) =>
        prev.filter((entry) => {
          if (target.id && entry.id && entry.id === target.id) {
            return false;
          }
          if (target._id && entry._id && entry._id === target._id) {
            return false;
          }
          if (target.slug && entry.slug && entry.slug === target.slug) {
            return false;
          }
          return true;
        }),
      );
      setPendingDeletePost(null);
      bumpPostsVersion();
    } catch (err: unknown) {
      const errMessage =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : t('pages.deletePost.deleteFailed');
      setDeletePostError(errMessage || t('pages.deletePost.deleteFailed'));
    } finally {
      setDeletingPost(false);
    }
  }, [pendingDeletePost, deletingPost, auth.token, bumpPostsVersion, t]);

  const cleanUsername = auth.user?.username?.trim() || '';
  const hasPublicCv = Boolean(cleanUsername && !isReservedUsername(cleanUsername));
  const displayName =
    auth.user?.fullName?.trim() ||
    cleanUsername ||
    (auth.userId !== null ? auth.userId : t('common.anonymous'));
  const usernameHandle = cleanUsername ? `@${cleanUsername}` : '';
  const emailValue = auth.user?.email?.trim() || '-';
  const userIdValue = auth.user?.id || auth.userId || '-';
  const visiblePosts = showAllPosts ? myPosts : myPosts.slice(0, INITIAL_VISIBLE_POSTS);
  const myPostsCountLabel =
    myPostsLoading && myPosts.length === 0 ? '...' : String(myPosts.length);

  const pendingDeleteTitle = pendingDeletePost
    ? resolveLocalizedPost(pendingDeletePost, locale).title || pendingDeletePost.title
    : '';

  return (
    <>
      <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container auth-screen auth-screen--centered account-screen">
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
          <view className="card-surface account-hero-card">
            <view className="profile-hero">
              <view className="auth-avatar-preview-ring account-hero-avatar">
                {profileAvatarUrl && !avatarLoadError ? (
                  <image
                    className="auth-avatar-preview-img account-hero-avatar-img"
                    src={profileAvatarUrl}
                    mode="aspectFill"
                    binderror={() => setAvatarLoadError(true)}
                  />
                ) : (
                  <view className="auth-avatar-fallback account-hero-avatar-fallback">
                    <text className="auth-avatar-fallback-text account-hero-avatar-fallback-text">
                      {getInitials(displayName)}
                    </text>
                  </view>
                )}
              </view>

              <view className="profile-hero-info">
                <view className="profile-name-row">
                  <text className="profile-name" text-maxline="1">
                    {displayName}
                  </text>
                  <view
                    className="profile-session-dot"
                    accessibility-element={true}
                    accessibility-label={t('pages.profile.sessionActiveShort')}
                  />
                </view>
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
                accessibility-element={true}
                accessibility-label={t('pages.posts.refresh')}
                accessibility-traits="button"
                bindtap={() => {
                  void handleRefreshProfile();
                }}
              >
                <NavIcon name="refresh" size={18} color={primaryIconColor} />
              </view>
            </view>

            {!!loadError && (
              <view className="status-banner status-banner--error">
                <text className="status-banner-text status-banner-text--error">{loadError}</text>
              </view>
            )}
          </view>
        )}

        {auth.isLoggedIn && (
          <view className="account-section">
            <text className="account-section-label">{t('pages.profile.sectionContent')}</text>
            <view className="card-surface account-group-card profile-posts-card">
              <view
                className="account-list-row account-disclosure-row"
                accessibility-element={true}
                accessibility-label={`${t('pages.profile.myPostsTitle')} (${t('pages.profile.postsCount', { count: myPosts.length })})`}
                accessibility-traits={myPostsExpanded ? 'selected' : 'button'}
                bindtap={() => setMyPostsExpanded((prev) => !prev)}
              >
                <view className="account-row-icon account-row-icon--accent">
                  <NavIcon name="write" size={16} color="var(--accent-ink)" />
                </view>
                <view className="account-row-content">
                  <text className="account-row-title account-row-title--single" text-maxline="1">
                    {t('pages.profile.myPostsTitle')}
                  </text>
                </view>
                <view className="account-row-trailing">
                  <view className="profile-posts-count-pill">
                    <text className="profile-posts-count-text" text-maxline="1">
                      {myPostsCountLabel}
                    </text>
                  </view>
                  <NavIcon
                    name={myPostsExpanded ? 'chevron-up' : 'chevron-down'}
                    size={16}
                    color={mutedIconColor}
                  />
                </view>
              </view>

              {myPostsExpanded && (
                <view className="account-posts-body">
                  <view className="account-row-divider account-row-divider--full" />

                  {myPostsLoading && myPosts.length === 0 ? (
                    <view className="account-posts-state">
                      <text className="muted-text">{t('common.loading')}</text>
                    </view>
                  ) : myPostsError && myPosts.length === 0 ? (
                    <view className="account-posts-state profile-posts-error-row">
                      <text className="profile-posts-error-text">
                        {t('pages.profile.myPostsLoadError')}
                      </text>
                      <view
                        className="profile-post-edit-btn"
                        accessibility-element={true}
                        accessibility-label={t('common.retry')}
                        accessibility-traits="button"
                        bindtap={() => setMyPostsReloadTick((prev) => prev + 1)}
                      >
                        <text className="profile-post-edit-text">{t('common.retry')}</text>
                      </view>
                    </view>
                  ) : myPosts.length === 0 ? (
                    <view className="account-posts-state">
                      <text className="muted-text">{t('pages.profile.myPostsEmpty')}</text>
                    </view>
                  ) : (
                    <view className="profile-posts-list">
                      {visiblePosts.map((item, idx) => {
                        const localized = resolveLocalizedPost(item, locale);
                        const postDate = formatPostDate(item.createdAt, locale, true);
                        const localesIndicator = formatPostLocalesIndicator(
                          localized.availableLocales,
                        );
                        const postRef = item.slug || item.id || item._id;
                        return (
                          <view
                            key={item.id || item._id || item.slug}
                            className="account-post-item"
                          >
                            {idx > 0 && (
                              <view className="account-row-divider account-row-divider--full" />
                            )}
                            <view
                              className="account-post-row profile-post-row"
                              bindtap={() => openPost(postRef, item)}
                            >
                              <view className="profile-post-meta">
                                <text className="profile-post-title" text-maxline="2">
                                  {localized.title}
                                </text>
                                {(!!postDate || !!localesIndicator) && (
                                  <view className="profile-post-subrow">
                                    {!!postDate && (
                                      <text className="profile-post-date" text-maxline="1">
                                        {postDate}
                                      </text>
                                    )}
                                    {!!postDate && !!localesIndicator && (
                                      <text className="profile-post-sep">·</text>
                                    )}
                                    {!!localesIndicator && (
                                      <text className="profile-post-locales" text-maxline="1">
                                        {localesIndicator}
                                      </text>
                                    )}
                                  </view>
                                )}
                              </view>
                              <view className="profile-post-actions">
                                <view
                                  className="profile-post-edit-btn"
                                  accessibility-element={true}
                                  accessibility-label={`${t('pages.detail.editPost')} ${localized.title}`}
                                  accessibility-traits="button"
                                  catchtap={() => openEditPost(item)}
                                >
                                  <NavIcon name="edit" size={13} color={primaryIconColor} />
                                  <text className="profile-post-edit-text">
                                    {t('pages.profile.myPostsEditBtn')}
                                  </text>
                                </view>
                                <view
                                  className="profile-post-delete-btn"
                                  accessibility-element={true}
                                  accessibility-label={`${t('pages.profile.myPostsDeleteBtn')} ${localized.title}`}
                                  accessibility-traits="button"
                                  catchtap={() => handleOpenDeletePost(item)}
                                >
                                  <NavIcon name="trash" size={13} color="var(--danger-ink)" />
                                  <text className="profile-post-delete-text">
                                    {t('pages.profile.myPostsDeleteBtn')}
                                  </text>
                                </view>
                              </view>
                            </view>
                          </view>
                        );
                      })}

                      {myPosts.length > INITIAL_VISIBLE_POSTS && (
                        <view className="account-post-item">
                          <view className="account-row-divider account-row-divider--full" />
                          <view
                            className="account-list-row account-posts-more-row"
                            accessibility-element={true}
                            accessibility-label={
                              showAllPosts
                                ? t('pages.profile.showLessPosts')
                                : t('pages.profile.showAllPosts', { count: myPosts.length })
                            }
                            accessibility-traits="button"
                            bindtap={() => setShowAllPosts((prev) => !prev)}
                          >
                            <text className="account-posts-more-text" text-maxline="1">
                              {showAllPosts
                                ? t('pages.profile.showLessPosts')
                                : t('pages.profile.showAllPosts', { count: myPosts.length })}
                            </text>
                            <NavIcon
                              name={showAllPosts ? 'chevron-up' : 'chevron-down'}
                              size={14}
                              color="var(--accent-ink)"
                            />
                          </view>
                        </view>
                      )}
                    </view>
                  )}
                </view>
              )}
            </view>
          </view>
        )}

        <PreferencesCard />

        {auth.isLoggedIn && <ChatBubbleSettingsCard />}

        {auth.isLoggedIn && (
          <view className="account-section">
            <text className="account-section-label">{t('pages.profile.webEcosystemTitle')}</text>
            <view className="card-surface account-group-card profile-ecosystem-card">
              {hasPublicCv && (
                <view className="account-ecosystem-item">
                  <view
                    className="account-list-row"
                    accessibility-element={true}
                    accessibility-label={t('pages.profile.openMyCv')}
                    accessibility-traits="button"
                    bindtap={() =>
                      openExternalUrl(`${WEB_SITE_BASE_URL}/${encodeURIComponent(cleanUsername)}`)
                    }
                  >
                    <view className="account-row-icon">
                      <NavIcon name="account" size={16} color={primaryIconColor} />
                    </view>
                    <view className="account-row-content">
                      <text className="account-row-title account-row-title--single" text-maxline="1">
                        {t('pages.profile.openMyCv')}
                      </text>
                      <text
                        className="account-row-subtitle account-row-subtitle--single"
                        text-maxline="1"
                      >
                        {`codeandcafe.com/${cleanUsername}`}
                      </text>
                    </view>
                    <NavIcon name="external-link" size={15} color={mutedIconColor} />
                  </view>
                  <view className="account-row-divider" />
                </view>
              )}

              <view
                className="account-list-row"
                accessibility-element={true}
                accessibility-label={t('pages.profile.openCvStudio')}
                accessibility-traits="button"
                bindtap={() => openExternalUrl(`${WEB_SITE_BASE_URL}/cv-studio`)}
              >
                <view className="account-row-icon">
                  <NavIcon name="edit" size={16} color={primaryIconColor} />
                </view>
                <view className="account-row-content">
                  <text className="account-row-title account-row-title--single" text-maxline="1">
                    {t('pages.profile.openCvStudio')}
                  </text>
                  <text
                    className="account-row-subtitle account-row-subtitle--single"
                    text-maxline="1"
                  >
                    codeandcafe.com/cv-studio
                  </text>
                </view>
                <NavIcon name="external-link" size={15} color={mutedIconColor} />
              </view>

              <view className="account-row-divider" />

              <view
                className="account-list-row"
                accessibility-element={true}
                accessibility-label={t('pages.profile.openInterviews')}
                accessibility-traits="button"
                bindtap={() => openExternalUrl(`${WEB_SITE_BASE_URL}/interviews`)}
              >
                <view className="account-row-icon">
                  <NavIcon name="globe" size={16} color={primaryIconColor} />
                </view>
                <view className="account-row-content">
                  <text className="account-row-title account-row-title--single" text-maxline="1">
                    {t('pages.profile.openInterviews')}
                  </text>
                  <text
                    className="account-row-subtitle account-row-subtitle--single"
                    text-maxline="1"
                  >
                    codeandcafe.com/interviews
                  </text>
                </view>
                <NavIcon name="external-link" size={15} color={mutedIconColor} />
              </view>
            </view>
          </view>
        )}

        <SystemSectionCard userId={auth.isLoggedIn ? String(userIdValue) : undefined} />

        {auth.isLoggedIn && (
          <view
            className={
              loggingOut
                ? 'card-surface account-logout-card account-logout-card--disabled'
                : 'card-surface account-logout-card'
            }
            accessibility-element={true}
            accessibility-label={
              loggingOut ? t('pages.profile.loggingOut') : t('pages.profile.logout')
            }
            accessibility-traits="button"
            bindtap={() => {
              void handleLogout();
            }}
          >
            <text className="account-logout-text" text-maxline="1">
              {loggingOut ? t('pages.profile.loggingOut') : t('pages.profile.logout')}
            </text>
          </view>
        )}
      </view>
      </scroll-view>

      <DeletePostSheet
        open={Boolean(pendingDeletePost)}
        postTitle={pendingDeleteTitle}
        deleting={deletingPost}
        error={deletePostError}
        onCancel={handleCancelDeletePost}
        onConfirm={() => {
          void handleConfirmDeletePost();
        }}
      />
    </>
  );
}
