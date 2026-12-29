import {
  CARD_BY_ID,
  MONOPOLY_CONSTANTS,
  OWNABLE_TILE_INDICES,
  formatVndK,
  getTileSpec,
  resolveCardSentiment,
} from './boardData';
import {
  calculateTileRent,
  computeFinalStandings,
  computePlayerNetWorth,
  countOwnedRailroads,
  countPlayerMonopolies,
  getActivePlayers,
  getCurrentPlayer,
  getPlayerById,
  nowIso,
  pushEvent,
  returnGoojfToOriginDeck,
  type RngProvider,
} from './MonopolyEngineHelpers';
import type {
  AuctionReason,
  MonopolyCardSpec,
  MonopolyGameState,
  PendingCreditorShare,
  PendingDebt,
  PendingJailEntry,
  PlayerState,
} from './monopolyTypes';

export function checkVietnamQuickWin(
  state: MonopolyGameState,
  candidatePlayerId: string | null | undefined,
): boolean {
  if (!state.rules.vietnamQuickWin || !candidatePlayerId || state.phase === 'game_over') {
    return false;
  }
  const player = getPlayerById(state, candidatePlayerId);
  if (!player || player.bankrupt) return false;
  const monopolies = countPlayerMonopolies(state, candidatePlayerId);
  const railroads = countOwnedRailroads(state, candidatePlayerId);
  if (monopolies < 3 && railroads < 4) return false;

  const reasonVi =
    monopolies >= 3 ? 'sở hữu đủ 3 Bộ Màu Độc Quyền' : 'sở hữu trọn 4 Nhà Ga Xuyên Việt';
  const reasonEn =
    monopolies >= 3 ? 'owning 3 complete Color Monopolies' : 'owning all 4 Railroads';
  state.phase = 'game_over';
  state.pendingBuyTileIndex = null;
  state.pendingJailEntry = null;
  state.pendingTaxChoice = null;
  state.pendingUtilityRoll = false;
  state.pendingUtilityTileIndex = null;
  state.activeAuction = null;
  state.activeTrade = null;
  state.standings = computeFinalStandings(state, candidatePlayerId);
  state.winnerId = candidatePlayerId;
  state.finishedAt = nowIso();
  pushEvent(
    state,
    'vietnam_quick_win',
    `THẮNG NHANH! ${player.displayName} chiến thắng lập tức nhờ ${reasonVi}!`,
    `QUICK WIN! ${player.displayName} wins immediately by ${reasonEn}!`,
    { actorId: candidatePlayerId },
  );
  pushEvent(
    state,
    'game_over',
    `${player.displayName} trở thành Tỷ Phú số 1 Việt Nam (${reasonVi})!`,
    `${player.displayName} wins the match (${reasonEn})!`,
    { actorId: candidatePlayerId },
  );
  return true;
}

export function finalizeGameIfOver(state: MonopolyGameState): boolean {
  const active = getActivePlayers(state);
  const reachedTurnLimit = state.rules.turnLimit > 0 && state.turnNumber > state.rules.turnLimit;
  if (active.length <= 1 || reachedTurnLimit) {
    state.phase = 'game_over';
    state.standings = computeFinalStandings(state);
    state.winnerId = state.standings[0]?.playerId ?? active[0]?.id ?? null;
    state.finishedAt = nowIso();
    const winner = state.winnerId ? getPlayerById(state, state.winnerId) : null;
    pushEvent(
      state,
      'game_over',
      `${winner?.displayName ?? 'Người chiến thắng'} trở thành Tỷ Phú số 1 Việt Nam!`,
      `${winner?.displayName ?? 'Winner'} wins the match!`,
      { actorId: state.winnerId },
    );
    return true;
  }
  return false;
}

export function sendPlayerToJail(
  state: MonopolyGameState,
  player: PlayerState,
  reasonVi: string,
  reasonEn: string,
  source: PendingJailEntry['source'] = 'go_to_jail_tile',
  cardId?: string,
): void {
  player.doublesCount = 0;
  state.canRollAgain = false;
  state.hasRolledThisTurn = true;
  state.pendingBuyTileIndex = null;

  // NEVER auto-consume Get Out of Jail Free! Pause in jail_entry_confirm for explicit player choice.
  if (player.goojfCards.length > 0) {
    state.pendingJailEntry = {
      playerId: player.id,
      source,
      reasonVi,
      reasonEn,
      ...(cardId ? { cardId } : {}),
      goojfCount: player.goojfCards.length,
    };
    state.phase = 'jail_entry_confirm';
    pushEvent(
      state,
      'jail_entry_prompt',
      `${reasonVi} (${player.displayName} có thể chọn dùng Thẻ Ra Tù Miễn Phí ngay hoặc giữ lại)`,
      `${reasonEn} (${player.displayName} may choose to use a Get Out of Jail Free card now or keep it)`,
      { actorId: player.id, tileIndex: player.position, ...(cardId ? { cardId } : {}) },
    );
    return;
  }

  player.position = MONOPOLY_CONSTANTS.JAIL_TILE;
  player.inJail = true;
  player.jailTurns = 0;
  state.pendingJailEntry = null;
  state.phase = 'turn_end';
  pushEvent(state, 'sent_to_jail', reasonVi, reasonEn, {
    actorId: player.id,
    tileIndex: MONOPOLY_CONSTANTS.JAIL_TILE,
  });
}

export function chargePlayerOrCreateDebt(
  state: MonopolyGameState,
  debtor: PlayerState,
  amount: number,
  creditorId: string | null,
  reason: string,
  resumePhase: PendingDebt['resumePhase'],
  options?: {
    goesToFreeParking?: boolean;
    creditorSplit?: PendingCreditorShare[];
    cardLocked?: boolean;
    pendingJailRoll?: [number, number] | null;
  },
): boolean {
  if (amount <= 0) return true;
  if (debtor.cash >= amount) {
    debtor.cash -= amount;
    if (options?.creditorSplit && options.creditorSplit.length > 0) {
      for (const share of options.creditorSplit) {
        const c = getPlayerById(state, share.playerId);
        if (c && !c.bankrupt) c.cash += share.amount;
      }
    } else if (creditorId) {
      const creditor = getPlayerById(state, creditorId);
      if (creditor && !creditor.bankrupt) creditor.cash += amount;
    } else if (options?.goesToFreeParking && state.rules.freeParkingPot) {
      state.freeParkingPot += amount;
    }
    return true;
  }

  state.pendingDebt = {
    id: `debt-${state.nextEventSeq}`,
    debtorId: debtor.id,
    creditorId,
    creditorSplit: options?.creditorSplit,
    amount,
    reason,
    goesToFreeParking: options?.goesToFreeParking,
    cardLocked: options?.cardLocked,
    resumePhase,
    pendingJailRoll: options?.pendingJailRoll ?? null,
  };
  state.phase = 'debt_resolution';
  pushEvent(
    state,
    'debt_created',
    `${debtor.displayName} cần thanh toán ${formatVndK(amount)} (${reason}).`,
    `${debtor.displayName} owes ${formatVndK(amount)} (${reason}).`,
    { actorId: debtor.id, targetId: creditorId, amount },
  );
  return false;
}

export function startAuction(
  state: MonopolyGameState,
  tileIndex: number,
  reason: AuctionReason,
  queueRemaining: number[] = [],
): void {
  const active = getActivePlayers(state);
  if (active.length === 0) {
    state.phase = 'turn_end';
    return;
  }
  const curIdx = active.findIndex((p) => p.id === getCurrentPlayer(state)?.id);
  const rotated = curIdx >= 0 ? [...active.slice(curIdx), ...active.slice(0, curIdx)] : active;
  const activeIds = rotated.map((p) => p.id);
  const tile = getTileSpec(tileIndex);

  state.activeAuction = {
    id: `auc-${state.nextEventSeq}`,
    tileIndex,
    reason,
    queueRemainingTileIndices: [...queueRemaining],
    currentBid: 0,
    minNextBid: MONOPOLY_CONSTANTS.AUCTION_MIN_BID,
    highestBidderId: null,
    activeBidderIds: activeIds,
    passedPlayerIds: [],
    currentBidderId: activeIds[0] ?? null,
    startedAt: nowIso(),
  };
  state.pendingBuyTileIndex = null;
  state.phase = 'auction';
  pushEvent(
    state,
    'auction_started',
    `Mở đấu giá bắt buộc cho ${tile.nameVi} (khởi điểm 10K)!`,
    `Mandatory auction started for ${tile.nameEn} (starting at 10K)!`,
    { tileIndex },
  );
}

function drawCardFromDeck(
  state: MonopolyGameState,
  deck: 'chance' | 'community_chest',
  rng: RngProvider,
): MonopolyCardSpec {
  const pile = deck === 'chance' ? state.chanceDeck : state.communityDeck;
  const discard = deck === 'chance' ? state.chanceDiscard : state.communityDiscard;
  if (pile.length === 0) {
    pile.push(...rng.shuffle(discard));
    discard.length = 0;
  }
  const cardId = pile.shift() ?? (deck === 'chance' ? 'CH09' : 'CC02');
  const card = CARD_BY_ID[cardId];
  if (card.effect !== 'get_out_of_jail_free') discard.push(cardId);
  return card;
}

export function advancePhaseAfterLanding(state: MonopolyGameState): void {
  if (state.pendingMortgageTransfers.length > 0) {
    state.phaseBeforeInterrupt = state.canRollAgain ? 'pre_roll' : 'turn_end';
    state.phase = 'mortgage_transfer';
    return;
  }
  state.phase = state.canRollAgain ? 'pre_roll' : 'turn_end';
}

export function resolveTileLanding(
  state: MonopolyGameState,
  player: PlayerState,
  diceSum: number,
  rng: RngProvider,
  options?: { doubleRailroadRent?: boolean; fromChanceUtility?: boolean },
): void {
  const tile = getTileSpec(player.position);
  if (tile.type === 'go' || tile.type === 'jail') {
    advancePhaseAfterLanding(state);
    return;
  }
  if (tile.type === 'go_to_jail') {
    sendPlayerToJail(
      state,
      player,
      `${player.displayName} vào ô Vào Tù!`,
      `${player.displayName} landed on Go To Jail!`,
      'go_to_jail_tile',
    );
    return;
  }
  if (tile.type === 'free_parking') {
    if (state.rules.freeParkingPot && state.freeParkingPot > 0) {
      const pot = state.freeParkingPot;
      state.freeParkingPot = 0;
      player.cash += pot;
      pushEvent(
        state,
        'free_parking_won',
        `${player.displayName} nhận trọn quỹ Đỗ Xe ${formatVndK(pot)}!`,
        `${player.displayName} collected Free Parking pot ${formatVndK(pot)}!`,
        { actorId: player.id, amount: pot, tileIndex: tile.index },
      );
    }
    advancePhaseAfterLanding(state);
    return;
  }
  if (tile.type === 'tax') {
    if (tile.index === 4 && state.rules.incomeTaxChoice) {
      const fixedAmount = tile.taxAmount ?? 2000;
      const percentAmount = Math.round(computePlayerNetWorth(state, player.id) * 0.1);
      state.pendingTaxChoice = {
        playerId: player.id,
        tileIndex: tile.index,
        fixedAmount,
        percentAmount,
      };
      state.phase = 'tax_choice';
      pushEvent(
        state,
        'tax_choice_prompt',
        `${player.displayName} chọn cách nộp Thuế Thu Nhập: cố định ${formatVndK(fixedAmount)} hoặc 10% (${formatVndK(percentAmount)}).`,
        `${player.displayName} must choose Income Tax: fixed ${formatVndK(fixedAmount)} or 10% (${formatVndK(percentAmount)}).`,
        { actorId: player.id, tileIndex: tile.index },
      );
      return;
    }
    const tax = tile.taxAmount ?? 1000;
    const paid = chargePlayerOrCreateDebt(
      state,
      player,
      tax,
      null,
      tile.nameVi,
      state.canRollAgain ? 'pre_roll' : 'turn_end',
      { goesToFreeParking: state.rules.freeParkingPot },
    );
    if (paid) {
      pushEvent(
        state,
        'tax_paid',
        `${player.displayName} nộp ${tile.nameVi} ${formatVndK(tax)}.`,
        `${player.displayName} paid ${tile.nameEn} ${formatVndK(tax)}.`,
        { actorId: player.id, amount: tax, tileIndex: tile.index },
      );
      advancePhaseAfterLanding(state);
    }
    return;
  }
  if (tile.type === 'chance' || tile.type === 'community_chest') {
    const card = drawCardFromDeck(state, tile.type, rng);
    const sentiment = resolveCardSentiment(state, card, player.id);
    state.lastDrawnCard = { card, playerId: player.id, tileIndex: tile.index, sentiment };
    state.phase = 'card_reveal';
    pushEvent(
      state,
      'card_drawn',
      `${player.displayName} rút thẻ ${tile.nameVi}: ${card.titleVi}`,
      `${player.displayName} drew ${tile.nameEn}: ${card.titleEn}`,
      { actorId: player.id, cardId: card.id, tileIndex: tile.index, deck: tile.type, sentiment },
    );
    return;
  }

  const prop = state.properties[tile.index];
  if (!prop) {
    advancePhaseAfterLanding(state);
    return;
  }
  if (!prop.ownerId) {
    state.pendingBuyTileIndex = tile.index;
    state.phase = 'buy_decision';
    return;
  }
  if (prop.ownerId === player.id || prop.mortgaged) {
    advancePhaseAfterLanding(state);
    return;
  }

  const owner = getPlayerById(state, prop.ownerId);
  if (!owner || owner.bankrupt) {
    advancePhaseAfterLanding(state);
    return;
  }

  if (state.rules.noRentInJail && owner.inJail) {
    pushEvent(
      state,
      'rent_waived',
      `${owner.displayName} đang ở trong Tù: miễn tiền thuê tại ${tile.nameVi}!`,
      `${owner.displayName} is in Jail: rent waived at ${tile.nameEn}!`,
      { actorId: player.id, targetId: owner.id, tileIndex: tile.index, amount: 0 },
    );
    advancePhaseAfterLanding(state);
    return;
  }

  if (options?.fromChanceUtility && tile.type === 'utility') {
    state.pendingUtilityRoll = true;
    state.pendingUtilityTileIndex = tile.index;
    state.phase = 'utility_card_roll';
    return;
  }

  const rent = calculateTileRent(state, tile.index, diceSum, {
    doubleRailroadRent: options?.doubleRailroadRent,
  });
  if (rent <= 0) {
    advancePhaseAfterLanding(state);
    return;
  }

  const paid = chargePlayerOrCreateDebt(
    state,
    player,
    rent,
    owner.id,
    `Tiền thuê ${tile.nameVi}`,
    state.canRollAgain ? 'pre_roll' : 'turn_end',
  );
  if (paid) {
    pushEvent(
      state,
      'rent_paid',
      `${player.displayName} trả ${formatVndK(rent)} tiền thuê ${tile.nameVi} cho ${owner.displayName}.`,
      `${player.displayName} paid ${formatVndK(rent)} rent for ${tile.nameEn} to ${owner.displayName}.`,
      { actorId: player.id, targetId: owner.id, amount: rent, tileIndex: tile.index },
    );
    advancePhaseAfterLanding(state);
  }
}

export function movePlayerForward(
  state: MonopolyGameState,
  player: PlayerState,
  steps: number,
  rng: RngProvider,
): void {
  const rawNext = player.position + steps;
  const passedGo = rawNext >= MONOPOLY_CONSTANTS.BOARD_SIZE;
  const nextPos = rawNext % MONOPOLY_CONSTANTS.BOARD_SIZE;
  player.position = nextPos;
  if (passedGo) {
    const exactGo = nextPos === 0 && state.rules.doubleGoSalary;
    const salary = exactGo ? MONOPOLY_CONSTANTS.DOUBLE_GO_SALARY : MONOPOLY_CONSTANTS.GO_SALARY;
    player.cash += salary;
    pushEvent(
      state,
      'passed_go',
      `${player.displayName} ${nextPos === 0 ? 'dừng tại' : 'đi qua'} Bắt Đầu nhận ${formatVndK(salary)}!`,
      `${player.displayName} ${nextPos === 0 ? 'landed on' : 'passed'} GO and collected ${formatVndK(salary)}!`,
      { actorId: player.id, amount: salary, tileIndex: 0 },
    );
  }
  const tile = getTileSpec(nextPos);
  pushEvent(
    state,
    'player_moved',
    `${player.displayName} di chuyển tới ${tile.nameVi}.`,
    `${player.displayName} moved to ${tile.nameEn}.`,
    { actorId: player.id, tileIndex: nextPos },
  );
  resolveTileLanding(state, player, steps, rng);
}

function movePlayerToTile(
  state: MonopolyGameState,
  player: PlayerState,
  targetTile: number,
  passGoSalary: boolean,
  rng: RngProvider,
  landingOptions?: { doubleRailroadRent?: boolean; fromChanceUtility?: boolean },
): void {
  const from = player.position;
  const passedGo = passGoSalary && (targetTile < from || targetTile === 0);
  player.position = targetTile;
  if (passedGo) {
    const exactGo = targetTile === 0 && state.rules.doubleGoSalary;
    const salary = exactGo ? MONOPOLY_CONSTANTS.DOUBLE_GO_SALARY : MONOPOLY_CONSTANTS.GO_SALARY;
    player.cash += salary;
    pushEvent(
      state,
      'passed_go',
      `${player.displayName} qua Bắt Đầu nhận ${formatVndK(salary)}!`,
      `${player.displayName} passed GO and collected ${formatVndK(salary)}!`,
      { actorId: player.id, amount: salary, tileIndex: 0 },
    );
  }
  const diceSum = state.lastDice ? state.lastDice[0] + state.lastDice[1] : 7;
  resolveTileLanding(state, player, diceSum, rng, landingOptions);
}

export function enqueueMortgageTransfer(
  state: MonopolyGameState,
  recipientId: string,
  tileIndex: number,
  source: 'trade' | 'bankruptcy',
): void {
  const tile = getTileSpec(tileIndex);
  const principal = tile.mortgageValue ?? 0;
  const fee10 = Math.ceil(principal * 0.1);
  state.pendingMortgageTransfers.push({
    id: `mt-${state.nextEventSeq}-${tileIndex}`,
    playerId: recipientId,
    tileIndex,
    mortgagePrincipal: principal,
    transferFee10: fee10,
    unmortgageTotal110: principal + fee10,
    source,
  });
}

export function executeCardEffect(state: MonopolyGameState, rng: RngProvider): void {
  const drawn = state.lastDrawnCard;
  if (!drawn) {
    advancePhaseAfterLanding(state);
    return;
  }
  const player = getPlayerById(state, drawn.playerId);
  const card = drawn.card;
  state.lastDrawnCard = null;
  if (!player || player.bankrupt) {
    advancePhaseAfterLanding(state);
    return;
  }

  switch (card.effect) {
    case 'get_out_of_jail_free':
      player.goojfCards.push(card.deck);
      advancePhaseAfterLanding(state);
      return;
    case 'go_to_jail':
      sendPlayerToJail(
        state,
        player,
        `${player.displayName} vào thẳng Nhà Tù theo lệnh thẻ!`,
        `${player.displayName} sent directly to Jail by card!`,
        'card',
        card.id,
      );
      return;
    case 'collect_bank':
      player.cash += card.amount ?? 0;
      advancePhaseAfterLanding(state);
      return;
    case 'pay_bank': {
      const paid = chargePlayerOrCreateDebt(
        state,
        player,
        card.amount ?? 0,
        null,
        card.titleVi,
        state.canRollAgain ? 'pre_roll' : 'turn_end',
        { goesToFreeParking: state.rules.freeParkingPot },
      );
      if (paid) advancePhaseAfterLanding(state);
      return;
    }
    case 'move_to':
      movePlayerToTile(state, player, card.targetTile ?? 0, card.passGoSalary !== false, rng);
      return;
    case 'move_nearest_railroad': {
      const rr = MONOPOLY_CONSTANTS.RAILROAD_TILES;
      const nextRr = rr.find((idx) => idx > player.position) ?? rr[0];
      movePlayerToTile(state, player, nextRr, true, rng, { doubleRailroadRent: true });
      return;
    }
    case 'move_nearest_utility': {
      const ut = MONOPOLY_CONSTANTS.UTILITY_TILES;
      const nextUt = ut.find((idx) => idx > player.position) ?? ut[0];
      movePlayerToTile(state, player, nextUt, true, rng, { fromChanceUtility: true });
      return;
    }
    case 'move_back': {
      const nextPos = (player.position - (card.steps ?? 3) + 40) % 40;
      player.position = nextPos;
      const diceSum = state.lastDice ? state.lastDice[0] + state.lastDice[1] : 7;
      resolveTileLanding(state, player, diceSum, rng);
      return;
    }
    case 'street_repairs': {
      let houses = 0;
      let hotels = 0;
      for (const idx of OWNABLE_TILE_INDICES) {
        const p = state.properties[idx];
        if (p?.ownerId === player.id) {
          if (p.hotel) hotels += 1;
          else houses += p.houses;
        }
      }
      const amt = houses * (card.perHouse ?? 0) + hotels * (card.perHotel ?? 0);
      const paid = chargePlayerOrCreateDebt(
        state,
        player,
        amt,
        null,
        card.titleVi,
        state.canRollAgain ? 'pre_roll' : 'turn_end',
        { goesToFreeParking: state.rules.freeParkingPot, cardLocked: true },
      );
      if (paid) advancePhaseAfterLanding(state);
      return;
    }
    case 'collect_each_player': {
      const perPlayer = card.amount ?? 0;
      const resume = state.canRollAgain ? 'pre_roll' : 'turn_end';
      const queuedDebts: NonNullable<MonopolyGameState['pendingDebtQueue']> = [];
      for (const other of getActivePlayers(state)) {
        if (other.id === player.id) continue;
        if (other.cash >= perPlayer) {
          other.cash -= perPlayer;
          player.cash += perPlayer;
        } else {
          queuedDebts.push({
            id: `debt-${state.nextEventSeq}-${other.id}`,
            debtorId: other.id,
            creditorId: player.id,
            amount: perPlayer,
            reason: card.titleVi,
            resumePhase: resume,
          });
        }
      }
      if (queuedDebts.length > 0) {
        state.pendingDebt = queuedDebts.shift()!;
        state.pendingDebtQueue = [...(state.pendingDebtQueue ?? []), ...queuedDebts];
        state.phase = 'debt_resolution';
        pushEvent(
          state,
          'debt_created',
          `${getPlayerById(state, state.pendingDebt.debtorId)?.displayName ?? ''} cần thanh lý tài sản để nộp ${formatVndK(perPlayer)} (${card.titleVi}).`,
          `${getPlayerById(state, state.pendingDebt.debtorId)?.displayName ?? ''} must raise ${formatVndK(perPlayer)} (${card.titleEn}).`,
          { actorId: state.pendingDebt.debtorId, targetId: player.id, amount: perPlayer },
        );
        return;
      }
      advancePhaseAfterLanding(state);
      return;
    }
    case 'pay_each_player': {
      const perPlayer = card.amount ?? 0;
      const split: PendingCreditorShare[] = getActivePlayers(state)
        .filter((o) => o.id !== player.id)
        .map((o) => ({ playerId: o.id, amount: perPlayer }));
      const total = split.reduce((sum, s) => sum + s.amount, 0);
      const paid = chargePlayerOrCreateDebt(
        state,
        player,
        total,
        null,
        card.titleVi,
        state.canRollAgain ? 'pre_roll' : 'turn_end',
        { creditorSplit: split },
      );
      if (paid) advancePhaseAfterLanding(state);
      return;
    }
  }
}

export function advanceTurnToNextPlayer(state: MonopolyGameState): void {
  if (finalizeGameIfOver(state)) return;
  const n = state.players.length;
  let nextIdx = state.currentPlayerIndex;
  for (let step = 1; step <= n; step += 1) {
    const cand = (state.currentPlayerIndex + step) % n;
    if (!state.players[cand].bankrupt) {
      nextIdx = cand;
      break;
    }
  }
  if (nextIdx <= state.currentPlayerIndex) state.roundNumber += 1;
  state.currentPlayerIndex = nextIdx;
  state.turnNumber += 1;
  state.canRollAgain = false;
  state.hasRolledThisTurn = false;
  state.lastDiceWasDoubles = false;
  state.pendingBuyTileIndex = null;
  state.pendingJailEntry = null;
  state.pendingTaxChoice = null;
  state.pendingUtilityRoll = false;
  state.pendingUtilityTileIndex = null;
  const nextPlayer = state.players[nextIdx];
  nextPlayer.doublesCount = 0;
  if (finalizeGameIfOver(state)) return;
  state.phase = nextPlayer.inJail ? 'jail_decision' : 'pre_roll';
}

export function handleBankruptcy(state: MonopolyGameState, debtor: PlayerState): void {
  const debt = state.pendingDebt;
  if (!debt || debt.debtorId !== debtor.id) return;

  for (const idx of OWNABLE_TILE_INDICES) {
    const p = state.properties[idx];
    if (!p || p.ownerId !== debtor.id) continue;
    if (p.hotel) {
      state.bankHotelsRemaining += 1;
      p.hotel = false;
    }
    if (p.houses > 0) {
      state.bankHousesRemaining += p.houses;
      p.houses = 0;
    }
  }

  debtor.bankrupt = true;
  debtor.bankruptOrder = state.players.filter((p) => p.bankrupt).length;
  debtor.inJail = false;
  state.pendingDebt = null;
  state.canRollAgain = false;

  const isMultiCreditor = Boolean(debt.creditorSplit && debt.creditorSplit.length > 0);
  const creditor =
    !isMultiCreditor && debt.creditorId ? getPlayerById(state, debt.creditorId) : null;

  if (creditor && !creditor.bankrupt) {
    debtor.bankruptByPlayerId = creditor.id;
    creditor.bankruptciesInflicted += 1;
    creditor.cash += Math.max(0, debtor.cash);
    debtor.cash = 0;
    if (debtor.goojfCards.length > 0) {
      creditor.goojfCards.push(...debtor.goojfCards);
      debtor.goojfCards = [];
    }
    for (const idx of OWNABLE_TILE_INDICES) {
      const p = state.properties[idx];
      if (!p || p.ownerId !== debtor.id) continue;
      p.ownerId = creditor.id;
      if (p.mortgaged) enqueueMortgageTransfer(state, creditor.id, idx, 'bankruptcy');
    }
    pushEvent(
      state,
      'player_bankrupt',
      `${debtor.displayName} phá sản! Toàn bộ tài sản chuyển giao cho ${creditor.displayName}.`,
      `${debtor.displayName} went bankrupt to ${creditor.displayName}!`,
      { actorId: debtor.id, targetId: creditor.id },
    );
    if (finalizeGameIfOver(state)) return;
    if (checkVietnamQuickWin(state, creditor.id)) return;
    if (state.pendingMortgageTransfers.length > 0) {
      state.phaseBeforeInterrupt =
        state.pendingDebtQueue && state.pendingDebtQueue.length > 0 ? 'debt_resolution' : 'turn_end';
      if (state.pendingDebtQueue && state.pendingDebtQueue.length > 0) {
        state.pendingDebt = state.pendingDebtQueue.shift()!;
      }
      state.phase = 'mortgage_transfer';
      return;
    }
    if (state.pendingDebtQueue && state.pendingDebtQueue.length > 0) {
      state.pendingDebt = state.pendingDebtQueue.shift()!;
      state.phase = 'debt_resolution';
      return;
    }
    if (!getCurrentPlayer(state).bankrupt && debtor.id !== getCurrentPlayer(state).id) {
      advancePhaseAfterLanding(state);
      return;
    }
    advanceTurnToNextPlayer(state);
    return;
  }

  if (isMultiCreditor && debt.creditorSplit) {
    // Mortgage any remaining unmortgaged tiles into cash before splitting fairly among creditors
    let liquidatedCash = Math.max(0, debtor.cash);
    for (const idx of OWNABLE_TILE_INDICES) {
      const p = state.properties[idx];
      if (!p || p.ownerId !== debtor.id || p.mortgaged) continue;
      p.mortgaged = true;
      liquidatedCash += getTileSpec(idx).mortgageValue ?? 0;
    }
    const liveCreditors = debt.creditorSplit.filter((s) => {
      const c = getPlayerById(state, s.playerId);
      return Boolean(c && !c.bankrupt);
    });
    if (liveCreditors.length > 0) {
      const shareCash = Math.floor(liquidatedCash / liveCreditors.length);
      for (const share of liveCreditors) {
        const c = getPlayerById(state, share.playerId);
        if (c && !c.bankrupt) c.cash += shareCash;
      }
    }
  }
  debtor.cash = 0;
  for (const deck of debtor.goojfCards) {
    returnGoojfToOriginDeck(state, deck);
  }
  debtor.goojfCards = [];

  const auctionQueue: number[] = [];
  for (const idx of OWNABLE_TILE_INDICES) {
    const p = state.properties[idx];
    if (!p || p.ownerId !== debtor.id) continue;
    p.ownerId = null;
    p.mortgaged = false;
    p.houses = 0;
    p.hotel = false;
    auctionQueue.push(idx);
  }
  pushEvent(
    state,
    'player_bankrupt',
    `${debtor.displayName} phá sản với Ngân Hàng! Tài sản sẽ được đấu giá.`,
    `${debtor.displayName} went bankrupt to the Bank! Properties go to auction.`,
    { actorId: debtor.id },
  );
  if (finalizeGameIfOver(state)) return;
  if (auctionQueue.length > 0) {
    const first = auctionQueue.shift()!;
    startAuction(state, first, 'bank_bankruptcy', auctionQueue);
    return;
  }
  advanceTurnToNextPlayer(state);
}
