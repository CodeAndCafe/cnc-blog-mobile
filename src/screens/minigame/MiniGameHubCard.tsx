import { memo, useState } from '@lynx-js/react';

import {
  MONOPOLY_RULE_PRESETS,
  MONOPOLY_TOKEN_OPTIONS,
  type MonopolyBotDifficulty,
  type MonopolyRuleMode,
  type MonopolyRulePresetId,
  type MonopolyRulesConfig,
  type MonopolyTokenId,
  type MonopolyTurnLimit,
} from '../../api/minigames';
import { NavIcon } from '../../components/NavIcons';
import type { LanguageCode } from '../../types/models';
import type { TranslateFn } from '../../utils/time';

export type MonopolyRuleFlagKey =
  | 'freeParkingPot'
  | 'doubleGoSalary'
  | 'incomeTaxChoice'
  | 'noRentInJail'
  | 'skipAuctionOnDecline'
  | 'vietnamQuickWin';

export interface MiniGameHubCardProps {
  t: TranslateFn;
  locale: LanguageCode;
  selectedToken: MonopolyTokenId;
  onSelectToken: (token: MonopolyTokenId) => void;
  playerCount: number;
  onSelectPlayerCount: (count: number) => void;
  botDifficulty: MonopolyBotDifficulty;
  onSelectDifficulty: (diff: MonopolyBotDifficulty) => void;
  ruleMode: MonopolyRuleMode;
  onSelectRuleMode: (mode: MonopolyRuleMode) => void;
  rules: MonopolyRulesConfig;
  onApplyPreset: (preset: MonopolyRulePresetId) => void;
  onToggleRuleFlag: (key: MonopolyRuleFlagKey) => void;
  onSelectTurnLimit: (limit: MonopolyTurnLimit) => void;
  launching: boolean;
  onPlaySoloAi: () => void;
  onOpenCreateRoom: () => void;
  onOpenJoinRoom: () => void;
}

const PLAYER_COUNTS: readonly number[] = [2, 3, 4];
const DIFFICULTIES: ReadonlyArray<{ id: MonopolyBotDifficulty; labelKey: string }> = [
  { id: 'easy', labelKey: 'minigame.diffEasy' },
  { id: 'medium', labelKey: 'minigame.diffMedium' },
  { id: 'hard', labelKey: 'minigame.diffHard' },
];
const RULE_PRESETS_UI: ReadonlyArray<{ id: MonopolyRulePresetId; labelKey: string }> = [
  { id: 'official', labelKey: 'minigame.presetOfficial' },
  { id: 'classic_vn', labelKey: 'minigame.presetClassicVn' },
  { id: 'zingplay_quick', labelKey: 'minigame.presetZingplay' },
];
const HOUSE_RULE_TOGGLES: ReadonlyArray<{ key: MonopolyRuleFlagKey; labelKey: string }> = [
  { key: 'freeParkingPot', labelKey: 'minigame.houseFreeParking' },
  { key: 'doubleGoSalary', labelKey: 'minigame.houseDoubleGo' },
  { key: 'incomeTaxChoice', labelKey: 'minigame.houseIncomeTaxChoice' },
  { key: 'noRentInJail', labelKey: 'minigame.houseNoRentInJail' },
  { key: 'skipAuctionOnDecline', labelKey: 'minigame.houseSkipAuction' },
  { key: 'vietnamQuickWin', labelKey: 'minigame.houseVietnamQuickWin' },
];
const TURN_LIMITS: ReadonlyArray<{ value: MonopolyTurnLimit; labelKey: string }> = [
  { value: 0, labelKey: 'minigame.turnUnlimited' },
  { value: 35, labelKey: 'minigame.turn35' },
  { value: 60, labelKey: 'minigame.turn60' },
  { value: 100, labelKey: 'minigame.turn100' },
];

function rulesMatchPreset(
  ruleMode: MonopolyRuleMode,
  rules: MonopolyRulesConfig,
  presetId: MonopolyRulePresetId,
): boolean {
  if (presetId === 'official') return ruleMode === 'official';
  if (ruleMode !== 'house') return false;
  const p = MONOPOLY_RULE_PRESETS[presetId];
  return (
    Boolean(rules.freeParkingPot) === Boolean(p.freeParkingPot) &&
    Boolean(rules.doubleGoSalary) === Boolean(p.doubleGoSalary) &&
    Boolean(rules.incomeTaxChoice) === Boolean(p.incomeTaxChoice) &&
    Boolean(rules.noRentInJail) === Boolean(p.noRentInJail) &&
    Boolean(rules.skipAuctionOnDecline) === Boolean(p.skipAuctionOnDecline) &&
    Boolean(rules.vietnamQuickWin) === Boolean(p.vietnamQuickWin) &&
    rules.turnLimit === p.turnLimit
  );
}

function getTokenLabel(
  token: (typeof MONOPOLY_TOKEN_OPTIONS)[number],
  locale: LanguageCode,
): string {
  if (locale === 'en') return token.nameEn;
  if (locale === 'ja') return token.nameJa;
  return token.nameVi;
}

export const MiniGameHubCard = memo(function MiniGameHubCard({
  t,
  locale,
  selectedToken,
  onSelectToken,
  playerCount,
  onSelectPlayerCount,
  botDifficulty,
  onSelectDifficulty,
  ruleMode,
  onSelectRuleMode,
  rules,
  onApplyPreset,
  onToggleRuleFlag,
  onSelectTurnLimit,
  launching,
  onPlaySoloAi,
  onOpenCreateRoom,
  onOpenJoinRoom,
}: MiniGameHubCardProps) {
  if (__MAIN_THREAD__) return null;

  const [bannerError, setBannerError] = useState(false);
  const [failedTokens, setFailedTokens] = useState<Record<string, boolean>>({});

  return (
    <view className="card-surface minigame-hub-card">
      <view className="minigame-hero-banner">
        {!bannerError ? (
          <image
            className="minigame-hero-image"
            src="./minigames/monopoly/hero-banner.webp"
            mode="aspectFill"
            binderror={() => setBannerError(true)}
          />
        ) : (
          <view className="minigame-hero-fallback">
            <NavIcon name="crown" size={38} color="#f5d487" filled />
          </view>
        )}
        <view className="minigame-hero-scrim" />
        <view className="minigame-hero-overlay">
          <view className="minigame-featured-pill">
            <NavIcon name="crown" size={13} color="#f5d487" filled />
            <text className="minigame-featured-text">{t('minigame.featuredBadge')}</text>
          </view>
          <text className="minigame-hero-title">{t('minigame.gameTitle')}</text>
          <text className="minigame-hero-tagline">{t('minigame.gameTagline')}</text>
        </view>
      </view>

      <view className="minigame-hub-body">
        <view className="minigame-config-block">
          <text className="minigame-config-label">{t('minigame.tokenLabel')}</text>
          <scroll-view className="minigame-token-scroll" scroll-orientation="horizontal">
            <view className="minigame-token-strip">
              {MONOPOLY_TOKEN_OPTIONS.map((token) => {
                const isSelected = selectedToken === token.id;
                const imgFailed = Boolean(failedTokens[token.id]);
                const tokenName = getTokenLabel(token, locale);
                return (
                  <view
                    key={token.id}
                    className={
                      isSelected
                        ? 'minigame-token-pill minigame-token-pill--active'
                        : 'minigame-token-pill'
                    }
                    accessibility-element={true}
                    accessibility-label={tokenName}
                    accessibility-traits={isSelected ? 'selected' : 'button'}
                    bindtap={() => onSelectToken(token.id)}
                  >
                    <view
                      className="minigame-token-avatar"
                      style={{ backgroundColor: token.accent }}
                    >
                      {!imgFailed ? (
                        <image
                          className="minigame-token-img"
                          src={token.iconPath}
                          mode="aspectFit"
                          binderror={() =>
                            setFailedTokens((prev) => ({ ...prev, [token.id]: true }))
                          }
                        />
                      ) : (
                        <NavIcon name="crown" size={16} color="#ffffff" filled />
                      )}
                    </view>
                    <text
                      className={
                        isSelected
                          ? 'minigame-token-name minigame-token-name--active'
                          : 'minigame-token-name'
                      }
                      text-maxline="1"
                    >
                      {tokenName}
                    </text>
                  </view>
                );
              })}
            </view>
          </scroll-view>
        </view>

        <view className="minigame-config-row-grid">
          <view className="minigame-config-block">
            <text className="minigame-config-label">{t('minigame.playersCountLabel')}</text>
            <view className="minigame-seg-row">
              {PLAYER_COUNTS.map((cnt) => {
                const active = playerCount === cnt;
                const label = t('minigame.playersCountValue', { count: cnt });
                return (
                  <view
                    key={`pcount-${cnt}`}
                    className={
                      active ? 'minigame-seg-btn minigame-seg-btn--active' : 'minigame-seg-btn'
                    }
                    accessibility-element={true}
                    accessibility-label={label}
                    accessibility-traits={active ? 'selected' : 'button'}
                    bindtap={() => onSelectPlayerCount(cnt)}
                  >
                    <text
                      className={
                        active
                          ? 'minigame-seg-text minigame-seg-text--active'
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
            <text className="minigame-config-label">{t('minigame.difficultyLabel')}</text>
            <view className="minigame-seg-row">
              {DIFFICULTIES.map((diff) => {
                const active = botDifficulty === diff.id;
                const label = t(diff.labelKey);
                return (
                  <view
                    key={diff.id}
                    className={
                      active ? 'minigame-seg-btn minigame-seg-btn--active' : 'minigame-seg-btn'
                    }
                    accessibility-element={true}
                    accessibility-label={label}
                    accessibility-traits={active ? 'selected' : 'button'}
                    bindtap={() => onSelectDifficulty(diff.id)}
                  >
                    <text
                      className={
                        active
                          ? 'minigame-seg-text minigame-seg-text--active'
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

        <view className="minigame-config-block">
          <text className="minigame-config-label">{t('minigame.presetLabel')}</text>
          <view className="minigame-identity-actions">
            {RULE_PRESETS_UI.map((preset) => {
              const active = rulesMatchPreset(ruleMode, rules, preset.id);
              const label = t(preset.labelKey);
              return (
                <view
                  key={preset.id}
                  className={
                    active
                      ? 'minigame-toggle-pill minigame-toggle-pill--on'
                      : 'minigame-toggle-pill'
                  }
                  accessibility-element={true}
                  accessibility-label={label}
                  accessibility-traits={active ? 'selected' : 'button'}
                  bindtap={() => onApplyPreset(preset.id)}
                >
                  <text
                    className={
                      active
                        ? 'minigame-toggle-text minigame-toggle-text--on'
                        : 'minigame-toggle-text'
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
          <text className="minigame-config-label">{t('minigame.ruleModeLabel')}</text>
          <view className="minigame-seg-row">
            {(['official', 'house'] as const).map((rm) => {
              const active = ruleMode === rm;
              const label =
                rm === 'official' ? t('minigame.ruleOfficial') : t('minigame.ruleHouse');
              return (
                <view
                  key={rm}
                  className={
                    active ? 'minigame-seg-btn minigame-seg-btn--active' : 'minigame-seg-btn'
                  }
                  accessibility-element={true}
                  accessibility-label={label}
                  accessibility-traits={active ? 'selected' : 'button'}
                  bindtap={() => onSelectRuleMode(rm)}
                >
                  <text
                    className={
                      active ? 'minigame-seg-text minigame-seg-text--active' : 'minigame-seg-text'
                    }
                  >
                    {label}
                  </text>
                </view>
              );
            })}
          </view>

          {ruleMode === 'house' && (
            <view className="minigame-house-options">
              {HOUSE_RULE_TOGGLES.map((item) => {
                const enabled = Boolean(rules[item.key]);
                const label = t(item.labelKey);
                return (
                  <view
                    key={item.key}
                    className={
                      enabled
                        ? 'minigame-toggle-pill minigame-toggle-pill--on'
                        : 'minigame-toggle-pill'
                    }
                    accessibility-element={true}
                    accessibility-label={label}
                    accessibility-traits={enabled ? 'selected' : 'button'}
                    bindtap={() => onToggleRuleFlag(item.key)}
                  >
                    <NavIcon
                      name="check"
                      size={14}
                      color={enabled ? 'var(--pill-selected-fg)' : 'var(--ink-muted)'}
                    />
                    <text
                      className={
                        enabled
                          ? 'minigame-toggle-text minigame-toggle-text--on'
                          : 'minigame-toggle-text'
                      }
                    >
                      {label}
                    </text>
                  </view>
                );
              })}

              <view className="minigame-seg-row">
                {TURN_LIMITS.map((tl) => {
                  const active = rules.turnLimit === tl.value;
                  const label = t(tl.labelKey);
                  return (
                    <view
                      key={`tl-${tl.value}`}
                      className={
                        active ? 'minigame-seg-btn minigame-seg-btn--active' : 'minigame-seg-btn'
                      }
                      accessibility-element={true}
                      accessibility-label={label}
                      accessibility-traits={active ? 'selected' : 'button'}
                      bindtap={() => onSelectTurnLimit(tl.value)}
                    >
                      <text
                        className={
                          active
                            ? 'minigame-seg-text minigame-seg-text--active'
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
          )}
        </view>

        <view className="minigame-launch-stack">
          <view
            className={
              launching
                ? 'btn-primary minigame-play-primary btn-primary--disabled'
                : 'btn-primary minigame-play-primary'
            }
            accessibility-element={true}
            accessibility-label={t('minigame.playBotBtn')}
            accessibility-traits="button"
            bindtap={onPlaySoloAi}
          >
            <NavIcon name="dice" size={18} color="var(--prominent-fg)" />
            <text className="btn-primary-text">
              {launching ? t('minigame.launchingGame') : t('minigame.playBotBtn')}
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
