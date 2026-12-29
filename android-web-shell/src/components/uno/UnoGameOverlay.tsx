import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MutableRefObject,
} from 'react';
import {
  chooseUnoAiColor,
  normalizeServerUnoSnapshot,
  postUnoLeaveRoom,
  postUnoOnlineAction,
  postUnoStepAi,
  stepUnoAiTurn,
  subscribeUnoRoomStream,
} from './unoAiAndOnline';
import { buildUnoScoreReport } from './unoDecks';
import {
  applyUnoAction,
  createLocalUnoMatchFromOverlay,
  getJumpInCardIds,
  getPlayableCardIds,
  sortUnoHand,
} from './unoEngine';
import { UnoModals } from './UnoModals';
import { playUnoSound } from './unoSoundFx';
import { getUnoStrings } from './unoStrings';
import { UnoTableStage } from './UnoTableStage';
import type {
  UnoActionPayload,
  UnoActiveColor,
  UnoCard,
  UnoChallengeResult,
  UnoEmoteId,
  UnoMatchState,
  UnoOverlayConfig,
  UnoOverlayScoreReport,
  UnoSortMode,
} from './unoTypes';
import './uno.css';
import './unoCardsModals.css';

export interface UnoGameOverlayProps {
  config: UnoOverlayConfig;
  containerMode?: 'viewport' | 'contained';
  safeAreaTop?: number;
  safeAreaBottom?: number;
  backHandlerRef?: MutableRefObject<(() => boolean) | null>;
  onScoreUpdated?: (report: UnoOverlayScoreReport) => void;
  onClose: () => void;
}

function initOverlayMatch(config: UnoOverlayConfig): {
  state: UnoMatchState;
  isOnline: boolean;
  myActorId: string;
  serverVersion: number;
} {
  const snap = normalizeServerUnoSnapshot(config.initialState);
  if (snap?.gameState) {
    const resolvedId =
      snap.myActorId ||
      config.myPlayerId ||
      snap.gameState.players.find((p) => !p.isAi)?.id ||
      snap.gameState.players[0]?.id ||
      'p1';
    return {
      state: snap.gameState,
      isOnline: Boolean(config.roomId),
      myActorId: resolvedId,
      serverVersion: snap.version,
    };
  }
  const local = createLocalUnoMatchFromOverlay(config);
  const myId =
    config.myPlayerId && local.players.some((p) => p.id === config.myPlayerId)
      ? config.myPlayerId
      : local.players[0]?.id ?? 'p1';
  return { state: local, isOnline: false, myActorId: myId, serverVersion: 0 };
}

export function UnoGameOverlay({
  config,
  containerMode = 'viewport',
  safeAreaTop = 0,
  safeAreaBottom = 0,
  backHandlerRef,
  onScoreUpdated,
  onClose,
}: UnoGameOverlayProps) {
  const strings = useMemo(() => getUnoStrings(config.locale), [config.locale]);
  const initial = useMemo(() => initOverlayMatch(config), [config]);

  const [gameState, setGameState] = useState<UnoMatchState>(initial.state);
  const [isOnline, setIsOnline] = useState<boolean>(initial.isOnline);
  const [myActorId, setMyActorId] = useState<string>(initial.myActorId);
  const [sortMode, setSortMode] = useState<UnoSortMode>('color');
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [muted, setMuted] = useState<boolean>(false);
  const [showRules, setShowRules] = useState<boolean>(false);
  const [showEmoteBar, setShowEmoteBar] = useState<boolean>(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState<boolean>(false);
  const [turnSecondsLeft, setTurnSecondsLeft] = useState<number>(config.turnTimeoutSec || 20);
  const [activeCallout, setActiveCallout] = useState<{ text: string; color: string | null } | null>(
    null,
  );
  const [activeEmote, setActiveEmote] = useState<{ playerId: string; emoteId: UnoEmoteId } | null>(
    null,
  );
  const [activeProof, setActiveProof] = useState<UnoChallengeResult | null>(null);

  const serverVersionRef = useRef<number>(initial.serverVersion);
  const scoreReportedRef = useRef<boolean>(false);
  const lastCalloutSeqRef = useRef<number>(initial.state.lastCallout?.seq ?? 0);
  const lastEmoteSeqRef = useRef<number>(initial.state.lastEmote?.seq ?? 0);
  const lastProofSeqRef = useRef<number>(initial.state.lastChallengeResult?.seq ?? 0);
  const turnStartMsRef = useRef<number>(Date.now());

  const myPlayer = useMemo(
    () => gameState.players.find((p) => p.id === myActorId) ?? gameState.players[0],
    [gameState.players, myActorId],
  );

  const sortedMyHand = useMemo(
    () => sortUnoHand(myPlayer?.hand ?? [], sortMode),
    [myPlayer?.hand, sortMode],
  );

  const playableIds = useMemo(
    () => new Set(getPlayableCardIds(gameState, myActorId)),
    [gameState, myActorId],
  );

  const jumpInIds = useMemo(
    () => new Set(getJumpInCardIds(gameState, myActorId)),
    [gameState, myActorId],
  );

  const stackableChallengeCardId = useMemo(() => {
    if (gameState.phase !== 'awaiting_challenge') return null;
    if (gameState.pendingChallenge?.challengerId !== myActorId) return null;
    const ids = getPlayableCardIds(gameState, myActorId);
    return ids[0] ?? null;
  }, [gameState, myActorId]);

  // Reset turn timer whenever active turn / phase changes
  useEffect(() => {
    turnStartMsRef.current = Date.now();
    setTurnSecondsLeft(gameState.rules.turnTimeoutSec || 20);
  }, [gameState.turnNumber, gameState.currentPlayerId, gameState.phase, gameState.rules.turnTimeoutSec]);

  // Kinetic Callout banner + Sound FX
  useEffect(() => {
    const c = gameState.lastCallout;
    if (!c || c.seq <= lastCalloutSeqRef.current) return;
    lastCalloutSeqRef.current = c.seq;
    setActiveCallout({ text: c.label, color: c.color ?? null });

    if (c.kind === 'mercy') playUnoSound('mercy_ko', muted);
    else if (c.kind === 'uno') playUnoSound('uno_fanfare', muted);
    else if (c.kind === 'catch') playUnoSound('catch_alarm', muted);
    else if (c.kind === 'challenge') playUnoSound('bluff_caught', muted);
    else if (c.kind === 'stack') playUnoSound('stack_charge', muted);
    else if (c.label.includes('REVERSE')) playUnoSound('reverse_chime', muted);
    else if (c.label.includes('SKIP')) playUnoSound('skip_whoosh', muted);

    const timer = window.setTimeout(() => setActiveCallout(null), 1550);
    return () => window.clearTimeout(timer);
  }, [gameState.lastCallout, muted]);

  // Emote bubble auto-dismiss
  useEffect(() => {
    const em = gameState.lastEmote;
    if (!em || em.seq <= lastEmoteSeqRef.current) return;
    lastEmoteSeqRef.current = em.seq;
    setActiveEmote({ playerId: em.playerId, emoteId: em.emoteId });
    playUnoSound('emote_pop', muted);
    const timer = window.setTimeout(() => setActiveEmote(null), 2200);
    return () => window.clearTimeout(timer);
  }, [gameState.lastEmote, muted]);

  // Bluff Challenge Proof banner auto-dismiss
  useEffect(() => {
    const res = gameState.lastChallengeResult;
    if (!res || res.seq <= lastProofSeqRef.current) return;
    lastProofSeqRef.current = res.seq;
    setActiveProof(res);
    const timer = window.setTimeout(() => setActiveProof(null), 3200);
    return () => window.clearTimeout(timer);
  }, [gameState.lastChallengeResult]);

  // Online SSE stream subscription
  useEffect(() => {
    if (!isOnline || !config.roomId) return;
    return subscribeUnoRoomStream(config, (snap) => {
      if (!snap.gameState) return;
      if (snap.version >= serverVersionRef.current) {
        serverVersionRef.current = snap.version;
        if (snap.myActorId) setMyActorId(snap.myActorId);
        setGameState(snap.gameState);
      }
    });
  }, [isOnline, config]);

  // Dispatch player action (Online with graceful offline fallback)
  const submitAction = useCallback(
    async (payload: UnoActionPayload) => {
      if (isOnline && config.roomId) {
        try {
          const snap = await postUnoOnlineAction(config, payload);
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
        const res = applyUnoAction(prev, myActorId, payload);
        return res.ok ? res.state : prev;
      });
    },
    [isOnline, config, myActorId],
  );

  // Turn countdown timer & auto-fallback on timeout during local human turn
  useEffect(() => {
    if (gameState.phase === 'round_over' || gameState.phase === 'match_over') return;
    const id = window.setInterval(() => {
      const limit = gameState.rules.turnTimeoutSec || 20;
      const elapsed = Math.floor((Date.now() - turnStartMsRef.current) / 1000);
      const rem = Math.max(0, limit - elapsed);
      setTurnSecondsLeft(rem);

      if (rem === 0 && !isOnline && gameState.currentPlayerId === myActorId) {
        if (gameState.phase === 'waiting_turn') {
          void submitAction({ action: 'draw_card' });
        } else if (gameState.phase === 'awaiting_color') {
          const color = chooseUnoAiColor(myPlayer?.hand ?? [], 'medium', gameState);
          void submitAction({ action: 'select_color', chosenColor: color });
        } else if (gameState.phase === 'awaiting_drawn_decision') {
          void submitAction({ action: 'keep_and_pass' });
        } else if (gameState.phase === 'awaiting_challenge') {
          void submitAction({ action: 'accept_draw4' });
        } else if (gameState.phase === 'awaiting_swap_target') {
          const opp = gameState.players.find((p) => !p.eliminated && p.id !== myActorId);
          if (opp) void submitAction({ action: 'select_swap_target', swapTargetId: opp.id });
        }
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [gameState, isOnline, myActorId, myPlayer?.hand, submitAction]);

  // Autonomous Bot AI Turn Loop (online step-ai OR deterministic local step)
  useEffect(() => {
    if (gameState.phase === 'round_over' || gameState.phase === 'match_over') return;

    const currentPlayer = gameState.players.find((p) => p.id === gameState.currentPlayerId);
    const hasVulnerablePlayer = gameState.players.some((p) => !p.eliminated && p.unoVulnerable);
    const isBotTurn = Boolean(currentPlayer?.isAi && !currentPlayer.eliminated);

    if (!isBotTurn && !hasVulnerablePlayer) return;

    const delayMs = isBotTurn
      ? gameState.phase === 'waiting_turn'
        ? 680
        : 460
      : 1450;

    const timer = window.setTimeout(() => {
      if (isOnline && config.roomId) {
        if (isBotTurn) {
          void postUnoStepAi(config).then((snap) => {
            if (snap?.gameState) {
              serverVersionRef.current = Math.max(serverVersionRef.current, snap.version);
              setGameState(snap.gameState);
            }
          });
        }
        return;
      }

      setGameState((prev) => {
        const res = stepUnoAiTurn(prev, undefined, Date.now());
        if (res.acted) {
          if (res.decision?.payload.action === 'play_card') {
            playUnoSound('card_slap', muted);
          } else if (res.decision?.payload.action === 'draw_card') {
            playUnoSound('card_slide', muted);
          }
          return res.state;
        }
        return prev;
      });
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [
    gameState.phase,
    gameState.turnNumber,
    gameState.currentPlayerId,
    gameState.discardVersion,
    gameState.players,
    isOnline,
    config,
    muted,
  ]);

  // Emit match score report once when match finishes
  useEffect(() => {
    if (gameState.phase !== 'match_over' || scoreReportedRef.current) return;
    scoreReportedRef.current = true;
    const report = buildUnoScoreReport(gameState, myActorId, !isOnline);
    playUnoSound(report.won ? 'victory' : 'defeat', muted);
    onScoreUpdated?.(report);
  }, [gameState, myActorId, isOnline, muted, onScoreUpdated]);

  // Android Hardware Back interception
  useEffect(() => {
    if (!backHandlerRef) return;
    backHandlerRef.current = () => {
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
  }, [backHandlerRef, showRules, showEmoteBar, showLeaveConfirm, gameState.phase, onClose]);

  const handleCardClick = useCallback(
    (card: UnoCard) => {
      const isJump = jumpInIds.has(card.id);
      const isPlayable = playableIds.has(card.id);
      if (!isPlayable && !isJump) {
        setSelectedCardId((prev) => (prev === card.id ? null : card.id));
        playUnoSound('card_slide', muted);
        return;
      }
      setSelectedCardId(null);
      if (card.color === 'W') {
        playUnoSound('wild_prism', muted);
      } else {
        playUnoSound('card_slap', muted);
      }
      if (isJump) {
        void submitAction({
          action: 'jump_in',
          cardId: card.id,
          expectedDiscardVersion: gameState.discardVersion,
        });
        return;
      }
      if (gameState.phase === 'awaiting_drawn_decision') {
        void submitAction({ action: 'play_drawn_card' });
        return;
      }
      void submitAction({ action: 'play_card', cardId: card.id });
    },
    [jumpInIds, playableIds, gameState.discardVersion, gameState.phase, muted, submitAction],
  );

  const handleDrawClick = useCallback(() => {
    setSelectedCardId(null);
    playUnoSound('card_slide', muted);
    void submitAction({ action: 'draw_card' });
  }, [muted, submitAction]);

  const handleCallUno = useCallback(() => {
    playUnoSound('uno_fanfare', muted);
    void submitAction({ action: 'call_uno' });
  }, [muted, submitAction]);

  const handleCatchUno = useCallback(
    (targetPlayerId: string) => {
      playUnoSound('catch_alarm', muted);
      void submitAction({ action: 'catch_uno', targetPlayerId });
    },
    [muted, submitAction],
  );

  const handleSelectColor = useCallback(
    (color: UnoActiveColor) => {
      playUnoSound('wild_prism', muted);
      void submitAction({ action: 'select_color', chosenColor: color });
    },
    [muted, submitAction],
  );

  const handleConfirmLeave = useCallback(() => {
    if (isOnline && config.roomId) {
      void postUnoLeaveRoom(config);
    }
    onClose();
  }, [isOnline, config, onClose]);

  const handlePlayAgain = useCallback(() => {
    scoreReportedRef.current = false;
    lastCalloutSeqRef.current = 0;
    lastEmoteSeqRef.current = 0;
    lastProofSeqRef.current = 0;
    setActiveCallout(null);
    setActiveEmote(null);
    setActiveProof(null);
    setSelectedCardId(null);
    setIsOnline(false);
    const fresh = createLocalUnoMatchFromOverlay(config);
    setMyActorId(fresh.players[0]?.id ?? 'p1');
    setGameState(fresh);
  }, [config]);

  const rootStyle = {
    '--uno-safe-top': `${safeAreaTop}px`,
    '--uno-safe-bottom': `${safeAreaBottom}px`,
  } as CSSProperties;

  return (
    <div
      className={`uno-overlay uno-overlay--${config.theme}${
        containerMode === 'contained' ? ' uno-overlay--contained' : ''
      }`}
      style={rootStyle}
      data-testid="uno-game-overlay"
    >
      <UnoTableStage
        state={gameState}
        myActorId={myActorId}
        myHand={sortedMyHand}
        playableIds={playableIds}
        jumpInIds={jumpInIds}
        selectedCardId={selectedCardId}
        sortMode={sortMode}
        turnSecondsLeft={turnSecondsLeft}
        muted={muted}
        isOnline={isOnline}
        showEmoteBar={showEmoteBar}
        activeCalloutText={activeCallout?.text ?? null}
        activeCalloutColor={activeCallout?.color ?? null}
        activeEmote={activeEmote}
        strings={strings}
        onCardClick={handleCardClick}
        onDrawClick={handleDrawClick}
        onCallUno={handleCallUno}
        onCatchUno={handleCatchUno}
        onToggleSort={() => setSortMode((m) => (m === 'color' ? 'value' : 'color'))}
        onToggleMute={() => setMuted((m) => !m)}
        onToggleRules={() => setShowRules((v) => !v)}
        onToggleEmotes={() => setShowEmoteBar((v) => !v)}
        onSendEmote={(emoteId) => {
          setShowEmoteBar(false);
          void submitAction({ action: 'send_emote', emoteId });
        }}
        onRequestLeave={() => setShowLeaveConfirm(true)}
      />

      <UnoModals
        state={gameState}
        myActorId={myActorId}
        strings={strings}
        showRules={showRules}
        showLeaveConfirm={showLeaveConfirm}
        activeChallengeProof={activeProof}
        stackableChallengeCardId={stackableChallengeCardId}
        onSelectColor={handleSelectColor}
        onChallengeBluff={() => void submitAction({ action: 'challenge_wild4' })}
        onAcceptDraw4={() => void submitAction({ action: 'accept_draw4' })}
        onStackWild4={(cardId) => void submitAction({ action: 'play_card', cardId })}
        onSelectSwapTarget={(swapTargetId) =>
          void submitAction({ action: 'select_swap_target', swapTargetId })
        }
        onPlayDrawnCard={() => void submitAction({ action: 'play_drawn_card' })}
        onKeepAndPass={() => void submitAction({ action: 'keep_and_pass' })}
        onDismissProof={() => setActiveProof(null)}
        onCloseRules={() => setShowRules(false)}
        onCancelLeave={() => setShowLeaveConfirm(false)}
        onConfirmLeave={handleConfirmLeave}
        onNextRound={() => void submitAction({ action: 'next_round' })}
        onPlayAgain={handlePlayAgain}
        onBackToHub={handleConfirmLeave}
      />
    </div>
  );
}

export default UnoGameOverlay;
