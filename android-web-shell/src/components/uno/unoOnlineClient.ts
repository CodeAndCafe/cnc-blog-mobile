import {
  getCardDrawPenalty,
  getCardPoints,
  getDefaultThemeForMode,
  getDefaultUnoRules,
} from './unoDecks';
import type {
  UnoActionPayload,
  UnoActiveColor,
  UnoAvatarId,
  UnoCard,
  UnoCardCode,
  UnoColor,
  UnoDifficulty,
  UnoEmoteId,
  UnoMatchState,
  UnoMode,
  UnoOverlayConfig,
  UnoPhase,
  UnoPlayerState,
  UnoPlayerType,
  UnoRoomSnapshot,
  UnoRoomStatus,
  UnoRulesConfig,
  UnoStanding,
  UnoTableTheme,
} from './unoTypes';

type AnyRec = Record<string, unknown>;

const VALID_MODES = new Set<UnoMode>(['classic', 'party', 'no_mercy']);
const VALID_THEMES = new Set<UnoTableTheme>(['emerald', 'arcade', 'obsidian', 'royal']);
const VALID_AVATARS = new Set<UnoAvatarId>(['fox', 'shiba', 'oni', 'panda', 'cat', 'owl']);
const VALID_DIFFS = new Set<UnoDifficulty>(['easy', 'medium', 'hard']);
const VALID_PHASES = new Set<UnoPhase>([
  'waiting_turn',
  'awaiting_color',
  'awaiting_drawn_decision',
  'awaiting_challenge',
  'awaiting_swap_target',
  'round_over',
  'match_over',
]);
const VALID_EMOTES = new Set<UnoEmoteId>(['nice', 'gg', 'sweat', 'boom', 'uno', 'laugh']);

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

function normActiveColor(v: unknown): UnoActiveColor {
  return v === 'R' || v === 'Y' || v === 'G' || v === 'B' ? v : 'R';
}

function normColor(v: unknown): UnoColor {
  return v === 'W' ? 'W' : normActiveColor(v);
}

function normCard(raw: unknown): UnoCard | null {
  const r = asRec(raw);
  if (!r) return null;
  const id = asStr(r.id);
  const code = asStr(r.code) as UnoCardCode;
  if (!id || !code) return null;
  return {
    id,
    color: normColor(r.color),
    code,
    drawPenalty: asNum(r.drawPenalty, getCardDrawPenalty(code)),
    points: asNum(r.points, getCardPoints(code)),
  };
}

function normCards(raw: unknown): UnoCard[] {
  if (!Array.isArray(raw)) return [];
  const out: UnoCard[] = [];
  for (const item of raw) {
    const c = normCard(item);
    if (c) out.push(c);
  }
  return out;
}

function normRules(raw: unknown, mode: UnoMode): UnoRulesConfig {
  const r = asRec(raw);
  const defaults = getDefaultUnoRules(mode);
  if (!r) return defaults;
  return {
    mode,
    stackDraw2: asBool(r.stackDraw2, defaults.stackDraw2),
    stackDraw4: asBool(r.stackDraw4, defaults.stackDraw4),
    crossTierStacking: asBool(r.crossTierStacking, defaults.crossTierStacking),
    sevenZeroSwap: asBool(r.sevenZeroSwap, defaults.sevenZeroSwap),
    jumpIn: asBool(r.jumpIn, defaults.jumpIn),
    drawUntilPlayable: asBool(r.drawUntilPlayable, defaults.drawUntilPlayable),
    wild4Challenge: asBool(r.wild4Challenge, defaults.wild4Challenge),
    forcePlay: asBool(r.forcePlay, defaults.forcePlay),
    mercyLimit: Math.max(0, Math.floor(asNum(r.mercyLimit, defaults.mercyLimit))),
    targetScore: asNum(r.targetScore, defaults.targetScore),
    turnTimeoutSec: asNum(r.turnTimeoutSec, defaults.turnTimeoutSec),
  };
}

export function normalizeServerUnoMatchState(raw: unknown): UnoMatchState | null {
  const root = asRec(raw);
  if (!root) return null;
  const room = asRec(root.room);
  const r = asRec(room?.gameState) ?? asRec(root.gameState) ?? asRec(root.state) ?? root;
  if (!Array.isArray(r.players) || r.players.length === 0) return null;

  const rawMode = asStr(r.mode, 'classic') as UnoMode;
  const mode: UnoMode = VALID_MODES.has(rawMode) ? rawMode : 'classic';
  const rules = normRules(r.rules, mode);
  const rawTheme = asStr(r.tableTheme) as UnoTableTheme;
  const tableTheme: UnoTableTheme = VALID_THEMES.has(rawTheme)
    ? rawTheme
    : getDefaultThemeForMode(mode);
  const rawPhase = asStr(r.phase, 'waiting_turn') as UnoPhase;
  const phase: UnoPhase = VALID_PHASES.has(rawPhase) ? rawPhase : 'waiting_turn';

  const players: UnoPlayerState[] = r.players.map((entry, idx) => {
    const p = asRec(entry) ?? {};
    const hand = normCards(p.hand);
    const pt = asStr(p.playerType, 'guest');
    const playerType: UnoPlayerType =
      pt === 'user' || pt === 'guest' || pt === 'bot' ? pt : 'guest';
    const rawAvatar = asStr(p.avatarId, 'fox') as UnoAvatarId;
    const rawDiff = asStr(p.aiDifficulty) as UnoDifficulty;
    return {
      id: asStr(p.id, `p_${idx}`),
      seatIndex: asNum(p.seatIndex, idx),
      playerType,
      playerId: typeof p.playerId === 'string' ? p.playerId : null,
      displayName: asStr(p.displayName, `Player ${idx + 1}`),
      avatarId: VALID_AVATARS.has(rawAvatar) ? rawAvatar : 'fox',
      isAi: asBool(p.isAi ?? p.isBot, playerType === 'bot'),
      aiDifficulty: VALID_DIFFS.has(rawDiff) ? rawDiff : undefined,
      hand,
      cardCount: Math.max(hand.length, Math.floor(asNum(p.cardCount, hand.length))),
      score: asNum(p.score, 0),
      roundScore: asNum(p.roundScore ?? p.roundPoints, 0),
      eliminated: asBool(p.eliminated, false),
      unoCalled: asBool(p.unoCalled, false),
      unoPreArmed: asBool(p.unoPreArmed, false),
      unoVulnerable: asBool(p.unoVulnerable, false),
      unoVulnerableSinceMs:
        typeof p.unoVulnerableSinceMs === 'number' ? p.unoVulnerableSinceMs : undefined,
      cardsPlayed: asNum(p.cardsPlayed, 0),
      unoCalls: asNum(p.unoCalls, 0),
      unoCatches: asNum(p.unoCatches, 0),
      connected: asBool(p.connected, true),
      ready: asBool(p.ready, true),
      isHost: asBool(p.isHost, idx === 0),
    };
  });

  const discardPreview = normCards(r.discardPreview ?? r.discardPile);
  const topDiscard =
    normCard(r.topDiscard) ??
    (discardPreview.length > 0 ? discardPreview[discardPreview.length - 1] : null);
  const pw = asRec(r.pendingWild);
  const ch = asRec(r.pendingChallenge);
  const lch = asRec(r.lastChallengeResult);
  const emoteRec = asRec(r.lastEmote) ?? asRec(room?.lastEmote);
  const calloutRec = asRec(r.lastCallout);

  const standings: UnoStanding[] = (Array.isArray(r.standings) ? r.standings : []).map(
    (entry, idx) => {
      const s = asRec(entry) ?? {};
      const av = asStr(s.avatarId, 'fox') as UnoAvatarId;
      return {
        playerId: asStr(s.playerId),
        displayName: asStr(s.displayName, `Player ${idx + 1}`),
        avatarId: VALID_AVATARS.has(av) ? av : 'fox',
        rank: asNum(s.rank ?? s.finalRank, idx + 1),
        score: asNum(s.score ?? s.finalScore, 0),
        roundScore: asNum(s.roundScore, 0),
        cardsRemaining: asNum(s.cardsRemaining, 0),
        eliminated: asBool(s.eliminated ?? s.mercyEliminated, false),
        isAi: asBool(s.isAi, false),
        eloDelta: typeof s.eloDelta === 'number' ? s.eloDelta : undefined,
      };
    },
  );

  const currentIdx = Math.max(
    0,
    Math.min(players.length - 1, Math.floor(asNum(r.currentPlayerIndex, 0))),
  );
  const currentActorId = asStr(r.currentPlayerId, players[currentIdx]?.id ?? '');

  return {
    matchId: asStr(r.matchId, asStr(r.id, 'uno_online')),
    mode,
    rules,
    tableTheme,
    deckSize: asNum(r.deckSize, mode === 'no_mercy' ? 168 : 108) === 168 ? 168 : 108,
    seed: asNum(r.seed, 0),
    rngState: asNum(r.rngState, 0),
    phase,
    roundNumber: Math.max(1, Math.floor(asNum(r.roundNumber, 1))),
    turnNumber: Math.max(0, Math.floor(asNum(r.turnNumber, 0))),
    discardVersion: Math.max(0, Math.floor(asNum(r.discardVersion, 0))),
    direction: asNum(r.direction, 1) < 0 ? -1 : 1,
    dealerIndex: Math.max(0, Math.floor(asNum(r.dealerIndex, 0))),
    currentPlayerIndex: currentIdx,
    currentPlayerId: currentActorId,
    activeColor: normActiveColor(r.activeColor),
    pendingDrawCount: Math.max(0, Math.floor(asNum(r.pendingDrawCount, 0))),
    stackMinPenalty: Math.max(0, Math.floor(asNum(r.stackMinPenalty, 0))),
    pendingWild: pw
      ? {
          cardId: asStr(pw.cardId),
          context:
            pw.context === 'first_discard' || pw.context === 'play_drawn' ? pw.context : 'play',
          actorId: asStr(pw.actorId, currentActorId),
          priorActiveColor: normActiveColor(pw.priorActiveColor),
          pendingDrawBeforePlay: asNum(pw.pendingDrawBeforePlay, 0),
          hadMatchingColorBeforePlay: asBool(pw.hadMatchingColorBeforePlay, false),
          matchingCardSample: normCard(pw.matchingCardSample),
        }
      : phase === 'awaiting_color'
        ? {
            cardId: topDiscard?.id ?? '',
            context: 'play',
            actorId: currentActorId,
            priorActiveColor: normActiveColor(r.activeColor),
            pendingDrawBeforePlay: asNum(r.pendingDrawCount, 0),
            hadMatchingColorBeforePlay: false,
            matchingCardSample: null,
          }
        : null,
    pendingDrawnCardId:
      typeof r.pendingDrawnCardId === 'string' && r.pendingDrawnCardId
        ? r.pendingDrawnCardId
        : typeof r.drawnCardId === 'string' && r.drawnCardId
          ? r.drawnCardId
          : null,
    pendingChallenge: ch
      ? {
          offenderId: asStr(ch.offenderId),
          challengerId: asStr(ch.challengerId),
          priorActiveColor: normActiveColor(ch.priorActiveColor ?? ch.activeColorBeforePlay),
          chosenColor: normActiveColor(ch.chosenColor),
          hadMatchingColorBeforePlay: asBool(ch.hadMatchingColorBeforePlay, false),
          matchingCardSample: normCard(ch.matchingCardSample),
          offenderHadZeroCards: asBool(ch.offenderHadZeroCards, false),
        }
      : null,
    lastChallengeResult: lch
      ? {
          seq: asNum(lch.seq, 0),
          offenderId: asStr(lch.offenderId),
          challengerId: asStr(lch.challengerId),
          guilty: asBool(lch.guilty, false),
          penaltyCards: asNum(lch.penaltyCards, 4),
          revealedColorMatch: normCard(lch.revealedColorMatch),
          priorActiveColor: normActiveColor(lch.priorActiveColor),
        }
      : null,
    pendingSwapActorId:
      typeof r.pendingSwapActorId === 'string' && r.pendingSwapActorId
        ? r.pendingSwapActorId
        : phase === 'awaiting_swap_target'
          ? currentActorId
          : null,
    consecutiveNoPlayTurns: asNum(r.consecutiveNoPlayTurns, 0),
    drawPile: [],
    drawPileCount: Math.max(0, Math.floor(asNum(r.drawPileCount, 0))),
    discardPile: discardPreview,
    topDiscard,
    discardPreview,
    discardCount: Math.max(discardPreview.length, Math.floor(asNum(r.discardCount, discardPreview.length))),
    players,
    roundWinnerId: typeof r.roundWinnerId === 'string' && r.roundWinnerId ? r.roundWinnerId : null,
    roundWinReason:
      r.roundWinReason === 'empty_hand' ||
      r.roundWinReason === 'last_standing' ||
      r.roundWinReason === 'stalemate'
        ? r.roundWinReason
        : r.roundEndReason === 'mercy_last_standing'
          ? 'last_standing'
          : null,
    roundPointsAwarded: asNum(r.roundPointsAwarded, 0),
    matchWinnerId: typeof r.matchWinnerId === 'string' && r.matchWinnerId ? r.matchWinnerId : null,
    standings,
    lastEmote:
      emoteRec && VALID_EMOTES.has(asStr(emoteRec.emoteId) as UnoEmoteId)
        ? {
            seq: asNum(emoteRec.seq, 0),
            playerId: asStr(emoteRec.playerId, asStr(emoteRec.actorId)),
            displayName: asStr(emoteRec.displayName),
            emoteId: asStr(emoteRec.emoteId) as UnoEmoteId,
            timestampMs: asNum(emoteRec.timestampMs ?? emoteRec.sentAtMs, Date.now()),
          }
        : null,
    lastCallout: calloutRec
      ? {
          seq: asNum(calloutRec.seq, 0),
          kind: asStr(calloutRec.kind, 'action'),
          label: asStr(calloutRec.label),
          color: calloutRec.color ? normColor(calloutRec.color) : undefined,
          actorId: typeof calloutRec.actorId === 'string' ? calloutRec.actorId : undefined,
        }
      : null,
    actionLog: Array.isArray(r.actionLog)
      ? r.actionLog.map((e, i) => {
          const rec = asRec(e) ?? {};
          return {
            seq: asNum(rec.seq, i + 1),
            turn: asNum(rec.turn, 0),
            actorId: typeof rec.actorId === 'string' ? rec.actorId : undefined,
            actorName: typeof rec.actorName === 'string' ? rec.actorName : undefined,
            kind: asStr(rec.kind, 'system') as UnoMatchState['actionLog'][number]['kind'],
            callout: typeof rec.callout === 'string' ? rec.callout : undefined,
            color: rec.color ? normColor(rec.color) : undefined,
            text: asStr(rec.text),
          };
        })
      : [],
    turnStartedAtMs: asNum(r.turnStartedAtMs ?? room?.turnStartedAt, Date.now()),
    startedAt: asStr(r.startedAt, new Date().toISOString()),
    finishedAt: typeof r.finishedAt === 'string' ? r.finishedAt : null,
  };
}

export function normalizeServerUnoSnapshot(raw: unknown): UnoRoomSnapshot | null {
  const root = asRec(raw);
  if (!root) return null;
  const r = asRec(root.room) ?? root;
  const gameState = normalizeServerUnoMatchState(raw);
  const id = asStr(r.id, gameState?.matchId ?? '');
  if (!id && !gameState) return null;

  const rawMode = asStr(r.mode, gameState?.mode ?? 'classic') as UnoMode;
  const mode: UnoMode = VALID_MODES.has(rawMode) ? rawMode : 'classic';
  const rawTheme = asStr(r.tableTheme, gameState?.tableTheme ?? '') as UnoTableTheme;
  const tableTheme: UnoTableTheme = VALID_THEMES.has(rawTheme)
    ? rawTheme
    : getDefaultThemeForMode(mode);
  const rawStatus = asStr(r.status, 'playing');
  const status: UnoRoomStatus =
    rawStatus === 'waiting' || rawStatus === 'finished' ? rawStatus : 'playing';
  const rawDiff = asStr(r.aiDifficulty, 'medium') as UnoDifficulty;

  return {
    id,
    roomCode: asStr(r.roomCode, id.slice(0, 6).toUpperCase()),
    status,
    mode,
    rules: gameState?.rules ?? normRules(r.rules, mode),
    tableTheme,
    maxPlayers: Math.max(2, Math.min(4, Math.floor(asNum(r.maxPlayers, 4)))),
    aiDifficulty: VALID_DIFFS.has(rawDiff) ? rawDiff : 'medium',
    hostActorId: asStr(r.hostActorId),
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

function buildAuthHeaders(config: UnoOverlayConfig): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (config.accessToken) headers.Authorization = `Bearer ${config.accessToken}`;
  if (config.guestToken) headers['X-Guest-Token'] = config.guestToken;
  return headers;
}

export async function fetchUnoRoomSnapshot(
  config: UnoOverlayConfig,
): Promise<UnoRoomSnapshot | null> {
  if (!config.roomId || !config.apiBaseUrl) return null;
  const res = await fetch(
    `${config.apiBaseUrl}/api/minigames/uno/rooms/${encodeURIComponent(config.roomId)}`,
    { method: 'GET', headers: buildAuthHeaders(config) },
  );
  if (!res.ok) return null;
  return normalizeServerUnoSnapshot((await res.json()) as unknown);
}

export async function postUnoOnlineAction(
  config: UnoOverlayConfig,
  payload: UnoActionPayload,
): Promise<UnoRoomSnapshot | null> {
  if (!config.roomId || !config.apiBaseUrl) return null;
  const res = await fetch(
    `${config.apiBaseUrl}/api/minigames/uno/rooms/${encodeURIComponent(config.roomId)}/action`,
    {
      method: 'POST',
      headers: buildAuthHeaders(config),
      body: JSON.stringify(payload),
    },
  );
  if (!res.ok) throw new Error(`uno_action_http_${res.status}`);
  return normalizeServerUnoSnapshot((await res.json()) as unknown);
}

export async function postUnoStepAi(config: UnoOverlayConfig): Promise<UnoRoomSnapshot | null> {
  if (!config.roomId || !config.apiBaseUrl) return null;
  const res = await fetch(
    `${config.apiBaseUrl}/api/minigames/uno/rooms/${encodeURIComponent(config.roomId)}/step-ai`,
    { method: 'POST', headers: buildAuthHeaders(config), body: '{}' },
  );
  if (!res.ok) return null;
  return normalizeServerUnoSnapshot((await res.json()) as unknown);
}

export async function postUnoLeaveRoom(config: UnoOverlayConfig): Promise<void> {
  if (!config.roomId || !config.apiBaseUrl) return;
  try {
    await fetch(
      `${config.apiBaseUrl}/api/minigames/uno/rooms/${encodeURIComponent(config.roomId)}/leave`,
      { method: 'POST', headers: buildAuthHeaders(config), body: '{}' },
    );
  } catch {
    // Non-fatal leave request
  }
}

export function subscribeUnoRoomStream(
  config: UnoOverlayConfig,
  onSnapshot: (snapshot: UnoRoomSnapshot) => void,
): () => void {
  if (!config.roomId || !config.apiBaseUrl || typeof EventSource !== 'function') {
    return () => {};
  }
  const qs = new URLSearchParams();
  if (config.accessToken) qs.set('token', config.accessToken);
  if (config.guestToken) qs.set('guestToken', config.guestToken);
  const query = qs.toString();
  const url = `${config.apiBaseUrl}/api/minigames/uno/rooms/${encodeURIComponent(config.roomId)}/stream${query ? `?${query}` : ''}`;

  let closed = false;
  let es: EventSource | null = null;
  const handlePacket = (evt: MessageEvent) => {
    if (closed) return;
    try {
      const snap = normalizeServerUnoSnapshot(JSON.parse(String(evt.data ?? '{}')) as unknown);
      if (snap && snap.gameState) onSnapshot(snap);
    } catch {
      // Ignore malformed SSE packet
    }
  };
  const handleResync = (evt: MessageEvent) => {
    if (closed) return;
    try {
      const snap = normalizeServerUnoSnapshot(JSON.parse(String(evt.data ?? '{}')) as unknown);
      if (snap && snap.gameState) {
        onSnapshot(snap);
        return;
      }
    } catch {
      // Fallback to snapshot GET
    }
    void fetchUnoRoomSnapshot(config).then((snap) => {
      if (!closed && snap && snap.gameState) onSnapshot(snap);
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
