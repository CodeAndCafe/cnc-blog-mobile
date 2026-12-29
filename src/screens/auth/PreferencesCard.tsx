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
import type { LanguageCode, ThemePreference } from '../../types/models';

interface LanguageSegmentedRowProps {
  locale: LanguageCode;
  onSelect: (next: LanguageCode) => void;
  label: string;
}

function LanguageSegmentedRow({ locale, onSelect, label }: LanguageSegmentedRowProps) {
  if (__MAIN_THREAD__) return null;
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
              bindtap={() => {
                'background only';
                onSelect(code);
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
  );
}

const SIGNATURE_THEME_PRESETS = MOBILE_THEME_PRESETS.filter(
  (preset) => preset.category === 'signature',
);
const ICONIC_THEME_PRESETS = MOBILE_THEME_PRESETS.filter((preset) => preset.category === 'iconic');

export function PreferencesCard() {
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
                  bindtap={() => {
                    'background only';
                    setThemePreference(opt.pref);
                  }}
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
            'background only';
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
                      bindtap={() => {
                        'background only';
                        setSelectedCategory(tab.id);
                      }}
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
                      bindtap={() => {
                        'background only';
                        setThemePreset(preset.id);
                      }}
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
              bindtap={() => {
                'background only';
                toggleSnowfall();
              }}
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
