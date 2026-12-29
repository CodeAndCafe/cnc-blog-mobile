import { memo } from 'react';
import type { LocaleCode } from '../../shell/shellTypes';
import './MonopolyModals.css';
import {
  COLOR_GROUP_ORDER,
  COLOR_GROUP_PALETTES,
  MONOPOLY_CONSTANTS,
  OWNABLE_TILE_INDICES,
  REGION_MONUMENT_FILE,
  formatVndK,
  getGroupTileIndices,
  getTileName,
  getTileSpec,
  resolveMonopolyAssetUrl,
} from './boardData';
import {
  canBuildOnTile,
  canMortgageTile,
  canSellOnTile,
  computeUnmortgageCost,
  getPlayerById,
  getPropertyLevel,
} from './MonopolyEngine';
import { getMonopolyStrings } from './monopolyStrings';
import type { ActionPayload, MonopolyGameState } from './monopolyTypes';

export {
  LeaveConfirmModal,
  LiquidationAndTransferModal,
  TradeModal,
  VictorySummaryModal,
} from './MonopolySecondaryModals';

export interface TitleDeedModalProps {
  tileIndex: number | null;
  state: MonopolyGameState;
  localPlayerId: string;
  locale: LocaleCode;
  canBuyCurrent: boolean;
  onAction: (action: ActionPayload) => void;
  onClose: () => void;
}

export const TitleDeedModal = memo(function TitleDeedModal({
  tileIndex,
  state,
  localPlayerId,
  locale,
  canBuyCurrent,
  onAction,
  onClose,
}: TitleDeedModalProps) {
  if (tileIndex === null) return null;
  const str = getMonopolyStrings(locale);
  const tile = getTileSpec(tileIndex);
  const prop = state.properties[tileIndex];
  const palette = tile.colorGroup ? COLOR_GROUP_PALETTES[tile.colorGroup] : null;
  const owner = prop?.ownerId ? getPlayerById(state, prop.ownerId) : null;
  const isMine = prop?.ownerId === localPlayerId;
  const me = getPlayerById(state, localPlayerId);
  const canAffordBuy = Boolean(me && tile.price && me.cash >= tile.price);
  const buildCheck = isMine ? canBuildOnTile(state, localPlayerId, tileIndex) : { ok: false };
  const sellCheck = isMine ? canSellOnTile(state, localPlayerId, tileIndex) : { ok: false };
  const mortCheck = isMine ? canMortgageTile(state, localPlayerId, tileIndex) : { ok: false };
  const unmortCost = computeUnmortgageCost(tileIndex);
  const canUnmortgage = Boolean(isMine && prop?.mortgaged && me && me.cash >= unmortCost);
  const monumentUrl = tile.region
    ? resolveMonopolyAssetUrl(REGION_MONUMENT_FILE[tile.region])
    : null;

  return (
    <div className="mp-modal-backdrop" onClick={onClose}>
      <div className="mp-modal-card mp-deed-card" onClick={(e) => e.stopPropagation()}>
        <div
          className="mp-deed-header"
          style={{
            backgroundColor: palette ? palette.hex : '#1f3b2e',
            color: palette ? palette.textHex : '#ffffff',
          }}
        >
          <div className="mp-deed-header-text">
            <span className="mp-deed-eyebrow">
              {tile.type === 'property' ? str.deedEyebrow : tile.code}
            </span>
            <h3 className="mp-deed-title">{getTileName(tile, locale)}</h3>
          </div>
          <button type="button" className="mp-modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        {monumentUrl && (
          <img
            src={monumentUrl}
            alt=""
            className="mp-deed-banner"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
        )}

        <div className="mp-modal-body">
          {tile.price && (
            <div className="mp-deed-meta-row">
              <span>{str.deedBuyPrice}</span>
              <strong>{formatVndK(tile.price)}</strong>
            </div>
          )}
          {owner && (
            <div className="mp-deed-meta-row">
              <span>{str.deedOwner}</span>
              <strong>
                {owner.displayName} {prop?.mortgaged ? str.deedMortgagedTag : ''}
              </strong>
            </div>
          )}
          {tile.rents && (
            <div className="mp-rent-table">
              {str.deedRentRows.map((label, idx) => {
                const active = prop && !prop.mortgaged && getPropertyLevel(prop) === idx;
                return (
                  <div
                    key={label}
                    className={active ? 'mp-rent-row mp-rent-row--active' : 'mp-rent-row'}
                  >
                    <span>{label}</span>
                    <strong>{formatVndK(tile.rents![idx])}</strong>
                  </div>
                );
              })}
              {tile.houseCost && (
                <div className="mp-rent-row">
                  <span>{str.deedBuildCost}</span>
                  <strong>{formatVndK(tile.houseCost)}</strong>
                </div>
              )}
            </div>
          )}
          {tile.type === 'railroad' && (
            <div className="mp-rent-table">
              {[1, 2, 3, 4].map((cnt) => (
                <div key={cnt} className="mp-rent-row">
                  <span>
                    {str.deedRailroadPrefix} {cnt} {str.deedRailroadSuffix}
                  </span>
                  <strong>{formatVndK(MONOPOLY_CONSTANTS.RAILROAD_RENTS[cnt - 1])}</strong>
                </div>
              ))}
            </div>
          )}
          {tile.type === 'utility' && (
            <div className="mp-rent-table">
              <div className="mp-rent-row">
                <span>{str.deedUtilityOne}</span>
                <strong>{str.deedUtilityOneFormula}</strong>
              </div>
              <div className="mp-rent-row">
                <span>{str.deedUtilityBoth}</span>
                <strong>{str.deedUtilityBothFormula}</strong>
              </div>
            </div>
          )}
          {tile.mortgageValue && (
            <div className="mp-deed-meta-row">
              <span>{str.deedMortgageLabel}</span>
              <strong>
                {formatVndK(tile.mortgageValue)} / {formatVndK(unmortCost)}
              </strong>
            </div>
          )}
        </div>

        <div className="mp-modal-footer">
          {canBuyCurrent && (
            <>
              <button
                type="button"
                className="mp-btn mp-btn--primary"
                disabled={!canAffordBuy}
                onClick={() => {
                  onAction({ type: 'buy_property' });
                  onClose();
                }}
              >
                {str.deedBuyNow} ({formatVndK(tile.price ?? 0)})
              </button>
              <button
                type="button"
                className="mp-btn mp-btn--gold"
                onClick={() => {
                  onAction({ type: 'decline_property' });
                  onClose();
                }}
              >
                {str.deedMandatoryAuction}
              </button>
            </>
          )}
          {isMine && buildCheck.ok && (
            <button
              type="button"
              className="mp-btn mp-btn--primary"
              onClick={() => onAction({ type: 'build_house', tileIndex })}
            >
              {prop.houses === 4 ? str.deedBuildHotel : str.deedBuildHouse} (
              {formatVndK(tile.houseCost ?? 0)})
            </button>
          )}
          {isMine && sellCheck.ok && (
            <button
              type="button"
              className="mp-btn mp-btn--secondary"
              onClick={() => onAction({ type: 'sell_house', tileIndex })}
            >
              {str.deedSellBuilding} (+{formatVndK(Math.floor((tile.houseCost ?? 0) / 2))})
            </button>
          )}
          {isMine && mortCheck.ok && (
            <button
              type="button"
              className="mp-btn mp-btn--danger"
              onClick={() => onAction({ type: 'mortgage_property', tileIndex })}
            >
              {str.deedMortgageBtn} (+{formatVndK(tile.mortgageValue ?? 0)})
            </button>
          )}
          {canUnmortgage && (
            <button
              type="button"
              className="mp-btn mp-btn--primary"
              onClick={() => onAction({ type: 'unmortgage_property', tileIndex })}
            >
              {str.deedUnmortgageBtn} (-{formatVndK(unmortCost)})
            </button>
          )}
        </div>
      </div>
    </div>
  );
});

export const CardFlipModal = memo(function CardFlipModal({
  state,
  locale,
  canAcknowledge,
  onAcknowledge,
}: {
  state: MonopolyGameState;
  locale: LocaleCode;
  canAcknowledge: boolean;
  onAcknowledge: () => void;
}) {
  const drawn = state.lastDrawnCard;
  if (state.phase !== 'card_reveal' || !drawn) return null;
  const str = getMonopolyStrings(locale);
  const isChance = drawn.card.deck === 'chance';
  const title =
    locale === 'en' ? drawn.card.titleEn : locale === 'ja' ? drawn.card.titleJa : drawn.card.titleVi;
  const text =
    locale === 'en' ? drawn.card.textEn : locale === 'ja' ? drawn.card.textJa : drawn.card.textVi;
  const player = getPlayerById(state, drawn.playerId);
  const backImg = resolveMonopolyAssetUrl(isChance ? 'deck-chance.webp' : 'deck-chest.webp');

  return (
    <div className="mp-modal-backdrop">
      <div className="mp-card-flip-stage">
        <div
          key={`${drawn.card.id}-${drawn.playerId}`}
          className="mp-flip-card-3d"
        >
          {/* Back Face: authentic deck-chance.webp / deck-chest.webp artwork */}
          <div
            className={
              isChance
                ? 'mp-flip-face mp-flip-face--back mp-flip-card--chance'
                : 'mp-flip-face mp-flip-face--back mp-flip-card--chest'
            }
            aria-hidden="true"
          >
            <img
              src={backImg}
              alt=""
              className="mp-flip-back-art"
              decoding="async"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
            <span className="mp-flip-back-badge">
              {isChance ? str.deckChance : str.deckChest}
            </span>
          </div>

          {/* Front Face: revealed card details */}
          <div
            className={
              isChance
                ? 'mp-flip-face mp-flip-face--front mp-flip-card mp-flip-card--chance'
                : 'mp-flip-face mp-flip-face--front mp-flip-card mp-flip-card--chest'
            }
          >
            <span className="mp-flip-eyebrow">
              {isChance ? str.cardChanceEyebrow : str.cardChestEyebrow} · {player?.displayName}
            </span>
            <h3 className="mp-flip-title">{title}</h3>
            <p className="mp-flip-text">{text}</p>
            {canAcknowledge && (
              <button type="button" className="mp-btn mp-btn--primary" onClick={onAcknowledge}>
                {str.cardContinue}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

export const AuctionModal = memo(function AuctionModal({
  state,
  localPlayerId,
  locale,
  onAction,
}: {
  state: MonopolyGameState;
  localPlayerId: string;
  locale: LocaleCode;
  onAction: (action: ActionPayload) => void;
}) {
  const auc = state.activeAuction;
  if (state.phase !== 'auction' || !auc) return null;
  const tile = getTileSpec(auc.tileIndex);
  const isMyTurn = auc.currentBidderId === localPlayerId;
  const me = getPlayerById(state, localPlayerId);
  const highest = auc.highestBidderId ? getPlayerById(state, auc.highestBidderId) : null;
  const curBidder = auc.currentBidderId ? getPlayerById(state, auc.currentBidderId) : null;

  return (
    <div className="mp-modal-backdrop">
      <div className="mp-modal-card">
        <div className="mp-modal-header">
          <div>
            <span className="mp-deed-eyebrow">ĐẤU GIÁ BẮT BUỘC</span>
            <h3 className="mp-modal-title">{getTileName(tile, locale)}</h3>
          </div>
          <span className="mp-bid-badge">
            {auc.currentBid > 0 ? formatVndK(auc.currentBid) : 'Khởi điểm 10K'}
          </span>
        </div>

        <div className="mp-modal-body">
          <div className="mp-deed-meta-row">
            <span>Giá niêm yết</span>
            <strong>{formatVndK(tile.price ?? 0)}</strong>
          </div>
          <div className="mp-deed-meta-row">
            <span>Người dẫn đầu</span>
            <strong>{highest ? highest.displayName : 'Chưa có ai trả giá'}</strong>
          </div>
          <div className="mp-deed-meta-row">
            <span>Đang chờ lượt trả giá</span>
            <strong>{curBidder?.displayName ?? ''}</strong>
          </div>

          {isMyTurn && me && (
            <div className="mp-bid-chips">
              {[0, 50, 100, 250, 500].map((extra) => {
                const amount = auc.minNextBid + extra;
                const disabled = me.cash < amount;
                return (
                  <button
                    key={extra}
                    type="button"
                    className="mp-btn mp-btn--gold mp-bid-chip"
                    disabled={disabled}
                    onClick={() => onAction({ type: 'auction_bid', amount })}
                  >
                    {formatVndK(amount)}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="mp-modal-footer">
          {isMyTurn ? (
            <button
              type="button"
              className="mp-btn mp-btn--danger"
              onClick={() => onAction({ type: 'auction_pass' })}
            >
              Bỏ lượt đấu giá
            </button>
          ) : (
            <span className="mp-waiting-note">Đang chờ {curBidder?.displayName}...</span>
          )}
        </div>
      </div>
    </div>
  );
});

export const JailModal = memo(function JailModal({
  state,
  localPlayerId,
  onAction,
}: {
  state: MonopolyGameState;
  localPlayerId: string;
  onAction: (action: ActionPayload) => void;
}) {
  const cur = state.players[state.currentPlayerIndex];
  if (state.phase !== 'jail_decision' || cur?.id !== localPlayerId) return null;

  return (
    <div className="mp-modal-backdrop">
      <div className="mp-modal-card">
        <div className="mp-modal-header">
          <div>
            <span className="mp-deed-eyebrow">NHÀ TÙ · LƯỢT {cur.jailTurns + 1}/3</span>
            <h3 className="mp-modal-title">Chọn cách ra Tù</h3>
          </div>
        </div>
        <div className="mp-modal-body">
          <p className="mp-modal-desc">
            Trong Tù bạn vẫn được thu tiền thuê, tham gia đấu giá, giao dịch và xây dựng bình thường.
          </p>
        </div>
        <div className="mp-modal-footer mp-modal-footer--col">
          <button
            type="button"
            className="mp-btn mp-btn--primary"
            onClick={() => onAction({ type: 'roll_jail_doubles' })}
          >
            Tung xúc xắc tìm Đôi ra Tù
          </button>
          <button
            type="button"
            className="mp-btn mp-btn--gold"
            disabled={cur.cash < MONOPOLY_CONSTANTS.JAIL_BAIL}
            onClick={() => onAction({ type: 'pay_jail_bail' })}
          >
            Nộp bảo lãnh 500K
          </button>
          {cur.goojfCards.length > 0 && (
            <button
              type="button"
              className="mp-btn mp-btn--secondary"
              onClick={() => onAction({ type: 'use_jail_card' })}
            >
              Dùng Thẻ Ra Tù Miễn Phí ({cur.goojfCards.length})
            </button>
          )}
        </div>
      </div>
    </div>
  );
});

export const PortfolioModal = memo(function PortfolioModal({
  open,
  state,
  localPlayerId,
  onAction,
  onClose,
}: {
  open: boolean;
  state: MonopolyGameState;
  localPlayerId: string;
  onAction: (action: ActionPayload) => void;
  onClose: () => void;
}) {
  if (!open) return null;
  const me = getPlayerById(state, localPlayerId);
  const myIndices = OWNABLE_TILE_INDICES.filter((idx) => state.properties[idx]?.ownerId === localPlayerId);

  return (
    <div className="mp-modal-backdrop" onClick={onClose}>
      <div className="mp-modal-card mp-modal-card--tall" onClick={(e) => e.stopPropagation()}>
        <div className="mp-modal-header">
          <div>
            <span className="mp-deed-eyebrow">
              KHO NGÂN HÀNG: {state.bankHousesRemaining}/32 NHÀ · {state.bankHotelsRemaining}/12 KS
            </span>
            <h3 className="mp-modal-title">Sổ Đỏ & Xây Dựng ({myIndices.length})</h3>
          </div>
          <button type="button" className="mp-modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="mp-modal-body mp-modal-scroll">
          {myIndices.length === 0 ? (
            <p className="mp-modal-desc">Bạn chưa sở hữu bất động sản nào.</p>
          ) : (
            myIndices.map((idx) => {
              const tile = getTileSpec(idx);
              const prop = state.properties[idx];
              const palette = tile.colorGroup ? COLOR_GROUP_PALETTES[tile.colorGroup] : null;
              const buildOk = canBuildOnTile(state, localPlayerId, idx).ok;
              const sellOk = canSellOnTile(state, localPlayerId, idx).ok;
              const mortOk = canMortgageTile(state, localPlayerId, idx).ok;
              const unmortCost = computeUnmortgageCost(idx);
              const unmortOk = Boolean(prop.mortgaged && me && me.cash >= unmortCost);
              const lvl = getPropertyLevel(prop);

              return (
                <div key={idx} className="mp-portfolio-row">
                  <span
                    className="mp-portfolio-swatch"
                    style={{ backgroundColor: palette?.hex ?? '#64748b' }}
                  />
                  <div className="mp-portfolio-info">
                    <strong>{tile.nameVi}</strong>
                    <span>
                      {prop.mortgaged
                        ? 'Đang thế chấp'
                        : lvl === 5
                          ? 'Khách Sạn'
                          : lvl > 0
                            ? `${lvl} Nhà`
                            : 'Đất trống'}
                    </span>
                  </div>
                  <div className="mp-portfolio-btns">
                    {buildOk && (
                      <button
                        type="button"
                        className="mp-mini-action mp-mini-action--primary"
                        onClick={() => onAction({ type: 'build_house', tileIndex: idx })}
                      >
                        +Nhà
                      </button>
                    )}
                    {sellOk && (
                      <button
                        type="button"
                        className="mp-mini-action"
                        onClick={() => onAction({ type: 'sell_house', tileIndex: idx })}
                      >
                        -Nhà
                      </button>
                    )}
                    {mortOk && (
                      <button
                        type="button"
                        className="mp-mini-action mp-mini-action--danger"
                        onClick={() => onAction({ type: 'mortgage_property', tileIndex: idx })}
                      >
                        Thế chấp
                      </button>
                    )}
                    {unmortOk && (
                      <button
                        type="button"
                        className="mp-mini-action mp-mini-action--primary"
                        onClick={() => onAction({ type: 'unmortgage_property', tileIndex: idx })}
                      >
                        Chuộc
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
});

export const COLOR_GROUPS_AVAILABLE = COLOR_GROUP_ORDER;
export { getGroupTileIndices };
