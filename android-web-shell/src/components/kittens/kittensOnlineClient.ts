import {
  getCategoryForCode,
  getDefaultThemeForKittensMode,
  KITTENS_DEFAULT_NOPE_WINDOW_MS,
  KITTENS_DEFAULT_TURN_TIMEOUT_SEC,
} from './kittensDecks';
import type {
  KittensActionPayload,
  KittensAvatarId,
  KittensCard,
  KittensCardCode,
  KittensComboKind,
  KittensDifficulty,
  KittensEmoteId,
  KittensMatchState,
  KittensMode,
  KittensNopeStep,
  KittensOverlayConfig,
  KittensPendingAction,
  KittensPhase,
  KittensPlayerCount,
  KittensPlayerState,
  KittensPlayerType,
  KittensRoomSnapshot,
  KittensRoomStatus,
  KittensStanding,
  KittensTableTheme,
} from './kittensTypes';

type AnyRec = Record<string, unknown>;

const VALID_MODES = new Set<KittensMode>(['classic', 'imploding', 'chaos']);
const VALID_THEMES = new Set<KittensTableTheme>(['cat_cafe', 'neon_lab', 'bomb_bunker']);
const VALID_AVATARS = new Set<KittensAvatarId>(['bomber', 'defuser', 'ninja', 'wizard', 'taco', 'king']);
const VALID_DIFFS = new Set<KittensDifficulty>(['easy', 'medium', 'hard']);
const VALID_PHASES = new Set<KittensPhase>([
  'waiting_turn',
  'nope_window',
  'awaiting_favor_give',
  'awaiting_defuse_place',
  'awaiting_imploding_place',
  'awaiting_alter_future',
  'awaiting_bury_place',
  'match_over',
]);
const VALID_EMOTES = new Set<KittensEmoteId>(['sweat', 'boom', 'nope', 'evil', 'cat', 'gg']);

function asRec(v: unknown): AnyRec | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as AnyRec) : null;
}
function asStr(v: unknown, fb = ''): string {
  return typeof v === 'string' ? v : fb;
}
function asNum(v: unknown, fb = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fb;
}
function asBool(v: unknown, fb = false): boolean {
  return typeof v === 'boolean' ? v : fb;
}

function normCard(raw: unknown): KittensCard | null {
  const r = asRec(raw);
  if (!r) return null;
  const id = asStr(r.id);
  const code = asStr(r.code) as KittensCardCode;
  if (!id || !code) return null;
  return {
    id,
    code,
    category: (asStr(r.category) as KittensCard['category']) || getCategoryForCode(code),
    ...(r.faceUp === true ? { faceUp: true } : {}),
  };
}

function normCards(raw: unknown): KittensCard[] {
  if (!Array.isArray(raw)) return [];
  const out: KittensCard[] = [];
  for (const item of raw) {
    const c = normCard(item);
    if (c) out.push(c);
  }
  return out;
}

function normPendingAction(raw: unknown): KittensPendingAction | null {
  const r = asRec(raw);
  if (!r) return null;
  const rawKind = asStr(r.kind, 'card');
  const kind: KittensPendingAction['kind'] =
    rawKind === 'combo_pair' || rawKind === 'combo_triple' || rawKind === 'combo_five'
      ? rawKind
      : 'card';
  const rawCombo = asStr(r.comboKind);
  const comboKind: KittensComboKind | undefined =
    rawCombo === 'pair' || rawCombo === 'triple' || rawCombo === 'five' ? rawCombo : undefined;
  const nopeCount = Math.max(0, Math.floor(asNum(r.nopeCount, 0)));
  const chain: KittensNopeStep[] = Array.isArray(r.nopeChain)
    ? r.nopeChain.map((item) => {
        const s = asRec(item) ?? {};
        return {
          actorId: asStr(s.actorId),
          actorName: asStr(s.actorName),
          cardId: asStr(s.cardId),
          isYup: asBool(s.isYup, false),
        };
      })
    : [];
  const passed = Array.isArray(r.passedActorIds)
    ? r.passedActorIds.filter((id): id is string => typeof id === 'string')
    : [];

  return {
    kind,
    actorId: asStr(r.actorId),
    lastActorId: asStr(r.lastActorId, asStr(r.actorId)),
    cardCode: asStr(r.cardCode) ? (asStr(r.cardCode) as KittensCardCode) : undefined,
    cardIds: Array.isArray(r.cardIds)
      ? r.cardIds.filter((id): id is string => typeof id === 'string')
      : undefined,
    comboKind,
    targetPlayerId: asStr(r.targetPlayerId) || undefined,
    requestedCode: asStr(r.requestedCode) ? (asStr(r.requestedCode) as KittensCardCode) : undefined,
    discardCardId: asStr(r.discardCardId) || undefined,
    nopeCount,
    isCancelled: asBool(r.isCancelled, nopeCount % 2 === 1),
    nopeChain: chain,
    passedActorIds: passed,
    deadlineMs: asNum(r.deadlineMs, Date.now() + KITTENS_DEFAULT_NOPE_WINDOW_MS),
    canViewerNope: typeof r.canViewerNope === 'boolean' ? r.canViewerNope : undefined,
    canViewerPass: typeof r.canViewerPass === 'boolean' ? r.canViewerPass : undefined,
  };
}

export function normalizeServerKittensMatchState(raw: unknown): KittensMatchState | null {
  const root = asRec(raw);
  if (!root) return null;
  const room = asRec(root.room);
  const r = asRec(room?.gameState) ?? asRec(root.gameState) ?? asRec(root.state) ?? root;
  if (!Array.isArray(r.players) || r.players.length === 0) return null;

  const rawMode = asStr(r.mode, 'classic') as KittensMode;
  const mode: KittensMode = VALID_MODES.has(rawMode) ? rawMode : 'classic';
  const rawTheme = asStr(r.tableTheme) as KittensTableTheme;
  const tableTheme: KittensTableTheme = VALID_THEMES.has(rawTheme)
    ? rawTheme
    : getDefaultThemeForKittensMode(mode);
  const rawPhase = asStr(r.phase, 'waiting_turn') as KittensPhase;
  const phase: KittensPhase = VALID_PHASES.has(rawPhase) ? rawPhase : 'waiting_turn';

  const players: KittensPlayerState[] = r.players.map((entry, idx) => {
    const p = asRec(entry) ?? {};
    const hand = normCards(p.hand);
    const pt = asStr(p.playerType, 'guest');
    const isAi = asBool(p.isAi ?? p.isBot, pt === 'bot' || pt === 'ai');
    const playerType: KittensPlayerType = isAi ? 'bot' : pt === 'user' ? 'user' : 'guest';
    const rawAvatar = asStr(p.avatarId, 'bomber') as KittensAvatarId;
    const rawDiff = asStr(p.aiDifficulty) as KittensDifficulty;
    const eliminated = asBool(p.eliminated, typeof p.alive === 'boolean' ? !p.alive : false);
    const alive = asBool(p.alive, !eliminated);
    return {
      id: asStr(p.id, `p_${idx}`),
      seatIndex: Math.max(0, Math.floor(asNum(p.seatIndex, idx))),
      playerType,
      playerId: typeof p.playerId === 'string' ? p.playerId : null,
      displayName: asStr(p.displayName, `Player ${idx + 1}`),
      username: asStr(p.username) || undefined,
      avatarUrl: asStr(p.avatarUrl) || undefined,
      avatarSeed: asStr(p.avatarSeed) || undefined,
      avatarId: VALID_AVATARS.has(rawAvatar) ? rawAvatar : 'bomber',
      isAi,
      aiDifficulty: VALID_DIFFS.has(rawDiff) ? rawDiff : undefined,
      hand,
      cardCount: Math.max(hand.length, Math.floor(asNum(p.cardCount, hand.length))),
      alive,
      eliminated,
      eliminatedOrder: Math.max(0, Math.floor(asNum(p.eliminatedOrder, 0))),
      eliminatedBy: asStr(p.eliminatedBy) || undefined,
      isBlind: asBool(p.isBlind, false),
      defusesUsed: Math.max(0, Math.floor(asNum(p.defusesUsed, 0))),
      nopesPlayed: Math.max(0, Math.floor(asNum(p.nopesPlayed, 0))),
      combosPlayed: Math.max(0, Math.floor(asNum(p.combosPlayed, 0))),
      cardsDrawn: Math.max(0, Math.floor(asNum(p.cardsDrawn, 0))),
    };
  });

  const currentIdx = Math.max(
    0,
    Math.min(players.length - 1, Math.floor(asNum(r.currentPlayerIndex, 0))),
  );
  const currentPlayerId = asStr(r.currentPlayerId, players[currentIdx]?.id ?? '');
  const drawPile = normCards(r.drawPile);
  const drawPileCount = Math.max(drawPile.length, Math.floor(asNum(r.drawPileCount, drawPile.length)));
  const discardPile = normCards(r.discardPile);
  const topDiscard =
    normCard(r.topDiscard) ?? (discardPile.length > 0 ? discardPile[discardPile.length - 1] : null);
  const explodingRemaining = Math.max(0, Math.floor(asNum(r.explodingRemaining, 0)));
  const bombChancePct =
    typeof r.bombChancePct === 'number' && Number.isFinite(r.bombChancePct)
      ? r.bombChancePct
      : drawPileCount > 0
        ? Math.round((explodingRemaining / drawPileCount) * 1000) / 10
        : 0;

  const pf = asRec(r.pendingFavor);
  const emoteRec = asRec(r.lastEmote) ?? asRec(room?.lastEmote);
  const calloutRec = asRec(r.lastCallout);

  const standings: KittensStanding[] = (Array.isArray(r.standings) ? r.standings : []).map(
    (entry, idx) => {
      const s = asRec(entry) ?? {};
      const av = asStr(s.avatarId, 'bomber') as KittensAvatarId;
      const pt = asStr(s.playerType, 'guest');
      const isAi = asBool(s.isAi, pt === 'bot' || pt === 'ai');
      return {
        seatIndex: Math.max(0, Math.floor(asNum(s.seatIndex, idx))),
        playerId: asStr(s.playerId),
        playerType: isAi ? 'bot' : pt === 'user' ? 'user' : 'guest',
        displayName: asStr(s.displayName, `Player ${idx + 1}`),
        avatarId: VALID_AVATARS.has(av) ? av : 'bomber',
        isAi,
        rank: Math.max(1, Math.floor(asNum(s.rank ?? s.finalRank, idx + 1))),
        finalRank: Math.max(1, Math.floor(asNum(s.finalRank ?? s.rank, idx + 1))),
        survived: asBool(s.survived, false),
        eliminated: asBool(s.eliminated, false),
        eliminatedBy: asStr(s.eliminatedBy) || undefined,
        defusesUsed: Math.max(0, Math.floor(asNum(s.defusesUsed, 0))),
        nopesPlayed: Math.max(0, Math.floor(asNum(s.nopesPlayed, 0))),
        combosPlayed: Math.max(0, Math.floor(asNum(s.combosPlayed, 0))),
        cardsDrawn: Math.max(0, Math.floor(asNum(s.cardsDrawn, 0))),
        eloBefore: Math.floor(asNum(s.eloBefore, 1200)),
        eloAfter: Math.floor(asNum(s.eloAfter, 1200)),
        eloDelta: Math.floor(asNum(s.eloDelta, 0)),
      };
    },
  );

  return {
    matchId: asStr(r.matchId, asStr(r.id, 'kittens_online')),
    roomCode: asStr(r.roomCode, asStr(room?.code ?? room?.roomCode, 'ONLINE')),
    mode,
    tableTheme,
    turnTimeoutSec: Math.max(10, Math.floor(asNum(r.turnTimeoutSec, KITTENS_DEFAULT_TURN_TIMEOUT_SEC))),
    nopeWindowMs: Math.max(500, Math.floor(asNum(r.nopeWindowMs, KITTENS_DEFAULT_NOPE_WINDOW_MS))),
    totalDeckSize: Math.max(0, Math.floor(asNum(r.totalDeckSize, 56))),
    seed: Math.floor(asNum(r.seed, 0)),
    rngState: Math.floor(asNum(r.rngState, 0)),
    phase,
    turnNumber: Math.max(1, Math.floor(asNum(r.turnNumber, 1))),
    direction: asNum(r.direction, 1) < 0 ? -1 : 1,
    currentPlayerIndex: currentIdx,
    currentPlayerId,
    pendingActorId: asStr(r.pendingActorId, currentPlayerId),
    turnsRemaining: Math.max(1, Math.floor(asNum(r.turnsRemaining, 1))),
    underAttack: asBool(r.underAttack, false),
    drawPile,
    drawPileCount,
    explodingRemaining,
    bombChancePct,
    topCardPublic: normCard(r.topCardPublic),
    discardPile,
    discardCount: Math.max(discardPile.length, Math.floor(asNum(r.discardCount, discardPile.length))),
    topDiscard,
    pendingAction: normPendingAction(r.pendingAction),
    pendingFavor: pf
      ? { requesterId: asStr(pf.requesterId), targetId: asStr(pf.targetId) }
      : null,
    pendingBombCard: normCard(r.pendingBombCard),
    pendingBombCode: asStr(r.pendingBombCode)
      ? (asStr(r.pendingBombCode) as KittensCardCode)
      : undefined,
    pendingBombActorId: asStr(r.pendingBombActorId, asStr(r.pendingActorId, currentPlayerId)),
    pendingBombEndsTurn: asBool(r.pendingBombEndsTurn, true),
    pendingBuryCard: normCard(r.pendingBuryCard),
    peekOwnerId: asStr(r.peekOwnerId),
    privatePeekCards: normCards(r.privatePeekCards),
    playableCardIds: Array.isArray(r.playableCardIds)
      ? r.playableCardIds.filter((id): id is string => typeof id === 'string')
      : [],
    eliminationCount: players.filter((p) => p.eliminated).length,
    nopesPlayed: players.reduce((acc, p) => acc + p.nopesPlayed, 0),
    defusesUsed: players.reduce((acc, p) => acc + p.defusesUsed, 0),
    winnerId: asStr(r.winnerId) || null,
    players,
    standings,
    actionLog: Array.isArray(r.actionLog)
      ? r.actionLog.map((entry, idx) => {
          const e = asRec(entry) ?? {};
          return {
            seq: Math.floor(asNum(e.seq, idx + 1)),
            turn: Math.floor(asNum(e.turn, 0)),
            actorId: asStr(e.actorId) || undefined,
            actorName: asStr(e.actorName) || undefined,
            kind: asStr(e.kind, 'system'),
            cardCode: asStr(e.cardCode) ? (asStr(e.cardCode) as KittensCardCode) : undefined,
            targetId: asStr(e.targetId) || undefined,
            text: asStr(e.text),
          };
        })
      : [],
    lastEmote:
      emoteRec && VALID_EMOTES.has(asStr(emoteRec.emoteId) as KittensEmoteId)
        ? {
            seq: Math.floor(asNum(emoteRec.seq, 0)),
            actorId: asStr(emoteRec.actorId, asStr(emoteRec.playerId)),
            playerId: asStr(emoteRec.playerId, asStr(emoteRec.actorId)),
            displayName: asStr(emoteRec.displayName),
            emoteId: asStr(emoteRec.emoteId) as KittensEmoteId,
            sentAtMs: asNum(emoteRec.sentAtMs ?? emoteRec.timestampMs, Date.now()),
            timestampMs: asNum(emoteRec.timestampMs ?? emoteRec.sentAtMs, Date.now()),
          }
        : null,
    lastCallout: calloutRec
      ? {
          seq: Math.floor(asNum(calloutRec.seq, 0)),
          kind: asStr(calloutRec.kind, 'action'),
          label: asStr(calloutRec.label),
          accent: asStr(calloutRec.accent) || undefined,
          actorId: asStr(calloutRec.actorId) || undefined,
        }
      : null,
    eventSeq: Array.isArray(r.actionLog) ? r.actionLog.length : 0,
    emoteSeq: emoteRec ? Math.floor(asNum(emoteRec.seq, 0)) : 0,
    calloutSeq: calloutRec ? Math.floor(asNum(calloutRec.seq, 0)) : 0,
  };
}

export function normalizeServerKittensSnapshot(raw: unknown): KittensRoomSnapshot | null {
  const root = asRec(raw);
  if (!root) return null;
  const r = asRec(root.room) ?? root;
  const gameState = normalizeServerKittensMatchState(raw);
  const id = asStr(r.id || r.roomId, gameState?.matchId ?? '');
  if (!id && !gameState) return null;

  const rawMode = asStr(r.mode, gameState?.mode ?? 'classic') as KittensMode;
  const mode: KittensMode = VALID_MODES.has(rawMode) ? rawMode : 'classic';
  const rawTheme = asStr(r.tableTheme, gameState?.tableTheme ?? '') as KittensTableTheme;
  const tableTheme: KittensTableTheme = VALID_THEMES.has(rawTheme)
    ? rawTheme
    : getDefaultThemeForKittensMode(mode);
  const rawStatus = asStr(r.status, 'playing');
  const status: KittensRoomStatus =
    rawStatus === 'waiting' || rawStatus === 'finished' ? rawStatus : 'playing';
  const rawDiff = asStr(r.aiDifficulty, 'medium') as KittensDifficulty;
  const maxRaw = Math.round(asNum(r.maxPlayers, gameState?.players.length ?? 4));
  const maxPlayers: KittensPlayerCount =
    maxRaw <= 2 ? 2 : maxRaw === 3 ? 3 : maxRaw >= 5 ? 5 : 4;

  return {
    id,
    roomCode: asStr(r.roomCode || r.code, gameState?.roomCode || id.slice(0, 6).toUpperCase()),
    status,
    mode,
    tableTheme,
    maxPlayers,
    aiDifficulty: VALID_DIFFS.has(rawDiff) ? rawDiff : 'medium',
    turnTimeoutSec: Math.max(10, Math.floor(asNum(r.turnTimeoutSec, gameState?.turnTimeoutSec ?? 20))),
    nopeWindowMs: Math.max(500, Math.floor(asNum(r.nopeWindowMs, gameState?.nopeWindowMs ?? 4000))),
    hostActorId: asStr(r.hostActorId || r.hostPlayerId),
    myActorId:
      typeof r.myActorId === 'string'
        ? r.myActorId
        : typeof root.myActorId === 'string'
          ? root.myActorId
          : null,
    gameState,
    version: Math.max(0, Math.floor(asNum(r.version, gameState?.turnNumber ?? 0))),
  };
}

function buildAuthHeaders(config: KittensOverlayConfig): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (config.accessToken) headers.Authorization = `Bearer ${config.accessToken}`;
  if (config.guestToken) headers['X-Guest-Token'] = config.guestToken;
  return headers;
}

export async function fetchKittensRoomSnapshot(
  config: KittensOverlayConfig,
): Promise<KittensRoomSnapshot | null> {
  if (!config.roomId || !config.apiBaseUrl) return null;
  const res = await fetch(
    `${config.apiBaseUrl}/api/minigames/kittens/rooms/${encodeURIComponent(config.roomId)}`,
    { method: 'GET', headers: buildAuthHeaders(config) },
  );
  if (!res.ok) return null;
  return normalizeServerKittensSnapshot((await res.json()) as unknown);
}

export async function postKittensOnlineAction(
  config: KittensOverlayConfig,
  payload: KittensActionPayload,
): Promise<KittensRoomSnapshot | null> {
  if (!config.roomId || !config.apiBaseUrl) return null;
  const res = await fetch(
    `${config.apiBaseUrl}/api/minigames/kittens/rooms/${encodeURIComponent(config.roomId)}/action`,
    {
      method: 'POST',
      headers: buildAuthHeaders(config),
      body: JSON.stringify(payload),
    },
  );
  if (!res.ok) throw new Error(`kittens_action_http_${res.status}`);
  return normalizeServerKittensSnapshot((await res.json()) as unknown);
}

export async function postKittensStepAi(
  config: KittensOverlayConfig,
): Promise<KittensRoomSnapshot | null> {
  if (!config.roomId || !config.apiBaseUrl) return null;
  const res = await fetch(
    `${config.apiBaseUrl}/api/minigames/kittens/rooms/${encodeURIComponent(config.roomId)}/step-ai`,
    { method: 'POST', headers: buildAuthHeaders(config), body: '{}' },
  );
  if (!res.ok) return null;
  return normalizeServerKittensSnapshot((await res.json()) as unknown);
}

export async function postKittensLeaveRoom(config: KittensOverlayConfig): Promise<void> {
  if (!config.roomId || !config.apiBaseUrl) return;
  try {
    await fetch(
      `${config.apiBaseUrl}/api/minigames/kittens/rooms/${encodeURIComponent(config.roomId)}/leave`,
      { method: 'POST', headers: buildAuthHeaders(config), body: '{}' },
    );
  } catch {
    // Non-fatal leave request
  }
}

export function subscribeKittensRoomStream(
  config: KittensOverlayConfig,
  onSnapshot: (snapshot: KittensRoomSnapshot) => void,
): () => void {
  if (!config.roomId || !config.apiBaseUrl || typeof EventSource !== 'function') {
    return () => {};
  }
  const qs = new URLSearchParams();
  if (config.accessToken) qs.set('token', config.accessToken);
  if (config.guestToken) qs.set('guestToken', config.guestToken);
  const query = qs.toString();
  const url = `${config.apiBaseUrl}/api/minigames/kittens/rooms/${encodeURIComponent(config.roomId)}/stream${query ? `?${query}` : ''}`;

  let closed = false;
  let es: EventSource | null = null;
  const handlePacket = (evt: MessageEvent) => {
    if (closed) return;
    try {
      const snap = normalizeServerKittensSnapshot(JSON.parse(String(evt.data ?? '{}')) as unknown);
      if (snap?.gameState) onSnapshot(snap);
    } catch {
      // Ignore malformed SSE packet
    }
  };
  const handleResync = (evt: MessageEvent) => {
    if (closed) return;
    try {
      const snap = normalizeServerKittensSnapshot(JSON.parse(String(evt.data ?? '{}')) as unknown);
      if (snap?.gameState) {
        onSnapshot(snap);
        return;
      }
    } catch {
      // Fallback to snapshot fetch
    }
    void fetchKittensRoomSnapshot(config).then((snap) => {
      if (!closed && snap?.gameState) onSnapshot(snap);
    });
  };

  try {
    es = new EventSource(url);
    es.addEventListener('connected', handlePacket);
    es.addEventListener('state_update', handlePacket);
    es.addEventListener('resync', handleResync);
  } catch {
    es = null;
  }

  return () => {
    closed = true;
    try {
      es?.close();
    } catch {
      // Ignore close error
    }
  };
}
