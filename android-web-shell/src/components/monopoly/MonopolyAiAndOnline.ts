import {
  CHANCE_CARDS,
  COLOR_GROUP_ORDER,
  COMMUNITY_CHEST_CARDS,
  MONOPOLY_CONSTANTS,
  OWNABLE_TILE_INDICES,
  getGroupTileIndices,
  getTileSpec,
  resolveCardSentiment,
} from './boardData';
import {
  canBuildOnTile,
  canMortgageTile,
  canSellOnTile,
  computeUnmortgageCost,
  getCurrentPlayer,
  getPlayerById,
  getPropertyLevel,
  ownsFullColorGroup,
} from './MonopolyEngine';
import type {
  ActionPayload,
  BotDifficulty,
  CardSentiment,
  GoojfCardOrigin,
  MonopolyGameState,
  MonopolyLaunchConfig,
  MonopolyTurnLimit,
  PendingJailEntry,
  PendingTaxChoice,
} from './monopolyTypes';

function countUnownedProperties(state: MonopolyGameState): number {
  let count = 0;
  for (const idx of OWNABLE_TILE_INDICES) {
    if (!state.properties[idx]?.ownerId) count += 1;
  }
  return count;
}

function hasOpponentBuiltMonopoly(state: MonopolyGameState, botId: string): boolean {
  for (const group of COLOR_GROUP_ORDER) {
    const indices = getGroupTileIndices(group);
    const firstOwner = state.properties[indices[0]]?.ownerId;
    if (!firstOwner || firstOwner === botId) continue;
    const owner = getPlayerById(state, firstOwner);
    if (!owner || owner.bankrupt) continue;
    const full = indices.every((i) => state.properties[i]?.ownerId === firstOwner);
    if (!full) continue;
    const hasHouses = indices.some((i) => {
      const p = state.properties[i];
      return Boolean(p && (p.houses > 0 || p.hotel));
    });
    if (hasHouses) return true;
  }
  return false;
}

function evaluatePropertyDesirability(
  state: MonopolyGameState,
  playerId: string,
  tileIndex: number,
  diff: BotDifficulty,
): number {
  const tile = getTileSpec(tileIndex);
  const basePrice = tile.price ?? 1000;
  let mult = diff === 'easy' ? 0.85 : diff === 'hard' ? 1.25 : 1.05;

  if (tile.colorGroup) {
    const groupIndices = getGroupTileIndices(tile.colorGroup);
    const ownedByMe = groupIndices.filter((i) => state.properties[i]?.ownerId === playerId).length;
    const ownedByOther = groupIndices.filter(
      (i) => state.properties[i]?.ownerId && state.properties[i]?.ownerId !== playerId,
    ).length;
    if (ownedByMe === groupIndices.length - 1) mult += diff === 'hard' ? 0.65 : 0.4;
    else if (ownedByOther === groupIndices.length - 1 && diff !== 'easy') mult += 0.35;
    if (tile.colorGroup === 'orange' || tile.colorGroup === 'red') mult += 0.12;
  } else if (tile.type === 'railroad') {
    const myRr = MONOPOLY_CONSTANTS.RAILROAD_TILES.filter(
      (i) => state.properties[i]?.ownerId === playerId,
    ).length;
    mult += myRr * 0.16;
  }
  return Math.round(basePrice * mult);
}

export function computeBotAction(
  state: MonopolyGameState,
  botId: string,
): ActionPayload | null {
  const bot = getPlayerById(state, botId);
  if (!bot || bot.bankrupt) return null;
  const diff: BotDifficulty = bot.botDifficulty ?? state.botDifficulty ?? 'medium';

  if (state.phase === 'trade_pending' && state.activeTrade?.toPlayerId === botId) {
    const tr = state.activeTrade;
    let gain = tr.offerCash - tr.requestCash + (tr.offerGoojf - tr.requestGoojf) * 450;
    for (const idx of tr.offerTiles) gain += (getTileSpec(idx).price ?? 1000) * 1.1;
    for (const idx of tr.requestTiles) gain -= (getTileSpec(idx).price ?? 1000) * 1.2;
    const threshold = diff === 'easy' ? -300 : diff === 'hard' ? 250 : 0;
    return gain >= threshold
      ? { type: 'accept_trade', tradeId: tr.id }
      : { type: 'reject_trade', tradeId: tr.id };
  }

  if (state.phase === 'mortgage_transfer') {
    const transfer = state.pendingMortgageTransfers[0];
    if (!transfer || transfer.playerId !== botId) return null;
    if (bot.cash >= transfer.unmortgageTotal110 + (diff === 'hard' ? 1800 : 1200)) {
      return {
        type: 'resolve_mortgage_transfer',
        transferId: transfer.id,
        tileIndex: transfer.tileIndex,
        choice: 'unmortgage_now',
      };
    }
    return {
      type: 'resolve_mortgage_transfer',
      transferId: transfer.id,
      tileIndex: transfer.tileIndex,
      choice: 'keep_mortgaged',
    };
  }

  if (state.phase === 'debt_resolution' && state.pendingDebt?.debtorId === botId) {
    const debt = state.pendingDebt;
    if (bot.cash >= debt.amount) return { type: 'pay_debt' };

    // 1. Sell buildings first (highest level)
    for (const idx of OWNABLE_TILE_INDICES) {
      const check = canSellOnTile(state, botId, idx);
      if (check.ok) return { type: 'sell_house', tileIndex: idx };
    }
    // 2. Mortgage lowest-priority unmortgaged property
    const mortgageable = OWNABLE_TILE_INDICES.filter((idx) => canMortgageTile(state, botId, idx).ok)
      .sort((a, b) => (getTileSpec(a).price ?? 0) - (getTileSpec(b).price ?? 0));
    if (mortgageable.length > 0) {
      return { type: 'mortgage_property', tileIndex: mortgageable[0] };
    }
    return { type: 'declare_bankruptcy' };
  }

  if (state.phase === 'auction' && state.activeAuction?.currentBidderId === botId) {
    const auc = state.activeAuction;
    const maxWilling = evaluatePropertyDesirability(state, botId, auc.tileIndex, diff);
    const reserve = diff === 'hard' ? 900 : diff === 'medium' ? 600 : 300;
    const maxAffordable = Math.max(0, bot.cash - reserve);
    const ceiling = Math.min(maxWilling, maxAffordable);
    if (auc.minNextBid <= ceiling && auc.highestBidderId !== botId) {
      const headroom = ceiling - auc.minNextBid;
      const stepFactor = diff === 'hard' ? 0.45 : diff === 'medium' ? 0.35 : 0.25;
      const rawStep = Math.floor((headroom * stepFactor) / 50) * 50;
      const jump = headroom >= 50 ? Math.max(50, rawStep) : 0;
      const bid = Math.min(ceiling, auc.minNextBid + jump);
      return { type: 'auction_bid', amount: Math.max(auc.minNextBid, bid) };
    }
    return { type: 'auction_pass' };
  }

  if (state.phase === 'jail_entry_confirm' && state.pendingJailEntry?.playerId === botId) {
    const unowned = countUnownedProperties(state);
    const dangerLateGame = hasOpponentBuiltMonopoly(state, botId);
    // Strategic GOOJF usage: use early when open properties exist or no opponent built monopolies;
    // keep GOOJF & stay safely in Jail late-game when facing built opponent monopolies!
    if (bot.goojfCards.length > 0 && (unowned >= 6 || !dangerLateGame)) {
      return { type: 'confirm_jail_use_goojf' };
    }
    return { type: 'confirm_jail_enter' };
  }

  if (state.phase === 'tax_choice' && state.pendingTaxChoice?.playerId === botId) {
    const tc = state.pendingTaxChoice;
    return {
      type: 'choose_income_tax',
      taxChoice: tc.percentAmount < tc.fixedAmount ? 'percent' : 'fixed',
    };
  }

  const current = getCurrentPlayer(state);
  if (current.id !== botId) return null;

  if (state.phase === 'card_reveal') {
    return { type: 'acknowledge_card' };
  }

  if (state.phase === 'utility_card_roll') {
    return { type: 'roll_utility_dice' };
  }

  if (state.phase === 'jail_decision') {
    const unowned = countUnownedProperties(state);
    const dangerLateGame = hasOpponentBuiltMonopoly(state, botId);
    const shouldStayInJail = dangerLateGame && unowned < 6 && diff !== 'easy';
    if (shouldStayInJail) {
      return { type: 'roll_jail_doubles' };
    }
    if (bot.goojfCards.length > 0) return { type: 'use_jail_card' };
    if (unowned >= 6 && bot.cash >= 2000 && diff !== 'easy') {
      return { type: 'pay_jail_bail' };
    }
    return { type: 'roll_jail_doubles' };
  }

  if (state.phase === 'buy_decision' && state.pendingBuyTileIndex !== null) {
    const tile = getTileSpec(state.pendingBuyTileIndex);
    const price = tile.price ?? 0;
    const reserve = diff === 'hard' ? 1000 : diff === 'medium' ? 500 : 200;
    if (bot.cash >= price + reserve) {
      return { type: 'buy_property' };
    }
    if (bot.cash >= price && diff === 'easy') {
      return { type: 'buy_property' };
    }
    return { type: 'decline_property' };
  }

  if (state.phase === 'pre_roll') {
    // Strategic building before rolling
    const buildCandidate = pickBotBuildTile(state, bot, diff);
    if (buildCandidate !== null) {
      return { type: 'build_house', tileIndex: buildCandidate };
    }
    // Unmortgage if sitting on healthy cash
    const unmortCandidate = OWNABLE_TILE_INDICES.find((idx) => {
      const p = state.properties[idx];
      if (!p || p.ownerId !== botId || !p.mortgaged) return false;
      const cost = computeUnmortgageCost(idx);
      return bot.cash >= cost + 3000;
    });
    if (unmortCandidate !== undefined) {
      return { type: 'unmortgage_property', tileIndex: unmortCandidate };
    }
    return { type: 'roll_dice' };
  }

  if (state.phase === 'turn_end') {
    const buildCandidate = pickBotBuildTile(state, bot, diff);
    if (buildCandidate !== null) {
      return { type: 'build_house', tileIndex: buildCandidate };
    }
    return { type: 'end_turn' };
  }

  return null;
}

function pickBotBuildTile(
  state: MonopolyGameState,
  bot: { id: string; cash: number },
  diff: BotDifficulty,
): number | null {
  const cashBuffer = diff === 'hard' ? 1800 : diff === 'medium' ? 2200 : 3000;
  for (const group of COLOR_GROUP_ORDER) {
    if (!ownsFullColorGroup(state, bot.id, group)) continue;
    for (const idx of getGroupTileIndices(group)) {
      const prop = state.properties[idx];
      // Hard AI strategy: hold at 4 houses during housing shortage to starve opponents!
      if (diff === 'hard' && getPropertyLevel(prop) === 4 && state.bankHousesRemaining <= 8) {
        continue;
      }
      const check = canBuildOnTile(state, bot.id, idx);
      const cost = getTileSpec(idx).houseCost ?? 0;
      if (check.ok && bot.cash >= cost + cashBuffer) {
        return idx;
      }
    }
  }
  return null;
}

export function getNeededActorIdForBotStep(state: MonopolyGameState): string | null {
  if (state.phase === 'game_over' || state.phase === 'lobby') return null;
  if (state.phase === 'jail_entry_confirm' && state.pendingJailEntry?.playerId) {
    const p = getPlayerById(state, state.pendingJailEntry.playerId);
    return p?.playerType === 'bot' ? p.id : null;
  }
  if (state.phase === 'tax_choice' && state.pendingTaxChoice?.playerId) {
    const p = getPlayerById(state, state.pendingTaxChoice.playerId);
    return p?.playerType === 'bot' ? p.id : null;
  }
  if (state.phase === 'card_reveal' && state.lastDrawnCard?.playerId) {
    const p = getPlayerById(state, state.lastDrawnCard.playerId);
    return p?.playerType === 'bot' ? p.id : null;
  }
  if (state.phase === 'auction' && state.activeAuction?.currentBidderId) {
    const bidder = getPlayerById(state, state.activeAuction.currentBidderId);
    return bidder?.playerType === 'bot' ? bidder.id : null;
  }
  if (state.phase === 'trade_pending' && state.activeTrade?.toPlayerId) {
    const target = getPlayerById(state, state.activeTrade.toPlayerId);
    return target?.playerType === 'bot' ? target.id : null;
  }
  if (state.phase === 'debt_resolution' && state.pendingDebt?.debtorId) {
    const debtor = getPlayerById(state, state.pendingDebt.debtorId);
    return debtor?.playerType === 'bot' ? debtor.id : null;
  }
  if (state.phase === 'mortgage_transfer' && state.pendingMortgageTransfers[0]) {
    const p = getPlayerById(state, state.pendingMortgageTransfers[0].playerId);
    return p?.playerType === 'bot' ? p.id : null;
  }
  const cur = getCurrentPlayer(state);
  return cur?.playerType === 'bot' ? cur.id : null;
}

// ---------------------------------------------------------------------------
// Online Server Room Sync + SSE Client (gracefully optional for offline mode)
// ---------------------------------------------------------------------------
function buildHeaders(cfg: MonopolyLaunchConfig): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  if (cfg.authToken) headers.Authorization = `Bearer ${cfg.authToken}`;
  if (cfg.guestToken) headers['X-Guest-Token'] = cfg.guestToken;
  return headers;
}

const CARD_SPEC_BY_ID = new Map(
  [...CHANCE_CARDS, ...COMMUNITY_CHEST_CARDS].map((c) => [c.id, c]),
);

const SERVER_EVENT_TYPE_MAP: Record<string, MonopolyGameState['events'][number]['type']> = {
  go_salary: 'passed_go',
  rent_charged: 'rent_paid',
  utility_card_rent: 'rent_paid',
  no_rent_owner_in_jail: 'rent_waived',
  rent_waived: 'rent_waived',
  tax_due: 'tax_paid',
  tax_choice_prompt: 'tax_choice_prompt',
  free_parking_pot: 'free_parking_won',
  build_house: 'house_built',
  sell_house: 'house_sold',
  sell_house_shortage: 'house_sold',
  mortgage: 'property_mortgaged',
  unmortgage: 'property_unmortgaged',
  mortgage_transfer_fee: 'mortgage_transfer_resolved',
  mortgage_transfer_unmortgage: 'mortgage_transfer_resolved',
  mortgage_transfer_kept: 'mortgage_transfer_resolved',
  mortgage_transfer_unmortgaged: 'mortgage_transfer_resolved',
  auction_no_bids: 'auction_unsold',
  jail_entry_prompt: 'jail_entry_prompt',
  jail_bail_paid: 'left_jail',
  jail_goojf_used: 'left_jail',
  jail_doubles_escape: 'left_jail',
  jail_forced_bail: 'left_jail',
  bankruptcy: 'player_bankrupt',
  bankruptcy_bank: 'player_bankrupt',
  bankruptcy_multi: 'player_bankrupt',
  bankruptcy_multi_creditor: 'player_bankrupt',
  vietnam_quick_win: 'vietnam_quick_win',
};

function normalizeGoojfCards(raw: unknown): GoojfCardOrigin[] {
  if (!Array.isArray(raw)) return [];
  const out: GoojfCardOrigin[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const s = item.trim().toLowerCase();
      if (s === 'community_chest' || s === 'cc05' || s === 'chest') out.push('community_chest');
      else out.push('chance');
    } else if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const rawDeck = String(rec.deck ?? rec.Deck ?? rec.origin ?? rec.cardId ?? rec.id ?? '').toLowerCase();
      if (rawDeck === 'community_chest' || rawDeck === 'cc05' || rawDeck.includes('chest')) {
        out.push('community_chest');
      } else {
        out.push('chance');
      }
    }
  }
  return out;
}

function normalizeSentiment(raw: unknown): CardSentiment | undefined {
  if (raw === 'positive' || raw === 'negative' || raw === 'neutral') return raw;
  return undefined;
}

export function serializeWireAction(action: ActionPayload): Record<string, unknown> {
  switch (action.type) {
    case 'pay_jail_bail':
      return { type: 'pay_bail' };
    case 'use_jail_card':
      return { type: 'use_goojf' };
    case 'roll_jail_doubles':
      return { type: 'roll_dice' };
    case 'confirm_jail_use_goojf':
      return { type: 'confirm_jail_use_goojf' };
    case 'confirm_jail_enter':
      return { type: 'confirm_jail_enter' };
    case 'choose_income_tax':
      return { type: 'choose_income_tax', taxChoice: action.taxChoice, choice: action.taxChoice };
    case 'acknowledge_card':
      return { type: 'acknowledge_card' };
    case 'roll_utility_dice':
      return { type: 'roll_utility_dice' };
    case 'build_house':
    case 'mortgage_property':
    case 'unmortgage_property':
      return { type: action.type, tileIndex: action.tileIndex, tileId: action.tileIndex };
    case 'sell_house':
      return {
        type: action.type,
        tileIndex: action.tileIndex,
        tileId: action.tileIndex,
        ...(action.targetLevel !== undefined ? { targetLevel: action.targetLevel } : {}),
      };
    case 'resolve_mortgage_transfer':
      return {
        type: action.type,
        transferId: action.transferId,
        choice: action.choice,
        ...(action.tileIndex !== undefined ? { tileIndex: action.tileIndex, tileId: action.tileIndex } : {}),
      };
    case 'propose_trade':
      return {
        ...action,
        offerTileIds: action.offerTiles,
        requestTileIds: action.requestTiles,
      };
    default:
      return { ...action };
  }
}

export function normalizeServerGameState(raw: unknown): MonopolyGameState | null {
  if (!raw || typeof raw !== 'object') return null;
  const st = raw as Record<string, unknown>;
  if (typeof st.phase !== 'string' || !Array.isArray(st.players)) return null;

  const base = st as unknown as MonopolyGameState;
  const players = base.players.map((p) => ({
    ...p,
    goojfCards: normalizeGoojfCards((p as unknown as Record<string, unknown>).goojfCards),
  }));
  const events = Array.isArray(base.events)
    ? base.events.map((ev) => ({
        ...ev,
        type: SERVER_EVENT_TYPE_MAP[String(ev.type)] ?? ev.type,
      }))
    : [];

  const rawRules = (st.rules && typeof st.rules === 'object' ? st.rules : {}) as Record<string, unknown>;
  const rawLimit = typeof rawRules.turnLimit === 'number' ? rawRules.turnLimit : 0;
  const turnLimit: MonopolyTurnLimit =
    rawLimit === 35 ? 35 : rawLimit === 60 ? 60 : rawLimit === 100 ? 100 : 0;
  const rules: MonopolyGameState['rules'] = {
    freeParkingPot: Boolean(rawRules.freeParkingPot),
    doubleGoSalary: Boolean(rawRules.doubleGoSalary),
    turnLimit,
    incomeTaxChoice: Boolean(rawRules.incomeTaxChoice),
    noRentInJail: Boolean(rawRules.noRentInJail),
    skipAuctionOnDecline: Boolean(rawRules.skipAuctionOnDecline),
    vietnamQuickWin: Boolean(rawRules.vietnamQuickWin),
  };

  let pendingJailEntry: PendingJailEntry | null = null;
  if (st.pendingJailEntry && typeof st.pendingJailEntry === 'object') {
    const pje = st.pendingJailEntry as Record<string, unknown>;
    const rawSrc = String(pje.source ?? 'go_to_jail_tile');
    const source: PendingJailEntry['source'] =
      rawSrc === 'card' || rawSrc === 'three_doubles' ? rawSrc : 'go_to_jail_tile';
    pendingJailEntry = {
      playerId: String(pje.playerId ?? ''),
      source,
      reasonVi: String(pje.reasonVi ?? 'Lệnh vào Nhà Tù!'),
      ...(typeof pje.reasonEn === 'string' ? { reasonEn: pje.reasonEn } : {}),
      ...(typeof pje.cardId === 'string' && pje.cardId ? { cardId: pje.cardId } : {}),
      goojfCount: typeof pje.goojfCount === 'number' ? pje.goojfCount : 1,
    };
  }

  let pendingTaxChoice: PendingTaxChoice | null = null;
  if (st.pendingTaxChoice && typeof st.pendingTaxChoice === 'object') {
    const ptc = st.pendingTaxChoice as Record<string, unknown>;
    pendingTaxChoice = {
      playerId: String(ptc.playerId ?? ''),
      tileIndex: typeof ptc.tileIndex === 'number' ? ptc.tileIndex : 4,
      fixedAmount: typeof ptc.fixedAmount === 'number' ? ptc.fixedAmount : 2000,
      percentAmount: typeof ptc.percentAmount === 'number' ? ptc.percentAmount : 1500,
    };
  }

  const pendingUtilityRoll = Boolean(st.pendingUtilityRoll);

  let phase = base.phase;
  const curIdx = typeof base.currentPlayerIndex === 'number' ? base.currentPlayerIndex : 0;
  const curPlayer = players[curIdx];
  if (phase === 'pre_roll' && curPlayer?.inJail) {
    phase = 'jail_decision';
  } else if (phase === 'card_reveal' && pendingUtilityRoll) {
    phase = 'utility_card_roll';
  }

  let lastDrawnCard = base.lastDrawnCard ?? null;
  if (lastDrawnCard && lastDrawnCard.card) {
    const rawDrawn = lastDrawnCard as unknown as Record<string, unknown>;
    const rawCard = lastDrawnCard.card as unknown as Record<string, unknown>;
    const cardId = typeof rawCard.id === 'string' ? rawCard.id : '';
    const localSpec = CARD_SPEC_BY_ID.get(cardId);
    const wireSentiment =
      normalizeSentiment(rawDrawn.sentiment) ?? normalizeSentiment(rawCard.sentiment);
    const tileIndex =
      typeof rawDrawn.tileIndex === 'number'
        ? rawDrawn.tileIndex
        : curPlayer?.position;
    if (localSpec) {
      lastDrawnCard = {
        ...lastDrawnCard,
        card: localSpec,
        ...(tileIndex !== undefined ? { tileIndex } : {}),
        sentiment: wireSentiment ?? localSpec.sentiment,
      };
    } else if (typeof rawCard.titleVi !== 'string') {
      const title = typeof rawCard.title === 'string' ? rawCard.title : cardId;
      const desc = typeof rawCard.description === 'string' ? rawCard.description : '';
      lastDrawnCard = {
        ...lastDrawnCard,
        ...(tileIndex !== undefined ? { tileIndex } : {}),
        sentiment: wireSentiment ?? 'neutral',
        card: {
          ...lastDrawnCard.card,
          sentiment: wireSentiment ?? 'neutral',
          titleVi: title,
          titleEn: title,
          titleJa: title,
          textVi: desc,
          textEn: desc,
          textJa: desc,
        },
      };
    }
  }

  const normalized: MonopolyGameState = {
    ...base,
    rules,
    phase,
    players,
    properties: base.properties && typeof base.properties === 'object' ? base.properties : {},
    pendingJailEntry,
    pendingTaxChoice,
    pendingUtilityRoll,
    pendingMortgageTransfers: Array.isArray(base.pendingMortgageTransfers)
      ? base.pendingMortgageTransfers
      : [],
    events,
    standings: Array.isArray(base.standings) ? base.standings : [],
    chanceDeck: Array.isArray(base.chanceDeck) ? base.chanceDeck : [],
    chanceDiscard: Array.isArray(base.chanceDiscard) ? base.chanceDiscard : [],
    communityDeck: Array.isArray(base.communityDeck) ? base.communityDeck : [],
    communityDiscard: Array.isArray(base.communityDiscard) ? base.communityDiscard : [],
    lastDrawnCard,
  };

  if (normalized.lastDrawnCard && !normalized.lastDrawnCard.sentiment) {
    normalized.lastDrawnCard = {
      ...normalized.lastDrawnCard,
      sentiment: resolveCardSentiment(
        normalized,
        normalized.lastDrawnCard.card,
        normalized.lastDrawnCard.playerId,
      ),
    };
  }

  return normalized;
}

function extractGameStateFromRoomJson(raw: unknown): MonopolyGameState | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  if (rec.gameState && typeof rec.gameState === 'object') {
    return normalizeServerGameState(rec.gameState);
  }
  const room = rec.room && typeof rec.room === 'object' ? (rec.room as Record<string, unknown>) : null;
  if (room?.gameState && typeof room.gameState === 'object') {
    return normalizeServerGameState(room.gameState);
  }
  return normalizeServerGameState(rec);
}

export async function postOnlineLeaveRoom(cfg: MonopolyLaunchConfig): Promise<void> {
  if (!cfg.roomId) return;
  try {
    await fetch(
      `${cfg.apiBaseUrl}/api/minigames/monopoly/rooms/${encodeURIComponent(cfg.roomId)}/leave`,
      {
        method: 'POST',
        headers: buildHeaders(cfg),
        body: JSON.stringify({}),
      },
    );
  } catch {
    // Best-effort cleanup on leave
  }
}

export class OnlineHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'OnlineHttpError';
    this.status = status;
  }
}

export async function fetchOnlineRoomState(
  cfg: MonopolyLaunchConfig,
): Promise<MonopolyGameState | null> {
  if (!cfg.roomId) return null;
  const res = await fetch(
    `${cfg.apiBaseUrl}/api/minigames/monopoly/rooms/${encodeURIComponent(cfg.roomId)}`,
    {
      method: 'GET',
      headers: buildHeaders(cfg),
    },
  );
  if (!res.ok) throw new OnlineHttpError(res.status, `room_http_${res.status}`);
  const data = (await res.json()) as unknown;
  return extractGameStateFromRoomJson(data);
}

export async function postOnlineRoomAction(
  cfg: MonopolyLaunchConfig,
  action: ActionPayload,
): Promise<MonopolyGameState | null> {
  if (!cfg.roomId) return null;
  const wirePayload = serializeWireAction(action);
  const res = await fetch(
    `${cfg.apiBaseUrl}/api/minigames/monopoly/rooms/${encodeURIComponent(cfg.roomId)}/action`,
    {
      method: 'POST',
      headers: buildHeaders(cfg),
      body: JSON.stringify(wirePayload),
    },
  );
  if (!res.ok) throw new OnlineHttpError(res.status, `action_http_${res.status}`);
  const data = (await res.json()) as unknown;
  return extractGameStateFromRoomJson(data);
}

export async function postOnlineStepAi(
  cfg: MonopolyLaunchConfig,
): Promise<MonopolyGameState | null> {
  if (!cfg.roomId) return null;
  const res = await fetch(
    `${cfg.apiBaseUrl}/api/minigames/monopoly/rooms/${encodeURIComponent(cfg.roomId)}/step-ai`,
    {
      method: 'POST',
      headers: buildHeaders(cfg),
      body: JSON.stringify({}),
    },
  );
  if (!res.ok) throw new OnlineHttpError(res.status, `step_ai_http_${res.status}`);
  const data = (await res.json()) as unknown;
  return extractGameStateFromRoomJson(data);
}

export function subscribeOnlineRoomStream(
  cfg: MonopolyLaunchConfig,
  onState: (next: MonopolyGameState) => void,
): () => void {
  if (!cfg.roomId || typeof EventSource === 'undefined') return () => {};
  const qs: string[] = [];
  if (cfg.authToken) qs.push(`token=${encodeURIComponent(cfg.authToken)}`);
  if (cfg.guestToken) qs.push(`guestToken=${encodeURIComponent(cfg.guestToken)}`);
  const url = `${cfg.apiBaseUrl}/api/minigames/monopoly/rooms/${encodeURIComponent(cfg.roomId)}/stream${qs.length > 0 ? `?${qs.join('&')}` : ''}`;

  let es: EventSource | null = null;
  let closed = false;
  const triggerResyncFetch = () => {
    void fetchOnlineRoomState(cfg)
      .then((fresh) => {
        if (!closed && fresh) onState(fresh);
      })
      .catch(() => {});
  };
  try {
    es = new EventSource(url);
    const handleMsg = (evt: MessageEvent) => {
      try {
        const parsed = JSON.parse(String(evt.data ?? '{}')) as unknown;
        const next = extractGameStateFromRoomJson(parsed);
        if (next) onState(next);
      } catch {
        // Ignore malformed SSE packets
      }
    };
    const handleResync = (evt: MessageEvent) => {
      try {
        const parsed = JSON.parse(String(evt.data ?? '{}')) as unknown;
        const next = extractGameStateFromRoomJson(parsed);
        if (next) {
          onState(next);
          return;
        }
      } catch {
        // Fall through to full room snapshot refetch
      }
      triggerResyncFetch();
    };
    es.addEventListener('state_update', handleMsg);
    es.addEventListener('resync', handleResync);
    es.addEventListener('connected', handleMsg);
  } catch {
    es = null;
  }
  return () => {
    closed = true;
    try {
      es?.close();
    } catch {
      // Ignore close errors
    }
  };
}

// ---------------------------------------------------------------------------
// Procedural Luxury Web Audio SFX (zero external audio files)
// ---------------------------------------------------------------------------
let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    const Ctor =
      typeof window !== 'undefined'
        ? (window.AudioContext ??
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (!Ctor) return null;
    if (!sharedAudioCtx) sharedAudioCtx = new Ctor();
    if (sharedAudioCtx.state === 'suspended') void sharedAudioCtx.resume().catch(() => {});
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export type SoundFxKind =
  | 'dice'
  | 'cash'
  | 'build'
  | 'card'
  | 'card_tile_glow'
  | 'card_roulette_tick'
  | 'card_positive'
  | 'card_negative'
  | 'jail_confirm_prompt'
  | 'vn_quick_win'
  | 'gavel'
  | 'jail'
  | 'win';

export function playMonopolySound(kind: SoundFxKind, muted: boolean, pitchProgress = 0): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const playTone = (
      freq: number,
      start: number,
      dur: number,
      type: OscillatorType,
      gainVal: number,
      endFreq?: number,
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      if (endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), start + dur);
      }
      gain.gain.setValueAtTime(gainVal, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur);
    };

    if (kind === 'dice') {
      playTone(190, now, 0.05, 'triangle', 0.14);
      playTone(260, now + 0.06, 0.05, 'triangle', 0.12);
      playTone(320, now + 0.12, 0.06, 'sine', 0.1);
    } else if (kind === 'cash') {
      playTone(880, now, 0.09, 'sine', 0.1);
      playTone(1318, now + 0.07, 0.14, 'sine', 0.11);
    } else if (kind === 'build') {
      playTone(140, now, 0.08, 'square', 0.09);
      playTone(220, now + 0.07, 0.09, 'triangle', 0.1);
    } else if (kind === 'card') {
      playTone(520, now, 0.08, 'sine', 0.08);
      playTone(680, now + 0.05, 0.1, 'sine', 0.08);
    } else if (kind === 'card_tile_glow') {
      playTone(587, now, 0.14, 'sine', 0.08);
      playTone(880, now + 0.08, 0.16, 'triangle', 0.09);
      playTone(1174, now + 0.16, 0.24, 'sine', 0.09);
    } else if (kind === 'card_roulette_tick') {
      const clamped = Math.max(0, Math.min(1, pitchProgress));
      const baseHz = 620 + clamped * 320;
      playTone(baseHz, now, 0.032, 'triangle', 0.095, baseHz * 0.72);
      playTone(baseHz * 1.5, now, 0.018, 'sine', 0.045);
    } else if (kind === 'card_positive') {
      playTone(523.25, now, 0.12, 'triangle', 0.1);
      playTone(659.25, now + 0.07, 0.14, 'triangle', 0.1);
      playTone(783.99, now + 0.14, 0.16, 'sine', 0.11);
      playTone(987.77, now + 0.21, 0.2, 'sine', 0.11);
      playTone(1174.66, now + 0.28, 0.34, 'sine', 0.12);
    } else if (kind === 'card_negative') {
      playTone(311.13, now, 0.18, 'sawtooth', 0.085, 293.66);
      playTone(261.63, now + 0.14, 0.2, 'sawtooth', 0.085, 233.08);
      playTone(220.0, now + 0.28, 0.32, 'sawtooth', 0.09, 174.61);
      playTone(82, now + 0.06, 0.44, 'triangle', 0.14, 42);
    } else if (kind === 'jail_confirm_prompt') {
      playTone(330, now, 0.12, 'triangle', 0.11);
      playTone(440, now + 0.13, 0.18, 'triangle', 0.11);
    } else if (kind === 'vn_quick_win') {
      playTone(523.25, now, 0.11, 'triangle', 0.12);
      playTone(659.25, now + 0.1, 0.11, 'triangle', 0.12);
      playTone(783.99, now + 0.2, 0.13, 'triangle', 0.12);
      playTone(1046.5, now + 0.32, 0.2, 'sine', 0.14);
      playTone(1318.5, now + 0.48, 0.38, 'sine', 0.14);
    } else if (kind === 'gavel') {
      playTone(160, now, 0.1, 'triangle', 0.16);
      playTone(130, now + 0.14, 0.12, 'triangle', 0.16);
    } else if (kind === 'jail') {
      playTone(220, now, 0.14, 'sawtooth', 0.08);
      playTone(165, now + 0.12, 0.18, 'sawtooth', 0.08);
    } else if (kind === 'win') {
      playTone(523, now, 0.12, 'triangle', 0.11);
      playTone(659, now + 0.11, 0.12, 'triangle', 0.11);
      playTone(784, now + 0.22, 0.15, 'triangle', 0.12);
      playTone(1046, now + 0.36, 0.28, 'sine', 0.13);
    }
  } catch {
    // Non-fatal audio synthesis errors
  }
}
