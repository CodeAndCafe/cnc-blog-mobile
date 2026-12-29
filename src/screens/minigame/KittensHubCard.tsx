import { memo, useState } from '@lynx-js/react';

import {
  KITTENS_AVATAR_OPTIONS,
  KITTENS_MODE_OPTIONS,
  KITTENS_TABLE_THEME_OPTIONS,
  type KittensAiDifficulty,
  type KittensAvatarId,
  type KittensGameMode,
  type KittensPlayerCount,
  type KittensTableThemeId,
  type KittensTurnTimeoutSec,
} from '../../api/kittensMinigame';
import { NavIcon } from '../../components/NavIcons';
import type { LanguageCode } from '../../types/models';
import type { TranslateFn } from '../../utils/time';

export interface KittensHubCardProps {
  t: TranslateFn;
  locale: LanguageCode;
  mode: KittensGameMode;
  onSelectMode: (mode: KittensGameMode) => void;
  maxPlayers: KittensPlayerCount;
  onSelectMaxPlayers: (count: KittensPlayerCount) => void;
  turnTimeoutSec: KittensTurnTimeoutSec;
  onSelectTurnTimeout: (sec: KittensTurnTimeoutSec) => void;
  aiDifficulty: KittensAiDifficulty;
  onSelectDifficulty: (diff: KittensAiDifficulty) => void;
  avatarId: KittensAvatarId;
  onSelectAvatar: (id: KittensAvatarId) => void;
  tableTheme: KittensTableThemeId;
  onSelectTableTheme: (theme: KittensTableThemeId) => void;
  launching: boolean;
  onPlaySoloAi: () => void;
  onOpenCreateRoom: () => void;
  onOpenJoinRoom: () => void;
}

const PLAYER_COUNTS: ReadonlyArray<KittensPlayerCount> = [2, 3, 4, 5];
const TURN_TIMERS: ReadonlyArray<KittensTurnTimeoutSec> = [15, 20, 30];
const DIFFICULTIES: ReadonlyArray<{ id: KittensAiDifficulty; labelKey: string }> = [
  { id: 'easy', labelKey: 'minigame.diffEasy' },
  { id: 'medium', labelKey: 'minigame.diffMedium' },
  { id: 'hard', labelKey: 'minigame.diffHard' },
];

function pickText(locale: LanguageCode, vi: string, en: string, ja: string): string {
  if (locale === 'en') return en;
  if (locale === 'ja') return ja;
  return vi;
}

export const KittensHubCard = memo(function KittensHubCard({
  t,
  locale,
  mode,
  onSelectMode,
  maxPlayers,
  onSelectMaxPlayers,
  turnTimeoutSec,
  onSelectTurnTimeout,
  aiDifficulty,
  onSelectDifficulty,
  avatarId,
  onSelectAvatar,
  tableTheme,
  onSelectTableTheme,
  launching,
  onPlaySoloAi,
  onOpenCreateRoom,
  onOpenJoinRoom,
}: KittensHubCardProps) {
  if (__MAIN_THREAD__) return null;

  const [bannerError, setBannerError] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const markImgFailed = (key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  return (
    <view className="card-surface minigame-hub-card kittens-hub-card">
      <view className="minigame-hero-banner kittens-hero-banner">
        {!bannerError ? (
          <image
            className="minigame-hero-image"
            src="./minigames/kittens/poster_kittens_studio_hd.webp"
            mode="aspectFill"
            binderror={() => setBannerError(true)}
          />
        ) : (
          <view className="kittens-hero-fallback">
            <NavIcon name="alert-circle" size={38} color="#fef08a" />
          </view>
        )}
        <view className="kittens-hero-scrim" />
        <view className="minigame-hero-overlay">
          <view className="kittens-featured-pill">
            <NavIcon name="alert-circle" size={13} color="#fef08a" />
            <text className="kittens-featured-text">{t('minigame.kittens.badge')}</text>
          </view>
          <text className="minigame-hero-title">{t('minigame.kittens.title')}</text>
          <text className="minigame-hero-tagline">{t('minigame.kittens.tagline')}</text>
        </view>
      </view>

      <view className="minigame-hub-body">
        {/* Mode Picker: Classic / Imploding / Chaos */}
        <view className="minigame-config-block">
          <text className="minigame-config-label">{t('minigame.kittens.modeLabel')}</text>
          <view className="kittens-mode-list">
            {KITTENS_MODE_OPTIONS.map((m) => {
              const active = mode === m.id;
              const name = pickText(locale, m.nameVi, m.nameEn, m.nameJa);
              const desc = pickText(locale, m.descVi, m.descEn, m.descJa);
              return (
                <view
                  key={m.id}
                  className={
                    active ? 'kittens-mode-card kittens-mode-card--active' : 'kittens-mode-card'
                  }
                  accessibility-element={true}
                  accessibility-label={name}
                  accessibility-traits={active ? 'selected' : 'button'}
                  bindtap={() => onSelectMode(m.id)}
                >
                  <view className="kittens-mode-head">
                    <view className="kittens-mode-title-row">
                      <view className="kittens-mode-dot" style={{ backgroundColor: m.accent }} />
                      <text className="kittens-mode-name" text-maxline="1">
                        {name}
                      </text>
                    </view>
                    <view className="kittens-mode-deck-pill">
                      <text className="kittens-mode-deck-text">
                        {t('minigame.kittens.deckCards', { count: m.deckSize })}
                      </text>
                    </view>
                  </view>
                  <text className="kittens-mode-desc">{desc}</text>
                </view>
              );
            })}
          </view>
        </view>

        {/* Expansion mode callouts */}
        {mode === 'imploding' && (
          <view className="kittens-mode-callout kittens-mode-callout--imploding">
            <NavIcon name="alert-circle" size={16} color="#7c3aed" />
            <text className="kittens-mode-callout-text">
              {t('minigame.kittens.implodingBanner')}
            </text>
          </view>
        )}
        {mode === 'chaos' && (
          <view className="kittens-mode-callout kittens-mode-callout--chaos">
            <NavIcon name="alert-circle" size={16} color="#e11d48" />
            <text className="kittens-mode-callout-text">{t('minigame.kittens.chaosBanner')}</text>
          </view>
        )}

        {/* Player Count (2/3/4/5), AI Difficulty, Turn Timer (15s/20s/30s) */}
        <view className="minigame-config-row-grid">
          <view className="minigame-config-block">
            <text className="minigame-config-label">{t('minigame.kittens.playersLabel')}</text>
            <view className="minigame-seg-row">
              {PLAYER_COUNTS.map((cnt) => {
                const active = maxPlayers === cnt;
                const label = t('minigame.kittens.playersValue', { count: cnt });
                return (
                  <view
                    key={`ek-pc-${cnt}`}
                    className={
                      active ? 'minigame-seg-btn kittens-seg-btn--active' : 'minigame-seg-btn'
                    }
                    accessibility-element={true}
                    accessibility-label={label}
                    accessibility-traits={active ? 'selected' : 'button'}
                    bindtap={() => onSelectMaxPlayers(cnt)}
                  >
                    <text
                      className={
                        active
                          ? 'minigame-seg-text kittens-seg-text--active'
                          : 'minigame-seg-text'
                      }
                    >
                      {label}
                    </text>
                  </view>
                );
              })}
            </view>
          </view>

          <view className="minigame-config-block">
            <text className="minigame-config-label">{t('minigame.kittens.difficultyLabel')}</text>
            <view className="minigame-seg-row">
              {DIFFICULTIES.map((diff) => {
                const active = aiDifficulty === diff.id;
                const label = t(diff.labelKey);
                return (
                  <view
                    key={`ek-diff-${diff.id}`}
                    className={
                      active ? 'minigame-seg-btn kittens-seg-btn--active' : 'minigame-seg-btn'
                    }
                    accessibility-element={true}
                    accessibility-label={label}
                    accessibility-traits={active ? 'selected' : 'button'}
                    bindtap={() => onSelectDifficulty(diff.id)}
                  >
                    <text
                      className={
                        active
                          ? 'minigame-seg-text kittens-seg-text--active'
                          : 'minigame-seg-text'
                      }
                    >
                      {label}
                    </text>
                  </view>
                );
              })}
            </view>
          </view>

          <view className="minigame-config-block">
            <text className="minigame-config-label">{t('minigame.kittens.turnTimerLabel')}</text>
            <view className="minigame-seg-row">
              {TURN_TIMERS.map((sec) => {
                const active = turnTimeoutSec === sec;
                const label = t('minigame.kittens.turnTimerVal', { sec });
                return (
                  <view
                    key={`ek-timer-${sec}`}
                    className={
                      active ? 'minigame-seg-btn kittens-seg-btn--active' : 'minigame-seg-btn'
                    }
                    accessibility-element={true}
                    accessibility-label={label}
                    accessibility-traits={active ? 'selected' : 'button'}
                    bindtap={() => onSelectTurnTimeout(sec)}
                  >
                    <text
                      className={
                        active
                          ? 'minigame-seg-text kittens-seg-text--active'
                          : 'minigame-seg-text'
                      }
                    >
                      {label}
                    </text>
                  </view>
                );
              })}
            </view>
          </view>
        </view>

        {/* 6 Chibi Cat Avatars */}
        <view className="minigame-config-block">
          <text className="minigame-config-label">{t('minigame.kittens.avatarLabel')}</text>
          <scroll-view className="kittens-avatar-scroll" scroll-orientation="horizontal">
            <view className="kittens-avatar-strip">
              {KITTENS_AVATAR_OPTIONS.map((av) => {
                const isSelected = avatarId === av.id;
                const name = pickText(locale, av.nameVi, av.nameEn, av.nameJa);
                const imgKey = `kav-${av.id}`;
                return (
                  <view
                    key={av.id}
                    className={
                      isSelected
                        ? 'kittens-avatar-pill kittens-avatar-pill--active'
                        : 'kittens-avatar-pill'
                    }
                    accessibility-element={true}
                    accessibility-label={name}
                    accessibility-traits={isSelected ? 'selected' : 'button'}
                    bindtap={() => onSelectAvatar(av.id)}
                  >
                    <view className="kittens-avatar-thumb" style={{ backgroundColor: av.accent }}>
                      {!failedImages[imgKey] ? (
                        <image
                          className="kittens-avatar-img"
                          src={av.iconPath}
                          mode="aspectFill"
                          binderror={() => markImgFailed(imgKey)}
                        />
                      ) : (
                        <NavIcon name="smile" size={20} color="#ffffff" />
                      )}
                    </view>
                    <text
                      className={
                        isSelected
                          ? 'kittens-avatar-name kittens-avatar-name--active'
                          : 'kittens-avatar-name'
                      }
                      text-maxline="1"
                    >
                      {name}
                    </text>
                  </view>
                );
              })}
            </view>
          </scroll-view>
        </view>

        {/* 3 Studio-HD Table Themes */}
        <view className="minigame-config-block">
          <text className="minigame-config-label">{t('minigame.kittens.tableThemeLabel')}</text>
          <scroll-view className="kittens-theme-scroll" scroll-orientation="horizontal">
            <view className="kittens-theme-strip">
              {KITTENS_TABLE_THEME_OPTIONS.map((th) => {
                const isSelected = tableTheme === th.id;
                const tName = pickText(locale, th.nameVi, th.nameEn, th.nameJa);
                const tTag = pickText(locale, th.tagVi, th.tagEn, th.tagJa);
                const imgKey = `kth-${th.id}`;
                return (
                  <view
                    key={th.id}
                    className={
                      isSelected
                        ? 'kittens-theme-card kittens-theme-card--active'
                        : 'kittens-theme-card'
                    }
                    accessibility-element={true}
                    accessibility-label={tName}
                    accessibility-traits={isSelected ? 'selected' : 'button'}
                    bindtap={() => onSelectTableTheme(th.id)}
                  >
                    <view className="kittens-theme-thumb" style={{ backgroundColor: th.accent }}>
                      {!failedImages[imgKey] && (
                        <image
                          className="kittens-theme-img"
                          src={th.feltPath}
                          mode="aspectFill"
                          binderror={() => markImgFailed(imgKey)}
                        />
                      )}
                    </view>
                    <text className="kittens-theme-name" text-maxline="1">
                      {tName}
                    </text>
                    <text className="kittens-theme-tag" text-maxline="1">
                      {tTag}
                    </text>
                  </view>
                );
              })}
            </view>
          </scroll-view>
        </view>

        {/* Primary Solo AI & Online Room CTAs */}
        <view className="minigame-launch-stack">
          <view
            className={
              launching
                ? 'btn-primary kittens-play-primary btn-primary--disabled'
                : 'btn-primary kittens-play-primary'
            }
            accessibility-element={true}
            accessibility-label={t('minigame.kittens.playSoloBtn')}
            accessibility-traits="button"
            bindtap={onPlaySoloAi}
          >
            <NavIcon name="play" size={18} color="#ffffff" />
            <text className="btn-primary-text">
              {launching ? t('minigame.kittens.launching') : t('minigame.kittens.playSoloBtn')}
            </text>
          </view>

          <view className="minigame-launch-secondary-row">
            <view
              className="btn-outline minigame-secondary-btn"
              accessibility-element={true}
              accessibility-label={t('minigame.createRoomBtn')}
              accessibility-traits="button"
              bindtap={onOpenCreateRoom}
            >
              <NavIcon name="plus" size={16} color="var(--color-01)" />
              <text className="btn-outline-text" text-maxline="1">
                {t('minigame.createRoomBtn')}
              </text>
            </view>

            <view
              className="btn-outline minigame-secondary-btn"
              accessibility-element={true}
              accessibility-label={t('minigame.joinRoomBtn')}
              accessibility-traits="button"
              bindtap={onOpenJoinRoom}
            >
              <NavIcon name="users" size={16} color="var(--color-01)" />
              <text className="btn-outline-text" text-maxline="1">
                {t('minigame.joinRoomBtn')}
              </text>
            </view>
          </view>
        </view>
      </view>
    </view>
  );
});
