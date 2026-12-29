import { useEffect, useState } from '@lynx-js/react';

import { NavIcon } from '../../components/NavIcons';
import { LOCALE_LABELS, SUPPORTED_LOCALES } from '../../i18n';
import { useApp } from '../../store/AppContext';
import {
  MOBILE_THEME_PRESETS,
  getMobileThemePreset,
  getPresetPaletteColors,
  type MobileThemePresetCategory,
} from '../../styles/themePresets';
import type { ThemePreference } from '../../types/models';
import {
  AccountDivider,
  AccountListRow,
  AccountRowIcon,
  AccountSheet,
  AccountSwitch,
} from './AccountPrimitives';

const SIGNATURE_THEME_PRESETS = MOBILE_THEME_PRESETS.filter(
  (preset) => preset.category === 'signature',
);
const ICONIC_THEME_PRESETS = MOBILE_THEME_PRESETS.filter((preset) => preset.category === 'iconic');

export function useAppearanceSummary() {
  const { theme, themePreference, themePreset, locale, t } = useApp();
  const activePresetMeta = getMobileThemePreset(themePreset);
  const activePresetColors = getPresetPaletteColors(themePreset, theme);
  const rawActivePresetLabel = t(activePresetMeta.labelKey);
  const activePresetLabel =
    rawActivePresetLabel === activePresetMeta.labelKey
      ? activePresetMeta.name
      : rawActivePresetLabel;

  const modeLabel =
    themePreference === 'dark'
      ? t('pages.profile.themeDark')
      : themePreference === 'light'
        ? t('pages.profile.themeLight')
        : t('pages.profile.themeSystem');
  const localeLabel = LOCALE_LABELS[locale];

  return {
    activePresetMeta,
    activePresetColors,
    activePresetLabel,
    modeLabel,
    localeLabel,
    summaryText: `${modeLabel} · ${activePresetLabel} · ${localeLabel}`,
    compactSummaryText: `${modeLabel} · ${localeLabel}`,
  };
}

export function AccountPaletteSwatch() {
  if (__MAIN_THREAD__) return null;
  const { activePresetColors } = useAppearanceSummary();
  return (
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
  );
}

export interface AppearanceLanguageSheetProps {
  open: boolean;
  onClose: () => void;
}

export function AppearanceLanguageSheet({ open, onClose }: AppearanceLanguageSheetProps) {
  if (__MAIN_THREAD__) return null;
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

  const { activePresetMeta, activePresetLabel } = useAppearanceSummary();
  const [selectedCategory, setSelectedCategory] = useState<MobileThemePresetCategory>(
    activePresetMeta.category,
  );

  useEffect(() => {
    if (open) {
      setSelectedCategory(activePresetMeta.category);
    }
  }, [open, activePresetMeta.category]);

  const themeOptions: Array<{
    pref: ThemePreference;
    icon: 'monitor' | 'sun' | 'moon';
    label: string;
  }> = [
    { pref: 'system', icon: 'monitor', label: t('pages.profile.themeSystem') },
    { pref: 'light', icon: 'sun', label: t('pages.profile.themeLight') },
    { pref: 'dark', icon: 'moon', label: t('pages.profile.themeDark') },
  ];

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
    <AccountSheet
      open={open}
      title={t('pages.profile.sectionPreferences')}
      subtitle={activePresetLabel}
      backId="account-appearance-sheet"
      backPriority={40}
      onClose={onClose}
    >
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
                bindtap={() => {
                  'background only';
                  setThemePreference(opt.pref);
                }}
              >
                <NavIcon
                  name={opt.icon}
                  size={14}
                  color={active ? 'var(--pill-selected-fg)' : 'var(--ink-muted)'}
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

      <AccountDivider variant="full" />

      <view className="account-control-row">
        <view className="auth-theme-header">
          <text className="account-control-label">{t('pages.profile.themePaletteTitle')}</text>
          <view className="auth-theme-sync-badge">
            <text className="auth-theme-sync-badge-text" text-maxline="1">
              {t('pages.profile.themePaletteSyncBadge')}
            </text>
          </view>
        </view>

        <view className="account-segment-track">
          {categoryTabs.map((tab) => {
            const isCatActive = selectedCategory === tab.id;
            return (
              <view
                key={tab.id}
                className={
                  isCatActive
                    ? 'account-segment-item account-segment-item--active auth-theme-cat-tab'
                    : 'account-segment-item auth-theme-cat-tab'
                }
                accessibility-element={true}
                accessibility-label={`${tab.label} (${tab.count})`}
                accessibility-traits={isCatActive ? 'selected' : 'button'}
                bindtap={() => {
                  'background only';
                  setSelectedCategory(tab.id);
                }}
              >
                <text
                  className={
                    isCatActive
                      ? 'account-segment-text account-segment-text--active'
                      : 'account-segment-text'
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
                className={active ? 'auth-theme-card auth-theme-card--active' : 'auth-theme-card'}
                accessibility-element={true}
                accessibility-label={label}
                accessibility-traits={active ? 'selected' : 'button'}
                bindtap={() => {
                  'background only';
                  setThemePreset(preset.id);
                }}
              >
                <view className="auth-theme-preview" style={{ backgroundColor: colors.canvasBg }}>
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

      {isWinterSeason && (
        <>
          <AccountDivider variant="full" />
          <AccountListRow
            className="account-snowfall-row"
            leading={<AccountRowIcon name="snowflake" accent />}
            title={t('pages.profile.winterSnowfallTitle')}
            subtitle={t('pages.profile.winterSnowfallSubtitle')}
            trailing={<AccountSwitch checked={snowfallEnabled} className="account-snowfall-switch" />}
            accessibilityLabel={t('pages.profile.winterSnowfallTitle')}
            accessibilityTraits={snowfallEnabled ? 'selected' : 'button'}
            onTap={() => {
              'background only';
              toggleSnowfall();
            }}
          />
        </>
      )}

      <AccountDivider variant="full" />

      <view className="account-control-row">
        <text className="account-control-label">{t('pages.login.language')}</text>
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
                bindtap={() => {
                  'background only';
                  setLocale(code);
                }}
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
    </AccountSheet>
  );
}
