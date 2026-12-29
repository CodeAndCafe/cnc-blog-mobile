import { resolveMediaUrl } from '../../api/client';
import { NavIcon } from '../../components/NavIcons';
import {
  getStickerLocalizedLabel,
  resolveRecentStickers,
} from '../../lib/chatStickers';
import { EMOJI_CATEGORIES, type EmojiCategoryId } from '../../lib/emojiCatalog';
import type { IChatSticker, IChatStickerPack, LanguageCode } from '../../types/models';
import type { TranslateFn } from '../../utils/time';

export interface ChatInlineEmojiTrayContentProps {
  t: TranslateFn;
  locale: LanguageCode;
  primaryIconColor: string;
  selectedPillIconColor: string;
  isReactionMode: boolean;
  effectiveTab: 'emoji' | 'sticker';
  emojiCategory: EmojiCategoryId;
  recentEmojis: string[];
  stickerPacks: IChatStickerPack[];
  activeStickerPackId: string;
  recentStickerKeys: string[];
  stickerCooldownRemainingMs: number;
  stickerFeedback: string | null;
  onSelectPickerTab: (tab: 'emoji' | 'sticker') => void;
  onSelectEmojiCategory: (cat: EmojiCategoryId) => void;
  onSelectEmoji: (emoji: string) => void;
  onSelectStickerPack: (packId: string) => void;
  onSendSticker: (sticker: IChatSticker) => void;
  onClose: () => void;
}

export function ChatInlineEmojiTrayContent({
  t,
  locale,
  primaryIconColor,
  selectedPillIconColor,
  isReactionMode,
  effectiveTab,
  emojiCategory,
  recentEmojis,
  stickerPacks,
  activeStickerPackId,
  recentStickerKeys,
  stickerCooldownRemainingMs,
  stickerFeedback,
  onSelectPickerTab,
  onSelectEmojiCategory,
  onSelectEmoji,
  onSelectStickerPack,
  onSendSticker,
  onClose,
}: ChatInlineEmojiTrayContentProps) {
  if (__MAIN_THREAD__) return null;

  const activePack =
    stickerPacks.find((pack) => pack.id === activeStickerPackId) ?? stickerPacks[0] ?? null;
  const recentStickers = resolveRecentStickers(stickerPacks, recentStickerKeys);
  const isStickerCoolingDown = stickerCooldownRemainingMs > 0;
  const cooldownSecondsText = (
    Math.max(1, Math.ceil(stickerCooldownRemainingMs / 100)) / 10
  ).toFixed(1);

  return (
    <>
      <view className="chat-inline-tray-header">
        {isReactionMode ? (
          <text className="chat-sheet-title" text-maxline="1">
            {t('chat.emojiPickerTitle')}
          </text>
        ) : (
          <view className="chat-picker-tabs">
            <view
              className={
                effectiveTab === 'emoji'
                  ? 'chat-picker-tab chat-picker-tab--active'
                  : 'chat-picker-tab'
              }
              accessibility-element={true}
              accessibility-label={t('chat.emojiTab')}
              accessibility-traits={effectiveTab === 'emoji' ? 'selected' : 'button'}
              bindtap={() => {
                'background only';
                onSelectPickerTab('emoji');
              }}
            >
              <NavIcon
                name="smile"
                size={15}
                color={
                  effectiveTab === 'emoji' ? selectedPillIconColor : primaryIconColor
                }
              />
              <text
                className={
                  effectiveTab === 'emoji'
                    ? 'chat-picker-tab-text chat-picker-tab-text--active'
                    : 'chat-picker-tab-text'
                }
              >
                {t('chat.emojiTab')}
              </text>
            </view>

            <view
              className={
                effectiveTab === 'sticker'
                  ? 'chat-picker-tab chat-picker-tab--active chat-sticker-tab-btn'
                  : 'chat-picker-tab chat-sticker-tab-btn'
              }
              accessibility-element={true}
              accessibility-label={t('chat.stickerTab')}
              accessibility-traits={effectiveTab === 'sticker' ? 'selected' : 'button'}
              bindtap={() => {
                'background only';
                onSelectPickerTab('sticker');
              }}
            >
              <NavIcon
                name="sticker"
                size={15}
                color={
                  effectiveTab === 'sticker' ? selectedPillIconColor : primaryIconColor
                }
              />
              <text
                className={
                  effectiveTab === 'sticker'
                    ? 'chat-picker-tab-text chat-picker-tab-text--active'
                    : 'chat-picker-tab-text'
                }
              >
                {t('chat.stickerTab')}
              </text>
            </view>
          </view>
        )}

        <view
          className="chat-sheet-close-btn chat-inline-tray-close-btn"
          accessibility-element={true}
          accessibility-label={t('header.close')}
          accessibility-traits="button"
          bindtap={onClose}
        >
          <NavIcon name="close" size={17} color={primaryIconColor} />
        </view>
      </view>

      {effectiveTab === 'emoji' ? (
        <>
          <scroll-view
            key="emoji-cats-scroll"
            className="chat-emoji-cats-scroll"
            scroll-orientation="horizontal"
          >
            <view className="chat-emoji-cats-row">
              <view
                className={
                  emojiCategory === 'recent'
                    ? 'chat-filter-pill chat-filter-pill--active'
                    : 'chat-filter-pill'
                }
                accessibility-element={true}
                accessibility-label={t('chat.emojiCategoryRecent')}
                accessibility-traits={emojiCategory === 'recent' ? 'selected' : 'button'}
                bindtap={() => {
                  'background only';
                  onSelectEmojiCategory('recent');
                }}
              >
                <text
                  className={
                    emojiCategory === 'recent'
                      ? 'chat-filter-text chat-filter-text--active'
                      : 'chat-filter-text'
                  }
                >
                  {t('chat.emojiCategoryRecent')}
                </text>
              </view>

              {EMOJI_CATEGORIES.map((category) => {
                const active = emojiCategory === category.id;
                return (
                  <view
                    key={category.id}
                    className={
                      active
                        ? 'chat-filter-pill chat-filter-pill--active'
                        : 'chat-filter-pill'
                    }
                    accessibility-element={true}
                    accessibility-label={t(category.labelKey)}
                    accessibility-traits={active ? 'selected' : 'button'}
                    bindtap={() => {
                      'background only';
                      onSelectEmojiCategory(category.id);
                    }}
                  >
                    <text
                      className={
                        active
                          ? 'chat-filter-text chat-filter-text--active'
                          : 'chat-filter-text'
                      }
                    >
                      {`${category.icon} ${t(category.labelKey)}`}
                    </text>
                  </view>
                );
              })}
            </view>
          </scroll-view>

          <scroll-view
            key="emoji-grid-scroll"
            className="chat-sheet-scroll chat-inline-tray-scroll"
            scroll-orientation="vertical"
          >
            {(() => {
              const activeEmojis =
                emojiCategory === 'recent'
                  ? recentEmojis
                  : (EMOJI_CATEGORIES.find((c) => c.id === emojiCategory)?.emojis ?? []);
              if (activeEmojis.length === 0) {
                return (
                  <view className="chat-emoji-empty">
                    <text className="muted-text">{t('chat.emojiRecentEmpty')}</text>
                  </view>
                );
              }
              return (
                <view className="chat-emoji-grid">
                  {activeEmojis.map((emoji) => (
                    <view
                      key={`emoji-${emojiCategory}-${emoji}`}
                      className="chat-emoji-cell"
                      accessibility-element={true}
                      accessibility-label={emoji}
                      accessibility-traits="button"
                      bindtap={() => {
                        'background only';
                        onSelectEmoji(emoji);
                      }}
                    >
                      <text className="chat-emoji-char">{emoji}</text>
                    </view>
                  ))}
                </view>
              );
            })()}
          </scroll-view>
        </>
      ) : (
        <>
          {stickerPacks.length > 1 && (
            <scroll-view
              key="sticker-packs-scroll"
              className="chat-emoji-cats-scroll"
              scroll-orientation="horizontal"
            >
              <view className="chat-emoji-cats-row">
                {stickerPacks.map((pack) => {
                  const active = activePack?.id === pack.id;
                  return (
                    <view
                      key={pack.id}
                      className={
                        active
                          ? 'chat-filter-pill chat-filter-pill--active'
                          : 'chat-filter-pill'
                      }
                      accessibility-element={true}
                      accessibility-label={pack.name}
                      accessibility-traits={active ? 'selected' : 'button'}
                      bindtap={() => {
                        'background only';
                        onSelectStickerPack(pack.id);
                      }}
                    >
                      <text
                        className={
                          active
                            ? 'chat-filter-text chat-filter-text--active'
                            : 'chat-filter-text'
                        }
                      >
                        {pack.name}
                      </text>
                    </view>
                  );
                })}
              </view>
            </scroll-view>
          )}

          {(!!stickerFeedback || stickerCooldownRemainingMs > 0) && (
            <view
              className={
                stickerFeedback
                  ? 'chat-sticker-cooldown-banner chat-sticker-cooldown-banner--warn'
                  : 'chat-sticker-cooldown-banner'
              }
            >
              <text className="chat-sticker-cooldown-text" text-maxline="2">
                {stickerFeedback ||
                  t('chat.stickerCooldownNotice', { seconds: cooldownSecondsText })}
              </text>
            </view>
          )}

          <scroll-view
            key="sticker-grid-scroll"
            className="chat-sheet-scroll chat-inline-tray-scroll"
            scroll-orientation="vertical"
          >
            <view className="chat-sticker-sheet-body">
              {recentStickers.length > 0 && (
                <view className="chat-sticker-section">
                  <text className="chat-sticker-section-label">
                    {t('chat.stickerRecentSection')}
                  </text>
                  <view
                    className={
                      isStickerCoolingDown
                        ? 'chat-sticker-grid chat-sticker-grid--cooldown'
                        : 'chat-sticker-grid'
                    }
                  >
                    {recentStickers.slice(0, 4).map((sticker) => {
                      const label = getStickerLocalizedLabel(sticker, locale);
                      return (
                        <view
                          key={`recent-stk-${sticker.packId}-${sticker.id}`}
                          className="chat-sticker-cell"
                          accessibility-element={true}
                          accessibility-label={label}
                          accessibility-traits="button"
                          bindtap={() => {
                            'background only';
                            onSendSticker(sticker);
                          }}
                        >
                          <image
                            className="chat-sticker-thumb"
                            src={resolveMediaUrl(sticker.url)}
                            mode="aspectFit"
                          />
                          <text className="chat-sticker-label" text-maxline="1">
                            {label}
                          </text>
                        </view>
                      );
                    })}
                  </view>
                </view>
              )}

              {activePack && (
                <view className="chat-sticker-section">
                  <text className="chat-sticker-section-label">{activePack.name}</text>
                  <view
                    className={
                      isStickerCoolingDown
                        ? 'chat-sticker-grid chat-sticker-grid--cooldown'
                        : 'chat-sticker-grid'
                    }
                  >
                    {activePack.stickers.map((sticker) => {
                      const label = getStickerLocalizedLabel(sticker, locale);
                      return (
                        <view
                          key={`stk-${sticker.packId}-${sticker.id}`}
                          className="chat-sticker-cell"
                          accessibility-element={true}
                          accessibility-label={label}
                          accessibility-traits="button"
                          bindtap={() => {
                            'background only';
                            onSendSticker(sticker);
                          }}
                        >
                          <image
                            className="chat-sticker-thumb"
                            src={resolveMediaUrl(sticker.url)}
                            mode="aspectFit"
                          />
                          <text className="chat-sticker-label" text-maxline="1">
                            {label}
                          </text>
                        </view>
                      );
                    })}
                  </view>
                </view>
              )}
            </view>
          </scroll-view>
        </>
      )}
    </>
  );
}
