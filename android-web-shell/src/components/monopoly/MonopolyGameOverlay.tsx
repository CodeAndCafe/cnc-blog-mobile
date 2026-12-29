import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MutableRefObject,
} from 'react';
import { PRESET_CANVAS } from '../../shell/themeSurface';
import {
  OWNABLE_TILE_INDICES,
  PLAYER_COLORS,
  formatVndK,
  getTileShortName,
  getTileSpec,
} from './boardData';
import { MobileBoardCanvas } from './MobileBoardCanvas';
import {
  OnlineHttpError,
  computeBotAction,
  fetchOnlineRoomState,
  getNeededActorIdForBotStep,
  normalizeServerGameState,
  playMonopolySound,
  postOnlineLeaveRoom,
  postOnlineRoomAction,
  postOnlineStepAi,
  subscribeOnlineRoomStream,
} from './MonopolyAiAndOnline';
import {
  applyMonopolyAction,
  buildSoloBotRoster,
  createLocalMonopolyGame,
  getCurrentPlayer,
  getPlayerById,
} from './MonopolyEngine';
import {
  PlayerWealthChip,
  readPersistedCameraMode,
  savePersistedCameraMode,
  type BoardCameraMode,
} from './MonopolyHudComponents';
import {
  AuctionModal,
  CardFlipModal,
  JailModal,
  LeaveConfirmModal,
  LiquidationAndTransferModal,
  PortfolioModal,
  TitleDeedModal,
  TradeModal,
  VictorySummaryModal,
} from './MonopolyModals';
import { getEventMessage, getMonopolyStrings } from './monopolyStrings';
import type {
  ActionPayload,
  MonopolyGameState,
  MonopolyLaunchConfig,
  MonopolyScoreReport,
} from './monopolyTypes';
import './MonopolyOverlay.css';

const MobileBoardWebGL3D = lazy(
  () => import(/* webpackChunkName: "monopoly-3d" */ './board3d/MobileBoardWebGL3D'),
);

export type { BoardCameraMode };

export interface MonopolyGameOverlayProps {
  config: MonopolyLaunchConfig;
  containerMode?: 'viewport' | 'contained';
  safeAreaTop?: number;
  safeAreaBottom?: number;
  backHandlerRef?: MutableRefObject<(() => boolean) | null>;
  onScoreUpdated?: (report: MonopolyScoreReport) => void;
  onClose: () => void;
}

function createInitialGame(config: MonopolyLaunchConfig): {
  state: MonopolyGameState;
  isOnline: boolean;
} {
  const normalized = normalizeServerGameState(config.initialGameState);
  if (normalized) {
    return { state: normalized, isOnline: Boolean(config.roomId) };
  }
  const roster = buildSoloBotRoster({
    playerId: config.playerId,
    playerType: config.playerType,
    playerName: config.playerName,
    tokenId: config.tokenId,
    maxPlayers: config.maxPlayers,
    botDifficulty: config.botDifficulty,
    avatarUrl: config.avatarUrl,
    avatarSeed: config.avatarSeed,
  });
  return {
    state: createLocalMonopolyGame({
      mode: config.mode,
      roomCode: config.roomCode ?? 'LOCAL',
      botDifficulty: config.botDifficulty,
      rules: config.rules,
      players: roster,
    }),
    isOnline: false,
  };
}

export function MonopolyGameOverlay({
  config,
  containerMode = 'viewport',
  safeAreaTop = 0,
  safeAreaBottom = 0,
  backHandlerRef,
  onScoreUpdated,
  onClose,
}: MonopolyGameOverlayProps) {
  const initial = useMemo(() => createInitialGame(config), [config]);
  const [gameState, setGameState] = useState<MonopolyGameState>(initial.state);
  const [isOnline, setIsOnline] = useState<boolean>(initial.isOnline);
  const [selectedTile, setSelectedTile] = useState<number | null>(null);
  const [portfolioOpen, setPortfolioOpen] = useState(false);
  const [tradeOpen, setTradeOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [isRollingDice, setIsRollingDice] = useState(false);
  const [diceRollNonce, setDiceRollNonce] = useState(0);
  const [muted, setMuted] = useState(false);
  const [cameraMode, setCameraMode] = useState<BoardCameraMode>(readPersistedCameraMode);
  const [zoomed, setZoomed] = useState(false);
  const [reset3dSignal, setReset3dSignal] = useState(0);
  const [busyAction, setBusyAction] = useState(false);

  const scoreReportedRef = useRef<string | null>(null);
  const rollTimerRef = useRef<number | null>(null);
  const lastRollTriggerMsRef = useRef<number>(0);

  const str = getMonopolyStrings(config.locale);

  useEffect(() => {
    setGameState(initial.state);
    setIsOnline(initial.isOnline);
    setSelectedTile(null);
    setPortfolioOpen(false);
    setTradeOpen(false);
    setLogOpen(false);
    setLeaveConfirmOpen(false);
    scoreReportedRef.current = null;
  }, [initial]);

  const handleSelectCameraMode = useCallback((nextMode: BoardCameraMode) => {
    setCameraMode(nextMode);
    savePersistedCameraMode(nextMode);
    if (nextMode === '3d') {
      setZoomed(false);
    }
  }, []);

  // Identify local player id inside the state (handles server-assigned playerId vs seat id)
  const localPlayerId = useMemo(() => {
    const match = gameState.players.find(
      (p) =>
        p.id === config.playerId ||
        (p.playerId && p.playerId === config.playerId) ||
        (p.playerType === config.playerType && p.displayName === config.playerName),
    );
    return match?.id ?? gameState.players[0]?.id ?? config.playerId;
  }, [gameState.players, config.playerId, config.playerType, config.playerName]);

  // Precompute owned property count per player ONCE per render instead of filtering 4x
  const ownedCountByPlayer = useMemo(() => {
    const counts = new Map<string, number>();
    for (let i = 0; i < OWNABLE_TILE_INDICES.length; i += 1) {
      const ownerId = gameState.properties[OWNABLE_TILE_INDICES[i]]?.ownerId;
      if (ownerId) {
        counts.set(ownerId, (counts.get(ownerId) ?? 0) + 1);
      }
    }
    return counts;
  }, [gameState.properties]);

  // Online SSE stream subscription when connected to live backend room
  useEffect(() => {
    if (!isOnline || !config.roomId) return;
    return subscribeOnlineRoomStream(config, (next) => {
      setGameState((prev) => (next.version >= prev.version ? next : prev));
    });
  }, [isOnline, config]);

  const triggerDiceSpin = useCallback(() => {
    lastRollTriggerMsRef.current = performance.now();
    setIsRollingDice(true);
    setDiceRollNonce((n) => n + 1);
    if (rollTimerRef.current !== null) window.clearTimeout(rollTimerRef.current);
    rollTimerRef.current = window.setTimeout(() => {
      rollTimerRef.current = null;
      setIsRollingDice(false);
    }, 680);
  }, []);

  // Scan ALL newly arrived events for audio cues AND remote SSE PvP dice_rolled roll triggers!
  const lastSeqRef = useRef<number>(
    gameState.events.length > 0 ? gameState.events[gameState.events.length - 1].seq : 0,
  );
  useEffect(() => {
    const newEvents = [];
    for (let i = gameState.events.length - 1; i >= 0; i -= 1) {
      const ev = gameState.events[i];
      if (ev.seq <= lastSeqRef.current) break;
      newEvents.push(ev);
    }
    if (newEvents.length === 0) return;
    lastSeqRef.current = newEvents[0].seq;
    newEvents.reverse();

    let sawDiceRolled = false;
    let soundKind: Parameters<typeof playMonopolySound>[0] | null = null;
    for (const ev of newEvents) {
      if (ev.type === 'dice_rolled') {
        sawDiceRolled = true;
        if (!soundKind) soundKind = 'dice';
      } else if (ev.type === 'game_over') {
        soundKind = 'win';
      } else if (ev.type === 'sent_to_jail') {
        soundKind = 'jail';
      } else if (ev.type === 'auction_won' || ev.type === 'auction_started') {
        soundKind = 'gavel';
      } else if (ev.type === 'house_built') {
        soundKind = 'build';
      } else if (ev.type === 'card_drawn') {
        soundKind = 'card';
      } else if (
        ev.type === 'passed_go' ||
        ev.type === 'rent_paid' ||
        ev.type === 'property_bought' ||
        ev.type === 'free_parking_won'
      ) {
        soundKind = 'cash';
      }
    }

    // Sync dice animation for remote SSE PvP rolls (and avoid double-restarting right after local click)
    if (sawDiceRolled && performance.now() - lastRollTriggerMsRef.current > 240) {
      triggerDiceSpin();
    }
    if (soundKind) {
      playMonopolySound(soundKind, muted);
    }
  }, [gameState.events, muted, triggerDiceSpin]);

  // Emit minigameScoreUpdated once when game reaches game_over
  useEffect(() => {
    if (gameState.phase !== 'game_over' || scoreReportedRef.current === gameState.gameId) return;
    scoreReportedRef.current = gameState.gameId;
    const myRow = gameState.standings.find((s) => s.playerId === localPlayerId);
    onScoreUpdated?.({
      winnerId: gameState.winnerId ?? undefined,
      myScore: myRow?.score ?? 0,
      myNetWorth: myRow?.netWorth ?? 0,
      myEloDelta: myRow?.eloDelta ?? 0,
      won: gameState.winnerId === localPlayerId,
      ruleMode: gameState.ruleMode,
      mode: gameState.mode,
      isOfflineLocal: !isOnline,
    });
  }, [gameState, localPlayerId, isOnline, onScoreUpdated]);

  useEffect(() => {
    return () => {
      if (rollTimerRef.current !== null) window.clearTimeout(rollTimerRef.current);
    };
  }, []);

  const dispatchAction = useCallback(
    async (action: ActionPayload) => {
      if (busyAction) return;
      if (action.type === 'roll_dice' || action.type === 'roll_jail_doubles') {
        triggerDiceSpin();
      }

      if (isOnline && config.roomId) {
        setBusyAction(true);
        try {
          const next = await postOnlineRoomAction(config, action);
          if (next) {
            setGameState(next);
            return;
          }
        } catch (err) {
          // NEVER detach online room on 4xx rejected actions; resync authoritative server state instead
          if (err instanceof OnlineHttpError && err.status >= 400 && err.status < 500) {
            void fetchOnlineRoomState(config)
              .then((fresh) => {
                if (fresh) setGameState(fresh);
              })
              .catch(() => {});
            return;
          }
          setIsOnline(false);
        } finally {
          setBusyAction(false);
        }
      }

      setGameState((prev) => {
        const res = applyMonopolyAction(prev, localPlayerId, action);
        return res.ok ? res.state : prev;
      });
    },
    [busyAction, isOnline, config, localPlayerId, triggerDiceSpin],
  );

  // Automated paced Bot AI turn execution
  const pendingBotId = getNeededActorIdForBotStep(gameState);
  useEffect(() => {
    if (!pendingBotId || gameState.phase === 'game_over') return;
    const delayMs = gameState.phase === 'card_reveal' ? 950 : 620;
    const timer = window.setTimeout(() => {
      if (isOnline && config.roomId) {
        void postOnlineStepAi(config)
          .then((next) => {
            if (next) setGameState(next);
          })
          .catch((err) => {
            if (err instanceof OnlineHttpError && err.status >= 400 && err.status < 500) {
              void fetchOnlineRoomState(config)
                .then((fresh) => {
                  if (fresh) setGameState(fresh);
                })
                .catch(() => {});
              return;
            }
            setIsOnline(false);
          });
        return;
      }

      const botAction = computeBotAction(gameState, pendingBotId);
      if (!botAction) return;
      if (botAction.type === 'roll_dice' || botAction.type === 'roll_jail_doubles') {
        triggerDiceSpin();
      }
      setGameState((prev) => {
        const res = applyMonopolyAction(prev, pendingBotId, botAction);
        return res.ok ? res.state : prev;
      });
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [pendingBotId, gameState, isOnline, config, triggerDiceSpin]);

  // Auto-open Sổ Đỏ buy sheet when local player lands on an unowned property
  useEffect(() => {
    const cur = getCurrentPlayer(gameState);
    if (
      gameState.phase === 'buy_decision' &&
      cur?.id === localPlayerId &&
      gameState.pendingBuyTileIndex !== null
    ) {
      setSelectedTile(gameState.pendingBuyTileIndex);
    }
  }, [
    gameState.phase,
    gameState.pendingBuyTileIndex,
    gameState.currentPlayerIndex,
    gameState.players,
    localPlayerId,
  ]);

  // Register Android hardware Back button handler
  useEffect(() => {
    if (!backHandlerRef) return;
    backHandlerRef.current = () => {
      if (leaveConfirmOpen) {
        setLeaveConfirmOpen(false);
        return true;
      }
      if (selectedTile !== null) {
        setSelectedTile(null);
        return true;
      }
      if (portfolioOpen) {
        setPortfolioOpen(false);
        return true;
      }
      if (tradeOpen) {
        setTradeOpen(false);
        return true;
      }
      if (logOpen) {
        setLogOpen(false);
        return true;
      }
      if (gameState.phase === 'game_over') {
        onClose();
        return true;
      }
      setLeaveConfirmOpen(true);
      return true;
    };
    return () => {
      if (backHandlerRef.current) backHandlerRef.current = null;
    };
  }, [
    backHandlerRef,
    leaveConfirmOpen,
    selectedTile,
    portfolioOpen,
    tradeOpen,
    logOpen,
    gameState.phase,
    onClose,
  ]);

  const handleExitOverlay = useCallback(() => {
    if (isOnline && config.roomId) {
      void postOnlineLeaveRoom(config);
    }
    onClose();
  }, [isOnline, config, onClose]);

  const handlePlayAgain = useCallback(() => {
    const fresh = createInitialGame({ ...config, initialGameState: null, roomId: undefined });
    scoreReportedRef.current = null;
    setIsOnline(false);
    setGameState(fresh.state);
    setSelectedTile(null);
  }, [config]);

  const handleQuickRoll = useCallback(() => {
    void dispatchAction({ type: 'roll_dice' });
  }, [dispatchAction]);

  const handleModalAction = useCallback(
    (a: ActionPayload) => {
      void dispatchAction(a);
    },
    [dispatchAction],
  );

  const handleCloseDeed = useCallback(() => setSelectedTile(null), []);
  const handleClosePortfolio = useCallback(() => setPortfolioOpen(false), []);
  const handleCloseTrade = useCallback(() => setTradeOpen(false), []);
  const handleOpenPortfolio = useCallback(() => setPortfolioOpen(true), []);
  const handleCancelLeave = useCallback(() => setLeaveConfirmOpen(false), []);
  const handleAckCard = useCallback(() => {
    void dispatchAction({ type: 'acknowledge_card' });
  }, [dispatchAction]);

  const curPlayer = getCurrentPlayer(gameState);
  const isMyTurn = curPlayer?.id === localPlayerId;
  const canRollNow = isMyTurn && gameState.phase === 'pre_roll' && !busyAction;
  const canBuyCurrent =
    isMyTurn &&
    gameState.phase === 'buy_decision' &&
    gameState.pendingBuyTileIndex !== null &&
    selectedTile === gameState.pendingBuyTileIndex;

  const palette = PRESET_CANVAS[config.themePreset] ?? PRESET_CANVAS['apple-glass'];
  const rootStyle = {
    '--mp-safe-top': `${Math.max(0, safeAreaTop)}px`,
    '--mp-safe-bottom': `${Math.max(0, safeAreaBottom)}px`,
    '--mp-canvas-bg': config.theme === 'light' ? palette.light : palette.dark,
    '--mp-ink': config.theme === 'light' ? palette.fgLight : palette.fgDark,
  } as CSSProperties;

  const latestEvent = gameState.events[gameState.events.length - 1];
  const latestTicker = getEventMessage(latestEvent, config.locale);
  const me = getPlayerById(gameState, localPlayerId);

  const toolbarHint =
    cameraMode === '3d'
      ? str.hint3d
      : zoomed
        ? str.hintZoomed
        : cameraMode === '2.5d'
          ? str.hint25d
          : str.hint2d;

  // Conditional active modal gates so closed modals mount ZERO hooks!
  const showCardModal = gameState.phase === 'card_reveal' && Boolean(gameState.lastDrawnCard);
  const showAuctionModal = gameState.phase === 'auction' && Boolean(gameState.activeAuction);
  const showJailModal = gameState.phase === 'jail_decision' && isMyTurn;
  const showLiquidationModal =
    !portfolioOpen &&
    !tradeOpen &&
    ((gameState.phase === 'debt_resolution' &&
      gameState.pendingDebt?.debtorId === localPlayerId) ||
      (gameState.phase === 'mortgage_transfer' &&
        gameState.pendingMortgageTransfers[0]?.playerId === localPlayerId));
  const showIncomingTrade =
    gameState.phase === 'trade_pending' &&
    Boolean(gameState.activeTrade) &&
    (gameState.activeTrade!.toPlayerId === localPlayerId ||
      gameState.activeTrade!.fromPlayerId === localPlayerId);
  const showTradeModal = tradeOpen || showIncomingTrade;
  const showVictoryModal = gameState.phase === 'game_over';

  return (
    <div
      className={[
        'mp-overlay',
        'monopoly-overlay',
        config.theme === 'light' ? 'mp-overlay--light' : 'mp-overlay--dark',
        containerMode === 'contained' ? 'mp-overlay--contained' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={rootStyle}
      role="dialog"
      aria-modal="true"
      aria-label={str.gameTitle}
    >
      {/* Luxury Top HUD */}
      <header className="mp-topbar">
        <div className="mp-topbar-left">
          <button
            type="button"
            className="mp-icon-orb"
            onClick={() =>
              gameState.phase === 'game_over' ? onClose() : setLeaveConfirmOpen(true)
            }
            aria-label={str.exitAria}
          >
            ←
          </button>
          <div className="mp-topbar-title-box">
            <strong className="mp-topbar-title">{str.gameTitle}</strong>
            <span className="mp-topbar-sub">
              {str.turnPrefix} {gameState.turnNumber} ·{' '}
              {isOnline ? `Online #${gameState.roomCode}` : str.botAiTag} ·{' '}
              {gameState.ruleMode === 'official' ? str.officialRuleTag : str.houseRuleTag}
            </span>
          </div>
        </div>

        <div className="mp-topbar-actions">
          <button
            type="button"
            className="mp-icon-orb"
            onClick={() => setMuted((prev) => !prev)}
            aria-label={muted ? str.muteOnAria : str.muteOffAria}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button
            type="button"
            className="mp-icon-orb"
            onClick={() => setLogOpen((prev) => !prev)}
            aria-label={str.logAria}
          >
            📜
          </button>
        </div>
      </header>

      {/* Player Wealth Strip with Rolling Cash Counters & Delta Pills */}
      <div className="mp-players-strip">
        {gameState.players.map((p, idx) => (
          <PlayerWealthChip
            key={p.id}
            player={p}
            color={PLAYER_COLORS[idx % PLAYER_COLORS.length]}
            isTurn={idx === gameState.currentPlayerIndex && gameState.phase !== 'game_over'}
            propCount={ownedCountByPlayer.get(p.id) ?? 0}
            inJailSuffix={str.inJailSuffix}
            bankruptLabel={str.bankruptLabel}
            tilesUnit={str.tilesUnit}
          />
        ))}
      </div>

      {/* Live Event Ticker */}
      {latestTicker && (
        <div className="mp-ticker">
          <span className="mp-ticker-text">{latestTicker}</span>
        </div>
      )}

      {/* Main Interactive 40-Tile Tabletop Stage (3D | 2.5D | 2D) */}
      <main className="mp-board-stage">
        <div className="mp-board-toolbar">
          <span className="mp-board-toolbar-hint">{toolbarHint}</span>
          <div className="mp-board-toolbar-controls">
            <div className="mp-cam-switcher" role="group" aria-label="Camera mode">
              {(['3d', '2.5d', '2d'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={
                    cameraMode === mode
                      ? 'mp-cam-pill mp-cam-pill--active'
                      : 'mp-cam-pill'
                  }
                  aria-pressed={cameraMode === mode}
                  onClick={() => handleSelectCameraMode(mode)}
                >
                  {mode === '3d' ? str.cam3d : mode === '2.5d' ? str.cam25d : str.cam2d}
                </button>
              ))}
            </div>
            {cameraMode === '3d' ? (
              <button
                type="button"
                className="mp-pill-toggle"
                onClick={() => setReset3dSignal((s) => s + 1)}
              >
                {str.resetCam}
              </button>
            ) : (
              <button
                type="button"
                className={zoomed ? 'mp-pill-toggle mp-pill-toggle--on' : 'mp-pill-toggle'}
                onClick={() => setZoomed((prev) => !prev)}
              >
                {zoomed ? '1x' : '1.7x'}
              </button>
            )}
          </div>
        </div>

        {cameraMode === '3d' ? (
          <Suspense
            fallback={
              <div className="mp-board-viewport mp-board-viewport--loading">
                <span className="mp-3d-loading-pill">{str.loading3d}</span>
              </div>
            }
          >
            <MobileBoardWebGL3D
              state={gameState}
              locale={config.locale}
              theme={config.theme}
              selectedTileIndex={selectedTile}
              onSelectTile={setSelectedTile}
              isRollingDice={isRollingDice}
              diceRollNonce={diceRollNonce}
              canQuickRoll={canRollNow}
              onQuickRoll={handleQuickRoll}
              resetSignal={reset3dSignal}
            />
          </Suspense>
        ) : (
          <MobileBoardCanvas
            state={gameState}
            locale={config.locale}
            selectedTileIndex={selectedTile}
            onSelectTile={setSelectedTile}
            isRollingDice={isRollingDice}
            diceRollNonce={diceRollNonce}
            canQuickRoll={canRollNow}
            onQuickRoll={handleQuickRoll}
            perspective25d={cameraMode === '2.5d'}
            zoomed={zoomed}
            onZoomedChange={setZoomed}
          />
        )}
      </main>

      {/* Ergonomic Bottom Command Dock (>= 44px touch targets) */}
      <footer className="mp-action-dock">
        <div className="mp-primary-action-row">
          {canRollNow ? (
            <button
              type="button"
              className="mp-btn mp-btn--primary mp-btn--cta"
              onClick={handleQuickRoll}
            >
              🎲 {str.rollDiceBtn} {gameState.canRollAgain ? str.doublesBonusTag : ''}
            </button>
          ) : isMyTurn &&
            gameState.phase === 'buy_decision' &&
            gameState.pendingBuyTileIndex !== null ? (
            <>
              <button
                type="button"
                className="mp-btn mp-btn--primary mp-btn--cta"
                disabled={
                  !me || me.cash < (getTileSpec(gameState.pendingBuyTileIndex).price ?? 0)
                }
                onClick={() => {
                  void dispatchAction({ type: 'buy_property' });
                  setSelectedTile(null);
                }}
              >
                {str.buyBtnPrefix}{' '}
                {getTileShortName(getTileSpec(gameState.pendingBuyTileIndex), config.locale)} (
                {formatVndK(getTileSpec(gameState.pendingBuyTileIndex).price ?? 0)})
              </button>
              <button
                type="button"
                className="mp-btn mp-btn--gold"
                onClick={() => {
                  void dispatchAction({ type: 'decline_property' });
                  setSelectedTile(null);
                }}
              >
                {str.auctionBtn}
              </button>
            </>
          ) : isMyTurn && gameState.phase === 'turn_end' ? (
            <button
              type="button"
              className="mp-btn mp-btn--primary mp-btn--cta"
              onClick={() => {
                void dispatchAction({ type: 'end_turn' });
              }}
            >
              {str.endTurnBtn}
            </button>
          ) : (
            <div className="mp-turn-status-pill">
              {str.waitingTurnPrefix} {curPlayer?.displayName ?? '...'}
            </div>
          )}
        </div>

        <div className="mp-secondary-dock-row">
          <button
            type="button"
            className="mp-dock-tool-btn"
            onClick={handleOpenPortfolio}
          >
            🏠 {str.dockPortfolio}
          </button>
          <button
            type="button"
            className="mp-dock-tool-btn"
            disabled={gameState.phase === 'auction' || gameState.phase === 'card_reveal'}
            onClick={() => setTradeOpen(true)}
          >
            🤝 {str.dockTrade}
          </button>
          <button
            type="button"
            className="mp-dock-tool-btn"
            onClick={() => setSelectedTile(me?.position ?? 0)}
          >
            📍 {str.dockCurrentTile}
          </button>
        </div>
      </footer>

      {/* Event History Drawer */}
      {logOpen && (
        <div className="mp-modal-backdrop" onClick={() => setLogOpen(false)}>
          <div className="mp-modal-card mp-modal-card--tall" onClick={(e) => e.stopPropagation()}>
            <div className="mp-modal-header">
              <h3 className="mp-modal-title">{str.logTitle}</h3>
              <button
                type="button"
                className="mp-modal-close"
                onClick={() => setLogOpen(false)}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <div className="mp-modal-body mp-modal-scroll">
              {[...gameState.events].reverse().map((evt) => (
                <div key={evt.seq} className="mp-log-item">
                  <span className="mp-log-seq">#{evt.seq}</span>
                  <span>{getEventMessage(evt, config.locale)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Conditionally Mounted Memoized Collector Modals (0 hooks when closed!) */}
      {selectedTile !== null && (
        <TitleDeedModal
          tileIndex={selectedTile}
          state={gameState}
          localPlayerId={localPlayerId}
          locale={config.locale}
          canBuyCurrent={canBuyCurrent}
          onAction={handleModalAction}
          onClose={handleCloseDeed}
        />
      )}

      {showCardModal && (
        <CardFlipModal
          state={gameState}
          locale={config.locale}
          canAcknowledge={gameState.lastDrawnCard?.playerId === localPlayerId}
          onAcknowledge={handleAckCard}
        />
      )}

      {showAuctionModal && (
        <AuctionModal
          state={gameState}
          localPlayerId={localPlayerId}
          locale={config.locale}
          onAction={handleModalAction}
        />
      )}

      {showJailModal && (
        <JailModal
          state={gameState}
          localPlayerId={localPlayerId}
          onAction={handleModalAction}
        />
      )}

      {showLiquidationModal && (
        <LiquidationAndTransferModal
          state={gameState}
          localPlayerId={localPlayerId}
          hidden={false}
          onAction={handleModalAction}
          onOpenPortfolio={handleOpenPortfolio}
        />
      )}

      {portfolioOpen && (
        <PortfolioModal
          open={true}
          state={gameState}
          localPlayerId={localPlayerId}
          onAction={handleModalAction}
          onClose={handleClosePortfolio}
        />
      )}

      {showTradeModal && (
        <TradeModal
          open={tradeOpen}
          state={gameState}
          localPlayerId={localPlayerId}
          onAction={handleModalAction}
          onClose={handleCloseTrade}
        />
      )}

      {showVictoryModal && (
        <VictorySummaryModal
          state={gameState}
          onPlayAgain={handlePlayAgain}
          onExit={onClose}
        />
      )}

      {leaveConfirmOpen && (
        <LeaveConfirmModal
          open={true}
          locale={config.locale}
          onCancel={handleCancelLeave}
          onConfirm={handleExitOverlay}
        />
      )}
    </div>
  );
}

export default MonopolyGameOverlay;
