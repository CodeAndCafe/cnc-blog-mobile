import { memo, useState } from 'react';
import type { LocaleCode } from '../../shell/shellTypes';
import {
  OWNABLE_TILE_INDICES,
  formatVndK,
  getTileSpec,
  resolveMonopolyAssetUrl,
} from './boardData';
import {
  canPlayerRaiseCash,
  getPlayerById,
  groupHasAnyBuildings,
} from './MonopolyEngine';
import { getMonopolyStrings } from './monopolyStrings';
import type { ActionPayload, MonopolyGameState } from './monopolyTypes';

export const LiquidationAndTransferModal = memo(function LiquidationAndTransferModal({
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
});

export const TradeModal = memo(function TradeModal({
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
  const [offerGoojf, setOfferGoojf] = useState<number>(0);
  const [requestGoojf, setRequestGoojf] = useState<number>(0);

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
                {tr.offerGoojf > 0 ? ` + ${tr.offerGoojf} Thẻ Miễn Tù` : ''}
              </strong>
            </div>
            <div className="mp-deed-meta-row">
              <span>{toP?.displayName} đổi lại</span>
              <strong>
                {formatVndK(tr.requestCash)}
                {tr.requestTiles.length > 0
                  ? ` + ${tr.requestTiles.map((i) => getTileSpec(i).shortNameVi).join(', ')}`
                  : ''}
                {tr.requestGoojf > 0 ? ` + ${tr.requestGoojf} Thẻ Miễn Tù` : ''}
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
                  setRequestGoojf(0);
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
            {me.goojfCards.length > 0 && (
              <div className="mp-trade-goojf-row">
                <span>🔑 Thẻ Ra Tù Miễn Phí ({me.goojfCards.length})</span>
                <div className="mp-trade-goojf-ctrls">
                  <button
                    type="button"
                    className={offerGoojf > 0 ? 'mp-chip mp-chip--active' : 'mp-chip'}
                    onClick={() =>
                      setOfferGoojf((prev) => (prev >= me.goojfCards.length ? 0 : prev + 1))
                    }
                  >
                    {offerGoojf > 0 ? `Đưa ${offerGoojf} thẻ` : '+ Thêm Thẻ Miễn Tù'}
                  </button>
                </div>
              </div>
            )}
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
            {target.goojfCards.length > 0 && (
              <div className="mp-trade-goojf-row">
                <span>🔑 Thẻ Ra Tù Miễn Phí ({target.goojfCards.length})</span>
                <div className="mp-trade-goojf-ctrls">
                  <button
                    type="button"
                    className={requestGoojf > 0 ? 'mp-chip mp-chip--active' : 'mp-chip'}
                    onClick={() =>
                      setRequestGoojf((prev) => (prev >= target.goojfCards.length ? 0 : prev + 1))
                    }
                  >
                    {requestGoojf > 0 ? `Xin ${requestGoojf} thẻ` : '+ Xin Thẻ Miễn Tù'}
                  </button>
                </div>
              </div>
            )}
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
              requestTiles.length === 0 &&
              offerGoojf === 0 &&
              requestGoojf === 0
            }
            onClick={() => {
              onAction({
                type: 'propose_trade',
                toPlayerId: effectiveTarget,
                offerCash,
                requestCash,
                offerTiles,
                requestTiles,
                offerGoojf: Math.min(offerGoojf, me.goojfCards.length),
                requestGoojf: Math.min(requestGoojf, target.goojfCards.length),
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
});

export const VictorySummaryModal = memo(function VictorySummaryModal({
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
});

export const LeaveConfirmModal = memo(function LeaveConfirmModal({
  open,
  locale = 'vi',
  onCancel,
  onConfirm,
}: {
  open: boolean;
  locale?: LocaleCode;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;
  const str = getMonopolyStrings(locale);
  return (
    <div className="mp-modal-backdrop" onClick={onCancel}>
      <div className="mp-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="mp-modal-header">
          <h3 className="mp-modal-title">{str.leaveTitle}</h3>
        </div>
        <div className="mp-modal-body">
          <p className="mp-modal-desc">{str.leaveDesc}</p>
        </div>
        <div className="mp-modal-footer">
          <button type="button" className="mp-btn mp-btn--secondary" onClick={onCancel}>
            {str.leaveStay}
          </button>
          <button type="button" className="mp-btn mp-btn--danger" onClick={onConfirm}>
            {str.leaveConfirm}
          </button>
        </div>
      </div>
    </div>
  );
});
