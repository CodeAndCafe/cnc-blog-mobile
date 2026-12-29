import type { LocaleCode, ThemeMode, ThemePresetId } from '../../shell/shellTypes';

export type TileType =
  | 'go'
  | 'property'
  | 'railroad'
  | 'utility'
  | 'tax'
  | 'chance'
  | 'community_chest'
  | 'jail'
  | 'free_parking'
  | 'go_to_jail';

export type ColorGroup =
  | 'brown'
  | 'light_blue'
  | 'pink'
  | 'orange'
  | 'red'
  | 'yellow'
  | 'green'
  | 'dark_blue';

export type RegionKey = 'north' | 'central' | 'south';

export interface BoardTileSpec {
  index: number;
  code: string;
  type: TileType;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  shortNameVi: string;
  colorGroup?: ColorGroup;
  region?: RegionKey;
  price?: number;
  mortgageValue?: number;
  houseCost?: number;
  /** Rent tiers in integer K VND: [base, 1h, 2h, 3h, 4h, hotel]. */
  rents?: readonly [number, number, number, number, number, number];
  taxAmount?: number;
  artworkFile?: string;
}

export type CardDeckType = 'chance' | 'community_chest';

export type CardSentiment = 'positive' | 'negative' | 'neutral';

export type GameSpeed = 'relaxed' | 'normal' | 'fast';

export type CardEffectType =
  | 'move_to'
  | 'move_nearest_railroad'
  | 'move_nearest_utility'
  | 'move_back'
  | 'go_to_jail'
  | 'get_out_of_jail_free'
  | 'collect_bank'
  | 'pay_bank'
  | 'pay_each_player'
  | 'collect_each_player'
  | 'street_repairs';

export interface MonopolyCardSpec {
  id: string;
  deck: CardDeckType;
  titleVi: string;
  titleEn: string;
  titleJa: string;
  textVi: string;
  textEn: string;
  textJa: string;
  effect: CardEffectType;
  sentiment: CardSentiment;
  amount?: number;
  targetTile?: number;
  steps?: number;
  perHouse?: number;
  perHotel?: number;
  passGoSalary?: boolean;
}

export type TokenId = 'nonla' | 'xichlo' | 'dragon' | 'coffee' | 'lotus' | 'vespa';

export interface TokenSpec {
  id: TokenId;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  artworkFile: string;
  accentColor: string;
  symbol: string;
}

export interface ColorGroupPalette {
  id: ColorGroup;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  hex: string;
  lightHex: string;
  textHex: string;
  tileIndices: readonly number[];
  houseCost: number;
}

export type MonopolyTurnLimit = 0 | 35 | 60 | 100;

export interface GameRulesConfig {
  freeParkingPot: boolean;
  doubleGoSalary: boolean;
  turnLimit: MonopolyTurnLimit;
  incomeTaxChoice?: boolean;
  noRentInJail?: boolean;
  skipAuctionOnDecline?: boolean;
  vietnamQuickWin?: boolean;
}

export type RuleMode = 'official' | 'house';
export type GameMode = 'solo_ai' | 'online_pvp' | 'online_mixed';
export type PlayerType = 'user' | 'guest' | 'bot';
export type BotDifficulty = 'easy' | 'medium' | 'hard';
export type GoojfCardOrigin = CardDeckType;

export interface PlayerState {
  id: string;
  playerType: PlayerType;
  playerId?: string | null;
  displayName: string;
  username?: string | null;
  avatarUrl?: string | null;
  avatarSeed?: string | null;
  tokenId: TokenId;
  botDifficulty?: BotDifficulty;
  seatIndex: number;
  position: number;
  cash: number;
  inJail: boolean;
  jailTurns: number;
  goojfCards: GoojfCardOrigin[];
  doublesCount: number;
  bankrupt: boolean;
  bankruptOrder?: number | null;
  bankruptByPlayerId?: string | null;
  bankruptciesInflicted: number;
  connected: boolean;
  ready: boolean;
  rollOffScore?: number;
}

export interface PropertyState {
  tileIndex: number;
  ownerId: string | null;
  houses: number;
  hotel: boolean;
  mortgaged: boolean;
}

export type AuctionReason = 'declined_purchase' | 'bank_bankruptcy';

export interface AuctionState {
  id: string;
  tileIndex: number;
  reason: AuctionReason;
  queueRemainingTileIndices: number[];
  currentBid: number;
  minNextBid: number;
  highestBidderId: string | null;
  activeBidderIds: string[];
  passedPlayerIds: string[];
  currentBidderId: string | null;
  startedAt: string;
}

export type TradeStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled';

export interface TradeOffer {
  id: string;
  fromPlayerId: string;
  toPlayerId: string;
  offerCash: number;
  requestCash: number;
  offerTiles: number[];
  requestTiles: number[];
  offerGoojf: number;
  requestGoojf: number;
  status: TradeStatus;
  createdAt: string;
}

export interface PendingCreditorShare {
  playerId: string;
  amount: number;
}

export interface PendingDebt {
  id: string;
  debtorId: string;
  creditorId: string | null;
  creditorSplit?: PendingCreditorShare[];
  amount: number;
  reason: string;
  goesToFreeParking?: boolean;
  cardLocked?: boolean;
  resumePhase: 'pre_roll' | 'turn_end' | 'mortgage_transfer' | 'post_jail_bail';
  pendingJailRoll?: [number, number] | null;
}

export interface PendingMortgageTransfer {
  id: string;
  playerId: string;
  tileIndex: number;
  mortgagePrincipal: number;
  transferFee10: number;
  unmortgageTotal110: number;
  source: 'trade' | 'bankruptcy';
}

export interface PendingJailEntry {
  playerId: string;
  source: 'go_to_jail_tile' | 'card' | 'three_doubles';
  reasonVi: string;
  reasonEn?: string;
  cardId?: string;
  goojfCount: number;
}

export interface PendingTaxChoice {
  playerId: string;
  tileIndex: number;
  fixedAmount: number;
  percentAmount: number;
}

export type GamePhase =
  | 'lobby'
  | 'roll_off'
  | 'pre_roll'
  | 'jail_decision'
  | 'jail_entry_confirm'
  | 'tax_choice'
  | 'buy_decision'
  | 'auction'
  | 'card_reveal'
  | 'utility_card_roll'
  | 'debt_resolution'
  | 'mortgage_transfer'
  | 'trade_pending'
  | 'turn_end'
  | 'game_over';

export type GameEventType =
  | 'game_started'
  | 'roll_off'
  | 'dice_rolled'
  | 'player_moved'
  | 'passed_go'
  | 'property_bought'
  | 'auction_started'
  | 'auction_bid'
  | 'auction_pass'
  | 'auction_won'
  | 'auction_unsold'
  | 'rent_paid'
  | 'rent_waived'
  | 'tax_paid'
  | 'tax_choice_prompt'
  | 'free_parking_won'
  | 'card_drawn'
  | 'jail_entry_prompt'
  | 'sent_to_jail'
  | 'left_jail'
  | 'house_built'
  | 'house_sold'
  | 'property_mortgaged'
  | 'property_unmortgaged'
  | 'mortgage_transfer_resolved'
  | 'trade_proposed'
  | 'trade_accepted'
  | 'trade_rejected'
  | 'trade_cancelled'
  | 'debt_created'
  | 'debt_paid'
  | 'player_bankrupt'
  | 'vietnam_quick_win'
  | 'turn_ended'
  | 'game_over';

export interface GameEvent {
  seq: number;
  type: GameEventType;
  actorId?: string | null;
  targetId?: string | null;
  tileIndex?: number;
  amount?: number;
  dice?: [number, number];
  cardId?: string;
  deck?: CardDeckType;
  sentiment?: CardSentiment;
  messageVi: string;
  messageEn: string;
  messageJa?: string;
  timestamp: string;
}

export interface DrawnCardDisplay {
  card: MonopolyCardSpec;
  playerId: string;
  tileIndex?: number;
  sentiment?: CardSentiment;
  resolvedNoteVi?: string;
  resolvedNoteEn?: string;
  resolvedNoteJa?: string;
}

export interface FinalStanding {
  playerId: string;
  playerType: PlayerType;
  displayName: string;
  tokenId: TokenId;
  placement: number;
  netWorth: number;
  finalCash: number;
  propertiesOwned: number;
  monopoliesCount: number;
  bankruptciesInflicted: number;
  score: number;
  eloDelta: number;
}

export interface MonopolyGameState {
  gameId: string;
  roomCode: string;
  mode: GameMode;
  ruleMode: RuleMode;
  rules: GameRulesConfig;
  botDifficulty: BotDifficulty;
  phase: GamePhase;
  phaseBeforeInterrupt?: GamePhase | null;
  turnNumber: number;
  roundNumber: number;
  currentPlayerIndex: number;
  players: PlayerState[];
  properties: Record<number, PropertyState>;
  bankHousesRemaining: number;
  bankHotelsRemaining: number;
  freeParkingPot: number;
  lastDice: [number, number] | null;
  lastDiceWasDoubles: boolean;
  canRollAgain: boolean;
  hasRolledThisTurn: boolean;
  pendingBuyTileIndex: number | null;
  pendingJailEntry?: PendingJailEntry | null;
  pendingTaxChoice?: PendingTaxChoice | null;
  pendingUtilityRoll?: boolean;
  pendingUtilityTileIndex?: number | null;
  activeAuction: AuctionState | null;
  activeTrade: TradeOffer | null;
  pendingDebt: PendingDebt | null;
  pendingDebtQueue?: PendingDebt[];
  pendingMortgageTransfers: PendingMortgageTransfer[];
  lastDrawnCard: DrawnCardDisplay | null;
  chanceDeck: string[];
  chanceDiscard: string[];
  communityDeck: string[];
  communityDiscard: string[];
  events: GameEvent[];
  nextEventSeq: number;
  winnerId: string | null;
  standings: FinalStanding[];
  startedAt: string;
  finishedAt?: string | null;
  version: number;
}

export type ActionPayload =
  | { type: 'roll_dice' }
  | { type: 'buy_property' }
  | { type: 'decline_property' }
  | { type: 'auction_bid'; amount: number }
  | { type: 'auction_pass' }
  | { type: 'pay_jail_bail' }
  | { type: 'use_jail_card' }
  | { type: 'roll_jail_doubles' }
  | { type: 'confirm_jail_use_goojf' }
  | { type: 'confirm_jail_enter' }
  | { type: 'choose_income_tax'; taxChoice: 'fixed' | 'percent' }
  | { type: 'roll_utility_dice' }
  | { type: 'build_house'; tileIndex: number }
  | { type: 'sell_house'; tileIndex: number; targetLevel?: number }
  | { type: 'mortgage_property'; tileIndex: number }
  | { type: 'unmortgage_property'; tileIndex: number }
  | {
      type: 'resolve_mortgage_transfer';
      transferId: string;
      tileIndex?: number;
      choice: 'keep_mortgaged' | 'unmortgage_now';
    }
  | {
      type: 'propose_trade';
      toPlayerId: string;
      offerCash: number;
      requestCash: number;
      offerTiles: number[];
      requestTiles: number[];
      offerGoojf: number;
      requestGoojf: number;
    }
  | { type: 'accept_trade'; tradeId: string }
  | { type: 'reject_trade'; tradeId: string }
  | { type: 'cancel_trade'; tradeId: string }
  | { type: 'pay_debt' }
  | { type: 'declare_bankruptcy' }
  | { type: 'acknowledge_card' }
  | { type: 'end_turn' };

export interface MonopolyLaunchConfig {
  mode: GameMode;
  roomId?: string;
  roomCode?: string;
  apiBaseUrl: string;
  authToken?: string | null;
  guestToken?: string | null;
  playerType: 'user' | 'guest';
  playerId: string;
  playerName: string;
  avatarUrl?: string | null;
  avatarSeed?: string | null;
  tokenId: TokenId;
  maxPlayers: number;
  botDifficulty: BotDifficulty;
  rules: GameRulesConfig;
  locale: LocaleCode;
  theme: ThemeMode;
  themePreset: ThemePresetId;
  initialGameState?: MonopolyGameState | null;
}

export interface MonopolyScoreReport {
  winnerId?: string;
  myScore: number;
  myNetWorth: number;
  myEloDelta: number;
  won: boolean;
  ruleMode: RuleMode;
  mode: GameMode;
  isOfflineLocal: boolean;
}

export function parseMonopolyLaunchConfig(
  data: Record<string, unknown> | undefined,
  defaults: {
    locale: LocaleCode;
    theme: ThemeMode;
    themePreset: ThemePresetId;
    apiBaseUrl: string;
  },
): MonopolyLaunchConfig {
  const rec = data ?? {};
  const rawToken = typeof rec.tokenId === 'string' ? rec.tokenId.trim().toLowerCase() : 'nonla';
  const tokenId: TokenId =
    rawToken === 'xichlo' ||
    rawToken === 'dragon' ||
    rawToken === 'coffee' ||
    rawToken === 'lotus' ||
    rawToken === 'vespa'
      ? rawToken
      : 'nonla';
  const rawMode = typeof rec.mode === 'string' ? rec.mode : 'solo_ai';
  const mode: GameMode =
    rawMode === 'online_pvp' || rawMode === 'online_mixed' ? rawMode : 'solo_ai';
  const rawDiff = typeof rec.botDifficulty === 'string' ? rec.botDifficulty : 'medium';
  const botDifficulty: BotDifficulty =
    rawDiff === 'easy' || rawDiff === 'hard' ? rawDiff : 'medium';
  const rawRules =
    rec.rules && typeof rec.rules === 'object' ? (rec.rules as Record<string, unknown>) : {};
  const rawLimit = typeof rawRules.turnLimit === 'number' ? rawRules.turnLimit : 0;
  const turnLimit: MonopolyTurnLimit =
    rawLimit === 35 ? 35 : rawLimit === 60 ? 60 : rawLimit === 100 ? 100 : 0;
  const maxPlayers =
    typeof rec.maxPlayers === 'number' && Number.isFinite(rec.maxPlayers)
      ? Math.max(2, Math.min(4, Math.round(rec.maxPlayers)))
      : 4;
  const locale: LocaleCode =
    rec.locale === 'en' || rec.locale === 'ja' || rec.locale === 'vi'
      ? rec.locale
      : defaults.locale;
  const theme: ThemeMode =
    rec.theme === 'light' || rec.theme === 'dark' ? rec.theme : defaults.theme;
  const themePreset: ThemePresetId =
    typeof rec.themePreset === 'string' && rec.themePreset.trim()
      ? (rec.themePreset as ThemePresetId)
      : defaults.themePreset;

  return {
    mode,
    ...(typeof rec.roomId === 'string' && rec.roomId.trim() ? { roomId: rec.roomId.trim() } : {}),
    ...(typeof rec.roomCode === 'string' && rec.roomCode.trim()
      ? { roomCode: rec.roomCode.trim() }
      : {}),
    apiBaseUrl:
      typeof rec.apiBaseUrl === 'string' && rec.apiBaseUrl.trim()
        ? rec.apiBaseUrl.trim().replace(/\/+$/, '')
        : defaults.apiBaseUrl,
    authToken: typeof rec.authToken === 'string' && rec.authToken.trim() ? rec.authToken.trim() : null,
    guestToken:
      typeof rec.guestToken === 'string' && rec.guestToken.trim() ? rec.guestToken.trim() : null,
    playerType: rec.playerType === 'user' ? 'user' : 'guest',
    playerId:
      typeof rec.playerId === 'string' && rec.playerId.trim() ? rec.playerId.trim() : 'player-local',
    playerName:
      typeof rec.playerName === 'string' && rec.playerName.trim()
        ? rec.playerName.trim()
        : 'Tỷ Phú',
    avatarUrl: typeof rec.avatarUrl === 'string' ? rec.avatarUrl : null,
    avatarSeed: typeof rec.avatarSeed === 'string' ? rec.avatarSeed : null,
    tokenId,
    maxPlayers,
    botDifficulty,
    rules: {
      freeParkingPot: Boolean(rawRules.freeParkingPot),
      doubleGoSalary: Boolean(rawRules.doubleGoSalary),
      turnLimit,
      incomeTaxChoice: Boolean(rawRules.incomeTaxChoice),
      noRentInJail: Boolean(rawRules.noRentInJail),
      skipAuctionOnDecline: Boolean(rawRules.skipAuctionOnDecline),
      vietnamQuickWin: Boolean(rawRules.vietnamQuickWin),
    },
    locale,
    theme,
    themePreset,
    initialGameState:
      rec.initialGameState && typeof rec.initialGameState === 'object'
        ? (rec.initialGameState as MonopolyGameState)
        : null,
  };
}
