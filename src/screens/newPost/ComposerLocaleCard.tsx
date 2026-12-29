import type { LanguageCode } from '../../types/models';
import { POST_LOCALE_ORDER, POST_LOCALE_SHORT_LABELS } from '../../utils/postLocalization';
import type { TranslateFn } from '../../utils/time';
import { getDraftStatus, type LocaleDrafts } from './draftHelpers';

export interface ComposerLocaleCardProps {
  t: TranslateFn;
  drafts: LocaleDrafts;
  activeLocale: LanguageCode;
  defaultLocale: LanguageCode;
  completedLocalesCount: number;
  onSelectLocaleTab: (nextLocale: LanguageCode) => void;
  onSetDefaultLocale: (nextLocale: LanguageCode) => void;
}

export function ComposerLocaleCard({
  t,
  drafts,
  activeLocale,
  defaultLocale,
  completedLocalesCount,
  onSelectLocaleTab,
  onSetDefaultLocale,
}: ComposerLocaleCardProps) {
  if (__MAIN_THREAD__) return null;

  return (
    <view className="card-surface compose-locale-card">
      <view className="compose-locale-header">
        <text className="compose-locale-title">{t('pages.newPost.languageVersions')}</text>
        <text className="compose-locale-summary" text-maxline="1">
          {t('pages.newPost.completedLanguages', {
            count: completedLocalesCount,
            total: POST_LOCALE_ORDER.length,
          })}
        </text>
      </view>

      <view className="compose-locale-tabs">
        {POST_LOCALE_ORDER.map((loc) => {
          const isActive = activeLocale === loc;
          const isDefault = defaultLocale === loc;
          const status = getDraftStatus(drafts[loc]);
          return (
            <view
              key={loc}
              className={
                isActive
                  ? 'compose-locale-tab compose-locale-tab--active'
                  : 'compose-locale-tab'
              }
              accessibility-element={true}
              accessibility-label={`${POST_LOCALE_SHORT_LABELS[loc]} ${t(`common.language.${loc}`)}`}
              accessibility-traits={isActive ? 'selected' : 'button'}
              bindtap={() => {
                'background only';
                onSelectLocaleTab(loc);
              }}
            >
              <view
                className={
                  status === 'complete'
                    ? 'compose-locale-dot compose-locale-dot--complete'
                    : status === 'partial'
                      ? 'compose-locale-dot compose-locale-dot--partial'
                      : 'compose-locale-dot'
                }
              />
              <text
                className={
                  isActive
                    ? 'compose-locale-tab-code compose-locale-tab-code--active'
                    : 'compose-locale-tab-code'
                }
              >
                {POST_LOCALE_SHORT_LABELS[loc]}
              </text>
              {isDefault && (
                <view
                  className={
                    isActive
                      ? 'compose-locale-default-tag compose-locale-default-tag--active'
                      : 'compose-locale-default-tag'
                  }
                >
                  <text
                    className={
                      isActive
                        ? 'compose-locale-default-tag-text compose-locale-default-tag-text--active'
                        : 'compose-locale-default-tag-text'
                    }
                    text-maxline="1"
                  >
                    {t('pages.newPost.defaultLocaleBadge')}
                  </text>
                </view>
              )}
            </view>
          );
        })}
      </view>

      <view className="compose-locale-footer">
        <text className="compose-locale-active-hint" text-maxline="1">
          {t('pages.newPost.editingLanguageHint', {
            language: t(`common.language.${activeLocale}`),
          })}
        </text>
        {defaultLocale !== activeLocale && (
          <view
            className="compose-set-default-btn"
            accessibility-element={true}
            accessibility-label={t('pages.newPost.setAsDefault')}
            accessibility-traits="button"
            bindtap={() => {
              'background only';
              onSetDefaultLocale(activeLocale);
            }}
          >
            <text className="compose-set-default-text" text-maxline="1">
              {t('pages.newPost.setAsDefault')}
            </text>
          </view>
        )}
      </view>
    </view>
  );
}
