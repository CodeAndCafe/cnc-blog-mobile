import { memo, useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';

import { resolveMediaUrl } from '../../api/client';
import { LynxInput } from '../../components/LynxInput';
import { NavIcon } from '../../components/NavIcons';
import { savePersistedPickerState } from '../../lib/chatDraftStore';
import {
  getStickerLocalizedLabel,
  resolveRecentStickers,
  searchStickers,
} from '../../lib/chatStickers';
import {
  EMOJI_CATEGORIES,
  searchEmojis,
  type EmojiCategoryId,
} from '../../lib/emojiCatalog';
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
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  onEnterSearch: () => void;
  onExitSearch: () => void;
  onSelectPickerTab: (tab: 'emoji' | 'sticker') => void;
  onSelectEmojiCategory: (cat: EmojiCategoryId) => void;
  onSelectEmoji: (emoji: string) => void;
  onBackspace: () => void;
  onClearRecentEmojis: () => void;
  onClearRecentStickers: () => void;
  onSelectStickerPack: (packId: string) => void;
  onSendSticker: (sticker: IChatSticker) => void;
  onClose: () => void;
}

const BACKSPACE_HOLD_INITIAL_MS = 380;
const BACKSPACE_HOLD_REPEAT_MS = 85;
export const INITIAL_VISIBLE_EMOJI_COUNT = 7;
export const CATEGORY_SWITCH_VISIBLE_EMOJI_COUNT = 22;
export const EMOJI_BATCH_STEP = 10;
const EMOJI_BATCH_INTERVAL_MS = 70;

export const ChatInlineEmojiTrayContent = memo(function ChatInlineEmojiTrayContent({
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
  searchQuery,
  onSearchQueryChange,
  onEnterSearch,
  onExitSearch,
  onSelectPickerTab,
  onSelectEmojiCategory,
  onSelectEmoji,
  onBackspace,
  onClearRecentEmojis,
  onClearRecentStickers,
  onSelectStickerPack,
  onSendSticker,
  onClose,
}: ChatInlineEmojiTrayContentProps) {
  if (__MAIN_THREAD__) return null;

  const [hasActivatedEmojiTab, setHasActivatedEmojiTab] = useState<boolean>(
    () => effectiveTab === 'emoji',
  );
  const [hasActivatedStickerTab, setHasActivatedStickerTab] = useState<boolean>(
    () => !isReactionMode && effectiveTab === 'sticker',
  );
  const [emojiSlice, setEmojiSlice] = useState<{
    category: EmojiCategoryId;
    limit: number;
  }>(() => ({
    category: emojiCategory,
    limit: INITIAL_VISIBLE_EMOJI_COUNT,
  }));
  const [loadedStickers, setLoadedStickers] = useState<Record<string, boolean>>({});
  const [failedStickers, setFailedStickers] = useState<Record<string, boolean>>({});
  const [failedPackIcons, setFailedPackIcons] = useState<Record<string, boolean>>({});
  const [previewSticker, setPreviewSticker] = useState<IChatSticker | null>(null);

  useEffect(() => {
    'background only';
    if (effectiveTab === 'emoji' && !hasActivatedEmojiTab) {
      setHasActivatedEmojiTab(true);
    } else if (!isReactionMode && effectiveTab === 'sticker' && !hasActivatedStickerTab) {
      setHasActivatedStickerTab(true);
    }
  }, [effectiveTab, isReactionMode, hasActivatedEmojiTab, hasActivatedStickerTab]);

  const shouldMountEmojiPane = hasActivatedEmojiTab || effectiveTab === 'emoji';
  const shouldMountStickerPane =
    !isReactionMode && (hasActivatedStickerTab || effectiveTab === 'sticker');

  const backspaceDelayRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backspaceRepeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const backspacePressedRef = useRef<boolean>(false);
  const onBackspaceRef = useRef(onBackspace);
  onBackspaceRef.current = onBackspace;

  const stopBackspaceRepeat = useCallback(() => {
    'background only';
    backspacePressedRef.current = false;
    if (backspaceDelayRef.current !== null) {
      clearTimeout(backspaceDelayRef.current);
      backspaceDelayRef.current = null;
    }
    if (backspaceRepeatRef.current !== null) {
      clearInterval(backspaceRepeatRef.current);
      backspaceRepeatRef.current = null;
    }
  }, []);

  useEffect(() => {
    'background only';
    return () => {
      'background only';
      stopBackspaceRepeat();
    };
  }, [stopBackspaceRepeat]);

  const startBackspacePress = useCallback(() => {
    'background only';
    if (backspacePressedRef.current) {
      return;
    }
    stopBackspaceRepeat();
    backspacePressedRef.current = true;
    onBackspaceRef.current();
    backspaceDelayRef.current = setTimeout(() => {
      'background only';
      backspaceDelayRef.current = null;
      if (!backspacePressedRef.current) {
        return;
      }
      backspaceRepeatRef.current = setInterval(() => {
        'background only';
        if (!backspacePressedRef.current) {
          stopBackspaceRepeat();
          return;
        }
        onBackspaceRef.current();
      }, BACKSPACE_HOLD_REPEAT_MS);
    }, BACKSPACE_HOLD_INITIAL_MS);
  }, [stopBackspaceRepeat]);

  const handleBackspaceTap = useCallback(() => {
    'background only';
    // If touchstart/mousedown already triggered the first delete, skip duplicate tap delete.
    if (backspacePressedRef.current) {
      stopBackspaceRepeat();
      return;
    }
    onBackspaceRef.current();
  }, [stopBackspaceRepeat]);

  const trimmedQuery = searchQuery.trim();
  const isSearching = trimmedQuery.length > 0;

  const emojiSearchResults = useMemo(
    () => (isSearching ? searchEmojis(trimmedQuery) : []),
    [isSearching, trimmedQuery],
  );
  const stickerSearchResults = useMemo(
    () => (isSearching && !isReactionMode ? searchStickers(stickerPacks, trimmedQuery) : []),
    [isSearching, isReactionMode, stickerPacks, trimmedQuery],
  );

  const activePack =
    stickerPacks.find((pack) => pack.id === activeStickerPackId) ?? stickerPacks[0] ?? null;
  const recentStickers = useMemo(
    () => resolveRecentStickers(stickerPacks, recentStickerKeys),
    [stickerPacks, recentStickerKeys],
  );
  const isStickerCoolingDown = stickerCooldownRemainingMs > 0;
  const cooldownSecondsText = (
    Math.max(1, Math.ceil(stickerCooldownRemainingMs / 100)) / 10
  ).toFixed(1);

  const activeCategoryEmojis = useMemo(() => {
    if (emojiCategory === 'recent') {
      return recentEmojis;
    }
    return EMOJI_CATEGORIES.find((c) => c.id === emojiCategory)?.emojis ?? [];
  }, [emojiCategory, recentEmojis]);

  const currentEmojiLimit =
    emojiSlice.category === emojiCategory
      ? emojiSlice.limit
      : CATEGORY_SWITCH_VISIBLE_EMOJI_COUNT;

  useEffect(() => {
    'background only';
    if (!shouldMountEmojiPane || effectiveTab !== 'emoji' || isSearching) {
      return;
    }
    if (currentEmojiLimit >= activeCategoryEmojis.length) {
      return;
    }
    const timer = setTimeout(() => {
      'background only';
      setEmojiSlice({
        category: emojiCategory,
        limit: Math.min(activeCategoryEmojis.length, currentEmojiLimit + EMOJI_BATCH_STEP),
      });
    }, EMOJI_BATCH_INTERVAL_MS);
    return () => {
      'background only';
      clearTimeout(timer);
    };
  }, [
    shouldMountEmojiPane,
    effectiveTab,
    isSearching,
    emojiCategory,
    currentEmojiLimit,
    activeCategoryEmojis.length,
  ]);

  const visibleCategoryEmojis =
    currentEmojiLimit < activeCategoryEmojis.length
      ? activeCategoryEmojis.slice(0, currentEmojiLimit)
      : activeCategoryEmojis;

  const renderStickerCell = (sticker: IChatSticker, keyPrefix: string) => {
    const stickerKey = `${sticker.packId}:${sticker.id}`;
    const label = getStickerLocalizedLabel(sticker, locale);
    const isLoaded = Boolean(loadedStickers[stickerKey]);
    const hasError = Boolean(failedStickers[stickerKey]);

    return (
      <view
        key={`${keyPrefix}-${sticker.packId}-${sticker.id}`}
        className="chat-sticker-cell"
        accessibility-element={true}
        accessibility-label={label}
        accessibility-traits="button"
        bindtap={() => {
          'background only';
          onSendSticker(sticker);
        }}
        bindlongpress={() => {
          'background only';
          setPreviewSticker(sticker);
        }}
      >
        <view className="chat-sticker-thumb-box">
          {!isLoaded && !hasError && <view className="chat-sticker-shimmer" />}
          {hasError ? (
            <view className="chat-sticker-error-box">
              <NavIcon name="sticker" size={24} color="var(--ink-muted)" />
            </view>
          ) : (
            <image
              className="chat-sticker-thumb"
              src={resolveMediaUrl(sticker.url)}
              mode="aspectFit"
              bindload={() => {
                'background only';
                setLoadedStickers((prev) =>
                  prev[stickerKey] ? prev : { ...prev, [stickerKey]: true },
                );
              }}
              binderror={() => {
                'background only';
                setFailedStickers((prev) =>
                  prev[stickerKey] ? prev : { ...prev, [stickerKey]: true },
                );
              }}
            />
          )}
        </view>
        <text className="chat-sticker-label" text-maxline="1">
          {label}
        </text>
      </view>
    );
  };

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
                size={16}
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
                size={16}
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

        <view className="chat-inline-tray-header-actions">
          {!isReactionMode && (
            <view
              className="chat-tray-backspace-btn"
              accessibility-element={true}
              accessibility-label={t('chat.emojiBackspaceAria')}
              accessibility-traits="button"
              bindtouchstart={startBackspacePress}
              bindtouchend={stopBackspaceRepeat}
              bindtouchcancel={stopBackspaceRepeat}
              bindmousedown={startBackspacePress}
              bindmouseup={stopBackspaceRepeat}
              bindtap={handleBackspaceTap}
            >
              <NavIcon name="backspace" size={19} color={primaryIconColor} />
            </view>
          )}

          <view
            className="chat-sheet-close-btn chat-inline-tray-close-btn"
            accessibility-element={true}
            accessibility-label={t('header.close')}
            accessibility-traits="button"
            bindtap={onClose}
          >
            <NavIcon name="close" size={18} color={primaryIconColor} />
          </view>
        </view>
      </view>

      {/* Unified Vietnamese/English/Japanese diacritic-insensitive search bar */}
      <view className="chat-tray-search-row">
        <view className="chat-tray-search-input-wrap">
          <LynxInput
            id="chat-picker-search-input"
            variant="glass-pill"
            leadingIcon="search"
            value={searchQuery}
            onChange={onSearchQueryChange}
            placeholder={
              isReactionMode
                ? t('chat.emojiSearchPlaceholder')
                : t('chat.pickerUnifiedSearchPlaceholder')
            }
            confirmType="search"
            clearable
            onFocus={onEnterSearch}
          />
        </view>
        {isSearching && (
          <view
            className="chat-tray-search-exit-btn"
            accessibility-element={true}
            accessibility-label={t('chat.pickerExitSearchAria')}
            accessibility-traits="button"
            bindtap={onExitSearch}
          >
            <text className="chat-tray-search-exit-text">{t('common.cancel')}</text>
          </view>
        )}
      </view>

      {/* Unified Search Results View */}
      {isSearching ? (
        <scroll-view
          className="chat-sheet-scroll chat-inline-tray-scroll"
          scroll-orientation="vertical"
        >
          <view className="chat-tray-search-results">
            {emojiSearchResults.length === 0 && stickerSearchResults.length === 0 ? (
              <view className="chat-emoji-empty">
                <text className="muted-text">{t('chat.pickerSearchEmpty')}</text>
              </view>
            ) : (
              <>
                {emojiSearchResults.length > 0 && (
                  <view className="chat-sticker-section">
                    <text className="chat-sticker-section-label">
                      {`${t('chat.emojiTab')} (${emojiSearchResults.length})`}
                    </text>
                    <view className="chat-emoji-grid chat-emoji-grid--compact">
                      {emojiSearchResults.map((item) => (
                        <view
                          key={`search-emoji-${item.emoji}-${item.name}`}
                          className="chat-emoji-cell"
                          accessibility-element={true}
                          accessibility-label={`${item.emoji} ${item.name}`}
                          accessibility-traits="button"
                          bindtap={() => {
                            'background only';
                            onSelectEmoji(item.emoji);
                          }}
                        >
                          <text className="chat-emoji-char">{item.emoji}</text>
                        </view>
                      ))}
                    </view>
                  </view>
                )}

                {stickerSearchResults.length > 0 && (
                  <view className="chat-sticker-section">
                    <text className="chat-sticker-section-label">
                      {`${t('chat.stickerTab')} (${stickerSearchResults.length})`}
                    </text>
                    <view
                      className={
                        isStickerCoolingDown
                          ? 'chat-sticker-grid chat-sticker-grid--cooldown'
                          : 'chat-sticker-grid'
                      }
                    >
                      {stickerSearchResults.map((sticker) =>
                        renderStickerCell(sticker, 'search-stk'),
                      )}
                    </view>
                  </view>
                )}
              </>
            )}
          </view>
        </scroll-view>
      ) : (
        <>
          {/* Emoji Pane (lazy-mounted on first activation and kept mounted to preserve scroll) */}
          {shouldMountEmojiPane && (
            <view
              className={
                effectiveTab === 'emoji'
                  ? 'chat-tray-pane'
                  : 'chat-tray-pane chat-tray-pane--hidden'
              }
            >
            <scroll-view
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
              className="chat-sheet-scroll chat-inline-tray-scroll"
              scroll-orientation="vertical"
              bindscroll={(evt: { detail?: { scrollTop?: number } }) => {
                'background only';
                const top = evt?.detail?.scrollTop;
                if (typeof top === 'number' && Number.isFinite(top) && top >= 0) {
                  savePersistedPickerState({ emojiScrollTop: top });
                }
              }}
            >
              {emojiCategory === 'recent' && recentEmojis.length > 0 && (
                <view className="chat-tray-recents-bar">
                  <text className="chat-sticker-section-label">
                    {t('chat.emojiCategoryRecent')}
                  </text>
                  <view
                    className="chat-tray-clear-recents-btn"
                    accessibility-element={true}
                    accessibility-label={t('chat.emojiClearRecentsAria')}
                    accessibility-traits="button"
                    bindtap={onClearRecentEmojis}
                  >
                    <text className="chat-tray-clear-recents-text">
                      {t('chat.emojiClearRecents')}
                    </text>
                  </view>
                </view>
              )}

              {activeCategoryEmojis.length === 0 ? (
                <view className="chat-emoji-empty">
                  <text className="muted-text">{t('chat.emojiRecentEmpty')}</text>
                </view>
              ) : (
                <view className="chat-emoji-grid">
                  {visibleCategoryEmojis.map((emoji) => (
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
              )}
            </scroll-view>
          </view>
          )}

          {/* Sticker Pane (lazy-mounted on first activation and kept mounted to preserve scroll) */}
          {shouldMountStickerPane && (
            <view
              className={
                effectiveTab === 'sticker'
                  ? 'chat-tray-pane'
                  : 'chat-tray-pane chat-tray-pane--hidden'
              }
            >
              {stickerPacks.length > 1 && (
                <scroll-view
                  className="chat-emoji-cats-scroll"
                  scroll-orientation="horizontal"
                >
                  <view className="chat-emoji-cats-row">
                    {stickerPacks.map((pack) => {
                      const active = activePack?.id === pack.id;
                      const iconFailed = Boolean(failedPackIcons[pack.id]);
                      return (
                        <view
                          key={pack.id}
                          className={
                            active
                              ? 'chat-sticker-pack-pill chat-sticker-pack-pill--active'
                              : 'chat-sticker-pack-pill'
                          }
                          accessibility-element={true}
                          accessibility-label={t('chat.stickerPackCountAria', {
                            name: pack.name,
                            count: pack.stickers.length,
                          })}
                          accessibility-traits={active ? 'selected' : 'button'}
                          bindtap={() => {
                            'background only';
                            onSelectStickerPack(pack.id);
                          }}
                        >
                          {pack.iconUrl && !iconFailed ? (
                            <image
                              className="chat-sticker-pack-icon"
                              src={resolveMediaUrl(pack.iconUrl)}
                              mode="aspectFit"
                              binderror={() => {
                                'background only';
                                setFailedPackIcons((prev) => ({ ...prev, [pack.id]: true }));
                              }}
                            />
                          ) : (
                            <view className="chat-sticker-pack-icon-fallback">
                              <NavIcon name="sticker" size={16} color={primaryIconColor} />
                            </view>
                          )}
                          <text
                            className={
                              active
                                ? 'chat-filter-text chat-filter-text--active'
                                : 'chat-filter-text'
                            }
                            text-maxline="1"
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
                className="chat-sheet-scroll chat-inline-tray-scroll"
                scroll-orientation="vertical"
                bindscroll={(evt: { detail?: { scrollTop?: number } }) => {
                  'background only';
                  const top = evt?.detail?.scrollTop;
                  if (typeof top === 'number' && Number.isFinite(top) && top >= 0) {
                    savePersistedPickerState({ stickerScrollTop: top });
                  }
                }}
              >
                <view className="chat-sticker-sheet-body">
                  {recentStickers.length > 0 && (
                    <view className="chat-sticker-section">
                      <view className="chat-tray-recents-bar chat-tray-recents-bar--inline">
                        <text className="chat-sticker-section-label">
                          {t('chat.stickerRecentSection')}
                        </text>
                        <view
                          className="chat-tray-clear-recents-btn"
                          accessibility-element={true}
                          accessibility-label={t('chat.emojiClearRecentsAria')}
                          accessibility-traits="button"
                          bindtap={onClearRecentStickers}
                        >
                          <text className="chat-tray-clear-recents-text">
                            {t('chat.emojiClearRecents')}
                          </text>
                        </view>
                      </view>
                      <view
                        className={
                          isStickerCoolingDown
                            ? 'chat-sticker-grid chat-sticker-grid--cooldown'
                            : 'chat-sticker-grid'
                        }
                      >
                        {recentStickers
                          .slice(0, 4)
                          .map((sticker) => renderStickerCell(sticker, 'recent-stk'))}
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
                        {activePack.stickers.map((sticker) =>
                          renderStickerCell(sticker, 'stk'),
                        )}
                      </view>
                    </view>
                  )}
                </view>
              </scroll-view>
            </view>
          )}
        </>
      )}

      {/* Long-press Sticker Preview Card before sending */}
      {previewSticker && (
        <view
          className="chat-sticker-preview-overlay"
          catchtap={() => {
            'background only';
            setPreviewSticker(null);
          }}
        >
          <view
            className="chat-sticker-preview-card"
            catchtap={() => {
              'background only';
            }}
          >
            <image
              className="chat-sticker-preview-img"
              src={resolveMediaUrl(previewSticker.url)}
              mode="aspectFit"
            />
            <text className="chat-sticker-preview-title" text-maxline="1">
              {getStickerLocalizedLabel(previewSticker, locale)}
            </text>
            <text className="chat-sticker-preview-hint" text-maxline="1">
              {t('chat.stickerPreviewHint')}
            </text>
            <view className="chat-sticker-preview-actions">
              <view
                className="btn-outline chat-sticker-preview-btn"
                accessibility-element={true}
                accessibility-label={t('header.close')}
                accessibility-traits="button"
                bindtap={() => {
                  'background only';
                  setPreviewSticker(null);
                }}
              >
                <text className="btn-outline-text">{t('header.close')}</text>
              </view>
              <view
                className="btn-primary chat-sticker-preview-btn"
                accessibility-element={true}
                accessibility-label={t('chat.stickerPreviewSend')}
                accessibility-traits="button"
                bindtap={() => {
                  'background only';
                  const target = previewSticker;
                  setPreviewSticker(null);
                  onSendSticker(target);
                }}
              >
                <text className="btn-primary-text">{t('chat.stickerPreviewSend')}</text>
              </view>
            </view>
          </view>
        </view>
      )}
    </>
  );
});
