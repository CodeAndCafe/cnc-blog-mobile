import { memo, useState } from '@lynx-js/react';

import {
  UNO_AVATAR_OPTIONS,
  UNO_MODE_OPTIONS,
  UNO_TABLE_THEME_OPTIONS,
  type UnoAiDifficulty,
  type UnoAvatarId,
  type UnoGameMode,
  type UnoPartyRuleFlagKey,
  type UnoRulesConfig,
  type UnoTableThemeId,
  type UnoTargetScore,
} from '../../api/unoMinigame';
import { NavIcon } from '../../components/NavIcons';
import type { LanguageCode } from '../../types/models';
import type { TranslateFn } from '../../utils/time';

export interface UnoHubCardProps {
  t: TranslateFn;
  locale: LanguageCode;
  mode: UnoGameMode;
  onSelectMode: (mode: UnoGameMode) => void;
  rules: UnoRulesConfig;
  onTogglePartyRule: (key: UnoPartyRuleFlagKey) => void;
  maxPlayers: 2 | 3 | 4;
  onSelectMaxPlayers: (count: 2 | 3 | 4) => void;
  targetScore: UnoTargetScore;
  onSelectTargetScore: (score: UnoTargetScore) => void;
  aiDifficulty: UnoAiDifficulty;
  onSelectDifficulty: (diff: UnoAiDifficulty) => void;
  avatarId: UnoAvatarId;
  onSelectAvatar: (id: UnoAvatarId) => void;
  tableTheme: UnoTableThemeId;
  onSelectTableTheme: (theme: UnoTableThemeId) => void;
  launching: boolean;
  onPlaySoloAi: () => void;
  onOpenCreateRoom: () => void;
  onOpenJoinRoom: () => void;
}

const PLAYER_COUNTS: ReadonlyArray<2 | 3 | 4> = [2, 3, 4];

const TARGET_SCORES: ReadonlyArray<{ value: UnoTargetScore; labelKey: string }> = [
  { value: 0, labelKey: 'minigame.uno.targetSingleRound' },
  { value: 200, labelKey: 'minigame.uno.targetScorePts' },
  { value: 500, labelKey: 'minigame.uno.targetScorePts' },
];

const DIFFICULTIES: ReadonlyArray<{ id: UnoAiDifficulty; labelKey: string }> = [
  { id: 'easy', labelKey: 'minigame.diffEasy' },
  { id: 'medium', labelKey: 'minigame.diffMedium' },
  { id: 'hard', labelKey: 'minigame.diffHard' },
];

const PARTY_HOUSE_RULES: ReadonlyArray<{ key: UnoPartyRuleFlagKey; labelKey: string }> = [
  { key: 'stackDraw2', labelKey: 'minigame.uno.ruleStackDraw2' },
  { key: 'stackDraw4', labelKey: 'minigame.uno.ruleStackDraw4' },
  { key: 'sevenZeroSwap', labelKey: 'minigame.uno.ruleSevenZero' },
  { key: 'jumpIn', labelKey: 'minigame.uno.ruleJumpIn' },
  { key: 'drawUntilPlayable', labelKey: 'minigame.uno.ruleDrawUntilPlayable' },
  { key: 'wild4Challenge', labelKey: 'minigame.uno.ruleWild4Challenge' },
  { key: 'forcePlay', labelKey: 'minigame.uno.ruleForcePlay' },
];

function pickText(locale: LanguageCode, vi: string, en: string, ja: string): string {
  if (locale === 'en') return en;
  if (locale === 'ja') return ja;
  return vi;
}

export const UnoHubCard = memo(function UnoHubCard({
  t,
  locale,
  mode,
  onSelectMode,
  rules,
  onTogglePartyRule,
  maxPlayers,
  onSelectMaxPlayers,
  targetScore,
  onSelectTargetScore,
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
}: UnoHubCardProps) {
  if (__MAIN_THREAD__) return null;

  const [bannerError, setBannerError] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const markImgFailed = (key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  return (
    <view className="card-surface minigame-hub-card uno-hub-card">
      <view className="minigame-hero-banner uno-hero-banner">
        {!bannerError ? (
          <image
            className="minigame-hero-image"
            src="./minigames/uno/poster_uno_studio_hd.webp"
            mode="aspectFill"
            binderror={() => setBannerError(true)}
          />
        ) : (
          <view className="uno-hero-fallback">
            <NavIcon name="crown" size={38} color="#fde047" filled />
          </view>
        )}
        <view className="uno-hero-scrim" />
        <view className="minigame-hero-overlay">
          <view className="uno-featured-pill">
            <NavIcon name="crown" size={13} color="#fde047" filled />
            <text className="uno-featured-text">{t('minigame.uno.badge')}</text>
          </view>
          <text className="minigame-hero-title">{t('minigame.uno.title')}</text>
          <text className="minigame-hero-tagline">{t('minigame.uno.tagline')}</text>
        </view>
      </view>

      <view className="minigame-hub-body">
        {/* Mode Picker: Classic / Party / No Mercy */}
        <view className="minigame-config-block">
          <text className="minigame-config-label">{t('minigame.uno.modeLabel')}</text>
          <view className="uno-mode-list">
            {UNO_MODE_OPTIONS.map((m) => {
              const active = mode === m.id;
              const name = pickText(locale, m.nameVi, m.nameEn, m.nameJa);
              const desc = pickText(locale, m.descVi, m.descEn, m.descJa);
              return (
                <view
                  key={m.id}
                  className={active ? 'uno-mode-card uno-mode-card--active' : 'uno-mode-card'}
                  accessibility-element={true}
                  accessibility-label={name}
                  accessibility-traits={active ? 'selected' : 'button'}
                  bindtap={() => onSelectMode(m.id)}
                >
                  <view className="uno-mode-head">
                    <view className="uno-mode-title-row">
                      <view className="uno-mode-dot" style={{ backgroundColor: m.accent }} />
                      <text className="uno-mode-name" text-maxline="1">
                        {name}
                      </text>
                    </view>
                    <view className="uno-mode-deck-pill">
                      <text className="uno-mode-deck-text">
                        {t('minigame.uno.deckCards', { count: m.deckSize })}
                      </text>
                    </view>
                  </view>
                  <text className="uno-mode-desc">{desc}</text>
                </view>
              );
            })}
          </view>
        </view>

        {/* 7 Toggleable Party House Rules chips */}
        {mode === 'party' && (
          <view className="minigame-config-block">
            <text className="minigame-config-label">{t('minigame.uno.houseRulesLabel')}</text>
            <view className="uno-rules-wrap">
              {PARTY_HOUSE_RULES.map((rule) => {
                const on = Boolean(rules[rule.key]);
                const label = t(rule.labelKey);
                return (
                  <view
                    key={rule.key}
                    className={on ? 'uno-rule-chip uno-rule-chip--on' : 'uno-rule-chip'}
                    accessibility-element={true}
                    accessibility-label={label}
                    accessibility-traits={on ? 'selected' : 'button'}
                    bindtap={() => onTogglePartyRule(rule.key)}
                  >
                    <NavIcon
                      name="check"
                      size={13}
                      color={on ? '#e11d48' : 'var(--ink-muted)'}
                    />
                    <text
                      className={
                        on
                          ? 'uno-rule-chip-text uno-rule-chip-text--on'
                          : 'uno-rule-chip-text'
                      }
                    >
                      {label}
                    </text>
                  </view>
                );
              })}
            </view>
          </view>
        )}

        {/* No Mercy instant-KO banner */}
        {mode === 'no_mercy' && (
          <view className="uno-nomercy-callout">
            <NavIcon name="alert-circle" size={16} color="#e11d48" />
            <text className="uno-nomercy-callout-text">{t('minigame.uno.noMercyBanner')}</text>
          </view>
        )}

        {/* Player Count (2/3/4) & Target Score (1 Round / 200 / 500) & AI Difficulty */}
        <view className="minigame-config-row-grid">
          <view className="minigame-config-block">
            <text className="minigame-config-label">{t('minigame.uno.playersLabel')}</text>
            <view className="minigame-seg-row">
              {PLAYER_COUNTS.map((cnt) => {
                const active = maxPlayers === cnt;
                const label = t('minigame.uno.playersValue', { count: cnt });
                return (
                  <view
                    key={`uno-pc-${cnt}`}
                    className={active ? 'minigame-seg-btn uno-seg-btn--active' : 'minigame-seg-btn'}
                    accessibility-element={true}
                    accessibility-label={label}
                    accessibility-traits={active ? 'selected' : 'button'}
                    bindtap={() => onSelectMaxPlayers(cnt)}
                  >
                    <text
                      className={
                        active ? 'minigame-seg-text uno-seg-text--active' : 'minigame-seg-text'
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
            <text className="minigame-config-label">{t('minigame.uno.targetScoreLabel')}</text>
            <view className="minigame-seg-row">
              {TARGET_SCORES.map((ts) => {
                const active = targetScore === ts.value;
                const label =
                  ts.value === 0 ? t(ts.labelKey) : t(ts.labelKey, { pts: ts.value });
                return (
                  <view
                    key={`uno-ts-${ts.value}`}
                    className={active ? 'minigame-seg-btn uno-seg-btn--active' : 'minigame-seg-btn'}
                    accessibility-element={true}
                    accessibility-label={label}
                    accessibility-traits={active ? 'selected' : 'button'}
                    bindtap={() => onSelectTargetScore(ts.value)}
                  >
                    <text
                      className={
                        active ? 'minigame-seg-text uno-seg-text--active' : 'minigame-seg-text'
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
            <text className="minigame-config-label">{t('minigame.uno.difficultyLabel')}</text>
            <view className="minigame-seg-row">
              {DIFFICULTIES.map((diff) => {
                const active = aiDifficulty === diff.id;
                const label = t(diff.labelKey);
                return (
                  <view
                    key={`uno-diff-${diff.id}`}
                    className={active ? 'minigame-seg-btn uno-seg-btn--active' : 'minigame-seg-btn'}
                    accessibility-element={true}
                    accessibility-label={label}
                    accessibility-traits={active ? 'selected' : 'button'}
                    bindtap={() => onSelectDifficulty(diff.id)}
                  >
                    <text
                      className={
                        active ? 'minigame-seg-text uno-seg-text--active' : 'minigame-seg-text'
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

        {/* 6 Chibi Avatar Picker */}
        <view className="minigame-config-block">
          <text className="minigame-config-label">{t('minigame.uno.avatarLabel')}</text>
          <scroll-view className="uno-avatar-scroll" scroll-orientation="horizontal">
            <view className="uno-avatar-strip">
              {UNO_AVATAR_OPTIONS.map((av) => {
                const isSelected = avatarId === av.id;
                const name = pickText(locale, av.nameVi, av.nameEn, av.nameJa);
                const imgKey = `uav-${av.id}`;
                return (
                  <view
                    key={av.id}
                    className={
                      isSelected ? 'uno-avatar-pill uno-avatar-pill--active' : 'uno-avatar-pill'
                    }
                    accessibility-element={true}
                    accessibility-label={name}
                    accessibility-traits={isSelected ? 'selected' : 'button'}
                    bindtap={() => onSelectAvatar(av.id)}
                  >
                    <view className="uno-avatar-thumb" style={{ backgroundColor: av.accent }}>
                      {!failedImages[imgKey] ? (
                        <image
                          className="uno-avatar-img"
                          src={av.iconPath}
                          mode="aspectFill"
                          binderror={() => markImgFailed(imgKey)}
                        />
                      ) : (
                        <NavIcon name="account" size={20} color="#ffffff" filled />
                      )}
                    </view>
                    <text
                      className={
                        isSelected
                          ? 'uno-avatar-name uno-avatar-name--active'
                          : 'uno-avatar-name'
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

        {/* 4 Studio-HD Table Theme Picker */}
        <view className="minigame-config-block">
          <text className="minigame-config-label">{t('minigame.uno.tableThemeLabel')}</text>
          <scroll-view className="uno-theme-scroll" scroll-orientation="horizontal">
            <view className="uno-theme-strip">
              {UNO_TABLE_THEME_OPTIONS.map((th) => {
                const isSelected = tableTheme === th.id;
                const tName = pickText(locale, th.nameVi, th.nameEn, th.nameJa);
                const tTag = pickText(locale, th.tagVi, th.tagEn, th.tagJa);
                const imgKey = `uth-${th.id}`;
                return (
                  <view
                    key={th.id}
                    className={
                      isSelected ? 'uno-theme-card uno-theme-card--active' : 'uno-theme-card'
                    }
                    accessibility-element={true}
                    accessibility-label={tName}
                    accessibility-traits={isSelected ? 'selected' : 'button'}
                    bindtap={() => onSelectTableTheme(th.id)}
                  >
                    <view className="uno-theme-thumb" style={{ backgroundColor: th.accent }}>
                      {!failedImages[imgKey] && (
                        <image
                          className="uno-theme-img"
                          src={th.feltPath}
                          mode="aspectFill"
                          binderror={() => markImgFailed(imgKey)}
                        />
                      )}
                    </view>
                    <text className="uno-theme-name" text-maxline="1">
                      {tName}
                    </text>
                    <text className="uno-theme-tag" text-maxline="1">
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
                ? 'btn-primary uno-play-primary btn-primary--disabled'
                : 'btn-primary uno-play-primary'
            }
            accessibility-element={true}
            accessibility-label={t('minigame.uno.playSoloBtn')}
            accessibility-traits="button"
            bindtap={onPlaySoloAi}
          >
            <NavIcon name="play" size={18} color="#ffffff" />
            <text className="btn-primary-text">
              {launching ? t('minigame.uno.launching') : t('minigame.uno.playSoloBtn')}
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
