import { MONOPOLY_CONSTANTS, formatVndK, getGroupTileIndices, getTileSpec } from './boardData';
import {
  advancePhaseAfterLanding,
  advanceTurnToNextPlayer,
  chargePlayerOrCreateDebt,
  checkVietnamQuickWin,
  enqueueMortgageTransfer,
  executeCardEffect,
  handleBankruptcy,
  movePlayerForward,
  sendPlayerToJail,
  startAuction,
} from './MonopolyEngineEvents';
import {
  DEFAULT_RNG,
  calculateTileRent,
  canBuildOnTile,
  canMortgageTile,
  canPlayerRaiseCash,
  canSellOnTile,
  cloneState,
  computeUnmortgageCost,
  getCurrentPlayer,
  getPlayerById,
  getPropertyLevel,
  groupHasAnyBuildings,
  nowIso,
  pushEvent,
  returnGoojfToOriginDeck,
  type RngProvider,
} from './MonopolyEngineHelpers';
import type { ActionPayload, MonopolyGameState } from './monopolyTypes';

export {
  DEFAULT_RNG,
  buildSoloBotRoster,
  calculateTileRent,
  canBuildOnTile,
  canMortgageTile,
  canPlayerRaiseCash,
  canSellOnTile,
  cloneState,
  computeFinalStandings,
  computeMaxLiquidatableCash,
  computePlayerNetWorth,
  computeRuleMode,
  computeUnmortgageCost,
  countOwnedRailroads,
  countOwnedUtilities,
  countPlayerMonopolies,
  createLocalMonopolyGame,
  getActivePlayers,
  getCurrentPlayer,
  getPlayerById,
  getPropertyLevel,
  groupHasAnyBuildings,
  groupHasAnyMortgaged,
  ownsFullColorGroup,
  returnGoojfToOriginDeck,
  type CreateGameOptions,
  type RngProvider,
} from './MonopolyEngineHelpers';

export function applyMonopolyAction(
  prevState: MonopolyGameState,
  actorId: string,
  action: ActionPayload,
  rng: RngProvider = DEFAULT_RNG,
): { state: MonopolyGameState; ok: boolean; error?: string } {
  if (prevState.phase === 'game_over') {
    return { state: prevState, ok: false, error: 'game_over' };
  }
  const state = cloneState(prevState);
  const actor = getPlayerById(state, actorId);
  if (!actor || actor.bankrupt) {
    return { state: prevState, ok: false, error: 'invalid_actor' };
  }
  const current = getCurrentPlayer(state);
  const isOwnTurnAssetPhase =
    actor.id === current.id &&
    (state.phase === 'pre_roll' ||
      state.phase === 'jail_decision' ||
      state.phase === 'buy_decision' ||
      state.phase === 'turn_end');
  const isLiquidationActor =
    (state.phase === 'debt_resolution' && state.pendingDebt?.debtorId === actor.id) ||
    (state.phase === 'mortgage_transfer' &&
      state.pendingMortgageTransfers[0]?.playerId === actor.id);

  if (action.type === 'build_house') {
    if (!isOwnTurnAssetPhase) {
      return { state: prevState, ok: false, error: 'wrong_phase' };
    }
    const check = canBuildOnTile(state, actor.id, action.tileIndex);
    if (!check.ok) return { state: prevState, ok: false, error: check.reason };
    const tile = getTileSpec(action.tileIndex);
    const prop = state.properties[action.tileIndex];
    const cost = tile.houseCost ?? 0;
    actor.cash -= cost;
    if (prop.houses === 4) {
      prop.houses = 0;
      prop.hotel = true;
      state.bankHousesRemaining += 4;
      state.bankHotelsRemaining -= 1;
    } else {
      prop.houses += 1;
      state.bankHousesRemaining -= 1;
    }
    pushEvent(
      state,
      'house_built',
      `${actor.displayName} xây ${prop.hotel ? 'Khách Sạn' : `Nhà cấp ${prop.houses}`} tại ${tile.nameVi}.`,
      `${actor.displayName} built ${prop.hotel ? 'a Hotel' : `House #${prop.houses}`} on ${tile.nameEn}.`,
      { actorId: actor.id, tileIndex: tile.index, amount: cost },
    );
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'sell_house') {
    if (!isOwnTurnAssetPhase && !isLiquidationActor) {
      return { state: prevState, ok: false, error: 'wrong_phase' };
    }
    const check = canSellOnTile(state, actor.id, action.tileIndex);
    if (!check.ok) return { state: prevState, ok: false, error: check.reason };
    const tile = getTileSpec(action.tileIndex);
    const prop = state.properties[action.tileIndex];
    const refundPerUnit = Math.floor((tile.houseCost ?? 0) / 2);

    if (prop.hotel && check.shortageTargetLevel !== undefined && tile.colorGroup) {
      const target = check.shortageTargetLevel;
      let unitsSold = 0;
      for (const idx of getGroupTileIndices(tile.colorGroup)) {
        const gp = state.properties[idx];
        const curLvl = getPropertyLevel(gp);
        if (curLvl > target) {
          unitsSold += curLvl - target;
          if (gp.hotel) {
            state.bankHotelsRemaining += 1;
            gp.hotel = false;
            gp.houses = target;
            state.bankHousesRemaining -= target;
          } else {
            const diff = gp.houses - target;
            gp.houses = target;
            state.bankHousesRemaining += diff;
          }
        }
      }
      const totalRefund = unitsSold * refundPerUnit;
      actor.cash += totalRefund;
      pushEvent(
        state,
        'house_sold',
        `${actor.displayName} bán công trình (thiếu nhà Ngân Hàng) thu về ${formatVndK(totalRefund)}.`,
        `${actor.displayName} liquidated buildings under housing shortage for ${formatVndK(totalRefund)}.`,
        { actorId: actor.id, tileIndex: tile.index, amount: totalRefund },
      );
    } else {
      if (prop.hotel) {
        prop.hotel = false;
        prop.houses = 4;
        state.bankHotelsRemaining += 1;
        state.bankHousesRemaining -= 4;
      } else {
        prop.houses -= 1;
        state.bankHousesRemaining += 1;
      }
      actor.cash += refundPerUnit;
      pushEvent(
        state,
        'house_sold',
        `${actor.displayName} bán nhà tại ${tile.nameVi} thu về ${formatVndK(refundPerUnit)}.`,
        `${actor.displayName} sold a building on ${tile.nameEn} for ${formatVndK(refundPerUnit)}.`,
        { actorId: actor.id, tileIndex: tile.index, amount: refundPerUnit },
      );
    }
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'mortgage_property') {
    if (!isOwnTurnAssetPhase && !isLiquidationActor) {
      return { state: prevState, ok: false, error: 'wrong_phase' };
    }
    const check = canMortgageTile(state, actor.id, action.tileIndex);
    if (!check.ok) return { state: prevState, ok: false, error: check.reason };
    const tile = getTileSpec(action.tileIndex);
    const prop = state.properties[action.tileIndex];
    const value = tile.mortgageValue ?? 0;
    prop.mortgaged = true;
    actor.cash += value;
    pushEvent(
      state,
      'property_mortgaged',
      `${actor.displayName} thế chấp ${tile.nameVi} nhận ${formatVndK(value)}.`,
      `${actor.displayName} mortgaged ${tile.nameEn} for ${formatVndK(value)}.`,
      { actorId: actor.id, tileIndex: tile.index, amount: value },
    );
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'unmortgage_property') {
    if (!isOwnTurnAssetPhase) {
      return { state: prevState, ok: false, error: 'wrong_phase' };
    }
    const prop = state.properties[action.tileIndex];
    if (!prop || prop.ownerId !== actor.id || !prop.mortgaged) {
      return { state: prevState, ok: false, error: 'not_mortgaged' };
    }
    const cost = computeUnmortgageCost(action.tileIndex);
    if (actor.cash < cost) return { state: prevState, ok: false, error: 'insufficient_cash' };
    actor.cash -= cost;
    prop.mortgaged = false;
    const tile = getTileSpec(action.tileIndex);
    pushEvent(
      state,
      'property_unmortgaged',
      `${actor.displayName} chuộc ${tile.nameVi} với giá ${formatVndK(cost)}.`,
      `${actor.displayName} unmortgaged ${tile.nameEn} for ${formatVndK(cost)}.`,
      { actorId: actor.id, tileIndex: tile.index, amount: cost },
    );
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'propose_trade') {
    if (
      state.activeTrade ||
      state.phase === 'auction' ||
      state.phase === 'card_reveal' ||
      state.phase === 'utility_card_roll' ||
      state.phase === 'jail_entry_confirm' ||
      state.phase === 'tax_choice' ||
      state.phase === 'mortgage_transfer'
    ) {
      return { state: prevState, ok: false, error: 'trade_blocked' };
    }
    const target = getPlayerById(state, action.toPlayerId);
    if (!target || target.bankrupt || target.id === actor.id) {
      return { state: prevState, ok: false, error: 'invalid_trade_target' };
    }
    const offerCash = Math.max(0, Math.round(action.offerCash));
    const requestCash = Math.max(0, Math.round(action.requestCash));
    if (offerCash > actor.cash || requestCash > target.cash) {
      return { state: prevState, ok: false, error: 'insufficient_trade_cash' };
    }
    if (action.offerGoojf > actor.goojfCards.length || action.requestGoojf > target.goojfCards.length) {
      return { state: prevState, ok: false, error: 'insufficient_goojf' };
    }
    for (const tIdx of action.offerTiles) {
      const p = state.properties[tIdx];
      const spec = getTileSpec(tIdx);
      if (!p || p.ownerId !== actor.id || (spec.colorGroup && groupHasAnyBuildings(state, spec.colorGroup))) {
        return { state: prevState, ok: false, error: 'invalid_offer_tile' };
      }
    }
    for (const tIdx of action.requestTiles) {
      const p = state.properties[tIdx];
      const spec = getTileSpec(tIdx);
      if (!p || p.ownerId !== target.id || (spec.colorGroup && groupHasAnyBuildings(state, spec.colorGroup))) {
        return { state: prevState, ok: false, error: 'invalid_request_tile' };
      }
    }
    state.phaseBeforeInterrupt = state.phase;
    state.activeTrade = {
      id: `tr-${state.nextEventSeq}`,
      fromPlayerId: actor.id,
      toPlayerId: target.id,
      offerCash,
      requestCash,
      offerTiles: [...new Set(action.offerTiles)],
      requestTiles: [...new Set(action.requestTiles)],
      offerGoojf: Math.max(0, action.offerGoojf),
      requestGoojf: Math.max(0, action.requestGoojf),
      status: 'pending',
      createdAt: nowIso(),
    };
    state.phase = 'trade_pending';
    pushEvent(
      state,
      'trade_proposed',
      `${actor.displayName} gửi đề nghị giao dịch tới ${target.displayName}.`,
      `${actor.displayName} proposed a trade to ${target.displayName}.`,
      { actorId: actor.id, targetId: target.id },
    );
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'accept_trade' || action.type === 'reject_trade' || action.type === 'cancel_trade') {
    if (
      state.phase === 'auction' ||
      state.phase === 'card_reveal' ||
      state.phase === 'utility_card_roll' ||
      state.phase === 'jail_entry_confirm' ||
      state.phase === 'tax_choice' ||
      state.phase === 'mortgage_transfer'
    ) {
      return { state: prevState, ok: false, error: 'trade_blocked' };
    }
    const tr = state.activeTrade;
    if (!tr || tr.id !== action.tradeId) return { state: prevState, ok: false, error: 'no_trade' };
    const fromP = getPlayerById(state, tr.fromPlayerId);
    const toP = getPlayerById(state, tr.toPlayerId);
    if (!fromP || !toP) return { state: prevState, ok: false, error: 'invalid_trade' };
    if (action.type === 'cancel_trade' && actor.id !== tr.fromPlayerId) {
      return { state: prevState, ok: false, error: 'not_proposer' };
    }
    if ((action.type === 'accept_trade' || action.type === 'reject_trade') && actor.id !== tr.toPlayerId) {
      return { state: prevState, ok: false, error: 'not_recipient' };
    }
    const resume = state.phaseBeforeInterrupt ?? 'turn_end';
    state.activeTrade = null;
    state.phaseBeforeInterrupt = null;

    if (action.type === 'accept_trade') {
      fromP.cash = fromP.cash - tr.offerCash + tr.requestCash;
      toP.cash = toP.cash - tr.requestCash + tr.offerCash;
      for (let i = 0; i < tr.offerGoojf && fromP.goojfCards.length > 0; i += 1) {
        toP.goojfCards.push(fromP.goojfCards.pop()!);
      }
      for (let i = 0; i < tr.requestGoojf && toP.goojfCards.length > 0; i += 1) {
        fromP.goojfCards.push(toP.goojfCards.pop()!);
      }
      for (const idx of tr.offerTiles) {
        state.properties[idx].ownerId = toP.id;
        if (state.properties[idx].mortgaged) enqueueMortgageTransfer(state, toP.id, idx, 'trade');
      }
      for (const idx of tr.requestTiles) {
        state.properties[idx].ownerId = fromP.id;
        if (state.properties[idx].mortgaged) enqueueMortgageTransfer(state, fromP.id, idx, 'trade');
      }
      pushEvent(
        state,
        'trade_accepted',
        `${toP.displayName} đã đồng ý giao dịch với ${fromP.displayName}!`,
        `${toP.displayName} accepted trade with ${fromP.displayName}!`,
        { actorId: toP.id, targetId: fromP.id },
      );
      if (checkVietnamQuickWin(state, toP.id) || checkVietnamQuickWin(state, fromP.id)) {
        state.version += 1;
        return { state, ok: true };
      }
      if (state.pendingMortgageTransfers.length > 0) {
        state.phaseBeforeInterrupt = resume;
        state.phase = 'mortgage_transfer';
      } else {
        state.phase = resume;
      }
    } else {
      pushEvent(
        state,
        action.type === 'reject_trade' ? 'trade_rejected' : 'trade_cancelled',
        `Giao dịch giữa ${fromP.displayName} và ${toP.displayName} đã bị hủy.`,
        `Trade between ${fromP.displayName} and ${toP.displayName} was declined.`,
        { actorId: actor.id },
      );
      state.phase = resume;
    }
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'resolve_mortgage_transfer') {
    if (state.phase !== 'mortgage_transfer') return { state: prevState, ok: false, error: 'wrong_phase' };
    const transfer = state.pendingMortgageTransfers[0];
    if (!transfer || transfer.id !== action.transferId || transfer.playerId !== actor.id) {
      return { state: prevState, ok: false, error: 'invalid_transfer' };
    }
    const tile = getTileSpec(transfer.tileIndex);
    if (action.choice === 'unmortgage_now') {
      if (actor.cash < transfer.unmortgageTotal110) {
        return { state: prevState, ok: false, error: 'insufficient_cash' };
      }
      actor.cash -= transfer.unmortgageTotal110;
      state.properties[transfer.tileIndex].mortgaged = false;
      state.pendingMortgageTransfers.shift();
      pushEvent(
        state,
        'mortgage_transfer_resolved',
        `${actor.displayName} chuộc ngay ${tile.nameVi} (${formatVndK(transfer.unmortgageTotal110)}).`,
        `${actor.displayName} unmortgaged ${tile.nameEn} immediately (${formatVndK(transfer.unmortgageTotal110)}).`,
        { actorId: actor.id, tileIndex: tile.index, amount: transfer.unmortgageTotal110 },
      );
    } else {
      state.pendingMortgageTransfers.shift();
      const paid = chargePlayerOrCreateDebt(
        state,
        actor,
        transfer.transferFee10,
        null,
        `Phí chuyển nhượng 10% (${tile.nameVi})`,
        'mortgage_transfer',
      );
      if (!paid) {
        state.version += 1;
        return { state, ok: true };
      }
      pushEvent(
        state,
        'mortgage_transfer_resolved',
        `${actor.displayName} nộp phí 10% (${formatVndK(transfer.transferFee10)}) giữ thế chấp ${tile.nameVi}.`,
        `${actor.displayName} paid 10% fee (${formatVndK(transfer.transferFee10)}) on ${tile.nameEn}.`,
        { actorId: actor.id, tileIndex: tile.index, amount: transfer.transferFee10 },
      );
    }
    if (state.pendingMortgageTransfers.length === 0) {
      const resume = state.phaseBeforeInterrupt ?? 'turn_end';
      state.phaseBeforeInterrupt = null;
      if (resume === 'debt_resolution' && state.pendingDebt) {
        state.phase = 'debt_resolution';
      } else if (getCurrentPlayer(state).bankrupt) {
        advanceTurnToNextPlayer(state);
      } else {
        state.phase = resume === 'debt_resolution' || resume === 'auction' ? 'turn_end' : resume;
      }
    }
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'pay_debt') {
    const debt = state.pendingDebt;
    if (state.phase !== 'debt_resolution' || !debt || debt.debtorId !== actor.id) {
      return { state: prevState, ok: false, error: 'no_debt' };
    }
    if (actor.cash < debt.amount) return { state: prevState, ok: false, error: 'insufficient_cash' };
    actor.cash -= debt.amount;
    if (debt.creditorSplit && debt.creditorSplit.length > 0) {
      for (const s of debt.creditorSplit) {
        const c = getPlayerById(state, s.playerId);
        if (c && !c.bankrupt) c.cash += s.amount;
      }
    } else if (debt.creditorId) {
      const c = getPlayerById(state, debt.creditorId);
      if (c && !c.bankrupt) c.cash += debt.amount;
    } else if (debt.goesToFreeParking && state.rules.freeParkingPot) {
      state.freeParkingPot += debt.amount;
    }
    state.pendingDebt = null;
    pushEvent(
      state,
      'debt_paid',
      `${actor.displayName} đã thanh toán đủ ${formatVndK(debt.amount)}.`,
      `${actor.displayName} settled debt of ${formatVndK(debt.amount)}.`,
      { actorId: actor.id, amount: debt.amount },
    );

    if (state.pendingDebtQueue && state.pendingDebtQueue.length > 0) {
      state.pendingDebt = state.pendingDebtQueue.shift()!;
      state.phase = 'debt_resolution';
    } else if (debt.resumePhase === 'post_jail_bail' && debt.pendingJailRoll) {
      actor.inJail = false;
      actor.jailTurns = 0;
      const [d1, d2] = debt.pendingJailRoll;
      movePlayerForward(state, actor, d1 + d2, rng);
    } else if (debt.resumePhase === 'mortgage_transfer' && state.pendingMortgageTransfers.length > 0) {
      state.phase = 'mortgage_transfer';
    } else if (debt.resumePhase === 'mortgage_transfer') {
      const resume = state.phaseBeforeInterrupt ?? 'turn_end';
      state.phaseBeforeInterrupt = null;
      if (getCurrentPlayer(state).bankrupt) advanceTurnToNextPlayer(state);
      else state.phase = resume;
    } else {
      state.phase = debt.resumePhase === 'post_jail_bail' ? 'turn_end' : debt.resumePhase;
    }
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'declare_bankruptcy') {
    const debt = state.pendingDebt;
    if (state.phase !== 'debt_resolution' || !debt || debt.debtorId !== actor.id) {
      return { state: prevState, ok: false, error: 'no_debt' };
    }
    if (actor.cash >= debt.amount || canPlayerRaiseCash(state, actor.id)) {
      return { state: prevState, ok: false, error: 'must_liquidate_first' };
    }
    handleBankruptcy(state, actor);
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'auction_bid' || action.type === 'auction_pass') {
    const auc = state.activeAuction;
    if (state.phase !== 'auction' || !auc || auc.currentBidderId !== actor.id) {
      return { state: prevState, ok: false, error: 'not_your_bid' };
    }
    const tile = getTileSpec(auc.tileIndex);
    const prevIdx = Math.max(0, auc.activeBidderIds.indexOf(actor.id));
    if (action.type === 'auction_bid') {
      const bid = Math.round(action.amount);
      if (bid < auc.minNextBid || bid > actor.cash) {
        return { state: prevState, ok: false, error: 'invalid_bid' };
      }
      auc.currentBid = bid;
      auc.minNextBid = bid + MONOPOLY_CONSTANTS.AUCTION_MIN_INCREMENT;
      auc.highestBidderId = actor.id;
      pushEvent(
        state,
        'auction_bid',
        `${actor.displayName} trả giá ${formatVndK(bid)} cho ${tile.nameVi}.`,
        `${actor.displayName} bid ${formatVndK(bid)} for ${tile.nameEn}.`,
        { actorId: actor.id, tileIndex: tile.index, amount: bid },
      );
    } else {
      auc.passedPlayerIds.push(actor.id);
      auc.activeBidderIds = auc.activeBidderIds.filter((id) => id !== actor.id);
      pushEvent(
        state,
        'auction_pass',
        `${actor.displayName} bỏ lượt đấu giá ${tile.nameVi}.`,
        `${actor.displayName} passed auction for ${tile.nameEn}.`,
        { actorId: actor.id, tileIndex: tile.index },
      );
    }

    const finishedWithWinner = auc.highestBidderId !== null && auc.activeBidderIds.length <= 1;
    const finishedUnsold = auc.highestBidderId === null && auc.activeBidderIds.length === 0;
    if (finishedWithWinner || finishedUnsold) {
      if (finishedWithWinner && auc.highestBidderId) {
        const winner = getPlayerById(state, auc.highestBidderId)!;
        winner.cash -= auc.currentBid;
        state.properties[auc.tileIndex].ownerId = winner.id;
        pushEvent(
          state,
          'auction_won',
          `${winner.displayName} thắng đấu giá ${tile.nameVi} với ${formatVndK(auc.currentBid)}!`,
          `${winner.displayName} won auction for ${tile.nameEn} at ${formatVndK(auc.currentBid)}!`,
          { actorId: winner.id, tileIndex: tile.index, amount: auc.currentBid },
        );
      } else {
        pushEvent(
          state,
          'auction_unsold',
          `Không ai trả giá, ${tile.nameVi} trở lại Ngân Hàng.`,
          `No bids placed; ${tile.nameEn} remains unowned.`,
          { tileIndex: tile.index },
        );
      }
      const remaining = [...auc.queueRemainingTileIndices];
      const reason = auc.reason;
      const auctionWinnerId = finishedWithWinner ? auc.highestBidderId : null;
      state.activeAuction = null;
      if (auctionWinnerId && checkVietnamQuickWin(state, auctionWinnerId)) {
        state.version += 1;
        return { state, ok: true };
      }
      if (remaining.length > 0) {
        startAuction(state, remaining.shift()!, reason, remaining);
      } else if (reason === 'bank_bankruptcy') {
        advanceTurnToNextPlayer(state);
      } else {
        advancePhaseAfterLanding(state);
      }
    } else {
      const nextIdx =
        action.type === 'auction_pass'
          ? prevIdx % auc.activeBidderIds.length
          : (prevIdx + 1) % auc.activeBidderIds.length;
      auc.currentBidderId = auc.activeBidderIds[nextIdx] ?? auc.activeBidderIds[0];
    }
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'confirm_jail_use_goojf' || action.type === 'confirm_jail_enter') {
    if (state.phase !== 'jail_entry_confirm' || state.pendingJailEntry?.playerId !== actor.id) {
      return { state: prevState, ok: false, error: 'wrong_phase' };
    }
    const entry = state.pendingJailEntry;
    if (action.type === 'confirm_jail_use_goojf') {
      if (actor.goojfCards.length === 0) {
        return { state: prevState, ok: false, error: 'no_jail_card' };
      }
      const origin = actor.goojfCards.shift()!;
      returnGoojfToOriginDeck(state, origin);
      actor.position = MONOPOLY_CONSTANTS.JAIL_TILE;
      actor.inJail = false;
      actor.jailTurns = 0;
      state.pendingJailEntry = null;
      state.phase = 'turn_end';
      pushEvent(
        state,
        'left_jail',
        `${actor.displayName} dùng Thẻ Ra Tù Miễn Phí ngay lập tức (chỉ Thăm Tù)!`,
        `${actor.displayName} used Get Out of Jail Free immediately (Just Visiting)!`,
        { actorId: actor.id, tileIndex: MONOPOLY_CONSTANTS.JAIL_TILE },
      );
    } else {
      actor.position = MONOPOLY_CONSTANTS.JAIL_TILE;
      actor.inJail = true;
      actor.jailTurns = 0;
      state.pendingJailEntry = null;
      state.phase = 'turn_end';
      pushEvent(
        state,
        'sent_to_jail',
        `${actor.displayName} giữ lại Thẻ Ra Tù và chấp nhận vào Nhà Tù.`,
        entry.reasonEn || `${actor.displayName} kept their card and entered Jail.`,
        { actorId: actor.id, tileIndex: MONOPOLY_CONSTANTS.JAIL_TILE },
      );
    }
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'choose_income_tax') {
    if (state.phase !== 'tax_choice' || state.pendingTaxChoice?.playerId !== actor.id) {
      return { state: prevState, ok: false, error: 'wrong_phase' };
    }
    const tc = state.pendingTaxChoice;
    const chosenAmount = action.taxChoice === 'percent' ? tc.percentAmount : tc.fixedAmount;
    const tile = getTileSpec(tc.tileIndex);
    state.pendingTaxChoice = null;
    const paid = chargePlayerOrCreateDebt(
      state,
      actor,
      chosenAmount,
      null,
      tile.nameVi,
      state.canRollAgain ? 'pre_roll' : 'turn_end',
      { goesToFreeParking: state.rules.freeParkingPot },
    );
    if (paid) {
      const modeLabelVi = action.taxChoice === 'percent' ? '10% tài sản' : 'mức cố định';
      const modeLabelEn = action.taxChoice === 'percent' ? '10% net worth' : 'fixed amount';
      pushEvent(
        state,
        'tax_paid',
        `${actor.displayName} chọn nộp ${tile.nameVi} (${modeLabelVi}): ${formatVndK(chosenAmount)}.`,
        `${actor.displayName} chose ${tile.nameEn} (${modeLabelEn}): ${formatVndK(chosenAmount)}.`,
        { actorId: actor.id, amount: chosenAmount, tileIndex: tc.tileIndex },
      );
      advancePhaseAfterLanding(state);
    }
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'roll_utility_dice' || (action.type === 'acknowledge_card' && state.phase === 'utility_card_roll')) {
    if (state.phase !== 'utility_card_roll') {
      return { state: prevState, ok: false, error: 'wrong_phase' };
    }
    const d1 = rng.rollDie();
    const d2 = rng.rollDie();
    const sum = d1 + d2;
    const tileIdx = state.pendingUtilityTileIndex ?? actor.position;
    const tile = getTileSpec(tileIdx);
    const prop = state.properties[tileIdx];
    const owner = prop?.ownerId ? getPlayerById(state, prop.ownerId) : null;
    state.lastDice = [d1, d2];
    state.lastDiceWasDoubles = d1 === d2;
    state.pendingUtilityRoll = false;
    state.pendingUtilityTileIndex = null;
    pushEvent(
      state,
      'dice_rolled',
      `${actor.displayName} tung ${d1} + ${d2} = ${sum} để tính tiền thuê ${tile.nameVi}!`,
      `${actor.displayName} rolled ${d1} + ${d2} = ${sum} for ${tile.nameEn} rent!`,
      { actorId: actor.id, dice: [d1, d2], tileIndex: tileIdx },
    );
    if (!owner || owner.bankrupt || owner.id === actor.id || prop?.mortgaged) {
      advancePhaseAfterLanding(state);
      state.version += 1;
      return { state, ok: true };
    }
    const rent = calculateTileRent(state, tileIdx, sum, { chanceUtilityRollSum: sum });
    const paid = chargePlayerOrCreateDebt(
      state,
      actor,
      rent,
      owner.id,
      `Tiền thuê ${tile.nameVi} (Thẻ Cơ Hội)`,
      state.canRollAgain ? 'pre_roll' : 'turn_end',
    );
    if (paid) {
      pushEvent(
        state,
        'rent_paid',
        `${actor.displayName} trả ${formatVndK(rent)} tiền thuê ${tile.nameVi} cho ${owner.displayName}.`,
        `${actor.displayName} paid ${formatVndK(rent)} rent for ${tile.nameEn} to ${owner.displayName}.`,
        { actorId: actor.id, targetId: owner.id, amount: rent, tileIndex: tileIdx },
      );
      advancePhaseAfterLanding(state);
    }
    state.version += 1;
    return { state, ok: true };
  }

  if (actor.id !== current.id) return { state: prevState, ok: false, error: 'not_your_turn' };

  if (action.type === 'acknowledge_card') {
    if (state.phase !== 'card_reveal') return { state: prevState, ok: false, error: 'wrong_phase' };
    executeCardEffect(state, rng);
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'buy_property' || action.type === 'decline_property') {
    if (state.phase !== 'buy_decision' || state.pendingBuyTileIndex === null) {
      return { state: prevState, ok: false, error: 'wrong_phase' };
    }
    const tileIdx = state.pendingBuyTileIndex;
    const tile = getTileSpec(tileIdx);
    const price = tile.price ?? 0;
    if (action.type === 'buy_property') {
      if (actor.cash < price) return { state: prevState, ok: false, error: 'insufficient_cash' };
      actor.cash -= price;
      state.properties[tileIdx].ownerId = actor.id;
      state.pendingBuyTileIndex = null;
      pushEvent(
        state,
        'property_bought',
        `${actor.displayName} mua ${tile.nameVi} với giá ${formatVndK(price)}.`,
        `${actor.displayName} bought ${tile.nameEn} for ${formatVndK(price)}.`,
        { actorId: actor.id, tileIndex: tileIdx, amount: price },
      );
      if (checkVietnamQuickWin(state, actor.id)) {
        state.version += 1;
        return { state, ok: true };
      }
      advancePhaseAfterLanding(state);
    } else if (state.rules.skipAuctionOnDecline) {
      state.pendingBuyTileIndex = null;
      pushEvent(
        state,
        'auction_unsold',
        `${actor.displayName} bỏ qua không mua ${tile.nameVi} (luật bỏ đấu giá).`,
        `${actor.displayName} skipped buying ${tile.nameEn} (no-auction rule).`,
        { actorId: actor.id, tileIndex: tileIdx },
      );
      advancePhaseAfterLanding(state);
    } else {
      startAuction(state, tileIdx, 'declined_purchase');
    }
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'pay_jail_bail') {
    if (state.phase !== 'jail_decision' || !actor.inJail) {
      return { state: prevState, ok: false, error: 'not_in_jail' };
    }
    if (actor.cash < MONOPOLY_CONSTANTS.JAIL_BAIL) {
      return { state: prevState, ok: false, error: 'insufficient_cash' };
    }
    actor.cash -= MONOPOLY_CONSTANTS.JAIL_BAIL;
    if (state.rules.freeParkingPot) state.freeParkingPot += MONOPOLY_CONSTANTS.JAIL_BAIL;
    actor.inJail = false;
    actor.jailTurns = 0;
    state.phase = 'pre_roll';
    pushEvent(
      state,
      'left_jail',
      `${actor.displayName} nộp 500K bảo lãnh ra Tù.`,
      `${actor.displayName} paid 500K bail to leave Jail.`,
      { actorId: actor.id, amount: MONOPOLY_CONSTANTS.JAIL_BAIL },
    );
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'use_jail_card') {
    if (state.phase !== 'jail_decision' || !actor.inJail || actor.goojfCards.length === 0) {
      return { state: prevState, ok: false, error: 'no_jail_card' };
    }
    const origin = actor.goojfCards.shift()!;
    returnGoojfToOriginDeck(state, origin);
    actor.inJail = false;
    actor.jailTurns = 0;
    state.phase = 'pre_roll';
    pushEvent(
      state,
      'left_jail',
      `${actor.displayName} dùng thẻ Ra Tù Miễn Phí!`,
      `${actor.displayName} used a Get Out of Jail Free card!`,
      { actorId: actor.id },
    );
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'roll_jail_doubles') {
    if (state.phase !== 'jail_decision' || !actor.inJail) {
      return { state: prevState, ok: false, error: 'not_in_jail' };
    }
    const d1 = rng.rollDie();
    const d2 = rng.rollDie();
    const isDoubles = d1 === d2;
    state.lastDice = [d1, d2];
    state.lastDiceWasDoubles = isDoubles;
    state.hasRolledThisTurn = true;
    state.canRollAgain = false;
    pushEvent(
      state,
      'dice_rolled',
      `${actor.displayName} tung ${d1} + ${d2} trong Nhà Tù.`,
      `${actor.displayName} rolled ${d1} + ${d2} in Jail.`,
      { actorId: actor.id, dice: [d1, d2] },
    );
    if (isDoubles) {
      actor.inJail = false;
      actor.jailTurns = 0;
      pushEvent(
        state,
        'left_jail',
        `${actor.displayName} tung đôi ra Tù miễn phí!`,
        `${actor.displayName} rolled doubles to escape Jail!`,
        { actorId: actor.id },
      );
      movePlayerForward(state, actor, d1 + d2, rng);
    } else {
      actor.jailTurns += 1;
      if (actor.jailTurns >= MONOPOLY_CONSTANTS.MAX_JAIL_TURNS) {
        const paid = chargePlayerOrCreateDebt(
          state,
          actor,
          MONOPOLY_CONSTANTS.JAIL_BAIL,
          null,
          'Bảo lãnh bắt buộc lượt 3',
          'post_jail_bail',
          { goesToFreeParking: state.rules.freeParkingPot, pendingJailRoll: [d1, d2] },
        );
        if (paid) {
          actor.inJail = false;
          actor.jailTurns = 0;
          pushEvent(
            state,
            'left_jail',
            `${actor.displayName} hết 3 lượt Tù, nộp 500K và di chuyển ${d1 + d2} ô.`,
            `${actor.displayName} paid mandatory 500K bail on turn 3 and moved ${d1 + d2}.`,
            { actorId: actor.id, amount: MONOPOLY_CONSTANTS.JAIL_BAIL },
          );
          movePlayerForward(state, actor, d1 + d2, rng);
        }
      } else {
        state.phase = 'turn_end';
      }
    }
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'roll_dice') {
    if (state.phase !== 'pre_roll') return { state: prevState, ok: false, error: 'wrong_phase' };
    const d1 = rng.rollDie();
    const d2 = rng.rollDie();
    const isDoubles = d1 === d2;
    state.lastDice = [d1, d2];
    state.lastDiceWasDoubles = isDoubles;
    state.hasRolledThisTurn = true;
    pushEvent(
      state,
      'dice_rolled',
      `${actor.displayName} tung được ${d1} + ${d2}${isDoubles ? ' (TUNG ĐÔI!)' : ''}.`,
      `${actor.displayName} rolled ${d1} + ${d2}${isDoubles ? ' (DOUBLES!)' : ''}.`,
      { actorId: actor.id, dice: [d1, d2] },
    );
    if (isDoubles) {
      actor.doublesCount += 1;
      if (actor.doublesCount >= MONOPOLY_CONSTANTS.MAX_CONSECUTIVE_DOUBLES) {
        sendPlayerToJail(
          state,
          actor,
          `${actor.displayName} tung đôi 3 lần liên tiếp! Vào thẳng Nhà Tù.`,
          `${actor.displayName} rolled 3 consecutive doubles! Sent straight to Jail.`,
          'three_doubles',
        );
        state.version += 1;
        return { state, ok: true };
      }
      state.canRollAgain = true;
    } else {
      actor.doublesCount = 0;
      state.canRollAgain = false;
    }
    movePlayerForward(state, actor, d1 + d2, rng);
    state.version += 1;
    return { state, ok: true };
  }

  if (action.type === 'end_turn') {
    if (state.phase !== 'turn_end') return { state: prevState, ok: false, error: 'wrong_phase' };
    pushEvent(
      state,
      'turn_ended',
      `${actor.displayName} kết thúc lượt.`,
      `${actor.displayName} ended their turn.`,
      { actorId: actor.id },
    );
    advanceTurnToNextPlayer(state);
    state.version += 1;
    return { state, ok: true };
  }

  return { state: prevState, ok: false, error: 'unsupported_action' };
}
