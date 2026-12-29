import { useState } from 'react';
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
  canPlayerRaiseCash,
  canSellOnTile,
  computeUnmortgageCost,
  getPlayerById,
  getPropertyLevel,
  groupHasAnyBuildings,
} from './MonopolyEngine';
import type { ActionPayload, MonopolyGameState } from './monopolyTypes';

export interface TitleDeedModalProps {
  tileIndex: number | null;
  state: MonopolyGameState;
  localPlayerId: string;
  locale: LocaleCode;
  canBuyCurrent: boolean;
  onAction: (action: ActionPayload) => void;
  onClose: () => void;
}

export function TitleDeedModal({
  tileIndex,
  state,
  localPlayerId,
  locale,
  canBuyCurrent,
  onAction,
  onClose,
}: TitleDeedModalProps) {
  if (tileIndex === null) return null;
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
              {tile.type === 'property' ? 'SỔ ĐỎ ĐỊA DANH' : tile.code}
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
              <span>Giá mua</span>
              <strong>{formatVndK(tile.price)}</strong>
            </div>
          )}
          {owner && (
            <div className="mp-deed-meta-row">
              <span>Chủ sở hữu</span>
              <strong>
                {owner.displayName} {prop?.mortgaged ? '(Đang thế chấp)' : ''}
              </strong>
            </div>
          )}
          {tile.rents && (
            <div className="mp-rent-table">
              {(['Đất trống', '1 Nhà', '2 Nhà', '3 Nhà', '4 Nhà', 'Khách Sạn'] as const).map(
                (label, idx) => {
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
                },
              )}
              {tile.houseCost && (
                <div className="mp-rent-row">
                  <span>Chi phí xây mỗi nhà / KS</span>
                  <strong>{formatVndK(tile.houseCost)}</strong>
                </div>
              )}
            </div>
          )}
          {tile.type === 'railroad' && (
            <div className="mp-rent-table">
              {[1, 2, 3, 4].map((cnt) => (
                <div key={cnt} className="mp-rent-row">
                  <span>Sở hữu {cnt} Nhà Ga</span>
                  <strong>{formatVndK(MONOPOLY_CONSTANTS.RAILROAD_RENTS[cnt - 1])}</strong>
                </div>
              ))}
            </div>
          )}
          {tile.type === 'utility' && (
            <div className="mp-rent-table">
              <div className="mp-rent-row">
                <span>Sở hữu 1 Công Ty</span>
                <strong>40K × tổng xúc xắc</strong>
              </div>
              <div className="mp-rent-row">
                <span>Sở hữu cả 2 Công Ty</span>
                <strong>100K × tổng xúc xắc</strong>
              </div>
            </div>
          )}
          {tile.mortgageValue && (
            <div className="mp-deed-meta-row">
              <span>Giá trị thế chấp / Chuộc (+10%)</span>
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
                Mua ngay ({formatVndK(tile.price ?? 0)})
              </button>
              <button
                type="button"
                className="mp-btn mp-btn--gold"
                onClick={() => {
                  onAction({ type: 'decline_property' });
                  onClose();
                }}
              >
                Đấu Giá Bắt Buộc
              </button>
            </>
          )}
          {isMine && buildCheck.ok && (
            <button
              type="button"
              className="mp-btn mp-btn--primary"
              onClick={() => onAction({ type: 'build_house', tileIndex })}
            >
              + Xây {prop.houses === 4 ? 'Khách Sạn' : 'Nhà'} ({formatVndK(tile.houseCost ?? 0)})
            </button>
          )}
          {isMine && sellCheck.ok && (
            <button
              type="button"
              className="mp-btn mp-btn--secondary"
              onClick={() => onAction({ type: 'sell_house', tileIndex })}
            >
              Bán công trình (+{formatVndK(Math.floor((tile.houseCost ?? 0) / 2))})
            </button>
          )}
          {isMine && mortCheck.ok && (
            <button
              type="button"
              className="mp-btn mp-btn--danger"
              onClick={() => onAction({ type: 'mortgage_property', tileIndex })}
            >
              Thế chấp (+{formatVndK(tile.mortgageValue ?? 0)})
            </button>
          )}
          {canUnmortgage && (
            <button
              type="button"
              className="mp-btn mp-btn--primary"
              onClick={() => onAction({ type: 'unmortgage_property', tileIndex })}
            >
              Chuộc đất (-{formatVndK(unmortCost)})
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function CardFlipModal({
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
  const isChance = drawn.card.deck === 'chance';
  const title =
    locale === 'en' ? drawn.card.titleEn : locale === 'ja' ? drawn.card.titleJa : drawn.card.titleVi;
  const text =
    locale === 'en' ? drawn.card.textEn : locale === 'ja' ? drawn.card.textJa : drawn.card.textVi;
  const player = getPlayerById(state, drawn.playerId);

  return (
    <div className="mp-modal-backdrop">
      <div className="mp-card-flip-stage">
        <div className={isChance ? 'mp-flip-card mp-flip-card--chance' : 'mp-flip-card mp-flip-card--chest'}>
          <span className="mp-flip-eyebrow">
            {isChance ? 'THẺ CƠ HỘI' : 'THẺ KHÍ VẬN'} · {player?.displayName}
          </span>
          <h3 className="mp-flip-title">{title}</h3>
          <p className="mp-flip-text">{text}</p>
          {canAcknowledge && (
            <button type="button" className="mp-btn mp-btn--primary" onClick={onAcknowledge}>
              Tiếp tục
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function AuctionModal({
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
}

export function JailModal({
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
}

export function PortfolioModal({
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
}

export function LiquidationAndTransferModal({
  state,
  localPlayerId,
  hidden = false,
  onAction,
  onOpenPortfolio,
}: {
  state: MonopolyGameState;
  localPlayerId: string;
  hidden?: boolean;
  onAction: (action: ActionPayload) => void;
  onOpenPortfolio: () => void;
}) {
  if (hidden) return null;
  if (state.phase === 'debt_resolution' && state.pendingDebt?.debtorId === localPlayerId) {
    const debt = state.pendingDebt;
    const me = getPlayerById(state, localPlayerId)!;
    const canPay = me.cash >= debt.amount;
    const canLiquidate = canPlayerRaiseCash(state, localPlayerId);

    return (
      <div className="mp-modal-backdrop">
        <div className="mp-modal-card">
          <div className="mp-modal-header">
            <div>
              <span className="mp-deed-eyebrow">THANH LÝ CÔNG NỢ</span>
              <h3 className="mp-modal-title">{debt.reason}</h3>
            </div>
          </div>
          <div className="mp-modal-body">
            <div className="mp-deed-meta-row">
              <span>Số tiền cần nộp</span>
              <strong>{formatVndK(debt.amount)}</strong>
            </div>
            <div className="mp-deed-meta-row">
              <span>Tiền mặt hiện có</span>
              <strong>{formatVndK(me.cash)}</strong>
            </div>
            {!canPay && canLiquidate && (
              <p className="mp-modal-desc">
                Hãy bán nhà hoặc thế chấp tài sản trước khi thanh toán. Không được tuyên bố phá sản khi còn tài sản có thể thanh lý!
              </p>
            )}
          </div>
          <div className="mp-modal-footer mp-modal-footer--col">
            {canPay ? (
              <button
                type="button"
                className="mp-btn mp-btn--primary"
                onClick={() => onAction({ type: 'pay_debt' })}
              >
                Thanh toán ngay ({formatVndK(debt.amount)})
              </button>
            ) : (
              <>
                {canLiquidate && (
                  <button
                    type="button"
                    className="mp-btn mp-btn--gold"
                    onClick={onOpenPortfolio}
                  >
                    Mở Sổ Đỏ để Bán Nhà / Thế Chấp
                  </button>
                )}
                <button
                  type="button"
                  className="mp-btn mp-btn--danger"
                  disabled={canLiquidate}
                  onClick={() => onAction({ type: 'declare_bankruptcy' })}
                >
                  Tuyên Bố Phá Sản
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (state.phase === 'mortgage_transfer' && state.pendingMortgageTransfers[0]?.playerId === localPlayerId) {
    const tr = state.pendingMortgageTransfers[0];
    const tile = getTileSpec(tr.tileIndex);
    const me = getPlayerById(state, localPlayerId)!;

    return (
      <div className="mp-modal-backdrop">
        <div className="mp-modal-card">
          <div className="mp-modal-header">
            <div>
              <span className="mp-deed-eyebrow">CHUYỂN NHƯỢNG ĐẤT THẾ CHẤP 10%</span>
              <h3 className="mp-modal-title">{tile.nameVi}</h3>
            </div>
          </div>
          <div className="mp-modal-body">
            <p className="mp-modal-desc">
              Bạn vừa nhận bất động sản đang thế chấp. Chọn chuộc ngay (110%) hoặc nộp 10% phí chuyển nhượng để tiếp tục giữ thế chấp.
            </p>
          </div>
          <div className="mp-modal-footer mp-modal-footer--col">
            <button
              type="button"
              className="mp-btn mp-btn--primary"
              disabled={me.cash < tr.unmortgageTotal110}
              onClick={() =>
                onAction({
                  type: 'resolve_mortgage_transfer',
                  transferId: tr.id,
                  tileIndex: tr.tileIndex,
                  choice: 'unmortgage_now',
                })
              }
            >
              Chuộc ngay 110% ({formatVndK(tr.unmortgageTotal110)})
            </button>
            <button
              type="button"
              className="mp-btn mp-btn--gold"
              onClick={() =>
                onAction({
                  type: 'resolve_mortgage_transfer',
                  transferId: tr.id,
                  tileIndex: tr.tileIndex,
                  choice: 'keep_mortgaged',
                })
              }
            >
              Nộp phí 10% & giữ thế chấp ({formatVndK(tr.transferFee10)})
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}

export function TradeModal({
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
  const others = state.players.filter((p) => !p.bankrupt && p.id !== localPlayerId);
  const [targetId, setTargetId] = useState<string>(others[0]?.id ?? '');
  const [offerCash, setOfferCash] = useState<number>(0);
  const [requestCash, setRequestCash] = useState<number>(0);
  const [offerTiles, setOfferTiles] = useState<number[]>([]);
  const [requestTiles, setRequestTiles] = useState<number[]>([]);

  // Incoming trade takes precedence
  if (state.phase === 'trade_pending' && state.activeTrade) {
    const tr = state.activeTrade;
    const fromP = getPlayerById(state, tr.fromPlayerId);
    const toP = getPlayerById(state, tr.toPlayerId);
    const isRecipient = tr.toPlayerId === localPlayerId;
    const isSender = tr.fromPlayerId === localPlayerId;
    if (!isRecipient && !isSender) return null;

    return (
      <div className="mp-modal-backdrop">
        <div className="mp-modal-card">
          <div className="mp-modal-header">
            <h3 className="mp-modal-title">Đề nghị giao dịch</h3>
          </div>
          <div className="mp-modal-body">
            <div className="mp-deed-meta-row">
              <span>{fromP?.displayName} đưa ra</span>
              <strong>
                {formatVndK(tr.offerCash)}
                {tr.offerTiles.length > 0
                  ? ` + ${tr.offerTiles.map((i) => getTileSpec(i).shortNameVi).join(', ')}`
                  : ''}
              </strong>
            </div>
            <div className="mp-deed-meta-row">
              <span>{toP?.displayName} đổi lại</span>
              <strong>
                {formatVndK(tr.requestCash)}
                {tr.requestTiles.length > 0
                  ? ` + ${tr.requestTiles.map((i) => getTileSpec(i).shortNameVi).join(', ')}`
                  : ''}
              </strong>
            </div>
          </div>
          <div className="mp-modal-footer">
            {isRecipient ? (
              <>
                <button
                  type="button"
                  className="mp-btn mp-btn--primary"
                  onClick={() => onAction({ type: 'accept_trade', tradeId: tr.id })}
                >
                  Đồng ý
                </button>
                <button
                  type="button"
                  className="mp-btn mp-btn--danger"
                  onClick={() => onAction({ type: 'reject_trade', tradeId: tr.id })}
                >
                  Từ chối
                </button>
              </>
            ) : (
              <button
                type="button"
                className="mp-btn mp-btn--secondary"
                onClick={() => onAction({ type: 'cancel_trade', tradeId: tr.id })}
              >
                Hủy đề nghị
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!open || others.length === 0) return null;
  const effectiveTarget = others.some((p) => p.id === targetId) ? targetId : others[0].id;
  const me = getPlayerById(state, localPlayerId)!;
  const target = getPlayerById(state, effectiveTarget)!;

  const isTradable = (idx: number, ownerId: string) => {
    const p = state.properties[idx];
    const spec = getTileSpec(idx);
    if (!p || p.ownerId !== ownerId) return false;
    if (spec.colorGroup && groupHasAnyBuildings(state, spec.colorGroup)) return false;
    return true;
  };
  const myTiles = OWNABLE_TILE_INDICES.filter((i) => isTradable(i, localPlayerId));
  const theirTiles = OWNABLE_TILE_INDICES.filter((i) => isTradable(i, effectiveTarget));

  const toggleIdx = (list: number[], idx: number) =>
    list.includes(idx) ? list.filter((x) => x !== idx) : [...list, idx];

  return (
    <div className="mp-modal-backdrop" onClick={onClose}>
      <div className="mp-modal-card mp-modal-card--tall" onClick={(e) => e.stopPropagation()}>
        <div className="mp-modal-header">
          <h3 className="mp-modal-title">Giao Dịch Tài Sản</h3>
          <button type="button" className="mp-modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="mp-modal-body mp-modal-scroll">
          <div className="mp-trade-targets">
            {others.map((o) => (
              <button
                key={o.id}
                type="button"
                className={
                  o.id === effectiveTarget ? 'mp-chip mp-chip--active' : 'mp-chip'
                }
                onClick={() => {
                  setTargetId(o.id);
                  setRequestTiles([]);
                }}
              >
                {o.displayName} ({formatVndK(o.cash)})
              </button>
            ))}
          </div>

          <div className="mp-trade-section">
            <span className="mp-deed-eyebrow">BẠN ĐƯA RA (Tiền: {formatVndK(offerCash)})</span>
            <input
              type="range"
              min={0}
              max={me.cash}
              step={100}
              value={Math.min(offerCash, me.cash)}
              onChange={(e) => setOfferCash(Number(e.target.value))}
            />
            <div className="mp-trade-tile-chips">
              {myTiles.map((idx) => (
                <button
                  key={idx}
                  type="button"
                  className={offerTiles.includes(idx) ? 'mp-chip mp-chip--active' : 'mp-chip'}
                  onClick={() => setOfferTiles((prev) => toggleIdx(prev, idx))}
                >
                  {getTileSpec(idx).shortNameVi}
                </button>
              ))}
            </div>
          </div>

          <div className="mp-trade-section">
            <span className="mp-deed-eyebrow">
              {target.displayName} ĐỔI LẠI (Tiền: {formatVndK(requestCash)})
            </span>
            <input
              type="range"
              min={0}
              max={target.cash}
              step={100}
              value={Math.min(requestCash, target.cash)}
              onChange={(e) => setRequestCash(Number(e.target.value))}
            />
            <div className="mp-trade-tile-chips">
              {theirTiles.map((idx) => (
                <button
                  key={idx}
                  type="button"
                  className={requestTiles.includes(idx) ? 'mp-chip mp-chip--active' : 'mp-chip'}
                  onClick={() => setRequestTiles((prev) => toggleIdx(prev, idx))}
                >
                  {getTileSpec(idx).shortNameVi}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mp-modal-footer">
          <button
            type="button"
            className="mp-btn mp-btn--primary"
            disabled={
              offerCash === 0 &&
              requestCash === 0 &&
              offerTiles.length === 0 &&
              requestTiles.length === 0
            }
            onClick={() => {
              onAction({
                type: 'propose_trade',
                toPlayerId: effectiveTarget,
                offerCash,
                requestCash,
                offerTiles,
                requestTiles,
                offerGoojf: 0,
                requestGoojf: 0,
              });
              onClose();
            }}
          >
            Gửi Đề Nghị
          </button>
        </div>
      </div>
    </div>
  );
}

export function VictorySummaryModal({
  state,
  onPlayAgain,
  onExit,
}: {
  state: MonopolyGameState;
  onPlayAgain: () => void;
  onExit: () => void;
}) {
  if (state.phase !== 'game_over') return null;
  const winner = state.standings[0];

  return (
    <div className="mp-modal-backdrop">
      <div className="mp-modal-card mp-victory-card">
        <div className="mp-victory-hero">
          <img
            src={resolveMonopolyAssetUrl('trophy-gold.webp')}
            alt=""
            className="mp-victory-trophy"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
          <span className="mp-deed-eyebrow">KẾT QUẢ CHUNG CUỘC</span>
          <h2 className="mp-victory-title">
            {winner?.displayName ?? 'Tỷ Phú'} Chiến Thắng!
          </h2>
        </div>

        <div className="mp-modal-body">
          {state.standings.map((row) => (
            <div key={row.playerId} className="mp-standing-row">
              <span className="mp-standing-rank">#{row.placement}</span>
              <div className="mp-standing-main">
                <strong>{row.displayName}</strong>
                <span>
                  Tài sản: {formatVndK(row.netWorth)} · Điểm: {row.score.toLocaleString('en-US')}
                </span>
              </div>
              <span className={row.eloDelta >= 0 ? 'mp-elo-pos' : 'mp-elo-neg'}>
                {row.eloDelta >= 0 ? `+${row.eloDelta}` : row.eloDelta} ELO
              </span>
            </div>
          ))}
        </div>

        <div className="mp-modal-footer">
          <button type="button" className="mp-btn mp-btn--primary" onClick={onPlayAgain}>
            Chơi ván mới
          </button>
          <button type="button" className="mp-btn mp-btn--secondary" onClick={onExit}>
            Về Bảng Xếp Hạng
          </button>
        </div>
      </div>
    </div>
  );
}

export function LeaveConfirmModal({
  open,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;
  return (
    <div className="mp-modal-backdrop" onClick={onCancel}>
      <div className="mp-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="mp-modal-header">
          <h3 className="mp-modal-title">Rời khỏi ván cờ?</h3>
        </div>
        <div className="mp-modal-body">
          <p className="mp-modal-desc">
            Bạn có chắc chắn muốn thoát về sảnh Mini Game không?
          </p>
        </div>
        <div className="mp-modal-footer">
          <button type="button" className="mp-btn mp-btn--secondary" onClick={onCancel}>
            Ở lại bàn cờ
          </button>
          <button type="button" className="mp-btn mp-btn--danger" onClick={onConfirm}>
            Thoát ra sảnh
          </button>
        </div>
      </div>
    </div>
  );
}

export const COLOR_GROUPS_AVAILABLE = COLOR_GROUP_ORDER;
export { getGroupTileIndices };
