import { useEffect, useRef } from 'react';
import {
  GUNNY_ITEM_LIST,
  GUNNY_WEAPONS,
  type GunnyUiStrings,
} from './gunnyCatalog';
import {
  GUNNY_WORLD,
  type GunnyActor,
  type GunnyGameState,
  type GunnyScoreReport,
  type ItemId,
} from './gunnyTypes';

export interface GunnyHudProps {
  state: GunnyGameState;
  myActor: GunnyActor | null;
  isMyTurn: boolean;
  isReplaying: boolean;
  turnSecondsLeft: number;
  aimAngle: number;
  aimFacing: -1 | 1;
  chargePower: number;
  lastPower: number | null;
  isCharging: boolean;
  muted: boolean;
  overviewZoom: boolean;
  strings: GunnyUiStrings;
  showLeaveConfirm: boolean;
  scoreReport: GunnyScoreReport | null;
  onMoveStep: (dir: -1 | 1) => void;
  onAdjustAngle: (delta: number) => void;
  onUseItem: (itemId: ItemId) => void;
  onTogglePow: () => void;
  onStartCharge: () => void;
  onReleaseFire: () => void;
  onSkipTurn: () => void;
  onToggleMute: () => void;
  onToggleZoom: () => void;
  onRecenter: () => void;
  onRequestLeave: () => void;
  onCancelLeave: () => void;
  onConfirmLeave: () => void;
  onRematch: () => void;
}

export function GunnyHud({
  state,
  myActor,
  isMyTurn,
  isReplaying,
  turnSecondsLeft,
  aimAngle,
  aimFacing,
  chargePower,
  lastPower,
  isCharging,
  muted,
  overviewZoom,
  strings,
  showLeaveConfirm,
  scoreReport,
  onMoveStep,
  onAdjustAngle,
  onUseItem,
  onTogglePow,
  onStartCharge,
  onReleaseFire,
  onSkipTurn,
  onToggleMute,
  onToggleZoom,
  onRecenter,
  onRequestLeave,
  onCancelLeave,
  onConfirmLeave,
  onRematch,
}: GunnyHudProps) {
  const holdTimerRef = useRef<number | null>(null);

  const stopHold = () => {
    if (holdTimerRef.current !== null) {
      window.clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  useEffect(() => stopHold, []);

  const startHold = (fn: () => void, intervalMs: number) => {
    stopHold();
    fn();
    holdTimerRef.current = window.setInterval(fn, intervalMs);
  };

  const activeActor = state.actors.find((a) => a.id === state.activeActorId);
  const windVal = Math.abs(state.windTenths / 10).toFixed(1);
  const windDirLabel =
    state.windTenths < 0 ? `<-- ${windVal}` : state.windTenths > 0 ? `${windVal} -->` : '0.0';

  const canAct = isMyTurn && !isReplaying && state.phase === 'playing' && Boolean(myActor?.alive);
  const danderPct = Math.min(100, Math.round(((myActor?.dander ?? 0) / GUNNY_WORLD.MAX_DANDER) * 100));
  const powReady = Boolean(myActor && myActor.dander >= GUNNY_WORLD.MAX_DANDER);
  const powActive = Boolean(myActor?.turnPowActive);
  const energyPct = myActor
    ? Math.max(0, Math.min(100, Math.round((myActor.energy / Math.max(1, myActor.maxEnergy)) * 100)))
    : 0;
  const hpPct = myActor
    ? Math.max(0, Math.min(100, Math.round((myActor.hp / Math.max(1, myActor.maxHp)) * 100)))
    : 0;
  const myWeapon = myActor ? GUNNY_WEAPONS[myActor.weaponId] : GUNNY_WEAPONS.lugach;

  return (
    <>
      {/* Top Battle Header: Exit, Wind Vane, Turn & Timer, Camera/Audio */}
      <div className="gunny-topbar">
        <button
          type="button"
          className="gunny-orb-btn"
          aria-label={strings.exitArena}
          onClick={onRequestLeave}
        >
          ✕
        </button>

        <div className="gunny-wind-pill" data-testid="gunny-wind-indicator">
          <span className="gunny-wind-eyebrow">{strings.windLabel}</span>
          <span className="gunny-wind-val">{windDirLabel}</span>
        </div>

        <div className="gunny-turn-pill" data-testid="gunny-turn-banner">
          <span className="gunny-turn-who">
            {isMyTurn ? strings.yourTurn : activeActor?.name ?? strings.enemyTurn}
          </span>
          <span className="gunny-turn-timer">
            {strings.turnLabel} {state.turnNumber} | {turnSecondsLeft}s
          </span>
        </div>

        <div className="gunny-topbar-right">
          <button
            type="button"
            className="gunny-orb-btn"
            aria-label={strings.recenterBtn}
            onClick={onToggleZoom}
            onDoubleClick={onRecenter}
          >
            {overviewZoom ? '1x' : 'ALL'}
          </button>
          <button
            type="button"
            className="gunny-orb-btn"
            aria-label={muted ? strings.unmuteBtn : strings.muteBtn}
            onClick={onToggleMute}
          >
            {muted ? '🔇' : '🔊'}
          </button>
        </div>
      </div>

      {/* Boss Telegraph / Status Alert Banner */}
      {state.telegraphBanner && (
        <div className="gunny-telegraph-banner" data-testid="gunny-boss-telegraph">
          ⚠ {state.telegraphBanner}
        </div>
      )}
      {myActor && myActor.status.sealTurns > 0 && isMyTurn && (
        <div className="gunny-telegraph-banner">{strings.sealedNotice}</div>
      )}

      {/* Bottom Thumb-Friendly Mobile Artillery Cockpit */}
      <div className="gunny-cockpit">
        {/* Compact Status & Power Gauge Bar */}
        <div className="gunny-meter-row">
          <div className="gunny-actor-mini">
            <div className="gunny-mini-bar gunny-mini-bar--hp">
              <div className="gunny-mini-fill gunny-mini-fill--hp" style={{ width: `${hpPct}%` }} />
              <span className="gunny-mini-label">
                HP {myActor?.hp ?? 0}/{myActor?.maxHp ?? 0}
              </span>
            </div>
            <div className="gunny-mini-bar gunny-mini-bar--en">
              <div className="gunny-mini-fill gunny-mini-fill--en" style={{ width: `${energyPct}%` }} />
              <span className="gunny-mini-label">
                {strings.energyLabel} {myActor?.energy ?? 0}
              </span>
            </div>
          </div>

          <div className="gunny-power-wrap" data-testid="gunny-power-gauge">
            <div className="gunny-power-header">
              <span>
                {strings.angleLabel} {aimAngle}° ({aimFacing === 1 ? 'R' : 'L'}) [{myWeapon.minAngle}-{myWeapon.maxAngle}°]
              </span>
              <strong>{Math.round(chargePower)}%</strong>
            </div>
            <div className="gunny-power-track">
              <div
                className="gunny-power-fill"
                style={{ width: `${Math.max(0, Math.min(100, chargePower))}%` }}
              />
              {lastPower !== null && (
                <div
                  className="gunny-power-last-tick"
                  style={{ left: `${Math.max(0, Math.min(100, lastPower))}%` }}
                  data-testid="gunny-prev-shot-tick"
                />
              )}
            </div>
          </div>
        </div>

        {/* Scrollable Compact 1-8 Combat + Utility Skill Bar */}
        <div className="gunny-item-dock" role="toolbar" aria-label="Battle Items">
          {GUNNY_ITEM_LIST.map((item) => {
            const isFly = item.id === 'fly';
            const remCharges = isFly ? null : item.maxCharges ? (myActor?.itemCharges[item.id] ?? 0) : null;
            const onCd = isFly && (myActor?.flyCooldown ?? 0) > 0;
            const isUsedThisTurn = Boolean(myActor?.turnItemsUsed.includes(item.id));
            const enoughEnergy = (myActor?.energy ?? 0) >= item.energyCost;
            const disabled =
              !canAct ||
              Boolean(myActor?.status.sealTurns) ||
              !enoughEnergy ||
              onCd ||
              (remCharges !== null && remCharges <= 0);
            return (
              <button
                key={item.id}
                type="button"
                className={
                  isUsedThisTurn
                    ? 'gunny-item-btn gunny-item-btn--active'
                    : item.row === 2
                      ? 'gunny-item-btn gunny-item-btn--util'
                      : 'gunny-item-btn'
                }
                disabled={disabled}
                onClick={() => onUseItem(item.id)}
                data-item-id={item.id}
              >
                <span className="gunny-item-short">{item.shortLabel}</span>
                <span className="gunny-item-cost">
                  {onCd
                    ? `CD${myActor?.flyCooldown}`
                    : remCharges !== null
                      ? `x${remCharges}`
                      : `${item.energyCost}E`}
                </span>
              </button>
            );
          })}
        </div>

        {/* Main Thumb Action Controls (>= 44x44px touch targets) */}
        <div className="gunny-thumb-row">
          <div className="gunny-dpad-cluster">
            <button
              type="button"
              className="gunny-ctrl-btn"
              disabled={!canAct}
              aria-label="Move Left"
              onPointerDown={() => canAct && startHold(() => onMoveStep(-1), 95)}
              onPointerUp={stopHold}
              onPointerLeave={stopHold}
              onPointerCancel={stopHold}
            >
              ◀
            </button>
            <button
              type="button"
              className="gunny-ctrl-btn"
              disabled={!canAct}
              aria-label="Move Right"
              onPointerDown={() => canAct && startHold(() => onMoveStep(1), 95)}
              onPointerUp={stopHold}
              onPointerLeave={stopHold}
              onPointerCancel={stopHold}
            >
              ▶
            </button>
            <button
              type="button"
              className="gunny-ctrl-btn gunny-ctrl-btn--angle"
              disabled={!canAct}
              aria-label="Angle Down"
              onPointerDown={() => canAct && startHold(() => onAdjustAngle(-1), 75)}
              onPointerUp={stopHold}
              onPointerLeave={stopHold}
              onPointerCancel={stopHold}
            >
              -1°
            </button>
            <button
              type="button"
              className="gunny-ctrl-btn gunny-ctrl-btn--angle"
              disabled={!canAct}
              aria-label="Angle Up"
              onPointerDown={() => canAct && startHold(() => onAdjustAngle(1), 75)}
              onPointerUp={stopHold}
              onPointerLeave={stopHold}
              onPointerCancel={stopHold}
            >
              +1°
            </button>
          </div>

          <div className="gunny-mid-cluster">
            <button
              type="button"
              className={
                powActive
                  ? 'gunny-pow-orb gunny-pow-orb--active'
                  : powReady
                    ? 'gunny-pow-orb gunny-pow-orb--ready'
                    : 'gunny-pow-orb'
              }
              disabled={!canAct || (!powReady && !powActive)}
              onClick={onTogglePow}
              data-testid="gunny-pow-btn"
            >
              <span className="gunny-pow-text">POW</span>
              <span className="gunny-pow-pct">{powActive ? 'ON' : `${danderPct}%`}</span>
            </button>

            <button
              type="button"
              className="gunny-skip-btn"
              disabled={!canAct}
              onClick={onSkipTurn}
              data-testid="gunny-skip-btn"
            >
              {strings.skipBtn}
            </button>
          </div>

          <button
            type="button"
            className={isCharging ? 'gunny-fire-btn gunny-fire-btn--charging' : 'gunny-fire-btn'}
            disabled={!canAct}
            data-testid="gunny-fire-btn"
            onPointerDown={(e) => {
              if (!canAct) return;
              e.currentTarget.setPointerCapture?.(e.pointerId);
              onStartCharge();
            }}
            onPointerUp={() => {
              if (isCharging) onReleaseFire();
            }}
            onPointerCancel={() => {
              if (isCharging) onReleaseFire();
            }}
          >
            <span className="gunny-fire-label">
              {isCharging ? strings.charging : strings.fireHold}
            </span>
          </button>
        </div>
      </div>

      {/* Leave Confirmation Modal */}
      {showLeaveConfirm && (
        <div className="gunny-modal-backdrop" data-testid="gunny-leave-modal">
          <div className="gunny-modal-card">
            <h3 className="gunny-modal-title">{strings.leaveTitle}</h3>
            <p className="gunny-modal-desc">{strings.leaveDesc}</p>
            <div className="gunny-modal-actions">
              <button type="button" className="gunny-btn-ghost" onClick={onCancelLeave}>
                {strings.stayBtn}
              </button>
              <button type="button" className="gunny-btn-danger" onClick={onConfirmLeave}>
                {strings.leaveBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Victory / Defeat Summary Modal */}
      {state.phase === 'finished' && scoreReport && (
        <div className="gunny-modal-backdrop" data-testid="gunny-victory-modal">
          <div className="gunny-modal-card gunny-modal-card--result">
            <div className="gunny-result-trophy">{scoreReport.won ? '🏆' : '💥'}</div>
            <h3 className="gunny-modal-title">
              {scoreReport.won ? strings.victoryTitle : strings.defeatTitle}
            </h3>
            <div className="gunny-result-grid">
              <div className="gunny-result-stat">
                <span>{strings.damageStat}</span>
                <strong>{scoreReport.damageDealt.toLocaleString('en-US')}</strong>
              </div>
              <div className="gunny-result-stat">
                <span>{strings.pitKoStat}</span>
                <strong>{scoreReport.pitKos}</strong>
              </div>
              <div className="gunny-result-stat">
                <span>{strings.scoreStat}</span>
                <strong>{scoreReport.score.toLocaleString('en-US')}</strong>
              </div>
            </div>
            <div className="gunny-modal-actions">
              <button type="button" className="gunny-btn-primary" onClick={onRematch}>
                {strings.playAgain}
              </button>
              <button type="button" className="gunny-btn-ghost" onClick={onConfirmLeave}>
                {strings.exitArena}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
