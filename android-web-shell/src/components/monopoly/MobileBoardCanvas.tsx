import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { LocaleCode } from '../../shell/shellTypes';
import {
  BOARD_TILES,
  COLOR_GROUP_PALETTES,
  PLAYER_COLORS,
  TOKEN_BY_ID,
  formatVndK,
  getTileName,
  resolveMonopolyAssetUrl,
} from './boardData';
import { Dice3DMini } from './Dice3DMini';
import type { MonopolyGameState, PlayerState, PropertyState } from './monopolyTypes';

export interface MobileBoardCanvasProps {
  state: MonopolyGameState;
  locale: LocaleCode;
  selectedTileIndex: number | null;
  onSelectTile: (tileIndex: number) => void;
  isRollingDice: boolean;
  canQuickRoll: boolean;
  onQuickRoll: () => void;
  perspective25d: boolean;
  zoomed: boolean;
}

/** Maps Monopoly tile index 0..39 to 1-indexed CSS grid row/col on an 11x11 board. */
function getTileGridPos(index: number): { row: number; col: number; side: 'bottom' | 'left' | 'top' | 'right' | 'corner' } {
  if (index === 0) return { row: 11, col: 11, side: 'corner' };
  if (index < 10) return { row: 11, col: 11 - index, side: 'bottom' };
  if (index === 10) return { row: 11, col: 1, side: 'corner' };
  if (index < 20) return { row: 11 - (index - 10), col: 1, side: 'left' };
  if (index === 20) return { row: 1, col: 1, side: 'corner' };
  if (index < 30) return { row: 1, col: 1 + (index - 20), side: 'top' };
  if (index === 30) return { row: 1, col: 11, side: 'corner' };
  return { row: 1 + (index - 30), col: 11, side: 'right' };
}

/** Normalized center (0..100%) on the 11x11 board (corner=1.5fr, side=1fr => total=12fr). */
function getTileCenterPercent(index: number, inJail: boolean): { x: number; y: number } {
  const { row, col } = getTileGridPos(index);
  const trackCenter = (idx1: number): number => {
    if (idx1 === 1) return 0.75 / 12;
    if (idx1 === 11) return 11.25 / 12;
    return (1.5 + (idx1 - 2) + 0.5) / 12;
  };
  let x = trackCenter(col) * 100;
  let y = trackCenter(row) * 100;
  if (index === 10) {
    // Separate Jailed tokens inside the barred inner cell vs Just Visiting along outer L-lane
    if (inJail) {
      x += 2.2;
      y -= 2.2;
    } else {
      x -= 2.4;
      y += 2.4;
    }
  }
  return { x, y };
}

function BuildingSprites({ prop }: { prop: PropertyState }) {
  if (prop.hotel) {
    return (
      <span className="mp-bldg-row" aria-label="Hotel">
        <span className="mp-hotel-sprite" />
      </span>
    );
  }
  if (prop.houses <= 0) return null;
  return (
    <span className="mp-bldg-row" aria-label={`${prop.houses} houses`}>
      {Array.from({ length: prop.houses }, (_, idx) => (
        <span key={idx} className="mp-house-sprite" />
      ))}
    </span>
  );
}

export function MobileBoardCanvas({
  state,
  locale,
  selectedTileIndex,
  onSelectTile,
  isRollingDice,
  canQuickRoll,
  onQuickRoll,
  perspective25d,
  zoomed,
}: MobileBoardCanvasProps) {
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [hoppingIds, setHoppingIds] = useState<Record<string, boolean>>({});
  const [floatFx, setFloatFx] = useState<Array<{ id: number; text: string; tone: 'gain' | 'loss' | 'gold' }>>([]);

  const prevPosRef = useRef<Record<string, number>>({});
  const lastEventSeqRef = useRef<number>(0);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number } | null>(null);

  const playerColorById = useMemo(() => {
    const map = new Map<string, string>();
    state.players.forEach((p, idx) => {
      map.set(p.id, PLAYER_COLORS[idx % PLAYER_COLORS.length]);
    });
    return map;
  }, [state.players]);

  // Trigger parabolic hop animation whenever a player moves to a new tile
  useEffect(() => {
    const moved: string[] = [];
    for (const p of state.players) {
      const prev = prevPosRef.current[p.id];
      if (prev !== undefined && prev !== p.position) {
        moved.push(p.id);
      }
      prevPosRef.current[p.id] = p.position;
    }
    if (moved.length === 0) return;
    setHoppingIds((prev) => {
      const next = { ...prev };
      for (const id of moved) next[id] = true;
      return next;
    });
    const timer = window.setTimeout(() => {
      setHoppingIds((prev) => {
        const next = { ...prev };
        for (const id of moved) delete next[id];
        return next;
      });
    }, 460);
    return () => window.clearTimeout(timer);
  }, [state.players]);

  // Trigger floating FX badges on notable recent events
  useEffect(() => {
    const latest = state.events[state.events.length - 1];
    if (!latest || latest.seq <= lastEventSeqRef.current) return;
    lastEventSeqRef.current = latest.seq;
    let fx: { id: number; text: string; tone: 'gain' | 'loss' | 'gold' } | null = null;
    if (latest.type === 'passed_go' && latest.amount) {
      fx = { id: latest.seq, text: `+${formatVndK(latest.amount)}`, tone: 'gain' };
    } else if (latest.type === 'rent_paid' && latest.amount) {
      fx = { id: latest.seq, text: `-${formatVndK(latest.amount)}`, tone: 'loss' };
    } else if (latest.type === 'tax_paid' && latest.amount) {
      fx = { id: latest.seq, text: `-${formatVndK(latest.amount)}`, tone: 'loss' };
    } else if (latest.type === 'dice_rolled' && latest.dice && latest.dice[0] === latest.dice[1]) {
      fx = { id: latest.seq, text: locale === 'en' ? 'DOUBLES!' : 'TUNG ĐÔI!', tone: 'gold' };
    } else if (latest.type === 'sent_to_jail') {
      fx = { id: latest.seq, text: locale === 'en' ? 'JAIL!' : 'VÀO TÙ!', tone: 'loss' };
    }
    if (!fx) return;
    setFloatFx((prev) => [...prev.slice(-2), fx!]);
    const timer = window.setTimeout(() => {
      setFloatFx((prev) => prev.filter((item) => item.id !== fx!.id));
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [state.events, locale]);

  // Group active tokens per tile so multiple tokens never collide
  const tokenSlots = useMemo(() => {
    const groups = new Map<string, PlayerState[]>();
    for (const p of state.players) {
      if (p.bankrupt) continue;
      const key = `${p.position}-${p.inJail ? 'j' : 'v'}`;
      const list = groups.get(key) ?? [];
      list.push(p);
      groups.set(key, list);
    }
    const result: Array<{ player: PlayerState; x: number; y: number; color: string }> = [];
    for (const list of groups.values()) {
      list.forEach((p, idx) => {
        const base = getTileCenterPercent(p.position, p.inJail);
        const offsetX = list.length > 1 ? ((idx % 2 === 0 ? -1 : 1) * 1.45) : 0;
        const offsetY = list.length > 2 ? ((idx < 2 ? -1 : 1) * 1.45) : 0;
        result.push({
          player: p,
          x: base.x + offsetX,
          y: base.y + offsetY,
          color: playerColorById.get(p.id) ?? '#0071e3',
        });
      });
    }
    return result;
  }, [state.players, playerColorById]);

  const activePlayer = state.players[state.currentPlayerIndex];

  useEffect(() => {
    if (!zoomed) {
      setPan({ x: 0, y: 0 });
      return;
    }
    if (activePlayer) {
      const c = getTileCenterPercent(activePlayer.position, activePlayer.inJail);
      setPan({ x: (50 - c.x) * 2.1, y: (50 - c.y) * 2.1 });
    }
  }, [zoomed]);

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!zoomed) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current?.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setPan({
      x: Math.max(-140, Math.min(140, dragRef.current.origX + dx)),
      y: Math.max(-140, Math.min(140, dragRef.current.origY + dy)),
    });
  };

  const handlePointerUp = () => {
    if (dragRef.current) dragRef.current.active = false;
  };

  const markImgFailed = (key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  const boardTransform = zoomed
    ? `translate(${pan.x}px, ${pan.y}px) scale(1.68)`
    : perspective25d
      ? 'perspective(1100px) rotateX(11deg)'
      : 'none';

  return (
    <div
      className="mp-board-viewport"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <div className="mp-board-frame" style={{ transform: boardTransform }}>
        <div className="mp-board-grid">
          {BOARD_TILES.map((tile) => {
            const { row, col, side } = getTileGridPos(tile.index);
            const prop = state.properties[tile.index];
            const ownerColor = prop?.ownerId ? playerColorById.get(prop.ownerId) : undefined;
            const palette = tile.colorGroup ? COLOR_GROUP_PALETTES[tile.colorGroup] : undefined;
            const isSelected = selectedTileIndex === tile.index;
            const isCurrentPos = activePlayer && !activePlayer.bankrupt && activePlayer.position === tile.index;
            const artUrl = tile.artworkFile ? resolveMonopolyAssetUrl(tile.artworkFile) : null;
            const imgFailed = Boolean(failedImages[`tile-${tile.index}`]);

            return (
              <button
                key={tile.index}
                type="button"
                className={[
                  'mp-tile',
                  `mp-tile--${side}`,
                  `mp-tile--${tile.type}`,
                  isSelected ? 'mp-tile--selected' : '',
                  isCurrentPos ? 'mp-tile--active' : '',
                  prop?.mortgaged ? 'mp-tile--mortgaged' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={{
                  gridRow: row,
                  gridColumn: col,
                  ...(ownerColor ? { boxShadow: `inset 0 0 0 2px ${ownerColor}` } : {}),
                }}
                onClick={() => onSelectTile(tile.index)}
                aria-label={getTileName(tile, locale)}
              >
                {palette && (
                  <span
                    className={`mp-tile-band mp-tile-band--${side}`}
                    style={{ backgroundColor: palette.hex }}
                  >
                    {prop && <BuildingSprites prop={prop} />}
                  </span>
                )}

                <span className="mp-tile-inner">
                  {artUrl && !imgFailed && (
                    <img
                      src={artUrl}
                      alt=""
                      className="mp-tile-art"
                      loading="lazy"
                      onError={() => markImgFailed(`tile-${tile.index}`)}
                    />
                  )}
                  <span className="mp-tile-name">{tile.shortNameVi}</span>
                  {tile.price ? (
                    <span className="mp-tile-price">{formatVndK(tile.price)}</span>
                  ) : tile.taxAmount ? (
                    <span className="mp-tile-price mp-tile-price--tax">
                      -{formatVndK(tile.taxAmount)}
                    </span>
                  ) : null}
                </span>

                {prop?.mortgaged && (
                  <span className="mp-mortgage-seal">THẾ CHẤP</span>
                )}

                {ownerColor && (
                  <span
                    className="mp-owner-dot"
                    style={{ backgroundColor: ownerColor }}
                  />
                )}
              </button>
            );
          })}

          {/* Center Luxury Vietnamese Medallion Arena */}
          <div className="mp-board-center">
            {!failedImages['center'] && (
              <img
                src={resolveMonopolyAssetUrl('board-center.webp')}
                alt=""
                className="mp-center-bg"
                onError={() => markImgFailed('center')}
              />
            )}
            <div className="mp-center-scrim" />

            <div className="mp-center-content">
              <div className="mp-center-supply-bar">
                <span className="mp-supply-pill">
                  Nhà: {state.bankHousesRemaining}/32
                </span>
                <span className="mp-supply-pill">
                  KS: {state.bankHotelsRemaining}/12
                </span>
                {state.rules.freeParkingPot && (
                  <span className="mp-supply-pill mp-supply-pill--pot">
                    Quỹ: {formatVndK(state.freeParkingPot)}
                  </span>
                )}
              </div>

              <div className="mp-center-decks">
                <div className="mp-deck-card mp-deck-card--chance">
                  {!failedImages['deck-ch'] ? (
                    <img
                      src={resolveMonopolyAssetUrl('deck-chance.webp')}
                      alt="Cơ Hội"
                      className="mp-deck-img"
                      onError={() => markImgFailed('deck-ch')}
                    />
                  ) : (
                    <span>CƠ HỘI</span>
                  )}
                </div>

                <div className="mp-center-title-crest">
                  <span className="mp-crest-eyebrow">VIỆT NAM 40 Ô</span>
                  <span className="mp-crest-title">AI LÀ TỶ PHÚ?</span>
                </div>

                <div className="mp-deck-card mp-deck-card--chest">
                  {!failedImages['deck-cc'] ? (
                    <img
                      src={resolveMonopolyAssetUrl('deck-chest.webp')}
                      alt="Khí Vận"
                      className="mp-deck-img"
                      onError={() => markImgFailed('deck-cc')}
                    />
                  ) : (
                    <span>KHÍ VẬN</span>
                  )}
                </div>
              </div>

              <Dice3DMini
                dice={state.lastDice ?? [3, 4]}
                rolling={isRollingDice}
                isDoubles={state.lastDiceWasDoubles}
                canRoll={canQuickRoll}
                onTapRoll={onQuickRoll}
              />

              <div className="mp-center-monuments">
                {(['monument-north.webp', 'monument-central.webp', 'monument-south.webp'] as const).map(
                  (file) =>
                    !failedImages[file] ? (
                      <img
                        key={file}
                        src={resolveMonopolyAssetUrl(file)}
                        alt=""
                        className="mp-monument-thumb"
                        onError={() => markImgFailed(file)}
                      />
                    ) : null,
                )}
              </div>
            </div>
          </div>

          {/* Collectible Parabolic Hopping Player Tokens Layer */}
          <div className="mp-tokens-layer" aria-hidden="true">
            {tokenSlots.map(({ player, x, y, color }) => {
              const spec = TOKEN_BY_ID[player.tokenId];
              const isTurn = activePlayer?.id === player.id;
              const isHopping = Boolean(hoppingIds[player.id]);
              const imgFailed = Boolean(failedImages[`tok-${spec.id}`]);
              return (
                <div
                  key={player.id}
                  className={[
                    'mp-token-pin',
                    isTurn ? 'mp-token-pin--turn' : '',
                    isHopping ? 'mp-token-pin--hop' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{
                    left: `${x}%`,
                    top: `${y}%`,
                    borderColor: color,
                  }}
                >
                  {!imgFailed ? (
                    <img
                      src={resolveMonopolyAssetUrl(spec.artworkFile)}
                      alt={spec.nameVi}
                      className="mp-token-pin-img"
                      onError={() => markImgFailed(`tok-${spec.id}`)}
                    />
                  ) : (
                    <span className="mp-token-pin-fallback" style={{ backgroundColor: color }}>
                      {spec.symbol}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Animated Floating Event FX */}
          {floatFx.length > 0 && (
            <div className="mp-fx-layer" aria-hidden="true">
              {floatFx.map((fx) => (
                <span key={fx.id} className={`mp-fx-pop mp-fx-pop--${fx.tone}`}>
                  {fx.text}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
