import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MonopolyGameOverlay } from '../components/monopoly/MonopolyGameOverlay';
import {
  OnlineHttpError,
  normalizeServerGameState,
  postOnlineRoomAction,
  subscribeOnlineRoomStream,
} from '../components/monopoly/MonopolyAiAndOnline';
import { createLocalMonopolyGame, buildSoloBotRoster } from '../components/monopoly/MonopolyEngine';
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
});
