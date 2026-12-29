import { memo, useEffect, useRef, useState } from 'react';
import { TOKEN_BY_ID, formatVndK, resolveMonopolyAssetUrl } from './boardData';
import type { PlayerState } from './monopolyTypes';

export type BoardCameraMode = '3d' | '2.5d' | '2d';

export const CAMERA_MODE_STORAGE_KEY = 'cnc_monopoly_cam_mode';

export function readPersistedCameraMode(): BoardCameraMode {
  try {
    const raw = window.localStorage.getItem(CAMERA_MODE_STORAGE_KEY);
    if (raw === '3d' || raw === '2.5d' || raw === '2d') return raw;
  } catch {
    // Ignore restricted WebView storage
  }
  return '2.5d';
}

export function savePersistedCameraMode(mode: BoardCameraMode): void {
  try {
    window.localStorage.setItem(CAMERA_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore restricted WebView storage
  }
}

export interface PlayerWealthChipProps {
  player: PlayerState;
  color: string;
  isTurn: boolean;
  propCount: number;
  inJailSuffix: string;
  bankruptLabel: string;
  tilesUnit: string;
  goojfLabel?: string;
}

/**
 * Memoized player HUD chip with rAF rolling cash count-up (zero React setState per frame)
 * and transient +2.000K / -1.400K floating delta pills.
 */
export const PlayerWealthChip = memo(function PlayerWealthChip({
  player,
  color,
  isTurn,
  propCount,
  inJailSuffix,
  bankruptLabel,
  tilesUnit,
  goojfLabel = 'Miễn Tù',
}: PlayerWealthChipProps) {
  const cashSpanRef = useRef<HTMLSpanElement | null>(null);
  const prevCashRef = useRef<number>(player.cash);
  const rafRef = useRef<number | null>(null);
  const [deltaPill, setDeltaPill] = useState<{ id: number; amount: number } | null>(null);
  const deltaIdRef = useRef<number>(0);

  useEffect(() => {
    const from = prevCashRef.current;
    const to = player.cash;
    if (from === to) return;
    prevCashRef.current = to;
    const diff = to - from;

    deltaIdRef.current += 1;
    const id = deltaIdRef.current;
    setDeltaPill({ id, amount: diff });
    const clearTimer = window.setTimeout(() => {
      setDeltaPill((cur) => (cur?.id === id ? null : cur));
    }, 1350);

    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || !cashSpanRef.current) {
      if (cashSpanRef.current) {
        cashSpanRef.current.textContent = formatVndK(to);
      }
      return () => window.clearTimeout(clearTimer);
    }

    const startMs = performance.now();
    const durMs = 380;
    const tick = (now: number) => {
      const t = Math.min(1, (now - startMs) / durMs);
      const ease = 1 - (1 - t) * (1 - t) * (1 - t);
      const curVal = Math.round(from + diff * ease);
      if (cashSpanRef.current) {
        cashSpanRef.current.textContent = formatVndK(curVal);
      }
      if (t < 1 && !document.hidden) {
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
        if (cashSpanRef.current) {
          cashSpanRef.current.textContent = formatVndK(to);
        }
      }
    };
    if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    rafRef.current = window.requestAnimationFrame(tick);

    return () => {
      window.clearTimeout(clearTimer);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [player.cash]);

  const tok = TOKEN_BY_ID[player.tokenId];

  return (
    <div
      className={[
        'mp-player-chip',
        isTurn ? 'mp-player-chip--turn' : '',
        player.bankrupt ? 'mp-player-chip--bankrupt' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{ borderColor: isTurn ? color : 'transparent' }}
    >
      <span className="mp-player-dot" style={{ backgroundColor: color }}>
        <img
          src={resolveMonopolyAssetUrl(tok.artworkFile)}
          alt=""
          className="mp-player-tok-img"
          decoding="async"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
      </span>
      <div className="mp-player-chip-text">
        <span className="mp-player-name-row">
          <span className="mp-player-name">
            {player.displayName}
            {player.inJail ? inJailSuffix : ''}
          </span>
          {player.goojfCards.length > 0 && !player.bankrupt && (
            <span
              className="mp-goojf-badge"
              title={`${goojfLabel} x${player.goojfCards.length}`}
              aria-label={`${goojfLabel} x${player.goojfCards.length}`}
            >
              🔑{player.goojfCards.length > 1 ? `x${player.goojfCards.length}` : ''}
            </span>
          )}
        </span>
        <span className="mp-player-cash">
          {player.bankrupt ? (
            bankruptLabel
          ) : (
            <>
              <span ref={cashSpanRef}>{formatVndK(player.cash)}</span> · {propCount} {tilesUnit}
            </>
          )}
        </span>
      </div>
      {deltaPill && (
        <span
          key={deltaPill.id}
          className={
            deltaPill.amount >= 0
              ? 'mp-cash-delta mp-cash-delta--gain'
              : 'mp-cash-delta mp-cash-delta--loss'
          }
        >
          {deltaPill.amount >= 0 ? `+${formatVndK(deltaPill.amount)}` : formatVndK(deltaPill.amount)}
        </span>
      )}
    </div>
  );
});
