import {
  CHANCE_CARDS,
  COLOR_GROUP_ORDER,
  COMMUNITY_CHEST_CARDS,
  DEFAULT_GAME_RULES,
  MONOPOLY_CONSTANTS,
  OWNABLE_TILE_INDICES,
  TOKEN_SPECS,
  getGroupTileIndices,
  getTileSpec,
} from './boardData';
import type {
  BotDifficulty,
  CardDeckType,
  ColorGroup,
  FinalStanding,
  GameEvent,
  GameEventType,
  GameMode,
  GameRulesConfig,
  MonopolyGameState,
  PlayerState,
  PropertyState,
  RuleMode,
  TokenId,
} from './monopolyTypes';

export function computeRuleMode(rules: GameRulesConfig): RuleMode {
  if (
    rules.freeParkingPot ||
    rules.doubleGoSalary ||
    rules.turnLimit > 0 ||
    rules.incomeTaxChoice ||
    rules.noRentInJail ||
    rules.skipAuctionOnDecline ||
    rules.vietnamQuickWin
  ) {
    return 'house';
  }
  return 'official';
}

/**
 * Returns a Get Out of Jail Free card (`CH10` or `CC05`) to the BOTTOM of its
 * exact origin live deck (`chanceDeck` or `communityDeck`), preventing duplicates.
 */
export function returnGoojfToOriginDeck(state: MonopolyGameState, origin: CardDeckType): void {
  if (origin === 'chance') {
    state.chanceDiscard = state.chanceDiscard.filter((id) => id !== 'CH10');
    if (!state.chanceDeck.includes('CH10')) {
      state.chanceDeck.push('CH10');
    }
  } else {
    state.communityDiscard = state.communityDiscard.filter((id) => id !== 'CC05');
    if (!state.communityDeck.includes('CC05')) {
      state.communityDeck.push('CC05');
    }
  }
}

export interface RngProvider {
  rollDie: () => number;
  shuffle: <T>(arr: readonly T[]) => T[];
}

export const DEFAULT_RNG: RngProvider = {
  rollDie: () => Math.floor(Math.random() * 6) + 1,
  shuffle: <T,>(arr: readonly T[]): T[] => {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  },
};

export interface CreateGameOptions {
  gameId?: string;
  roomCode?: string;
  mode?: GameMode;
  botDifficulty?: BotDifficulty;
  rules?: Partial<GameRulesConfig>;
  players: Array<{
    id: string;
    playerType: 'user' | 'guest' | 'bot';
    playerId?: string | null;
    displayName: string;
    tokenId: TokenId;
    botDifficulty?: BotDifficulty;
    avatarUrl?: string | null;
    avatarSeed?: string | null;
  }>;
  rng?: RngProvider;
}

const BOT_NAMES_VN = ['Minh Khôi AI', 'Thảo Vy AI', 'Quốc Bảo AI', 'Ngọc Hân AI'];

export function buildSoloBotRoster(params: {
  playerId: string;
  playerType: 'user' | 'guest';
  playerName: string;
  tokenId: TokenId;
  maxPlayers: number;
  botDifficulty: BotDifficulty;
  avatarUrl?: string | null;
  avatarSeed?: string | null;
}): CreateGameOptions['players'] {
  const count = Math.max(2, Math.min(4, params.maxPlayers));
  const usedTokens = new Set<TokenId>([params.tokenId]);
  const remainingTokens = TOKEN_SPECS.map((t) => t.id).filter((id) => !usedTokens.has(id));
  const list: CreateGameOptions['players'] = [
    {
      id: params.playerId,
      playerType: params.playerType,
      playerId: params.playerId,
      displayName: params.playerName,
      tokenId: params.tokenId,
      avatarUrl: params.avatarUrl ?? null,
      avatarSeed: params.avatarSeed ?? null,
    },
  ];
  for (let i = 1; i < count; i += 1) {
    list.push({
      id: `bot-${i}`,
      playerType: 'bot',
      playerId: null,
      displayName: BOT_NAMES_VN[(i - 1) % BOT_NAMES_VN.length],
      tokenId: remainingTokens[(i - 1) % remainingTokens.length],
      botDifficulty: params.botDifficulty,
    });
  }
  return list;
}

export function nowIso(): string {
  return new Date().toISOString();
}

function clonePendingDebt(debt: NonNullable<MonopolyGameState['pendingDebt']>): NonNullable<MonopolyGameState['pendingDebt']> {
  const creditorSplit = debt.creditorSplit;
  let clonedSplit: NonNullable<MonopolyGameState['pendingDebt']>['creditorSplit'];
  if (creditorSplit) {
    clonedSplit = new Array(creditorSplit.length);
    for (let i = 0; i < creditorSplit.length; i += 1) {
      const s = creditorSplit[i];
      clonedSplit[i] = { playerId: s.playerId, amount: s.amount };
    }
  }
  return {
    id: debt.id,
    debtorId: debt.debtorId,
    creditorId: debt.creditorId,
    ...(clonedSplit !== undefined ? { creditorSplit: clonedSplit } : {}),
    amount: debt.amount,
    reason: debt.reason,
    ...(debt.goesToFreeParking !== undefined ? { goesToFreeParking: debt.goesToFreeParking } : {}),
    ...(debt.cardLocked !== undefined ? { cardLocked: debt.cardLocked } : {}),
    resumePhase: debt.resumePhase,
    ...(debt.pendingJailRoll !== undefined
      ? {
          pendingJailRoll: debt.pendingJailRoll
            ? [debt.pendingJailRoll[0], debt.pendingJailRoll[1]]
            : null,
        }
      : {}),
  };
}

/**
 * Fast structural state clone replacing JSON.parse(JSON.stringify(state)).
 * Deep-copies every mutable branch (players, properties, decks, auctions, trades,
 * debts, transfers, cards, events, standings) with zero shared mutation references.
 */
export function cloneState(state: MonopolyGameState): MonopolyGameState {
  const srcPlayers = state.players;
  const players: PlayerState[] = new Array(srcPlayers.length);
  for (let i = 0; i < srcPlayers.length; i += 1) {
    const p = srcPlayers[i];
    players[i] = { ...p, goojfCards: p.goojfCards.slice() };
  }

  const srcProps = state.properties;
  const properties: Record<number, PropertyState> = {};
  for (const key in srcProps) {
    const prop = srcProps[key];
    if (prop) {
      properties[key] = {
        tileIndex: prop.tileIndex,
        ownerId: prop.ownerId,
        houses: prop.houses,
        hotel: prop.hotel,
        mortgaged: prop.mortgaged,
      };
    }
  }

  const srcTransfers = state.pendingMortgageTransfers;
  const pendingMortgageTransfers = new Array(srcTransfers.length);
  for (let i = 0; i < srcTransfers.length; i += 1) {
    pendingMortgageTransfers[i] = { ...srcTransfers[i] };
  }

  const srcEvents = state.events;
  const events: GameEvent[] = new Array(srcEvents.length);
  for (let i = 0; i < srcEvents.length; i += 1) {
    const ev = srcEvents[i];
    events[i] = ev.dice ? { ...ev, dice: [ev.dice[0], ev.dice[1]] } : { ...ev };
  }

  const srcStandings = state.standings;
  const standings: FinalStanding[] =
    srcStandings.length > 0 ? srcStandings.map((s) => ({ ...s })) : [];

  let pendingDebtQueue: MonopolyGameState['pendingDebtQueue'];
  if (state.pendingDebtQueue) {
    pendingDebtQueue = new Array(state.pendingDebtQueue.length);
    for (let i = 0; i < state.pendingDebtQueue.length; i += 1) {
      pendingDebtQueue[i] = clonePendingDebt(state.pendingDebtQueue[i]);
    }
  }

  const auc = state.activeAuction;
  const tr = state.activeTrade;
  const drawn = state.lastDrawnCard;

  return {
    ...state,
    rules: {
      freeParkingPot: Boolean(state.rules.freeParkingPot),
      doubleGoSalary: Boolean(state.rules.doubleGoSalary),
      turnLimit: state.rules.turnLimit,
      incomeTaxChoice: Boolean(state.rules.incomeTaxChoice),
      noRentInJail: Boolean(state.rules.noRentInJail),
      skipAuctionOnDecline: Boolean(state.rules.skipAuctionOnDecline),
      vietnamQuickWin: Boolean(state.rules.vietnamQuickWin),
    },
    players,
    properties,
    lastDice: state.lastDice ? [state.lastDice[0], state.lastDice[1]] : null,
    pendingJailEntry: state.pendingJailEntry ? { ...state.pendingJailEntry } : null,
    pendingTaxChoice: state.pendingTaxChoice ? { ...state.pendingTaxChoice } : null,
    activeAuction: auc
      ? {
          ...auc,
          queueRemainingTileIndices: auc.queueRemainingTileIndices.slice(),
          activeBidderIds: auc.activeBidderIds.slice(),
          passedPlayerIds: auc.passedPlayerIds.slice(),
        }
      : null,
    activeTrade: tr
      ? {
          ...tr,
          offerTiles: tr.offerTiles.slice(),
          requestTiles: tr.requestTiles.slice(),
        }
      : null,
    pendingDebt: state.pendingDebt ? clonePendingDebt(state.pendingDebt) : null,
    ...(pendingDebtQueue !== undefined ? { pendingDebtQueue } : {}),
    pendingMortgageTransfers,
    lastDrawnCard: drawn ? { ...drawn, card: { ...drawn.card } } : null,
    chanceDeck: state.chanceDeck.slice(),
    chanceDiscard: state.chanceDiscard.slice(),
    communityDeck: state.communityDeck.slice(),
    communityDiscard: state.communityDiscard.slice(),
    events,
    standings,
  };
}

export function pushEvent(
  state: MonopolyGameState,
  type: GameEventType,
  messageVi: string,
  messageEn: string,
  extra?: Partial<Omit<GameEvent, 'seq' | 'type' | 'messageVi' | 'messageEn' | 'timestamp'>>,
): void {
  const evt: GameEvent = {
    seq: state.nextEventSeq,
    type,
    messageVi,
    messageEn,
    timestamp: nowIso(),
    ...extra,
  };
  state.nextEventSeq += 1;
  state.events.push(evt);
  if (state.events.length > MONOPOLY_CONSTANTS.EVENT_LOG_LIMIT) {
    state.events = state.events.slice(-MONOPOLY_CONSTANTS.EVENT_LOG_LIMIT);
  }
}

export function getPlayerById(state: MonopolyGameState, id: string): PlayerState | undefined {
  return state.players.find((p) => p.id === id);
}

export function getCurrentPlayer(state: MonopolyGameState): PlayerState {
  return state.players[state.currentPlayerIndex];
}

export function getActivePlayers(state: MonopolyGameState): PlayerState[] {
  return state.players.filter((p) => !p.bankrupt);
}

export function getPropertyLevel(prop: PropertyState): number {
  return prop.hotel ? 5 : prop.houses;
}

export function ownsFullColorGroup(
  state: MonopolyGameState,
  playerId: string,
  group: ColorGroup,
): boolean {
  return getGroupTileIndices(group).every((idx) => state.properties[idx]?.ownerId === playerId);
}

export function groupHasAnyMortgaged(state: MonopolyGameState, group: ColorGroup): boolean {
  return getGroupTileIndices(group).some((idx) => Boolean(state.properties[idx]?.mortgaged));
}

export function groupHasAnyBuildings(state: MonopolyGameState, group: ColorGroup): boolean {
  return getGroupTileIndices(group).some((idx) => {
    const p = state.properties[idx];
    return Boolean(p && (p.houses > 0 || p.hotel));
  });
}

export function countOwnedRailroads(state: MonopolyGameState, ownerId: string): number {
  return MONOPOLY_CONSTANTS.RAILROAD_TILES.filter(
    (idx) => state.properties[idx]?.ownerId === ownerId,
  ).length;
}

export function countOwnedUtilities(state: MonopolyGameState, ownerId: string): number {
  return MONOPOLY_CONSTANTS.UTILITY_TILES.filter(
    (idx) => state.properties[idx]?.ownerId === ownerId,
  ).length;
}

export function calculateTileRent(
  state: MonopolyGameState,
  tileIndex: number,
  diceSum: number,
  options?: { doubleRailroadRent?: boolean; chanceUtilityRollSum?: number },
): number {
  const tile = getTileSpec(tileIndex);
  const prop = state.properties[tileIndex];
  if (!prop || !prop.ownerId || prop.mortgaged) return 0;

  if (tile.type === 'railroad') {
    const count = Math.max(1, Math.min(4, countOwnedRailroads(state, prop.ownerId)));
    const base = MONOPOLY_CONSTANTS.RAILROAD_RENTS[count - 1];
    return options?.doubleRailroadRent ? base * 2 : base;
  }

  if (tile.type === 'utility') {
    if (options?.chanceUtilityRollSum !== undefined) {
      return options.chanceUtilityRollSum * MONOPOLY_CONSTANTS.UTILITY_BOTH_MULTIPLIER;
    }
    const count = countOwnedUtilities(state, prop.ownerId);
    const mult =
      count >= 2
        ? MONOPOLY_CONSTANTS.UTILITY_BOTH_MULTIPLIER
        : MONOPOLY_CONSTANTS.UTILITY_SINGLE_MULTIPLIER;
    return diceSum * mult;
  }

  if (tile.type === 'property' && tile.rents && tile.colorGroup) {
    const lvl = getPropertyLevel(prop);
    if (lvl > 0) return tile.rents[lvl];
    const isMonopoly = ownsFullColorGroup(state, prop.ownerId, tile.colorGroup);
    return isMonopoly ? tile.rents[0] * 2 : tile.rents[0];
  }
  return 0;
}

export function computePlayerNetWorth(state: MonopolyGameState, playerId: string): number {
  const player = getPlayerById(state, playerId);
  if (!player) return 0;
  let total = Math.max(0, player.cash);
  for (const idx of OWNABLE_TILE_INDICES) {
    const prop = state.properties[idx];
    if (!prop || prop.ownerId !== playerId) continue;
    const tile = getTileSpec(idx);
    total += prop.mortgaged ? tile.mortgageValue ?? 0 : tile.price ?? 0;
    if (tile.houseCost) total += getPropertyLevel(prop) * tile.houseCost;
  }
  return total;
}

export function countPlayerMonopolies(state: MonopolyGameState, playerId: string): number {
  return COLOR_GROUP_ORDER.filter((g) => ownsFullColorGroup(state, playerId, g)).length;
}

export function computeMaxLiquidatableCash(state: MonopolyGameState, playerId: string): number {
  const player = getPlayerById(state, playerId);
  if (!player) return 0;
  let total = Math.max(0, player.cash);
  for (const idx of OWNABLE_TILE_INDICES) {
    const prop = state.properties[idx];
    if (!prop || prop.ownerId !== playerId) continue;
    const tile = getTileSpec(idx);
    if (tile.houseCost) total += getPropertyLevel(prop) * Math.floor(tile.houseCost / 2);
    if (!prop.mortgaged && tile.mortgageValue) total += tile.mortgageValue;
  }
  return total;
}

export function canPlayerRaiseCash(state: MonopolyGameState, playerId: string): boolean {
  for (const idx of OWNABLE_TILE_INDICES) {
    const prop = state.properties[idx];
    if (!prop || prop.ownerId !== playerId) continue;
    if (prop.houses > 0 || prop.hotel || !prop.mortgaged) return true;
  }
  return false;
}

export function canBuildOnTile(
  state: MonopolyGameState,
  playerId: string,
  tileIndex: number,
): { ok: boolean; reason?: string } {
  const player = getPlayerById(state, playerId);
  const tile = getTileSpec(tileIndex);
  const prop = state.properties[tileIndex];
  if (!player || player.bankrupt || !prop || prop.ownerId !== playerId) {
    return { ok: false, reason: 'not_owner' };
  }
  if (tile.type !== 'property' || !tile.colorGroup || !tile.houseCost) {
    return { ok: false, reason: 'not_buildable' };
  }
  if (!ownsFullColorGroup(state, playerId, tile.colorGroup)) {
    return { ok: false, reason: 'incomplete_group' };
  }
  if (groupHasAnyMortgaged(state, tile.colorGroup)) {
    return { ok: false, reason: 'group_mortgaged' };
  }
  const level = getPropertyLevel(prop);
  if (level >= 5) return { ok: false, reason: 'max_level' };

  const groupLevels = getGroupTileIndices(tile.colorGroup).map((i) =>
    getPropertyLevel(state.properties[i]),
  );
  if (level > Math.min(...groupLevels)) return { ok: false, reason: 'uneven_build' };
  if (level === 4 && state.bankHotelsRemaining <= 0) {
    return { ok: false, reason: 'no_hotels_in_bank' };
  }
  if (level < 4 && state.bankHousesRemaining <= 0) {
    return { ok: false, reason: 'no_houses_in_bank' };
  }
  if (player.cash < tile.houseCost) return { ok: false, reason: 'insufficient_cash' };
  return { ok: true };
}

export function canSellOnTile(
  state: MonopolyGameState,
  playerId: string,
  tileIndex: number,
): { ok: boolean; reason?: string; shortageTargetLevel?: number } {
  const tile = getTileSpec(tileIndex);
  const prop = state.properties[tileIndex];
  if (!prop || prop.ownerId !== playerId) return { ok: false, reason: 'not_owner' };
  if (tile.type !== 'property' || !tile.colorGroup) return { ok: false, reason: 'not_buildable' };
  const level = getPropertyLevel(prop);
  if (level <= 0) return { ok: false, reason: 'no_buildings' };
  const groupIndices = getGroupTileIndices(tile.colorGroup);
  const maxLevel = Math.max(...groupIndices.map((i) => getPropertyLevel(state.properties[i])));
  if (level < maxLevel) return { ok: false, reason: 'uneven_sell' };

  if (prop.hotel && state.bankHousesRemaining < 4) {
    let bestLevel = 0;
    for (let target = 3; target >= 0; target -= 1) {
      let housesNetNeeded = 0;
      for (const i of groupIndices) {
        const p = state.properties[i];
        if (p.hotel) housesNetNeeded += target;
        else if (p.houses > target) housesNetNeeded -= p.houses - target;
      }
      if (housesNetNeeded <= state.bankHousesRemaining) {
        bestLevel = target;
        break;
      }
    }
    return { ok: true, shortageTargetLevel: bestLevel };
  }
  return { ok: true };
}

export function canMortgageTile(
  state: MonopolyGameState,
  playerId: string,
  tileIndex: number,
): { ok: boolean; reason?: string } {
  const tile = getTileSpec(tileIndex);
  const prop = state.properties[tileIndex];
  if (!prop || prop.ownerId !== playerId) return { ok: false, reason: 'not_owner' };
  if (prop.mortgaged) return { ok: false, reason: 'already_mortgaged' };
  if (tile.colorGroup && groupHasAnyBuildings(state, tile.colorGroup)) {
    return { ok: false, reason: 'group_has_buildings' };
  }
  return { ok: true };
}

export function computeUnmortgageCost(tileIndex: number): number {
  const tile = getTileSpec(tileIndex);
  const principal = tile.mortgageValue ?? 0;
  return principal + Math.ceil(principal * 0.1);
}

export function createLocalMonopolyGame(opts: CreateGameOptions): MonopolyGameState {
  const rng = opts.rng ?? DEFAULT_RNG;
  const rules: GameRulesConfig = { ...DEFAULT_GAME_RULES, ...(opts.rules ?? {}) };
  const ruleMode: RuleMode = computeRuleMode(rules);

  const rollOffScores = new Map<string, number>();
  let tied = opts.players.map((p) => p.id);
  const finalScores = new Map<string, number>();
  for (let round = 0; round < 8 && tied.length > 0; round += 1) {
    const scoreBuckets = new Map<number, string[]>();
    for (const pid of tied) {
      const s = rng.rollDie() + rng.rollDie();
      rollOffScores.set(pid, s);
      finalScores.set(pid, (finalScores.get(pid) ?? 0) * 20 + s);
      const bucket = scoreBuckets.get(s) ?? [];
      bucket.push(pid);
      scoreBuckets.set(s, bucket);
    }
    tied = [];
    for (const group of scoreBuckets.values()) {
      if (group.length > 1) tied.push(...group);
    }
  }

  const ordered = [...opts.players].sort(
    (a, b) => (finalScores.get(b.id) ?? 0) - (finalScores.get(a.id) ?? 0),
  );
  const players: PlayerState[] = ordered.map((p, idx) => ({
    id: p.id,
    playerType: p.playerType,
    playerId: p.playerId ?? null,
    displayName: p.displayName,
    avatarUrl: p.avatarUrl ?? null,
    avatarSeed: p.avatarSeed ?? null,
    tokenId: p.tokenId,
    botDifficulty: p.botDifficulty,
    seatIndex: idx,
    position: 0,
    cash: MONOPOLY_CONSTANTS.STARTING_CASH,
    inJail: false,
    jailTurns: 0,
    goojfCards: [],
    doublesCount: 0,
    bankrupt: false,
    bankruptOrder: null,
    bankruptByPlayerId: null,
    bankruptciesInflicted: 0,
    connected: true,
    ready: true,
    rollOffScore: rollOffScores.get(p.id) ?? 7,
  }));

  const properties: Record<number, PropertyState> = {};
  for (const idx of OWNABLE_TILE_INDICES) {
    properties[idx] = { tileIndex: idx, ownerId: null, houses: 0, hotel: false, mortgaged: false };
  }

  const state: MonopolyGameState = {
    gameId: opts.gameId ?? `local-${Date.now().toString(36)}`,
    roomCode: opts.roomCode ?? 'LOCAL',
    mode: opts.mode ?? 'solo_ai',
    ruleMode,
    rules,
    botDifficulty: opts.botDifficulty ?? 'medium',
    phase: 'pre_roll',
    phaseBeforeInterrupt: null,
    turnNumber: 1,
    roundNumber: 1,
    currentPlayerIndex: 0,
    players,
    properties,
    bankHousesRemaining: MONOPOLY_CONSTANTS.MAX_BANK_HOUSES,
    bankHotelsRemaining: MONOPOLY_CONSTANTS.MAX_BANK_HOTELS,
    freeParkingPot: 0,
    lastDice: null,
    lastDiceWasDoubles: false,
    canRollAgain: false,
    hasRolledThisTurn: false,
    pendingBuyTileIndex: null,
    pendingJailEntry: null,
    pendingTaxChoice: null,
    pendingUtilityRoll: false,
    pendingUtilityTileIndex: null,
    activeAuction: null,
    activeTrade: null,
    pendingDebt: null,
    pendingMortgageTransfers: [],
    lastDrawnCard: null,
    chanceDeck: rng.shuffle(CHANCE_CARDS.map((c) => c.id)),
    chanceDiscard: [],
    communityDeck: rng.shuffle(COMMUNITY_CHEST_CARDS.map((c) => c.id)),
    communityDiscard: [],
    events: [],
    nextEventSeq: 1,
    winnerId: null,
    standings: [],
    startedAt: nowIso(),
    finishedAt: null,
    version: 1,
  };

  pushEvent(
    state,
    'game_started',
    `Ván đấu bắt đầu! ${players[0].displayName} đi trước sau lượt tung xác định thứ tự.`,
    `Match started! ${players[0].displayName} goes first after roll-off.`,
    { actorId: players[0].id },
  );
  return state;
}

export function computeFinalStandings(
  state: MonopolyGameState,
  forcedWinnerId?: string | null,
): FinalStanding[] {
  const alive = state.players.filter((p) => !p.bankrupt);
  const dead = state.players.filter((p) => p.bankrupt);
  alive.sort((a, b) => {
    if (forcedWinnerId) {
      if (a.id === forcedWinnerId) return -1;
      if (b.id === forcedWinnerId) return 1;
    }
    return computePlayerNetWorth(state, b.id) - computePlayerNetWorth(state, a.id);
  });
  dead.sort((a, b) => (b.bankruptOrder ?? 0) - (a.bankruptOrder ?? 0));
  const ranked = [...alive, ...dead];
  const modeMult = state.mode === 'solo_ai' ? 1.0 : 1.15;
  const ruleMult = state.ruleMode === 'official' ? 1.0 : 0.75;

  return ranked.map((p, idx) => {
    const placement = idx + 1;
    const netWorth = p.bankrupt ? 0 : computePlayerNetWorth(state, p.id);
    const propsOwned = OWNABLE_TILE_INDICES.filter((i) => state.properties[i]?.ownerId === p.id).length;
    const monopolies = countPlayerMonopolies(state, p.id);
    const winBonus = placement === 1 ? 5000 : placement === 2 ? 1500 : 0;
    const elimBonus = p.bankruptciesInflicted * 1500;
    const turnEffBonus = placement === 1 ? Math.max(0, (120 - state.turnNumber) * 30) : 0;
    const craftBonus = monopolies * 800;
    const rawScore = Math.round(
      (netWorth / 10 + winBonus + elimBonus + turnEffBonus + craftBonus) * modeMult * ruleMult,
    );
    const eloDelta = placement === 1 ? 28 : placement === 2 ? 6 : placement === 3 ? -12 : -22;

    return {
      playerId: p.id,
      playerType: p.playerType,
      displayName: p.displayName,
      tokenId: p.tokenId,
      placement,
      netWorth,
      finalCash: Math.max(0, p.cash),
      propertiesOwned: propsOwned,
      monopoliesCount: monopolies,
      bankruptciesInflicted: p.bankruptciesInflicted,
      score: Math.max(0, rawScore),
      eloDelta: state.ruleMode === 'official' ? eloDelta : Math.round(eloDelta * 0.5),
    };
  });
}
