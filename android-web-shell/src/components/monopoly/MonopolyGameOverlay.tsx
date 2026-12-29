import {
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
  TOKEN_BY_ID,
  formatVndK,
  getTileSpec,
  resolveMonopolyAssetUrl,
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
import type {
  ActionPayload,
  MonopolyGameState,
  MonopolyLaunchConfig,
  MonopolyScoreReport,
} from './monopolyTypes';
import './MonopolyOverlay.css';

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
  const [muted, setMuted] = useState(false);
  const [perspective25d, setPerspective25d] = useState(true);
  const [zoomed, setZoomed] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  const scoreReportedRef = useRef<string | null>(null);
  const rollTimerRef = useRef<number | null>(null);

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

  // Online SSE stream subscription when connected to live backend room
  useEffect(() => {
    if (!isOnline || !config.roomId) return;
    return subscribeOnlineRoomStream(config, (next) => {
      setGameState((prev) => (next.version >= prev.version ? next : prev));
    });
  }, [isOnline, config]);

  // Trigger audio cues on state changes
  const lastSeqRef = useRef<number>(gameState.nextEventSeq);
  useEffect(() => {
    const latest = gameState.events[gameState.events.length - 1];
    if (!latest || latest.seq <= lastSeqRef.current) return;
    lastSeqRef.current = latest.seq;
    if (latest.type === 'dice_rolled') playMonopolySound('dice', muted);
    else if (latest.type === 'passed_go' || latest.type === 'rent_paid' || latest.type === 'property_bought') {
      playMonopolySound('cash', muted);
    } else if (latest.type === 'house_built') playMonopolySound('build', muted);
    else if (latest.type === 'card_drawn') playMonopolySound('card', muted);
    else if (latest.type === 'auction_won' || latest.type === 'auction_started') {
      playMonopolySound('gavel', muted);
    } else if (latest.type === 'sent_to_jail') playMonopolySound('jail', muted);
    else if (latest.type === 'game_over') playMonopolySound('win', muted);
  }, [gameState.events, gameState.nextEventSeq, muted]);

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

  const triggerDiceSpin = useCallback(() => {
    setIsRollingDice(true);
    if (rollTimerRef.current !== null) window.clearTimeout(rollTimerRef.current);
    rollTimerRef.current = window.setTimeout(() => {
      rollTimerRef.current = null;
      setIsRollingDice(false);
    }, 580);
  }, []);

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
          // Only degrade to offline local fallback on network failure or 5xx outage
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

  // Automated paced Bot AI turn execution (so user watches bots roll, buy, bid, build smoothly!)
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
  }, [gameState.phase, gameState.pendingBuyTileIndex, gameState.currentPlayerIndex, gameState.players, localPlayerId]);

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
  const latestTicker =
    config.locale === 'en'
      ? latestEvent?.messageEn ?? ''
      : latestEvent?.messageVi ?? '';

  const me = getPlayerById(gameState, localPlayerId);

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
      aria-label="Ai Là Tỷ Phú?"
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
            aria-label="Thoát"
          >
            ←
          </button>
          <div className="mp-topbar-title-box">
            <strong className="mp-topbar-title">Ai Là Tỷ Phú?</strong>
            <span className="mp-topbar-sub">
              Lượt {gameState.turnNumber} · {isOnline ? `Online #${gameState.roomCode}` : 'Bot AI'}
              {gameState.ruleMode === 'official' ? ' · Luật Chuẩn' : ' · Luật Tự Do'}
            </span>
          </div>
        </div>

        <div className="mp-topbar-actions">
          <button
            type="button"
            className="mp-icon-orb"
            onClick={() => setMuted((prev) => !prev)}
            aria-label={muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button
            type="button"
            className="mp-icon-orb"
            onClick={() => setLogOpen((prev) => !prev)}
            aria-label="Nhật ký"
          >
            📜
          </button>
        </div>
      </header>

      {/* Player Wealth Strip */}
      <div className="mp-players-strip">
        {gameState.players.map((p, idx) => {
          const color = PLAYER_COLORS[idx % PLAYER_COLORS.length];
          const isTurn = idx === gameState.currentPlayerIndex && gameState.phase !== 'game_over';
          const propCount = OWNABLE_TILE_INDICES.filter(
            (i) => gameState.properties[i]?.ownerId === p.id,
          ).length;
          const tok = TOKEN_BY_ID[p.tokenId];
          return (
            <div
              key={p.id}
              className={[
                'mp-player-chip',
                isTurn ? 'mp-player-chip--turn' : '',
                p.bankrupt ? 'mp-player-chip--bankrupt' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              style={{ borderColor: isTurn ? color : 'transparent' }}
            >
              <span className="mp-player-dot" style={{ backgroundColor: color }}>
                <img
                  src={resolveMonopolyAssetUrl(tok.artworkFile)}
                  alt=""
                  className="mp-player-tok-img"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              </span>
              <div className="mp-player-chip-text">
                <span className="mp-player-name">
                  {p.displayName}
                  {p.inJail ? ' (Tù)' : ''}
                </span>
                <span className="mp-player-cash">
                  {p.bankrupt ? 'Phá sản' : `${formatVndK(p.cash)} · ${propCount} ô`}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Live Event Ticker */}
      {latestTicker && (
        <div className="mp-ticker">
          <span className="mp-ticker-text">{latestTicker}</span>
        </div>
      )}

      {/* Main Interactive 40-Tile Tabletop Stage */}
      <main className="mp-board-stage">
        <div className="mp-board-toolbar">
          <span className="mp-board-toolbar-hint">
            {zoomed ? 'Kéo để di chuyển bàn cờ' : 'Chạm bất kỳ ô nào để xem Sổ Đỏ'}
          </span>
          <div className="mp-board-toolbar-controls">
            <button
              type="button"
              className={perspective25d ? 'mp-pill-toggle mp-pill-toggle--on' : 'mp-pill-toggle'}
              onClick={() => setPerspective25d((prev) => !prev)}
            >
              {perspective25d ? '2.5D' : '2D'}
            </button>
            <button
              type="button"
              className={zoomed ? 'mp-pill-toggle mp-pill-toggle--on' : 'mp-pill-toggle'}
              onClick={() => setZoomed((prev) => !prev)}
            >
              {zoomed ? '1x' : '1.7x'}
            </button>
          </div>
        </div>
        <MobileBoardCanvas
          state={gameState}
          locale={config.locale}
          selectedTileIndex={selectedTile}
          onSelectTile={setSelectedTile}
          isRollingDice={isRollingDice}
          canQuickRoll={canRollNow}
          onQuickRoll={() => {
            void dispatchAction({ type: 'roll_dice' });
          }}
          perspective25d={perspective25d}
          zoomed={zoomed}
        />
      </main>

      {/* Ergonomic Bottom Command Dock (>= 44px touch targets) */}
      <footer className="mp-action-dock">
        <div className="mp-primary-action-row">
          {canRollNow ? (
            <button
              type="button"
              className="mp-btn mp-btn--primary mp-btn--cta"
              onClick={() => {
                void dispatchAction({ type: 'roll_dice' });
              }}
            >
              🎲 Tung Xúc Xắc {gameState.canRollAgain ? '(Lượt Đôi!)' : ''}
            </button>
          ) : isMyTurn && gameState.phase === 'buy_decision' && gameState.pendingBuyTileIndex !== null ? (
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
                Mua {getTileSpec(gameState.pendingBuyTileIndex).shortNameVi} (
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
                Đấu Giá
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
              Kết Thúc Lượt →
            </button>
          ) : (
            <div className="mp-turn-status-pill">
              Đang tới lượt {curPlayer?.displayName ?? '...'}
            </div>
          )}
        </div>

        <div className="mp-secondary-dock-row">
          <button
            type="button"
            className="mp-dock-tool-btn"
            onClick={() => setPortfolioOpen(true)}
          >
            🏠 Sổ Đỏ & Xây
          </button>
          <button
            type="button"
            className="mp-dock-tool-btn"
            disabled={gameState.phase === 'auction' || gameState.phase === 'card_reveal'}
            onClick={() => setTradeOpen(true)}
          >
            🤝 Giao Dịch
          </button>
          <button
            type="button"
            className="mp-dock-tool-btn"
            onClick={() => setSelectedTile(me?.position ?? 0)}
          >
            📍 Xem Ô Hiện Tại
          </button>
        </div>
      </footer>

      {/* Event History Drawer */}
      {logOpen && (
        <div className="mp-modal-backdrop" onClick={() => setLogOpen(false)}>
          <div className="mp-modal-card mp-modal-card--tall" onClick={(e) => e.stopPropagation()}>
            <div className="mp-modal-header">
              <h3 className="mp-modal-title">Nhật Ký Ván Đấu</h3>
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
                  <span>{config.locale === 'en' ? evt.messageEn : evt.messageVi}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Collector Modals */}
      <TitleDeedModal
        tileIndex={selectedTile}
        state={gameState}
        localPlayerId={localPlayerId}
        locale={config.locale}
        canBuyCurrent={canBuyCurrent}
        onAction={(a) => {
          void dispatchAction(a);
        }}
        onClose={() => setSelectedTile(null)}
      />

      <CardFlipModal
        state={gameState}
        locale={config.locale}
        canAcknowledge={gameState.lastDrawnCard?.playerId === localPlayerId}
        onAcknowledge={() => {
          void dispatchAction({ type: 'acknowledge_card' });
        }}
      />

      <AuctionModal
        state={gameState}
        localPlayerId={localPlayerId}
        locale={config.locale}
        onAction={(a) => {
          void dispatchAction(a);
        }}
      />

      <JailModal
        state={gameState}
        localPlayerId={localPlayerId}
        onAction={(a) => {
          void dispatchAction(a);
        }}
      />

      <LiquidationAndTransferModal
        state={gameState}
        localPlayerId={localPlayerId}
        hidden={portfolioOpen || tradeOpen}
        onAction={(a) => {
          void dispatchAction(a);
        }}
        onOpenPortfolio={() => setPortfolioOpen(true)}
      />

      <PortfolioModal
        open={portfolioOpen}
        state={gameState}
        localPlayerId={localPlayerId}
        onAction={(a) => {
          void dispatchAction(a);
        }}
        onClose={() => setPortfolioOpen(false)}
      />

      <TradeModal
        open={tradeOpen}
        state={gameState}
        localPlayerId={localPlayerId}
        onAction={(a) => {
          void dispatchAction(a);
        }}
        onClose={() => setTradeOpen(false)}
      />

      <VictorySummaryModal
        state={gameState}
        onPlayAgain={handlePlayAgain}
        onExit={onClose}
      />

      <LeaveConfirmModal
        open={leaveConfirmOpen}
        onCancel={() => setLeaveConfirmOpen(false)}
        onConfirm={handleExitOverlay}
      />
    </div>
  );
}

export default MonopolyGameOverlay;
