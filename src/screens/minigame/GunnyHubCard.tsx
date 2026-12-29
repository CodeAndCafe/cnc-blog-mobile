import { memo, useState } from '@lynx-js/react';

import {
  GUNNY_AVATAR_OPTIONS,
  GUNNY_BOSS_OPTIONS,
  GUNNY_MAP_OPTIONS,
  GUNNY_WEAPON_OPTIONS,
  type GunnyAvatarId,
  type GunnyBossId,
  type GunnyBotDifficulty,
  type GunnyGameMode,
  type GunnyMapId,
  type GunnyWeaponId,
} from '../../api/gunnyMinigame';
import { NavIcon } from '../../components/NavIcons';
import type { LanguageCode } from '../../types/models';
import type { TranslateFn } from '../../utils/time';

export interface GunnyHubCardProps {
  t: TranslateFn;
  locale: LanguageCode;
  mode: GunnyGameMode;
  onSelectMode: (mode: GunnyGameMode) => void;
  weaponId: GunnyWeaponId;
  onSelectWeapon: (id: GunnyWeaponId) => void;
  avatarId: GunnyAvatarId;
  onSelectAvatar: (id: GunnyAvatarId) => void;
  mapId: GunnyMapId;
  onSelectMap: (id: GunnyMapId) => void;
  bossId: GunnyBossId;
  onSelectBoss: (id: GunnyBossId) => void;
  teamSize: 1 | 2;
  onSelectTeamSize: (size: 1 | 2) => void;
  botDifficulty: GunnyBotDifficulty;
  onSelectDifficulty: (diff: GunnyBotDifficulty) => void;
  launching: boolean;
  onLaunchBattle: () => void;
  onOpenCreateRoom: () => void;
  onOpenJoinRoom: () => void;
}

const MODES: ReadonlyArray<{ id: GunnyGameMode; labelKey: string }> = [
  { id: 'solo_pvp', labelKey: 'minigame.gunny.modeSolo' },
  { id: 'boss_raid', labelKey: 'minigame.gunny.modeBoss' },
  { id: 'online_pvp', labelKey: 'minigame.gunny.modeOnline' },
];

const DIFFICULTIES: ReadonlyArray<{ id: GunnyBotDifficulty; labelKey: string }> = [
  { id: 'easy', labelKey: 'minigame.diffEasy' },
  { id: 'medium', labelKey: 'minigame.diffMedium' },
  { id: 'hard', labelKey: 'minigame.diffHard' },
];

function pickText(locale: LanguageCode, vi: string, en: string, ja: string): string {
  if (locale === 'en') return en;
  if (locale === 'ja') return ja;
  return vi;
}

export const GunnyHubCard = memo(function GunnyHubCard({
  t,
  locale,
  mode,
  onSelectMode,
  weaponId,
  onSelectWeapon,
  avatarId,
  onSelectAvatar,
  mapId,
  onSelectMap,
  bossId,
  onSelectBoss,
  teamSize,
  onSelectTeamSize,
  botDifficulty,
  onSelectDifficulty,
  launching,
  onLaunchBattle,
  onOpenCreateRoom,
  onOpenJoinRoom,
}: GunnyHubCardProps) {
  if (__MAIN_THREAD__) return null;

  const [bannerError, setBannerError] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const selectedWeapon =
    GUNNY_WEAPON_OPTIONS.find((w) => w.id === weaponId) ?? GUNNY_WEAPON_OPTIONS[0];
  const selectedBoss =
    GUNNY_BOSS_OPTIONS.find((b) => b.id === bossId) ?? GUNNY_BOSS_OPTIONS[0];

  const markImgFailed = (key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  const primaryBtnLabel = launching
    ? t('minigame.gunny.launching')
    : mode === 'boss_raid'
      ? t('minigame.gunny.playBossBtn')
      : mode === 'online_pvp'
        ? t('minigame.gunny.playOnlineBtn')
        : t('minigame.gunny.playSoloBtn');

  return (
    <view className="card-surface minigame-hub-card gunny-hub-card">
      <view className="minigame-hero-banner gunny-hero-banner">
        {!bannerError ? (
          <image
            className="minigame-hero-image"
            src="./minigames/gunny/hero-banner.webp"
            mode="aspectFill"
            binderror={() => setBannerError(true)}
          />
        ) : (
          <view className="gunny-hero-fallback">
            <NavIcon name="star" size={38} color="#fde047" filled />
          </view>
        )}
        <view className="gunny-hero-scrim" />
        <view className="minigame-hero-overlay">
          <view className="gunny-featured-pill">
            <NavIcon name="star" size={13} color="#fde047" filled />
            <text className="gunny-featured-text">{t('minigame.gunny.badge')}</text>
          </view>
          <text className="minigame-hero-title">{t('minigame.gunny.title')}</text>
          <text className="minigame-hero-tagline">{t('minigame.gunny.tagline')}</text>
        </view>
      </view>

      <view className="minigame-hub-body">
        {/* Battle Mode Selector */}
        <view className="minigame-config-block">
          <text className="minigame-config-label">{t('minigame.gunny.modeLabel')}</text>
          <view className="minigame-seg-row">
            {MODES.map((m) => {
              const active = mode === m.id;
              const label = t(m.labelKey);
              return (
                <view
                  key={m.id}
                  className={
                    active ? 'minigame-seg-btn gunny-seg-btn--active' : 'minigame-seg-btn'
                  }
                  accessibility-element={true}
                  accessibility-label={label}
                  accessibility-traits={active ? 'selected' : 'button'}
                  bindtap={() => onSelectMode(m.id)}
                >
                  <text
                    className={
                      active ? 'minigame-seg-text gunny-seg-text--active' : 'minigame-seg-text'
                    }
                  >
                    {label}
                  </text>
                </view>
              );
            })}
          </view>
        </view>

        {/* Format & AI Difficulty */}
        <view className="minigame-config-row-grid">
          <view className="minigame-config-block">
            <text className="minigame-config-label">{t('minigame.gunny.teamSizeLabel')}</text>
            <view className="minigame-seg-row">
              {([1, 2] as const).map((sz) => {
                const active = teamSize === sz;
                const label =
                  mode === 'boss_raid'
                    ? sz === 1
                      ? t('minigame.gunny.allySolo')
                      : t('minigame.gunny.allyCoop')
                    : sz === 1
                      ? t('minigame.gunny.team1v1')
                      : t('minigame.gunny.team2v2');
                return (
                  <view
                    key={`ts-${sz}`}
                    className={
                      active ? 'minigame-seg-btn gunny-seg-btn--active' : 'minigame-seg-btn'
                    }
                    accessibility-element={true}
                    accessibility-label={label}
                    accessibility-traits={active ? 'selected' : 'button'}
                    bindtap={() => onSelectTeamSize(sz)}
                  >
                    <text
                      className={
                        active ? 'minigame-seg-text gunny-seg-text--active' : 'minigame-seg-text'
                      }
                      text-maxline="1"
                    >
                      {label}
                    </text>
                  </view>
                );
              })}
            </view>
          </view>

          {mode !== 'online_pvp' && (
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
                        active ? 'minigame-seg-btn gunny-seg-btn--active' : 'minigame-seg-btn'
                      }
                      accessibility-element={true}
                      accessibility-label={label}
                      accessibility-traits={active ? 'selected' : 'button'}
                      bindtap={() => onSelectDifficulty(diff.id)}
                    >
                      <text
                        className={
                          active
                            ? 'minigame-seg-text gunny-seg-text--active'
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

        {/* Boss Raid Picker */}
        {mode === 'boss_raid' && (
          <view className="minigame-config-block">
            <text className="minigame-config-label">{t('minigame.gunny.bossLabel')}</text>
            <view className="gunny-boss-list">
              {GUNNY_BOSS_OPTIONS.map((boss) => {
                const active = bossId === boss.id;
                const bName = pickText(locale, boss.nameVi, boss.nameEn, boss.nameJa);
                const bSub = pickText(locale, boss.subtitleVi, boss.subtitleEn, boss.subtitleJa);
                const imgKey = `boss-${boss.id}`;
                return (
                  <view
                    key={boss.id}
                    className={
                      active ? 'gunny-boss-card gunny-boss-card--active' : 'gunny-boss-card'
                    }
                    accessibility-element={true}
                    accessibility-label={bName}
                    accessibility-traits={active ? 'selected' : 'button'}
                    bindtap={() => {
                      onSelectBoss(boss.id);
                      onSelectMap(boss.mapId);
                    }}
                  >
                    <view
                      className="gunny-boss-avatar"
                      style={{ backgroundColor: boss.accent }}
                    >
                      {!failedImages[imgKey] ? (
                        <image
                          className="gunny-boss-img"
                          src={boss.iconPath}
                          mode="aspectFit"
                          binderror={() => markImgFailed(imgKey)}
                        />
                      ) : (
                        <NavIcon name="crown" size={20} color="#ffffff" filled />
                      )}
                    </view>
                    <view className="gunny-boss-meta">
                      <view className="gunny-boss-title-row">
                        <text className="gunny-boss-name" text-maxline="1">
                          {bName}
                        </text>
                        <view className="gunny-boss-hp-pill">
                          <text className="gunny-boss-hp-text">
                            {t('minigame.gunny.bossHp', { hp: boss.maxHp })}
                          </text>
                        </view>
                      </view>
                      <text className="gunny-boss-sub" text-maxline="1">
                        {bSub}
                      </text>
                    </view>
                  </view>
                );
              })}
            </view>
          </view>
        )}

        {/* Iconic 8-Weapon Picker */}
        <view className="minigame-config-block">
          <text className="minigame-config-label">{t('minigame.gunny.weaponLabel')}</text>
          <scroll-view className="gunny-picker-scroll" scroll-orientation="horizontal">
            <view className="gunny-picker-strip">
              {GUNNY_WEAPON_OPTIONS.map((wpn) => {
                const isSelected = weaponId === wpn.id;
                const wName = pickText(locale, wpn.nameVi, wpn.nameEn, wpn.nameJa);
                const imgKey = `wpn-${wpn.id}`;
                return (
                  <view
                    key={wpn.id}
                    className={
                      isSelected
                        ? 'gunny-picker-pill gunny-picker-pill--active'
                        : 'gunny-picker-pill'
                    }
                    accessibility-element={true}
                    accessibility-label={wName}
                    accessibility-traits={isSelected ? 'selected' : 'button'}
                    bindtap={() => onSelectWeapon(wpn.id)}
                  >
                    <view
                      className="gunny-picker-thumb"
                      style={{ backgroundColor: wpn.accent }}
                    >
                      {!failedImages[imgKey] ? (
                        <image
                          className="gunny-picker-img"
                          src={wpn.iconPath}
                          mode="aspectFit"
                          binderror={() => markImgFailed(imgKey)}
                        />
                      ) : (
                        <NavIcon name="star" size={18} color="#ffffff" filled />
                      )}
                    </view>
                    <text
                      className={
                        isSelected
                          ? 'gunny-picker-name gunny-picker-name--active'
                          : 'gunny-picker-name'
                      }
                      text-maxline="1"
                    >
                      {wName}
                    </text>
                  </view>
                );
              })}
            </view>
          </scroll-view>

          {/* Selected Weapon Stat Strip */}
          <view className="gunny-weapon-spec-bar">
            <text className="gunny-weapon-spec-chip">
              {t('minigame.gunny.angleRange', {
                min: selectedWeapon.minAngle,
                max: selectedWeapon.maxAngle,
              })}
            </text>
            <text className="gunny-weapon-spec-chip">
              {t('minigame.gunny.dmgLabel', { dmg: selectedWeapon.baseDamage })}
            </text>
            <text className="gunny-weapon-spec-pow" text-maxline="1">
              {t('minigame.gunny.powLabel', {
                name: pickText(
                  locale,
                  selectedWeapon.powNameVi,
                  selectedWeapon.powNameEn,
                  selectedWeapon.powNameJa,
                ),
              })}
            </text>
          </view>
        </view>

        {/* Chibi Gunner Avatar Picker */}
        <view className="minigame-config-block">
          <text className="minigame-config-label">{t('minigame.gunny.avatarLabel')}</text>
          <scroll-view className="gunny-picker-scroll" scroll-orientation="horizontal">
            <view className="gunny-picker-strip">
              {GUNNY_AVATAR_OPTIONS.map((av) => {
                const isSelected = avatarId === av.id;
                const aName = pickText(locale, av.nameVi, av.nameEn, av.nameJa);
                const imgKey = `av-${av.id}`;
                return (
                  <view
                    key={av.id}
                    className={
                      isSelected
                        ? 'gunny-picker-pill gunny-picker-pill--active'
                        : 'gunny-picker-pill'
                    }
                    accessibility-element={true}
                    accessibility-label={aName}
                    accessibility-traits={isSelected ? 'selected' : 'button'}
                    bindtap={() => onSelectAvatar(av.id)}
                  >
                    <view
                      className="gunny-picker-thumb"
                      style={{ backgroundColor: av.accent }}
                    >
                      {!failedImages[imgKey] ? (
                        <image
                          className="gunny-picker-img"
                          src={av.iconPath}
                          mode="aspectFit"
                          binderror={() => markImgFailed(imgKey)}
                        />
                      ) : (
                        <NavIcon name="account" size={18} color="#ffffff" filled />
                      )}
                    </view>
                    <text
                      className={
                        isSelected
                          ? 'gunny-picker-name gunny-picker-name--active'
                          : 'gunny-picker-name'
                      }
                      text-maxline="1"
                    >
                      {aName}
                    </text>
                  </view>
                );
              })}
            </view>
          </scroll-view>
        </view>

        {/* Arena Map Picker (shown in Solo/Online; shows Boss arena in Boss Raid) */}
        {mode !== 'boss_raid' ? (
          <view className="minigame-config-block">
            <text className="minigame-config-label">{t('minigame.gunny.mapLabel')}</text>
            <scroll-view className="gunny-map-scroll" scroll-orientation="horizontal">
              <view className="gunny-map-strip">
                {GUNNY_MAP_OPTIONS.map((arena) => {
                  const isSelected = mapId === arena.id;
                  const mName = pickText(locale, arena.nameVi, arena.nameEn, arena.nameJa);
                  const mTag = pickText(locale, arena.tagVi, arena.tagEn, arena.tagJa);
                  const imgKey = `map-${arena.id}`;
                  return (
                    <view
                      key={arena.id}
                      className={
                        isSelected
                          ? 'gunny-map-card gunny-map-card--active'
                          : 'gunny-map-card'
                      }
                      accessibility-element={true}
                      accessibility-label={mName}
                      accessibility-traits={isSelected ? 'selected' : 'button'}
                      bindtap={() => onSelectMap(arena.id)}
                    >
                      <view
                        className="gunny-map-thumb"
                        style={{ backgroundColor: arena.accent }}
                      >
                        {!failedImages[imgKey] && (
                          <image
                            className="gunny-map-img"
                            src={arena.bannerPath}
                            mode="aspectFill"
                            binderror={() => markImgFailed(imgKey)}
                          />
                        )}
                      </view>
                      <text className="gunny-map-name" text-maxline="1">
                        {mName}
                      </text>
                      <text className="gunny-map-tag" text-maxline="1">
                        {mTag}
                      </text>
                    </view>
                  );
                })}
              </view>
            </scroll-view>
          </view>
        ) : (
          <view className="gunny-boss-arena-note">
            <text className="gunny-weapon-spec-chip">
              {pickText(
                locale,
                selectedBoss.subtitleVi,
                selectedBoss.subtitleEn,
                selectedBoss.subtitleJa,
              )}
            </text>
          </view>
        )}

        {/* Primary & Online Room Actions */}
        <view className="minigame-launch-stack">
          <view
            className={
              launching
                ? 'btn-primary gunny-play-primary btn-primary--disabled'
                : 'btn-primary gunny-play-primary'
            }
            accessibility-element={true}
            accessibility-label={primaryBtnLabel}
            accessibility-traits="button"
            bindtap={onLaunchBattle}
          >
            <NavIcon name="play" size={18} color="#ffffff" />
            <text className="btn-primary-text">{primaryBtnLabel}</text>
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
