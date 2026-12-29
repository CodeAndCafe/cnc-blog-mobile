import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MutableRefObject,
} from 'react';
import { stepKittensAiTurn } from './kittensAi';
import {
  buildKittensScoreReport,
  detectValidCombo,
  isHazardCard,
  requiresTarget,
  sortKittensHand,
} from './kittensDecks';
import {
  applyKittensAction,
  canActorPassNope,
  canActorPlayNope,
  createLocalKittensMatchFromOverlay,
  getPlayableCardIds,
} from './kittensEngine';
import { KittensModals, type KittensTargetPickerContext } from './KittensModals';
import {
  normalizeServerKittensSnapshot,
  postKittensLeaveRoom,
  postKittensOnlineAction,
  postKittensStepAi,
  subscribeKittensRoomStream,
} from './kittensOnlineClient';
import { playKittensSound } from './kittensSoundFx';
import { getKittensStrings } from './kittensStrings';
import { KittensTableStage } from './KittensTableStage';
import type {
  KittensActionPayload,
  KittensCard,
  KittensCardCode,
  KittensEmoteId,
  KittensMatchState,
  KittensOverlayConfig,
  KittensOverlayScoreReport,
  KittensSortMode,
} from './kittensTypes';
import './kittens.css';
import './kittensCardsModals.css';

export interface KittensGameOverlayProps {
  config: KittensOverlayConfig;
  containerMode?: 'viewport' | 'contained';
  safeAreaTop?: number;
  safeAreaBottom?: number;
  backHandlerRef?: MutableRefObject<(() => boolean) | null>;
  onScoreUpdated?: (report: KittensOverlayScoreReport) => void;
  onClose: () => void;
}

function resolveViewerActorId(
  state: KittensMatchState,
  snapActorId: string | null,
  config: KittensOverlayConfig,
): string {
  if (snapActorId && state.players.some((p) => p.id === snapActorId)) {
    return snapActorId;
  }
  const candidates = [config.myPlayerId, config.playerId].filter(
    (id): id is string => Boolean(id && id.trim()),
  );
  for (const cid of candidates) {
    const exact = state.players.find(
      (p) => p.id === cid || p.playerId === cid || p.id.endsWith(`:${cid}`),
    );
    if (exact) return exact.id;
  }
  const withHand = state.players.find((p) => p.hand.length > 0 && !p.isAi);
  if (withHand) return withHand.id;
  const firstHuman = state.players.find((p) => !p.isAi);
  return firstHuman?.id ?? state.players[0]?.id ?? 'p1';
}

function initOverlayMatch(config: KittensOverlayConfig): {
  state: KittensMatchState;
  isOnline: boolean;
  myActorId: string;
  serverVersion: number;
} {
  const snap = normalizeServerKittensSnapshot(config.initialState);
  if (snap?.gameState) {
    return {
      state: snap.gameState,
      isOnline: Boolean(config.roomId),
      myActorId: resolveViewerActorId(snap.gameState, snap.myActorId, config),
      serverVersion: snap.version,
    };
  }
  const local = createLocalKittensMatchFromOverlay(config);
  return {
    state: local,
    isOnline: false,
    myActorId: resolveViewerActorId(local, null, config),
    serverVersion: 0,
  };
}

export function KittensGameOverlay({
  config,
  containerMode = 'viewport',
  safeAreaTop = 0,
  safeAreaBottom = 0,
  backHandlerRef,
  onScoreUpdated,
  onClose,
}: KittensGameOverlayProps) {
  const strings = useMemo(() => getKittensStrings(config.locale), [config.locale]);
  const initial = useMemo(() => initOverlayMatch(config), [config]);

  const [gameState, setGameState] = useState<KittensMatchState>(initial.state);
  const [isOnline, setIsOnline] = useState<boolean>(initial.isOnline);
  const [myActorId, setMyActorId] = useState<string>(initial.myActorId);
  const [sortMode, setSortMode] = useState<KittensSortMode>('category');
  const [comboMode, setComboMode] = useState<boolean>(false);
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
  const [muted, setMuted] = useState<boolean>(false);
  const [showRules, setShowRules] = useState<boolean>(false);
  const [showEmoteBar, setShowEmoteBar] = useState<boolean>(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState<boolean>(false);
  const [showDiscardInspector, setShowDiscardInspector] = useState<boolean>(false);
  const [targetPicker, setTargetPicker] = useState<KittensTargetPickerContext | null>(null);
  const [tripleCodePicker, setTripleCodePicker] = useState<{
    cardIds: string[];
    targetPlayerId: string;
  } | null>(null);
  const [fiveDiscardPicker, setFiveDiscardPicker] = useState<{ cardIds: string[] } | null>(null);

  const [turnSecondsLeft, setTurnSecondsLeft] = useState<number>(config.turnTimeoutSec || 20);
  const [nopeRemainingMs, setNopeRemainingMs] = useState<number>(config.nopeWindowMs || 4000);
  const [activeCallout, setActiveCallout] = useState<{ text: string; accent: string } | null>(null);
  const [activeEmote, setActiveEmote] = useState<{
    playerId: string;
    emoteId: KittensEmoteId;
  } | null>(null);

  const serverVersionRef = useRef<number>(initial.serverVersion);
  const scoreReportedRef = useRef<boolean>(false);
  const lastCalloutSeqRef = useRef<number>(initial.state.lastCallout?.seq ?? 0);
  const lastEmoteSeqRef = useRef<number>(initial.state.lastEmote?.seq ?? 0);
  const turnStartMsRef = useRef<number>(Date.now());
  const resolveTriggeredForRef = useRef<number>(0);

  const myPlayer = useMemo(
    () => gameState.players.find((p) => p.id === myActorId) ?? gameState.players[0],
    [gameState.players, myActorId],
  );

  const sortedMyHand = useMemo(() => {
    const hand = myPlayer?.hand ?? [];
    if (myPlayer?.isBlind) return hand;
    return sortKittensHand(hand, sortMode);
  }, [myPlayer?.hand, myPlayer?.isBlind, sortMode]);

  const playableIds = useMemo(() => {
    if (isOnline && gameState.drawPile.length === 0) {
      return new Set(gameState.playableCardIds);
    }
    return new Set(getPlayableCardIds(gameState, myActorId));
  }, [isOnline, gameState, myActorId]);

  const selectedCards = useMemo(() => {
    const handMap = new Map((myPlayer?.hand ?? []).map((c) => [c.id, c]));
    return selectedCardIds
      .map((id) => handMap.get(id))
      .filter((c): c is KittensCard => Boolean(c));
  }, [myPlayer?.hand, selectedCardIds]);

  const detectedCombo = useMemo(() => detectValidCombo(selectedCards), [selectedCards]);

  const canViewerNope = useMemo(() => {
    if (gameState.phase !== 'nope_window' || !gameState.pendingAction) return false;
    if (isOnline && typeof gameState.pendingAction.canViewerNope === 'boolean') {
      return gameState.pendingAction.canViewerNope;
    }
    return canActorPlayNope(gameState, myActorId);
  }, [gameState, isOnline, myActorId]);

  const canViewerPassNope = useMemo(() => {
    if (gameState.phase !== 'nope_window' || !gameState.pendingAction) return false;
    if (isOnline && typeof gameState.pendingAction.canViewerPass === 'boolean') {
      return gameState.pendingAction.canViewerPass;
    }
    return canActorPassNope(gameState, myActorId);
  }, [gameState, isOnline, myActorId]);

  // Clear stale card selections when hand or phase changes
  useEffect(() => {
    if (gameState.phase !== 'waiting_turn' || gameState.currentPlayerId !== myActorId) {
      setSelectedCardIds([]);
      setComboMode(false);
      setTargetPicker(null);
      setTripleCodePicker(null);
      setFiveDiscardPicker(null);
      return;
    }
    const idsInHand = new Set((myPlayer?.hand ?? []).map((c) => c.id));
    setSelectedCardIds((prev) => prev.filter((id) => idsInHand.has(id)));
  }, [gameState.phase, gameState.currentPlayerId, myActorId, myPlayer?.hand]);

  // Reset turn timer on turn/phase change
  useEffect(() => {
    turnStartMsRef.current = Date.now();
    setTurnSecondsLeft(gameState.turnTimeoutSec || 20);
  }, [gameState.turnNumber, gameState.currentPlayerId, gameState.phase, gameState.turnTimeoutSec]);

  // Kinetic Callout banner + Sound FX cues
  useEffect(() => {
    const c = gameState.lastCallout;
    if (!c || c.seq <= lastCalloutSeqRef.current) return;
    lastCalloutSeqRef.current = c.seq;
    setActiveCallout({ text: c.label, accent: c.accent ?? 'orange' });

    if (c.kind === 'kaboom') playKittensSound('explosion_boom', muted);
    else if (c.kind === 'imploding_ko' || c.kind === 'imploding_reveal') {
      playKittensSound('implosion_whoosh', muted);
    } else if (c.kind === 'defused') playKittensSound('defuse_laser', muted);
    else if (c.kind === 'nope') playKittensSound('nope_horn', muted);
    else if (c.kind === 'yup') playKittensSound('yup_chime', muted);
    else if (c.kind === 'combo') playKittensSound('combo_flash', muted);
    else if (c.kind === 'blind_curse') playKittensSound('blind_curse', muted);
    else if (c.kind === 'catomic_bomb') playKittensSound('explosion_boom', muted);

    const timer = window.setTimeout(() => setActiveCallout(null), 1650);
    return () => window.clearTimeout(timer);
  }, [gameState.lastCallout, muted]);

  // Emote bubble auto-dismiss
  useEffect(() => {
    const em = gameState.lastEmote;
    if (!em || em.seq <= lastEmoteSeqRef.current) return;
    lastEmoteSeqRef.current = em.seq;
    setActiveEmote({ playerId: em.playerId, emoteId: em.emoteId });
    playKittensSound('emote_pop', muted);
    const timer = window.setTimeout(() => setActiveEmote(null), 2200);
    return () => window.clearTimeout(timer);
  }, [gameState.lastEmote, muted]);

  // Online SSE stream subscription
  useEffect(() => {
    if (!isOnline || !config.roomId) return;
    return subscribeKittensRoomStream(config, (snap) => {
      if (!snap.gameState) return;
      if (snap.version >= serverVersionRef.current) {
        serverVersionRef.current = snap.version;
        setMyActorId((prev) => resolveViewerActorId(snap.gameState!, snap.myActorId, config) || prev);
        setGameState(snap.gameState);
      }
    });
  }, [isOnline, config]);

  // Dispatch player action (Online with graceful offline fallback)
  const submitAction = useCallback(
    async (payload: KittensActionPayload) => {
      if (isOnline && config.roomId) {
        try {
          const snap = await postKittensOnlineAction(config, payload);
          if (snap?.gameState) {
            serverVersionRef.current = Math.max(serverVersionRef.current, snap.version);
            setGameState(snap.gameState);
            return;
          }
        } catch {
          setIsOnline(false);
        }
      }
      setGameState((prev) => {
        const res = applyKittensAction(prev, myActorId, payload, {
          nowMs: Date.now(),
          forceResolveNope: payload.action === 'resolve_nope',
        });
        return res.ok ? res.state : prev;
      });
    },
    [isOnline, config, myActorId],
  );

  // Smooth Nope countdown & deadline auto-resolution
  useEffect(() => {
    if (gameState.phase !== 'nope_window' || !gameState.pendingAction) {
      setNopeRemainingMs(gameState.nopeWindowMs || 4000);
      return;
    }
    const deadline = gameState.pendingAction.deadlineMs;
    const tick = () => {
      const rem = Math.max(0, deadline - Date.now());
      setNopeRemainingMs(rem);
      if (rem === 0 && resolveTriggeredForRef.current !== deadline) {
        resolveTriggeredForRef.current = deadline;
        void submitAction({ action: 'resolve_nope' });
      }
    };
    tick();
    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
  }, [gameState.phase, gameState.pendingAction, gameState.nopeWindowMs, submitAction]);

  // Turn countdown timer + local solo timeout auto-fallback
  useEffect(() => {
    if (gameState.phase === 'match_over') return;
    const id = window.setInterval(() => {
      const limit = gameState.turnTimeoutSec || 20;
      const elapsed = Math.floor((Date.now() - turnStartMsRef.current) / 1000);
      const rem = Math.max(0, limit - elapsed);
      setTurnSecondsLeft(rem);

      if (rem === 0 && !isOnline) {
        if (gameState.phase === 'waiting_turn' && gameState.currentPlayerId === myActorId) {
          void submitAction({ action: 'draw_card' });
        } else if (
          gameState.phase === 'awaiting_defuse_place' &&
          (gameState.pendingBombActorId === myActorId || gameState.pendingActorId === myActorId)
        ) {
          void submitAction({ action: 'place_bomb', insertIndex: -1 });
        } else if (
          gameState.phase === 'awaiting_imploding_place' &&
          (gameState.pendingBombActorId === myActorId || gameState.pendingActorId === myActorId)
        ) {
          void submitAction({ action: 'place_imploding', insertIndex: -1 });
        } else if (gameState.phase === 'awaiting_bury_place' && gameState.currentPlayerId === myActorId) {
          void submitAction({ action: 'place_bury', insertIndex: -1 });
        } else if (
          gameState.phase === 'awaiting_alter_future' &&
          gameState.currentPlayerId === myActorId &&
          gameState.privatePeekCards.length > 0
        ) {
          void submitAction({
            action: 'commit_alter_future',
            orderedCardIds: gameState.privatePeekCards.map((c) => c.id),
          });
        } else if (
          gameState.phase === 'awaiting_favor_give' &&
          gameState.pendingFavor?.targetId === myActorId &&
          myPlayer &&
          myPlayer.hand.length > 0
        ) {
          void submitAction({ action: 'give_favor_card', cardId: myPlayer.hand[0].id });
        }
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [gameState, isOnline, myActorId, myPlayer, submitAction]);

  // Autonomous Bot AI pacing loop (both Online step-ai & Local deterministic AI)
  useEffect(() => {
    if (gameState.phase === 'match_over') return;

    let botNeedsToAct = false;
    if (gameState.phase === 'nope_window' && gameState.pendingAction) {
      const pa = gameState.pendingAction;
      botNeedsToAct = gameState.players.some(
        (p) =>
          p.alive &&
          p.isAi &&
          p.id !== pa.lastActorId &&
          !pa.passedActorIds.includes(p.id),
      );
    } else if (gameState.phase === 'awaiting_favor_give' && gameState.pendingFavor) {
      const target = gameState.players.find((p) => p.id === gameState.pendingFavor?.targetId);
      botNeedsToAct = Boolean(target?.isAi);
    } else if (
      gameState.phase === 'awaiting_defuse_place' ||
      gameState.phase === 'awaiting_imploding_place'
    ) {
      const actor = gameState.players.find(
        (p) => p.id === (gameState.pendingBombActorId || gameState.pendingActorId),
      );
      botNeedsToAct = Boolean(actor?.isAi);
    } else {
      const current = gameState.players.find((p) => p.id === gameState.currentPlayerId);
      botNeedsToAct = Boolean(current?.isAi && current.alive);
    }

    if (!botNeedsToAct) return;
    const delayMs = gameState.phase === 'nope_window' ? 420 : 680;

    const timer = window.setTimeout(() => {
      if (isOnline && config.roomId) {
        void postKittensStepAi(config).then((snap) => {
          if (snap?.gameState && snap.version >= serverVersionRef.current) {
            serverVersionRef.current = snap.version;
            setGameState(snap.gameState);
          }
        });
        return;
      }

      setGameState((prev) => {
        const res = stepKittensAiTurn(prev, Date.now());
        if (res.acted) {
          if (res.payload?.action === 'play_card') playKittensSound('card_flick', muted);
          else if (res.payload?.action === 'draw_card') playKittensSound('fuse_tick', muted);
          return res.state;
        }
        return prev;
      });
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [gameState, isOnline, config, muted]);

  // Emit match score report once on match_over
  useEffect(() => {
    if (gameState.phase !== 'match_over' || scoreReportedRef.current) return;
    scoreReportedRef.current = true;
    const report = buildKittensScoreReport(gameState, myActorId, !isOnline);
    playKittensSound(report.won ? 'victory' : 'defeat', muted);
    onScoreUpdated?.(report);
  }, [gameState, myActorId, isOnline, muted, onScoreUpdated]);

  // Android Hardware Back handler priority
  useEffect(() => {
    if (!backHandlerRef) return;
    backHandlerRef.current = () => {
      if (tripleCodePicker) {
        setTripleCodePicker(null);
        return true;
      }
      if (fiveDiscardPicker) {
        setFiveDiscardPicker(null);
        return true;
      }
      if (targetPicker) {
        setTargetPicker(null);
        return true;
      }
      if (showDiscardInspector) {
        setShowDiscardInspector(false);
        return true;
      }
      if (showRules) {
        setShowRules(false);
        return true;
      }
      if (showEmoteBar) {
        setShowEmoteBar(false);
        return true;
      }
      if (gameState.phase === 'match_over') {
        onClose();
        return true;
      }
      if (showLeaveConfirm) {
        setShowLeaveConfirm(false);
        return true;
      }
      setShowLeaveConfirm(true);
      return true;
    };
    return () => {
      if (backHandlerRef.current) backHandlerRef.current = null;
    };
  }, [
    backHandlerRef,
    tripleCodePicker,
    fiveDiscardPicker,
    targetPicker,
    showDiscardInspector,
    showRules,
    showEmoteBar,
    showLeaveConfirm,
    gameState.phase,
    onClose,
  ]);

  const handleCardClick = useCallback(
    (card: KittensCard) => {
      // During Nope window, tapping a Nope card triggers Nope!
      if (gameState.phase === 'nope_window' && card.code === 'nope' && canViewerNope) {
        playKittensSound('nope_horn', muted);
        void submitAction({ action: 'play_nope', cardId: card.id });
        return;
      }
      if (gameState.phase !== 'waiting_turn' || gameState.currentPlayerId !== myActorId) return;

      // Blind curse: tapping any blind slot plays it immediately
      if (myPlayer?.isBlind || card.code === 'blind') {
        playKittensSound('card_flick', muted);
        void submitAction({ action: 'play_card', cardId: card.id });
        return;
      }

      if (isHazardCard(card.code)) return;

      const isPlayable = playableIds.has(card.id);
      const alreadySelected = selectedCardIds.includes(card.id);

      // Single-tap play when NOT in combo mode and nothing selected yet
      if (!comboMode && selectedCardIds.length === 0 && isPlayable) {
        if (requiresTarget(card.code)) {
          playKittensSound('card_flick', muted);
          setTargetPicker({
            kind: 'card',
            cardId: card.id,
            cardCode: card.code,
            requireCards: card.code === 'favor',
          });
          return;
        }
        if (card.code === 'shuffle') playKittensSound('shuffle_riffle', muted);
        else if (card.code === 'see_future' || card.code === 'alter_future') {
          playKittensSound('future_shimmer', muted);
        } else {
          playKittensSound('card_flick', muted);
        }
        void submitAction({ action: 'play_card', cardId: card.id });
        return;
      }

      // Multi-select card for Special Combos (x2 / x3 / x5)
      playKittensSound('cat_meow', muted);
      if (alreadySelected) {
        setSelectedCardIds((prev) => prev.filter((id) => id !== card.id));
      } else if (selectedCardIds.length < 5) {
        setSelectedCardIds((prev) => [...prev, card.id]);
      }
    },
    [
      gameState.phase,
      gameState.currentPlayerId,
      myActorId,
      myPlayer?.isBlind,
      canViewerNope,
      playableIds,
      comboMode,
      selectedCardIds,
      muted,
      submitAction,
    ],
  );

  const handleTriggerCombo = useCallback(() => {
    if (!detectedCombo) return;
    playKittensSound('combo_flash', muted);
    if (detectedCombo === 'pair') {
      setTargetPicker({ kind: 'combo_pair', cardIds: [...selectedCardIds] });
    } else if (detectedCombo === 'triple') {
      setTargetPicker({ kind: 'combo_triple', cardIds: [...selectedCardIds] });
    } else if (detectedCombo === 'five') {
      setFiveDiscardPicker({ cardIds: [...selectedCardIds] });
    }
  }, [detectedCombo, selectedCardIds, muted]);

  const handleSelectTarget = useCallback(
    (targetPlayerId: string) => {
      if (!targetPicker) return;
      const ctx = targetPicker;
      setTargetPicker(null);
      if (ctx.kind === 'card') {
        void submitAction({ action: 'play_card', cardId: ctx.cardId, targetPlayerId });
      } else if (ctx.kind === 'combo_pair') {
        setSelectedCardIds([]);
        setComboMode(false);
        void submitAction({
          action: 'play_combo',
          comboKind: 'pair',
          cardIds: ctx.cardIds,
          targetPlayerId,
        });
      } else if (ctx.kind === 'combo_triple') {
        setTripleCodePicker({ cardIds: ctx.cardIds, targetPlayerId });
      }
    },
    [targetPicker, submitAction],
  );

  const handleSelectTripleCode = useCallback(
    (requestedCode: KittensCardCode) => {
      if (!tripleCodePicker) return;
      const { cardIds, targetPlayerId } = tripleCodePicker;
      setTripleCodePicker(null);
      setSelectedCardIds([]);
      setComboMode(false);
      void submitAction({
        action: 'play_combo',
        comboKind: 'triple',
        cardIds,
        targetPlayerId,
        requestedCode,
      });
    },
    [tripleCodePicker, submitAction],
  );

  const handleSelectFiveDiscard = useCallback(
    (discardCardId: string) => {
      if (!fiveDiscardPicker) return;
      const { cardIds } = fiveDiscardPicker;
      setFiveDiscardPicker(null);
      setSelectedCardIds([]);
      setComboMode(false);
      void submitAction({
        action: 'play_combo',
        comboKind: 'five',
        cardIds,
        discardCardId,
      });
    },
    [fiveDiscardPicker, submitAction],
  );

  const handleConfirmLeave = useCallback(() => {
    if (isOnline && config.roomId) {
      void postKittensLeaveRoom(config);
    }
    onClose();
  }, [isOnline, config, onClose]);

  const handlePlayAgain = useCallback(() => {
    scoreReportedRef.current = false;
    lastCalloutSeqRef.current = 0;
    lastEmoteSeqRef.current = 0;
    setActiveCallout(null);
    setActiveEmote(null);
    setSelectedCardIds([]);
    setComboMode(false);
    setTargetPicker(null);
    setTripleCodePicker(null);
    setFiveDiscardPicker(null);
    setIsOnline(false);
    const fresh = createLocalKittensMatchFromOverlay(config);
    setMyActorId(fresh.players[0]?.id ?? 'p1');
    setGameState(fresh);
  }, [config]);

  const rootStyle = {
    '--ek-safe-top': `${safeAreaTop}px`,
    '--ek-safe-bottom': `${safeAreaBottom}px`,
  } as CSSProperties;

  return (
    <div
      className={`kittens-overlay kittens-overlay--${config.theme}${
        containerMode === 'contained' ? ' kittens-overlay--contained' : ''
      }`}
      style={rootStyle}
      data-testid="kittens-game-overlay"
    >
      <KittensTableStage
        state={gameState}
        locale={config.locale}
        myActorId={myActorId}
        myHand={sortedMyHand}
        playableIds={playableIds}
        selectedCardIds={selectedCardIds}
        detectedCombo={detectedCombo}
        comboMode={comboMode}
        sortMode={sortMode}
        turnSecondsLeft={turnSecondsLeft}
        nopeRemainingMs={nopeRemainingMs}
        canViewerNope={canViewerNope}
        canViewerPassNope={canViewerPassNope}
        muted={muted}
        isOnline={isOnline}
        showEmoteBar={showEmoteBar}
        activeCallout={activeCallout}
        activeEmote={activeEmote}
        strings={strings}
        onCardClick={handleCardClick}
        onDrawClick={() => {
          playKittensSound('fuse_tick', muted);
          setSelectedCardIds([]);
          setComboMode(false);
          void submitAction({ action: 'draw_card' });
        }}
        onPlayNope={() => {
          playKittensSound('nope_horn', muted);
          void submitAction({ action: 'play_nope' });
        }}
        onPassNope={() => void submitAction({ action: 'pass_nope' })}
        onTriggerCombo={handleTriggerCombo}
        onClearSelection={() => {
          setSelectedCardIds([]);
          setComboMode(false);
        }}
        onToggleComboMode={() => {
          setComboMode((v) => {
            if (v) setSelectedCardIds([]);
            return !v;
          });
        }}
        onToggleSort={() => setSortMode((m) => (m === 'category' ? 'code' : 'category'))}
        onOpenDiscardInspector={() => setShowDiscardInspector(true)}
        onToggleMute={() => setMuted((m) => !m)}
        onToggleRules={() => setShowRules((v) => !v)}
        onToggleEmotes={() => setShowEmoteBar((v) => !v)}
        onSendEmote={(emoteId) => {
          setShowEmoteBar(false);
          void submitAction({ action: 'send_emote', emoteId });
        }}
        onRequestLeave={() => setShowLeaveConfirm(true)}
      />

      <KittensModals
        state={gameState}
        locale={config.locale}
        myActorId={myActorId}
        myHand={sortedMyHand}
        strings={strings}
        showRules={showRules}
        showLeaveConfirm={showLeaveConfirm}
        showDiscardInspector={showDiscardInspector}
        targetPicker={targetPicker}
        tripleCodePicker={tripleCodePicker}
        fiveDiscardPicker={fiveDiscardPicker}
        onPlaceBomb={(insertIndex) => {
          playKittensSound('defuse_laser', muted);
          void submitAction({ action: 'place_bomb', insertIndex });
        }}
        onPlaceImploding={(insertIndex) => {
          playKittensSound('implosion_whoosh', muted);
          void submitAction({ action: 'place_imploding', insertIndex });
        }}
        onPlaceBury={(insertIndex) => {
          playKittensSound('card_flick', muted);
          void submitAction({ action: 'place_bury', insertIndex });
        }}
        onCommitAlterFuture={(orderedCardIds) => {
          playKittensSound('future_shimmer', muted);
          void submitAction({ action: 'commit_alter_future', orderedCardIds });
        }}
        onDismissPeek={() => void submitAction({ action: 'dismiss_peek' })}
        onGiveFavorCard={(cardId) => {
          playKittensSound('card_flick', muted);
          void submitAction({ action: 'give_favor_card', cardId });
        }}
        onSelectTarget={handleSelectTarget}
        onCancelTargetPicker={() => setTargetPicker(null)}
        onSelectTripleCode={handleSelectTripleCode}
        onCancelTripleCode={() => setTripleCodePicker(null)}
        onSelectFiveDiscard={handleSelectFiveDiscard}
        onCancelFiveDiscard={() => setFiveDiscardPicker(null)}
        onCloseDiscardInspector={() => setShowDiscardInspector(false)}
        onCloseRules={() => setShowRules(false)}
        onCancelLeave={() => setShowLeaveConfirm(false)}
        onConfirmLeave={handleConfirmLeave}
        onPlayAgain={handlePlayAgain}
        onBackToHub={handleConfirmLeave}
      />
    </div>
  );
}

export default KittensGameOverlay;
