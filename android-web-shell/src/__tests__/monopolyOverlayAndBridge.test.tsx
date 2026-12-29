import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MonopolyGameOverlay } from '../components/monopoly/MonopolyGameOverlay';
import {
  OnlineHttpError,
  normalizeServerGameState,
  postOnlineRoomAction,
  serializeWireAction,
  subscribeOnlineRoomStream,
} from '../components/monopoly/MonopolyAiAndOnline';
import {
  CAMERA_MODE_STORAGE_KEY,
} from '../components/monopoly/MonopolyHudComponents';
import { GAME_SPEED_STORAGE_KEY } from '../components/monopoly/monopolyPacing';
import { CHANCE_CARDS } from '../components/monopoly/boardData';
import { createLocalMonopolyGame, buildSoloBotRoster } from '../components/monopoly/MonopolyEngine';
import { FACE_EULER_TOP, normToWorldXZ, worldXZToNorm } from '../components/monopoly/board3d/mobileBoard3dSim';
import {
  buildOrbitViewProj,
  mat4EulerTRS,
  projectWorldPoint,
  unprojectRayToBoardPlane,
} from '../components/monopoly/board3d/mobileWebglGeometry';
import { getTileRectNorm, hitTestTileFromNorm } from '../components/monopoly/monopolyBoardMath';
import { useLynxHostBridge, type LynxHostBridgeBaseProps } from '../shell/useLynxHostBridge';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const DEFAULT_HOST_PROPS: LynxHostBridgeBaseProps = {
  theme: 'dark',
  themePreference: 'dark',
  themePreset: 'apple-glass',
  systemTheme: 'dark',
  locale: 'vi',
  safeAreaTop: 24,
  safeAreaBottom: 16,
  isBubble: false,
  snowfallEnabled: true,
  keyboardHeightDp: 0,
  keyboardVisible: false,
};

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('MonopolyGameOverlay & useLynxHostBridge minigame bridge actions', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;
  let origGetContext: typeof HTMLCanvasElement.prototype.getContext;

  beforeEach(() => {
    window.localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
    document.body.innerHTML = '';
    HTMLCanvasElement.prototype.getContext = origGetContext;
    vi.restoreAllMocks();
  });

  it('opens and closes Monopoly overlay via bridge, suppresses snowfall, and emits GlobalEventEmitter events', async () => {
    let latestHost: ReturnType<typeof useLynxHostBridge> | null = null;
    const emitted: Array<{ name: string; params: unknown[] }> = [];
    const lynxEl = document.createElement('lynx-view') as unknown as LynxViewElement;
    lynxEl.sendGlobalEvent = vi.fn((name: string, params: unknown[]) => {
      emitted.push({ name, params });
    });
    const sr = (lynxEl as unknown as HTMLElement).attachShadow({ mode: 'open' });
    const home = document.createElement('div');
    home.className = 'home-screen';
    sr.appendChild(home);
    document.body.appendChild(lynxEl as unknown as HTMLElement);

    function Harness() {
      const host = useLynxHostBridge({
        reloadKey: 0,
        initialProps: DEFAULT_HOST_PROPS,
        preferElementWidth: false,
        applyThemeToDocument: false,
        syncGlobalPropsOnSnowfallStorage: false,
        getBridge: () => undefined,
        resolveResource: (src) => src,
        onCanGoBackChange: () => {},
        handleBubbleBridgeCall: () => undefined,
        handleOpenCallInMainApp: () => ({ opened: false }),
      });
      host.lynxViewRef.current = lynxEl;
      useEffect(() => {
        latestHost = host;
      });
      return null;
    }

    act(() => {
      root!.render(<Harness />);
    });
    await flushMicrotasks();

    expect(latestHost!.monopolyConfig).toBeNull();
    expect(latestHost!.snowfallSuppressed).toBe(false);

    act(() => {
      const res = lynxEl.onNativeModulesCall?.(
        'minigame.openMonopoly',
        {
          mode: 'solo_ai',
          playerType: 'guest',
          playerId: 'guest-1',
          playerName: 'Khách VIP',
          tokenId: 'dragon',
          maxPlayers: 4,
          botDifficulty: 'hard',
          rules: { freeParkingPot: false, doubleGoSalary: false, turnLimit: 0 },
        },
        'bridge',
      );
      expect(res).toEqual({ ok: true });
    });

    expect(latestHost!.monopolyConfig).not.toBeNull();
    expect(latestHost!.monopolyConfig?.tokenId).toBe('dragon');
    expect(latestHost!.snowfallSuppressed).toBe(true);

    act(() => {
      latestHost!.handleMonopolyScoreUpdated({
        winnerId: 'guest-1',
        myScore: 16500,
        myNetWorth: 38000,
        myEloDelta: 24,
        won: true,
        ruleMode: 'official',
        mode: 'solo_ai',
        isOfflineLocal: false,
      });
    });
    expect(emitted.some((e) => e.name === 'minigameScoreUpdated')).toBe(true);

    act(() => {
      const res = lynxEl.onNativeModulesCall?.('minigame.closeMonopoly', {}, 'bridge');
      expect(res).toEqual({ ok: true });
    });
    expect(latestHost!.monopolyConfig).toBeNull();
    expect(latestHost!.snowfallSuppressed).toBe(false);
    expect(emitted.some((e) => e.name === 'minigameClosed')).toBe(true);
  });

  it('mounts MonopolyGameOverlay with 40 board tiles, Sổ Đỏ inspection, Portfolio/Trade modals, and server DTO normalization', async () => {
    const onClose = vi.fn();
    const backRef = { current: null as (() => boolean) | null };

    act(() => {
      root!.render(
        <MonopolyGameOverlay
          config={{
            mode: 'solo_ai',
            apiBaseUrl: 'https://api.codeandcafe.com',
            playerType: 'guest',
            playerId: 'guest-99',
            playerName: 'Khách Sài Gòn',
            tokenId: 'nonla',
            maxPlayers: 2,
            botDifficulty: 'easy',
            rules: { freeParkingPot: false, doubleGoSalary: false, turnLimit: 0 },
            locale: 'vi',
            theme: 'dark',
            themePreset: 'apple-glass',
          }}
          backHandlerRef={backRef}
          onClose={onClose}
        />,
      );
    });
    await flushMicrotasks();

    // 40 board tiles rendered
    expect(container.querySelectorAll('.mp-tile').length).toBe(40);
    expect(container.textContent).toContain('Ai Là Tỷ Phú?');

    // Tap Landmark 81 tile -> opens TitleDeedModal (Sổ Đỏ)
    const landmarkBtn = container.querySelector('[aria-label="Landmark 81"]') as HTMLButtonElement;
    expect(landmarkBtn).not.toBeNull();
    act(() => {
      landmarkBtn.click();
    });
    expect(container.textContent).toContain('SỔ ĐỎ ĐỊA DANH');
    expect(container.textContent).toContain('4.000K');

    // Back handler closes Sổ Đỏ first, then opens LeaveConfirmModal on second Back
    let handledFirst = false;
    act(() => {
      handledFirst = Boolean(backRef.current?.());
    });
    expect(handledFirst).toBe(true);
    expect(container.textContent).not.toContain('SỔ ĐỎ ĐỊA DANH');
    let handledSecond = false;
    act(() => {
      handledSecond = Boolean(backRef.current?.());
    });
    expect(handledSecond).toBe(true);
    expect(container.textContent).toContain('Rời khỏi ván cờ?');

    // Verify normalizeServerGameState hydrates Go backend card shape cleanly
    const normalized = normalizeServerGameState({
      gameId: 'g1',
      roomCode: 'AB12CD',
      mode: 'solo_ai',
      ruleMode: 'official',
      rules: { freeParkingPot: false, doubleGoSalary: false, turnLimit: 0 },
      botDifficulty: 'medium',
      phase: 'card_reveal',
      turnNumber: 3,
      roundNumber: 1,
      currentPlayerIndex: 0,
      players: [
        {
          id: 'guest-99',
          playerType: 'guest',
          displayName: 'Khách',
          tokenId: 'nonla',
          seatIndex: 0,
          position: 7,
          cash: 15000,
          inJail: false,
          jailTurns: 0,
          goojfCards: null,
          doublesCount: 0,
          bankrupt: false,
          bankruptciesInflicted: 0,
          connected: true,
          ready: true,
        },
      ],
      properties: {},
      bankHousesRemaining: 32,
      bankHotelsRemaining: 12,
      freeParkingPot: 0,
      lastDice: [3, 4],
      lastDiceWasDoubles: false,
      canRollAgain: false,
      hasRolledThisTurn: true,
      pendingBuyTileIndex: null,
      activeAuction: null,
      activeTrade: null,
      pendingDebt: null,
      pendingMortgageTransfers: null,
      lastDrawnCard: {
        playerId: 'guest-99',
        card: {
          id: 'CH08',
          deck: 'chance',
          title: 'Tiến tới công ty tiện ích gần nhất',
          description: 'Tiến tới Điện Lực hoặc Nước Sạch gần nhất',
          effect: 'advance_nearest_utility',
        },
      },
      events: [],
      nextEventSeq: 1,
      winnerId: null,
      standings: [],
      startedAt: new Date().toISOString(),
      version: 2,
    });
    expect(normalized).not.toBeNull();
    expect(normalized!.lastDrawnCard?.card.titleVi).toBeTruthy();
    expect(normalized!.lastDrawnCard?.card.textVi).toBeTruthy();
    expect(Array.isArray(normalized!.players[0].goojfCards)).toBe(true);
    expect(Array.isArray(normalized!.chanceDeck)).toBe(true);
  });

  it('M2/M5b/M5c regressions: PortfolioModal opens cleanly above debt liquidation, SSE resync fetches full snapshot, and 4xx raises OnlineHttpError', async () => {
    const roster = buildSoloBotRoster({
      playerId: 'guest-debt',
      playerType: 'guest',
      playerName: 'Khách Nợ',
      tokenId: 'nonla',
      maxPlayers: 2,
      botDifficulty: 'easy',
    });
    const debtState = createLocalMonopolyGame({ players: roster });
    const me = debtState.players.find((p) => p.id === 'guest-debt')!;
    me.cash = 100;
    debtState.properties[1].ownerId = 'guest-debt';
    debtState.phase = 'debt_resolution';
    debtState.pendingDebt = {
      id: 'debt-m2',
      debtorId: 'guest-debt',
      creditorId: null,
      amount: 500,
      reason: 'Thuế Thu Nhập',
      resumePhase: 'turn_end',
    };

    act(() => {
      root!.render(
        <MonopolyGameOverlay
          config={{
            mode: 'solo_ai',
            apiBaseUrl: 'https://api.codeandcafe.com',
            playerType: 'guest',
            playerId: 'guest-debt',
            playerName: 'Khách Nợ',
            tokenId: 'nonla',
            maxPlayers: 2,
            botDifficulty: 'easy',
            rules: { freeParkingPot: false, doubleGoSalary: false, turnLimit: 0 },
            locale: 'vi',
            theme: 'dark',
            themePreset: 'apple-glass',
            initialGameState: debtState,
          }}
          onClose={vi.fn()}
        />,
      );
    });
    await flushMicrotasks();

    expect(container.textContent).toContain('THANH LÝ CÔNG NỢ');
    const openPortfolioBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Mở Sổ Đỏ để Bán Nhà / Thế Chấp'),
    )!;
    expect(openPortfolioBtn).toBeTruthy();

    act(() => {
      openPortfolioBtn.click();
    });
    // Liquidation modal is hidden while PortfolioModal is open so debtor is never trapped!
    expect(container.textContent).toContain('Sổ Đỏ & Xây Dựng');
    expect(container.textContent).not.toContain('THANH LÝ CÔNG NỢ');

    // M5c: 409 action response throws OnlineHttpError(409) instead of generic error
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue(new Response('{}', { status: 409 })) as unknown as typeof fetch;
    await expect(
      postOnlineRoomAction(
        {
          mode: 'online_pvp',
          roomId: 'room-1',
          apiBaseUrl: 'https://api.codeandcafe.com',
          playerType: 'guest',
          playerId: 'guest-debt',
          playerName: 'Khách Nợ',
          tokenId: 'nonla',
          maxPlayers: 2,
          botDifficulty: 'easy',
          rules: { freeParkingPot: false, doubleGoSalary: false, turnLimit: 0 },
          locale: 'vi',
          theme: 'dark',
          themePreset: 'apple-glass',
        },
        { type: 'end_turn' },
      ),
    ).rejects.toMatchObject({ name: 'OnlineHttpError', status: 409 } satisfies Partial<OnlineHttpError>);

    // M5b: SSE `event: resync` with empty `{}` triggers GET /rooms/{id} snapshot refetch
    const listeners: Record<string, Array<(evt: MessageEvent) => void>> = {};
    const origES = globalThis.EventSource;
    class MockEventSource {
      addEventListener(type: string, fn: (evt: MessageEvent) => void) {
        listeners[type] = [...(listeners[type] ?? []), fn];
      }
      close() {}
    }
    (globalThis as unknown as { EventSource: unknown }).EventSource = MockEventSource;
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ room: { gameState: { ...debtState, version: 99 } } }), {
        status: 200,
      }),
    ) as unknown as typeof fetch;

    const received: number[] = [];
    const unsub = subscribeOnlineRoomStream(
      {
        mode: 'online_pvp',
        roomId: 'room-1',
        apiBaseUrl: 'https://api.codeandcafe.com',
        playerType: 'guest',
        playerId: 'guest-debt',
        playerName: 'Khách Nợ',
        tokenId: 'nonla',
        maxPlayers: 2,
        botDifficulty: 'easy',
        rules: { freeParkingPot: false, doubleGoSalary: false, turnLimit: 0 },
        locale: 'vi',
        theme: 'dark',
        themePreset: 'apple-glass',
      },
      (st) => received.push(st.version),
    );
    listeners.resync?.forEach((fn) => fn({ data: '{}' } as MessageEvent));
    await flushMicrotasks();
    expect(received).toContain(99);
    unsub();

    (globalThis as unknown as { EventSource: unknown }).EventSource = origES;
    globalThis.fetch = origFetch;
  });

  it('supports 3 camera modes (3D | 2.5D | 2D) with persistence, lazy WebGL2 null fallback to Canvas2D 3D, 4-side tile orientation, Tile 10 jail split, and en/ja locales', async () => {
    act(() => {
      root!.render(
        <MonopolyGameOverlay
          config={{
            mode: 'solo_ai',
            apiBaseUrl: 'https://api.codeandcafe.com',
            playerType: 'guest',
            playerId: 'guest-cam',
            playerName: 'Tycoon',
            tokenId: 'dragon',
            maxPlayers: 2,
            botDifficulty: 'medium',
            rules: { freeParkingPot: false, doubleGoSalary: false, turnLimit: 0 },
            locale: 'en',
            theme: 'dark',
            themePreset: 'apple-glass',
          }}
          onClose={vi.fn()}
        />,
      );
    });
    await flushMicrotasks();

    // Default 2.5D mode: 3 camera pills rendered, 4-side orientation, Tile 10 split, unified FX canvas, 0 lazy imgs
    const camButtons = Array.from(container.querySelectorAll('.mp-cam-pill')) as HTMLButtonElement[];
    expect(camButtons.map((b) => b.textContent?.trim())).toEqual(['3D', '2.5D', '2D']);
    expect(camButtons[1].getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('.mp-board-frame--25d')).not.toBeNull();
    expect(container.querySelectorAll('.mp-tile--top').length).toBe(9);
    expect(container.querySelectorAll('.mp-tile--left').length).toBe(9);
    expect(container.querySelectorAll('.mp-tile--right').length).toBe(9);
    expect(container.querySelectorAll('.mp-tile--bottom').length).toBe(9);
    expect(container.querySelector('.mp-jail-split .mp-jail-cell')).not.toBeNull();
    expect(container.querySelector('.mp-fx-canvas')).not.toBeNull();
    expect(container.querySelectorAll('.mp-tile-art[loading="lazy"]').length).toBe(0);
    expect(container.textContent).toContain('Vietnam Tycoon');
    expect(container.textContent).toContain('Ha Long');

    // Switch to 2D mode
    act(() => {
      camButtons[2].click();
    });
    await flushMicrotasks();
    expect(window.localStorage.getItem(CAMERA_MODE_STORAGE_KEY)).toBe('2d');
    expect(container.querySelector('.mp-board-frame--25d')).toBeNull();

    // Switch to 3D mode -> lazy loads MobileBoardWebGL3D and falls back seamlessly to Canvas2D 3D when webgl2 === null
    act(() => {
      camButtons[0].click();
    });
    let stage3d: Element | null = null;
    for (let attempt = 0; attempt < 25 && !stage3d; attempt += 1) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 25));
      });
      stage3d = container.querySelector('.mp-board-viewport--3d');
    }

    expect(window.localStorage.getItem(CAMERA_MODE_STORAGE_KEY)).toBe('3d');
    expect(stage3d).not.toBeNull();
    expect(stage3d?.getAttribute('data-board-engine')).toBe('canvas3d');
    expect(container.querySelector('[data-testid="mp-3d-engine-badge"]')?.textContent).toBe('3D Iso');
    expect(container.querySelectorAll('.mp-sr-tile-btn').length).toBeGreaterThanOrEqual(40);

    // Tapping a11y tile button in 3D mode opens localized TitleDeedModal
    const landmarkBtn = container.querySelector(
      '.mp-sr-tile-list [aria-label="Landmark 81"]',
    ) as HTMLButtonElement;
    expect(landmarkBtn).not.toBeNull();
    act(() => {
      landmarkBtn.click();
    });
    expect(container.textContent).toContain('TITLE DEED');
  });

  it('syncs Dice3DMini roll animation on remote SSE PvP dice_rolled events, plays Sequence Lock -> Tile/Deck Glow -> Card Roulette -> 2-sided Flip + Positive/Negative Mood FX, and flashes cash delta pills', async () => {
    vi.useFakeTimers();
    const spyCtx = {
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      ellipse: vi.fn(),
      arc: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      setTransform: vi.fn(),
      fillStyle: '#fff',
      strokeStyle: '#fff',
      lineWidth: 1,
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;

    HTMLCanvasElement.prototype.getContext = vi.fn((type: string) => {
      if (type === '2d') return spyCtx;
      return null;
    }) as unknown as typeof HTMLCanvasElement.prototype.getContext;

    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    const listeners: Record<string, Array<(evt: MessageEvent) => void>> = {};
    const origES = globalThis.EventSource;
    class MockEventSource {
      addEventListener(type: string, fn: (evt: MessageEvent) => void) {
        listeners[type] = [...(listeners[type] ?? []), fn];
      }
      close() {}
    }
    (globalThis as unknown as { EventSource: unknown }).EventSource = MockEventSource;

    const roster = buildSoloBotRoster({
      playerId: 'p-local',
      playerType: 'user',
      playerName: 'Minh',
      tokenId: 'nonla',
      maxPlayers: 2,
      botDifficulty: 'easy',
    });
    const baseState = createLocalMonopolyGame({
      mode: 'online_pvp',
      roomCode: 'PVP999',
      players: roster.map((p, idx) =>
        idx === 1 ? { ...p, id: 'p-remote', playerType: 'user', displayName: 'Lan' } : p,
      ),
    });
    baseState.currentPlayerIndex = 1; // Remote opponent's turn

    act(() => {
      root!.render(
        <MonopolyGameOverlay
          config={{
            mode: 'online_pvp',
            roomId: 'room-sse-dice',
            roomCode: 'PVP999',
            apiBaseUrl: 'https://api.codeandcafe.com',
            playerType: 'user',
            playerId: 'p-local',
            playerName: 'Minh',
            tokenId: 'nonla',
            maxPlayers: 2,
            botDifficulty: 'easy',
            rules: { freeParkingPot: false, doubleGoSalary: false, turnLimit: 0 },
            locale: 'ja',
            theme: 'dark',
            themePreset: 'apple-glass',
            initialGameState: baseState,
          }}
          onClose={vi.fn()}
        />,
      );
    });
    await flushMicrotasks();

    // Before first roll: NO fake "3 + 4 = 7" readout!
    expect(container.textContent).not.toContain('3 + 4 = 7');
    expect(container.textContent).toContain('ベトナム大富豪');

    rafSpy.mockClear();

    // Remote SSE delivers opponent's dice_rolled + card_drawn + card_reveal + cash change
    const remoteNext = {
      ...baseState,
      version: baseState.version + 1,
      lastDice: [5, 5] as [number, number],
      lastDiceWasDoubles: true,
      phase: 'card_reveal' as const,
      lastDrawnCard: {
        playerId: 'p-remote',
        card: CHANCE_CARDS[0],
        tileIndex: 7,
        sentiment: 'positive' as const,
      },
      players: baseState.players.map((p) =>
        p.id === 'p-remote' ? { ...p, position: 7, cash: p.cash + 2000 } : p,
      ),
      events: [
        ...baseState.events,
        {
          seq: baseState.nextEventSeq,
          type: 'dice_rolled' as const,
          actorId: 'p-remote',
          dice: [5, 5] as [number, number],
          messageVi: 'Lan tung được 5 + 5',
          messageEn: 'Lan rolled 5 + 5',
          timestamp: new Date().toISOString(),
        },
        {
          seq: baseState.nextEventSeq + 1,
          type: 'card_drawn' as const,
          actorId: 'p-remote',
          tileIndex: 7,
          deck: 'chance' as const,
          sentiment: 'positive' as const,
          cardId: CHANCE_CARDS[0].id,
          messageVi: 'Lan rút thẻ Cơ Hội',
          messageEn: 'Lan drew Chance',
          timestamp: new Date().toISOString(),
        },
      ],
      nextEventSeq: baseState.nextEventSeq + 2,
    };

    act(() => {
      listeners.state_update?.forEach((fn) =>
        fn({ data: JSON.stringify({ gameState: remoteNext }) } as MessageEvent),
      );
    });
    await flushMicrotasks();

    // Remote SSE dice_rolled triggered rolling rAF + displayed 5 + 5 = 10
    expect(rafSpy).toHaveBeenCalled();
    expect(container.textContent).toContain('5 + 5 = 10');

    // Rolling cash delta pill flashed +2.000K on remote player's chip
    expect(container.querySelector('.mp-cash-delta--gain')?.textContent).toBe('+2.000K');

    // Sequence Lock keeps CardFlipModal hidden while dice & token hop animate AND masks ticker spoiler!
    expect(container.querySelector('.mp-flip-card-3d')).toBeNull();
    expect(container.querySelector('.mp-ticker')?.textContent).toContain('チャンスカードを抽選中');

    // Advance past dice + 7 hops (777 + 1155 = 1932ms) -> Stage 1 Tile & Center Deck Spotlight Glow activates!
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(container.querySelector('.mp-tile--spotlight-chance')).not.toBeNull();
    expect(container.querySelector('.mp-deck-card--glow-chance')).not.toBeNull();
    expect(container.querySelector('.mp-ticker')?.textContent).toContain('チャンスカードを抽選中');

    // Advance past 600ms Tile/Deck Glow -> Stage 2 CardFlipModal opens in Roulette mode (ticker STILL masked!)
    act(() => {
      vi.advanceTimersByTime(650);
    });
    expect(container.querySelector('[data-card-stage="roulette"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="mp-card-roulette-title"]')).not.toBeNull();
    expect(container.querySelector('.mp-ticker')?.textContent).toContain('チャンスカードを抽選中');
    expect(container.querySelector('.mp-flip-card-3d .mp-flip-face--back')).not.toBeNull();
    expect(container.querySelector('.mp-flip-card-3d .mp-flip-face--front')).not.toBeNull();

    // Advance past 1250ms roulette + flip -> Stage 3 Positive Sunburst Mood Reveal (ticker unmasks!)
    act(() => {
      vi.advanceTimersByTime(1950);
    });
    expect(container.querySelector('[data-card-stage="revealed"]')).not.toBeNull();
    expect(container.querySelector('.mp-card-aura--positive')).not.toBeNull();
    expect(container.querySelector('[data-testid="mp-card-sentiment-badge"]')?.textContent).toContain('幸運');
    expect(container.querySelector('.mp-ticker')?.textContent).not.toContain('チャンスカードを抽選中');

    vi.useRealTimers();
    (globalThis as unknown as { EventSource: unknown }).EventSource = origES;
  });

  it('verifies Speed Switcher persistence, JailEntryConfirmModal, dismissible 2-step JailModal, TaxChoiceModal, GOOJF chip/trade, and Online Wire Action Mapping', async () => {
    const roster = buildSoloBotRoster({
      playerId: 'p-human',
      playerType: 'guest',
      playerName: 'Hùng',
      tokenId: 'nonla',
      maxPlayers: 2,
      botDifficulty: 'easy',
    });

    // 1. Speed switcher chip + JailEntryConfirmModal + GOOJF badge on PlayerWealthChip
    const fixedRng = (() => {
      const rolls = [6, 6, 1, 1];
      let i = 0;
      return {
        rollDie: () => rolls[i++ % rolls.length],
        shuffle: <T,>(arr: readonly T[]) => [...arr],
      };
    })();
    const jailEntryState = createLocalMonopolyGame({ players: roster, rng: fixedRng });
    const humanEntry = jailEntryState.players.find((p) => p.id === 'p-human')!;
    humanEntry.goojfCards = ['chance'];
    jailEntryState.phase = 'jail_entry_confirm';
    jailEntryState.pendingJailEntry = {
      playerId: 'p-human',
      source: 'go_to_jail_tile',
      reasonVi: 'Hùng vào ô Vào Tù!',
      goojfCount: 1,
    };

    act(() => {
      root!.render(
        <MonopolyGameOverlay
          config={{
            mode: 'solo_ai',
            apiBaseUrl: 'https://api.codeandcafe.com',
            playerType: 'guest',
            playerId: 'p-human',
            playerName: 'Hùng',
            tokenId: 'nonla',
            maxPlayers: 2,
            botDifficulty: 'easy',
            rules: { freeParkingPot: false, doubleGoSalary: false, turnLimit: 0 },
            locale: 'vi',
            theme: 'dark',
            themePreset: 'apple-glass',
            initialGameState: jailEntryState,
          }}
          onClose={vi.fn()}
        />,
      );
    });
    await flushMicrotasks();

    // Speed chip defaults to 'normal' ('1x Vừa'), cycles to 'fast' -> 'relaxed' and persists
    const speedBtn = container.querySelector('[data-testid="mp-speed-switcher"]') as HTMLButtonElement;
    expect(speedBtn.getAttribute('data-game-speed')).toBe('normal');
    act(() => speedBtn.click());
    expect(speedBtn.getAttribute('data-game-speed')).toBe('fast');
    expect(window.localStorage.getItem(GAME_SPEED_STORAGE_KEY)).toBe('fast');
    act(() => speedBtn.click());
    expect(speedBtn.getAttribute('data-game-speed')).toBe('relaxed');
    expect(window.localStorage.getItem(GAME_SPEED_STORAGE_KEY)).toBe('relaxed');

    // GOOJF badge visible on PlayerWealthChip
    expect(container.querySelector('.mp-goojf-badge')).not.toBeNull();

    // Explicit JailEntryConfirmModal asks before spending GOOJF -> clicking Keep enters Jail keeping card
    expect(container.querySelector('[data-testid="mp-jail-entry-confirm-modal"]')).not.toBeNull();
    expect(container.textContent).toContain('Bạn có muốn dùng Thẻ Ra Tù Miễn Phí ngay hay giữ lại?');
    const keepBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Giữ Lại Thẻ (Vào Tù)'),
    )!;
    act(() => keepBtn.click());
    expect(container.querySelector('[data-testid="mp-jail-entry-confirm-modal"]')).toBeNull();
    expect(container.querySelector('.mp-goojf-badge')).not.toBeNull();

    // 2. Subsequent Jail turn (jail_decision): dismissible JailModal + dock button + 2-step GOOJF confirm!
    const jailTurnState = createLocalMonopolyGame({ players: roster, rng: fixedRng });
    const humanIdx = jailTurnState.players.findIndex((p) => p.id === 'p-human');
    jailTurnState.currentPlayerIndex = humanIdx;
    jailTurnState.players[humanIdx].inJail = true;
    jailTurnState.players[humanIdx].jailTurns = 2; // Turn 3/3 warning!
    jailTurnState.players[humanIdx].goojfCards = ['chance'];
    jailTurnState.phase = 'jail_decision';

    act(() => {
      root!.render(
        <MonopolyGameOverlay
          config={{
            mode: 'solo_ai',
            apiBaseUrl: 'https://api.codeandcafe.com',
            playerType: 'guest',
            playerId: 'p-human',
            playerName: 'Hùng',
            tokenId: 'nonla',
            maxPlayers: 2,
            botDifficulty: 'easy',
            rules: { freeParkingPot: false, doubleGoSalary: false, turnLimit: 0 },
            locale: 'vi',
            theme: 'dark',
            themePreset: 'apple-glass',
            initialGameState: jailTurnState,
          }}
          onClose={vi.fn()}
        />,
      );
    });
    await flushMicrotasks();

    expect(container.querySelector('[data-testid="mp-jail-decision-modal"]')).not.toBeNull();
    expect(container.textContent).toContain('Lượt 3/3 cuối cùng');

    // Dismiss JailModal -> dock button "Giải Quyết Nhà Tù" appears and reopens it
    const closeJailBtn = container.querySelector('[data-testid="mp-jail-decision-modal"] .mp-modal-close') as HTMLButtonElement;
    act(() => closeJailBtn.click());
    expect(container.querySelector('[data-testid="mp-jail-decision-modal"]')).toBeNull();
    const resolveDockBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Giải Quyết Nhà Tù'),
    )!;
    expect(resolveDockBtn).toBeTruthy();
    act(() => resolveDockBtn.click());
    expect(container.querySelector('[data-testid="mp-jail-decision-modal"]')).not.toBeNull();

    // Clicking "Dùng Thẻ Ra Tù Miễn Phí" requires 2-step confirmation (never spends on 1st click!)
    const useCardStep1 = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Dùng Thẻ Ra Tù Miễn Phí'),
    )!;
    act(() => useCardStep1.click());
    expect(container.querySelector('[data-testid="mp-jail-goojf-confirm-box"]')).not.toBeNull();
    const useCardStep2 = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Xác Nhận Dùng Thẻ'),
    )!;
    act(() => useCardStep2.click());
    expect(container.querySelector('[data-testid="mp-jail-decision-modal"]')).toBeNull();

    // 3. TaxChoiceModal renders fixed vs 10% and dispatches choose_income_tax
    const taxState = createLocalMonopolyGame({
      players: roster,
      rules: { incomeTaxChoice: true },
      rng: fixedRng,
    });
    const taxHumanIdx = taxState.players.findIndex((p) => p.id === 'p-human');
    taxState.currentPlayerIndex = taxHumanIdx;
    taxState.phase = 'tax_choice';
    taxState.pendingTaxChoice = {
      playerId: 'p-human',
      tileIndex: 4,
      fixedAmount: 2000,
      percentAmount: 1500,
    };
    act(() => {
      root!.render(
        <MonopolyGameOverlay
          config={{
            mode: 'solo_ai',
            apiBaseUrl: 'https://api.codeandcafe.com',
            playerType: 'guest',
            playerId: 'p-human',
            playerName: 'Hùng',
            tokenId: 'nonla',
            maxPlayers: 2,
            botDifficulty: 'easy',
            rules: { freeParkingPot: false, doubleGoSalary: false, turnLimit: 0, incomeTaxChoice: true },
            locale: 'vi',
            theme: 'dark',
            themePreset: 'apple-glass',
            initialGameState: taxState,
          }}
          onClose={vi.fn()}
        />,
      );
    });
    await flushMicrotasks();
    expect(container.querySelector('[data-testid="mp-tax-choice-modal"]')).not.toBeNull();
    const pctBtn = Array.from(
      container.querySelectorAll('[data-testid="mp-tax-choice-modal"] button'),
    ).find((b) => b.textContent?.includes('1.500K')) as HTMLButtonElement;
    expect(pctBtn).toBeTruthy();
    act(() => pctBtn.click());
    expect(container.querySelector('[data-testid="mp-tax-choice-modal"]')).toBeNull();

    // 4. Online Wire Action Mapping & Server State Normalization
    expect(serializeWireAction({ type: 'pay_jail_bail' })).toEqual({ type: 'pay_bail' });
    expect(serializeWireAction({ type: 'use_jail_card' })).toEqual({ type: 'use_goojf' });
    expect(serializeWireAction({ type: 'roll_jail_doubles' })).toEqual({ type: 'roll_dice' });
    expect(serializeWireAction({ type: 'confirm_jail_use_goojf' })).toEqual({ type: 'confirm_jail_use_goojf' });
    expect(serializeWireAction({ type: 'confirm_jail_enter' })).toEqual({ type: 'confirm_jail_enter' });
    expect(serializeWireAction({ type: 'choose_income_tax', taxChoice: 'percent' })).toMatchObject({
      type: 'choose_income_tax',
      taxChoice: 'percent',
    });
    expect(serializeWireAction({ type: 'acknowledge_card' })).toEqual({ type: 'acknowledge_card' });
    expect(serializeWireAction({ type: 'roll_utility_dice' })).toEqual({ type: 'roll_utility_dice' });

    const normOnline = normalizeServerGameState({
      gameId: 'g-online',
      roomCode: 'VN2026',
      mode: 'online_pvp',
      ruleMode: 'house',
      rules: {
        freeParkingPot: true,
        doubleGoSalary: true,
        turnLimit: 35,
        incomeTaxChoice: true,
        noRentInJail: true,
        skipAuctionOnDecline: true,
        vietnamQuickWin: true,
      },
      botDifficulty: 'medium',
      phase: 'pre_roll',
      turnNumber: 4,
      roundNumber: 2,
      currentPlayerIndex: 0,
      players: [
        {
          id: 'p-human',
          playerType: 'user',
          displayName: 'Hùng',
          tokenId: 'nonla',
          seatIndex: 0,
          position: 10,
          cash: 12000,
          inJail: true,
          jailTurns: 1,
          goojfCards: [{ deck: 'community_chest', cardId: 'CC05' }, { Deck: 'chance' }],
          doublesCount: 0,
          bankrupt: false,
          bankruptciesInflicted: 0,
          connected: true,
          ready: true,
        },
      ],
      properties: {},
      bankHousesRemaining: 32,
      bankHotelsRemaining: 12,
      freeParkingPot: 500,
      lastDice: null,
      lastDiceWasDoubles: false,
      canRollAgain: false,
      hasRolledThisTurn: false,
      pendingBuyTileIndex: null,
      pendingJailEntry: { playerId: 'p-human', source: 'card', reasonVi: 'Lệnh Tạm Giam', goojfCount: 2 },
      pendingTaxChoice: { playerId: 'p-human', tileIndex: 4, fixedAmount: 2000, percentAmount: 1200 },
      pendingUtilityRoll: false,
      activeAuction: null,
      activeTrade: null,
      pendingDebt: null,
      pendingMortgageTransfers: [],
      lastDrawnCard: null,
      events: [],
      nextEventSeq: 1,
      winnerId: null,
      standings: [],
      startedAt: new Date().toISOString(),
      version: 5,
    });
    expect(normOnline).not.toBeNull();
    expect(normOnline!.phase).toBe('jail_decision');
    expect(normOnline!.players[0].goojfCards).toEqual(['community_chest', 'chance']);
    expect(normOnline!.rules).toMatchObject({
      turnLimit: 35,
      incomeTaxChoice: true,
      noRentInJail: true,
      skipAuctionOnDecline: true,
      vietnamQuickWin: true,
    });
    expect(normOnline!.pendingJailEntry?.source).toBe('card');
    expect(normOnline!.pendingTaxChoice?.percentAmount).toBe(1200);
  });

  it('verifies exact 3D die face +Y orientation for all 6 faces under arbitrary yaw and 40-tile 3D ray-pick unprojection roundtrip', () => {
    const faceNormals: Record<number, [number, number, number]> = {
      1: [0, 1, 0],
      2: [1, 0, 0],
      3: [0, 0, 1],
      4: [0, 0, -1],
      5: [-1, 0, 0],
      6: [0, -1, 0],
    };
    for (let face = 1; face <= 6; face += 1) {
      const [rx, , rz] = FACE_EULER_TOP[face];
      const n = faceNormals[face];
      for (const yaw of [-0.9, 0, 0.42, 1.85]) {
        const m = mat4EulerTRS(0, 0, 0, rx, yaw, rz, 1, 1, 1);
        const wy = m[1] * n[0] + m[5] * n[1] + m[9] * n[2];
        expect(wy, `Face ${face} at yaw ${yaw}`).toBeCloseTo(1, 5);
      }
    }

    // Project every tile 0..39 through 3D orbit camera -> NDC -> ray-pick back to exact tile index!
    const { viewProj } = buildOrbitViewProj(0.35, 0.88, 1.72, 0, 0, 1);
    for (let i = 0; i < 40; i += 1) {
      const r = getTileRectNorm(i);
      const w = normToWorldXZ(r.cx, r.cy);
      const screen = projectWorldPoint(viewProj, w.x, 0, w.z, 400, 400);
      const ndcX = (screen.x / 400) * 2 - 1;
      const ndcY = 1 - (screen.y / 400) * 2;
      const hit = unprojectRayToBoardPlane(viewProj, ndcX, ndcY);
      expect(hit, `Tile ${i} ray hit`).not.toBeNull();
      const { u, v } = worldXZToNorm(hit!.x, hit!.z);
      expect(hitTestTileFromNorm(u, v), `Tile ${i} roundtrip`).toBe(i);
    }
  });
});
