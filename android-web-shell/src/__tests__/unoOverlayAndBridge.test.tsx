import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnoGameOverlay } from '../components/uno/UnoGameOverlay';
import {
  normalizeServerUnoSnapshot,
  subscribeUnoRoomStream,
} from '../components/uno/unoAiAndOnline';
import { createLocalUnoMatchFromOverlay } from '../components/uno/unoEngine';
import type { UnoCard, UnoOverlayConfig } from '../components/uno/unoTypes';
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

function makeBaseUnoConfig(overrides?: Partial<UnoOverlayConfig>): UnoOverlayConfig {
  return {
    mode: 'classic',
    rules: {
      mode: 'classic',
      stackDraw2: false,
      stackDraw4: false,
      crossTierStacking: false,
      sevenZeroSwap: false,
      jumpIn: false,
      drawUntilPlayable: false,
      wild4Challenge: true,
      forcePlay: false,
      mercyLimit: 0,
      targetScore: 0,
      turnTimeoutSec: 20,
    },
    maxPlayers: 4,
    targetScore: 0,
    turnTimeoutSec: 20,
    aiDifficulty: 'medium',
    tableTheme: 'emerald',
    avatarId: 'fox',
    isSoloAi: true,
    playerType: 'guest',
    playerId: 'p-self',
    playerName: 'Cao Thu UNO',
    isGuest: true,
    apiBaseUrl: 'https://api.codeandcafe.com',
    myPlayerId: 'p-self',
    locale: 'vi',
    theme: 'dark',
    themePreset: 'apple-glass',
    ...overrides,
  };
}

function card(id: string, color: UnoCard['color'], code: UnoCard['code'], drawPenalty = 0, points = 10): UnoCard {
  return { id, color, code, drawPenalty, points };
}

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('UnoGameOverlay interactive flows, modals, back handler, SSE & bridge mount', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    window.localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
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
    vi.restoreAllMocks();
  });

  it('renders UnoGameOverlay, sorts hand, calls UNO at 2 cards, plays Wild -> 4-Quadrant Color Wheel, opens Rules/Emotes/Leave, and handles hardware back priority', async () => {
    const onClose = vi.fn();
    const onScoreUpdated = vi.fn();
    const backRef = { current: null as (() => boolean) | null };

    const cfg = makeBaseUnoConfig();
    const seeded = createLocalUnoMatchFromOverlay(cfg, 9001);
    seeded.phase = 'waiting_turn';
    seeded.currentPlayerIndex = 0;
    seeded.currentPlayerId = 'p-self';
    seeded.activeColor = 'R';
    seeded.discardPile = [card('R_5_1', 'R', '5', 0, 5)];
    seeded.topDiscard = seeded.discardPile[0];
    seeded.discardPreview = [...seeded.discardPile];
    seeded.players[0].hand = [
      card('W_WILD_1', 'W', 'WILD', 0, 50),
      card('R_9_1', 'R', '9', 0, 9),
    ];
    seeded.players[0].cardCount = 2;
    seeded.players[1].hand = [card('B_2_1', 'B', '2', 0, 2)];
    seeded.players[1].cardCount = 1;
    seeded.players[1].unoVulnerable = true;

    act(() => {
      root!.render(
        <UnoGameOverlay
          config={{
            ...cfg,
            initialState: {
              id: 'local-test',
              myActorId: 'p-self',
              gameState: seeded,
            } as unknown as Record<string, unknown>,
          }}
          backHandlerRef={backRef}
          onScoreUpdated={onScoreUpdated}
          onClose={onClose}
        />,
      );
    });
    await flushMicrotasks();

    // Overlay root class suppresses snowfall
    const rootEl = container.querySelector('[data-testid="uno-game-overlay"]');
    expect(rootEl).not.toBeNull();
    expect(rootEl?.className).toContain('uno-overlay');

    // Toggle sort mode (Color -> Value)
    const sortBtn = container.querySelector('[data-testid="uno-sort-btn"]') as HTMLButtonElement;
    expect(sortBtn).not.toBeNull();
    act(() => {
      sortBtn.click();
    });
    expect(sortBtn.textContent).toContain('Xếp Số');

    // UNO button visible at 2 cards -> tap to pre-arm UNO
    const unoBtn = container.querySelector('[data-testid="uno-call-btn"]') as HTMLButtonElement;
    expect(unoBtn).not.toBeNull();
    act(() => {
      unoBtn.click();
    });
    expect(container.querySelector('[data-testid="uno-armed-badge"]')).not.toBeNull();

    // Catch vulnerable opponent -> CATCH UNO! +2 button exists and clicks cleanly
    const catchBtn = container.querySelector(
      `[data-testid="uno-catch-btn-${seeded.players[1].id}"]`,
    ) as HTMLButtonElement;
    expect(catchBtn).not.toBeNull();
    act(() => {
      catchBtn.click();
    });
    expect(
      container.querySelector(`[data-testid="uno-catch-btn-${seeded.players[1].id}"]`),
    ).toBeNull();

    // Play Wild card -> opens 4-Quadrant Color Picker Wheel -> select Blue
    const wildCardBtn = container.querySelector(
      '[data-testid="uno-hand-card-W_WILD_1"]',
    ) as HTMLButtonElement;
    expect(wildCardBtn).not.toBeNull();
    act(() => {
      wildCardBtn.click();
    });
    expect(container.querySelector('[data-testid="uno-color-picker-modal"]')).not.toBeNull();

    const pickBlue = container.querySelector('[data-testid="uno-pick-color-B"]') as HTMLButtonElement;
    act(() => {
      pickBlue.click();
    });
    expect(container.querySelector('[data-testid="uno-color-picker-modal"]')).toBeNull();
    expect(container.querySelector('[data-testid="uno-turn-status"]')?.textContent).toContain(
      'Xanh Dương',
    );

    // Open Rules drawer -> Hardware Back closes Rules first
    const rulesBtn = container.querySelector('[data-testid="uno-rules-btn"]') as HTMLButtonElement;
    act(() => {
      rulesBtn.click();
    });
    expect(container.querySelector('[data-testid="uno-rules-drawer"]')).not.toBeNull();
    act(() => {
      expect(backRef.current?.()).toBe(true);
    });
    expect(container.querySelector('[data-testid="uno-rules-drawer"]')).toBeNull();

    // Open Emotes bar -> Hardware Back closes Emotes first
    const emotesBtn = container.querySelector('[data-testid="uno-emotes-btn"]') as HTMLButtonElement;
    act(() => {
      emotesBtn.click();
    });
    expect(container.querySelector('[data-testid="uno-emote-bar"]')).not.toBeNull();
    act(() => {
      expect(backRef.current?.()).toBe(true);
    });
    expect(container.querySelector('[data-testid="uno-emote-bar"]')).toBeNull();

    // Next Hardware Back opens Leave Confirm -> Confirm calls onClose
    act(() => {
      expect(backRef.current?.()).toBe(true);
    });
    expect(container.querySelector('[data-testid="uno-leave-modal"]')).not.toBeNull();
    const confirmLeave = container.querySelector(
      '[data-testid="uno-leave-confirm-btn"]',
    ) as HTMLButtonElement;
    act(() => {
      confirmLeave.click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders Wild+4 Bluff Challenge modal, reveals proof card on guilty bluff, and emits onScoreUpdated on match_over', async () => {
    const onScoreUpdated = vi.fn();
    const cfg = makeBaseUnoConfig();
    const seeded = createLocalUnoMatchFromOverlay(cfg, 9002);
    seeded.phase = 'awaiting_challenge';
    seeded.currentPlayerIndex = 0;
    seeded.currentPlayerId = 'p-self';
    seeded.pendingDrawCount = 4;
    seeded.stackMinPenalty = 4;
    seeded.pendingChallenge = {
      offenderId: seeded.players[1].id,
      challengerId: 'p-self',
      priorActiveColor: 'R',
      chosenColor: 'B',
      hadMatchingColorBeforePlay: true,
      matchingCardSample: card('R_8_1', 'R', '8', 0, 8),
      offenderHadZeroCards: false,
    };

    act(() => {
      root!.render(
        <UnoGameOverlay
          config={{
            ...cfg,
            initialState: {
              id: 'challenge-test',
              myActorId: 'p-self',
              gameState: seeded,
            } as unknown as Record<string, unknown>,
          }}
          onScoreUpdated={onScoreUpdated}
          onClose={() => {}}
        />,
      );
    });
    await flushMicrotasks();

    expect(container.querySelector('[data-testid="uno-challenge-modal"]')).not.toBeNull();
    const bluffBtn = container.querySelector(
      '[data-testid="uno-challenge-bluff-btn"]',
    ) as HTMLButtonElement;
    act(() => {
      bluffBtn.click();
    });
    expect(container.querySelector('[data-testid="uno-challenge-modal"]')).toBeNull();
    expect(container.querySelector('[data-testid="uno-challenge-proof"]')).not.toBeNull();

    // Render finished match to verify Victory Scoreboard + onScoreUpdated emission
    const finished = createLocalUnoMatchFromOverlay(cfg, 9003);
    finished.phase = 'match_over';
    finished.matchWinnerId = 'p-self';
    finished.roundWinnerId = 'p-self';
    finished.roundWinReason = 'empty_hand';
    finished.roundPointsAwarded = 145;
    finished.standings = [
      {
        playerId: 'p-self',
        displayName: 'Cao Thu UNO',
        avatarId: 'fox',
        rank: 1,
        score: 145,
        roundScore: 145,
        cardsRemaining: 0,
        eliminated: false,
        isAi: false,
        eloDelta: 26,
      },
    ];

    act(() => {
      root!.render(
        <UnoGameOverlay
          key="finished-match"
          config={{
            ...cfg,
            initialState: {
              id: 'finished-test',
              myActorId: 'p-self',
              gameState: finished,
            } as unknown as Record<string, unknown>,
          }}
          onScoreUpdated={onScoreUpdated}
          onClose={() => {}}
        />,
      );
    });
    await flushMicrotasks();

    expect(container.querySelector('[data-testid="uno-scoreboard-modal"]')).not.toBeNull();
    expect(onScoreUpdated).toHaveBeenCalledWith(
      expect.objectContaining({
        game: 'uno',
        won: true,
        score: 145,
        eloDelta: 26,
      }),
    );
  });

  it('normalizes Go backend UNO snapshot DTOs, subscribes to SSE room stream, and mounts via minigame.openUno bridge', async () => {
    // 1. DTO normalization + SSE stream
    const snap = normalizeServerUnoSnapshot({
      room: {
        id: 'room-uno-1',
        roomCode: 'UNO888',
        status: 'playing',
        mode: 'no_mercy',
        tableTheme: 'obsidian',
        maxPlayers: 4,
        version: 12,
        myActorId: 'u-1',
        gameState: {
          matchId: 'm-1',
          mode: 'no_mercy',
          tableTheme: 'obsidian',
          deckSize: 168,
          phase: 'waiting_turn',
          roundNumber: 1,
          turnNumber: 9,
          direction: -1,
          activeColor: 'G',
          pendingDrawCount: 6,
          stackMinPenalty: 6,
          drawPileCount: 122,
          discardPreview: [{ id: 'W_WD6_1', color: 'W', code: 'WD6', drawPenalty: 6, points: 60 }],
          players: [
            {
              id: 'u-1',
              seatIndex: 0,
              playerType: 'user',
              displayName: 'Hieu',
              avatarId: 'oni',
              isAi: false,
              hand: [{ id: 'W_WD10_1', color: 'W', code: 'WD10', drawPenalty: 10, points: 100 }],
              cardCount: 1,
            },
            {
              id: 'bot_1',
              seatIndex: 1,
              playerType: 'bot',
              displayName: 'Bot',
              avatarId: 'fox',
              isAi: true,
              hand: [],
              cardCount: 21,
            },
          ],
        },
      },
    });
    expect(snap).not.toBeNull();
    expect(snap?.version).toBe(12);
    expect(snap?.myActorId).toBe('u-1');
    expect(snap?.gameState?.pendingDrawCount).toBe(6);
    expect(snap?.gameState?.players[1].cardCount).toBe(21);
    expect(snap?.gameState?.players[1].hand).toHaveLength(0);

    const listeners: Record<string, Array<(evt: MessageEvent) => void>> = {};
    let openedUrl = '';
    const origES = globalThis.EventSource;
    class MockES {
      constructor(url: string) {
        openedUrl = url;
      }
      addEventListener(type: string, fn: (evt: MessageEvent) => void) {
        listeners[type] = [...(listeners[type] ?? []), fn];
      }
      close() {}
    }
    (globalThis as unknown as { EventSource: unknown }).EventSource = MockES;

    const versions: number[] = [];
    const unsub = subscribeUnoRoomStream(
      makeBaseUnoConfig({ roomId: 'room-uno-1', guestToken: 'gt-99' }),
      (s) => versions.push(s.version),
    );
    expect(openedUrl).toContain('/api/minigames/uno/rooms/room-uno-1/stream?guestToken=gt-99');
    listeners.state_update?.forEach((fn) =>
      fn({
        data: JSON.stringify({
          room: {
            id: 'room-uno-1',
            version: 15,
            gameState: {
              matchId: 'm-1',
              mode: 'classic',
              players: [{ id: 'u-1', displayName: 'Hieu', hand: [], cardCount: 5 }],
            },
          },
        }),
      } as MessageEvent),
    );
    expect(versions).toContain(15);
    unsub();
    (globalThis as unknown as { EventSource: unknown }).EventSource = origES;

    // 2. Full host bridge integration rendering real UnoGameOverlay
    let latestHost: ReturnType<typeof useLynxHostBridge> | null = null;
    const lynxEl = document.createElement('lynx-view') as unknown as LynxViewElement;
    lynxEl.sendGlobalEvent = vi.fn();
    document.body.appendChild(lynxEl as unknown as HTMLElement);

    function BridgeMountHarness() {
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
      if (!host.unoConfig) return null;
      return (
        <UnoGameOverlay
          config={host.unoConfig}
          backHandlerRef={host.unoBackHandlerRef}
          onScoreUpdated={host.handleUnoScoreUpdated}
          onClose={host.handleCloseUno}
        />
      );
    }

    act(() => {
      root!.render(<BridgeMountHarness />);
    });
    await flushMicrotasks();

    act(() => {
      const res = lynxEl.onNativeModulesCall?.(
        'minigame.openUno',
        { mode: 'party', maxPlayers: 3, tableTheme: 'arcade', avatarId: 'cat' },
        'bridge',
      );
      expect(res).toEqual({ ok: true });
    });
    await flushMicrotasks();

    expect(latestHost!.unoConfig).not.toBeNull();
    expect(container.querySelector('[data-testid="uno-game-overlay"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-testid^="uno-seat-"]').length).toBe(2);
  });
});
