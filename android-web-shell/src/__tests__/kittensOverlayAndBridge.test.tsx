import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KittensGameOverlay } from '../components/kittens/KittensGameOverlay';
import { makeKittensCard } from '../components/kittens/kittensDecks';
import {
  createLocalKittensMatchFromOverlay,
  syncDerivedKittensState,
} from '../components/kittens/kittensEngine';
import {
  normalizeServerKittensSnapshot,
  subscribeKittensRoomStream,
} from '../components/kittens/kittensOnlineClient';
import type { KittensOverlayConfig } from '../components/kittens/kittensTypes';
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

function makeBaseKittensConfig(overrides?: Partial<KittensOverlayConfig>): KittensOverlayConfig {
  return {
    mode: 'chaos',
    maxPlayers: 4,
    turnTimeoutSec: 20,
    nopeWindowMs: 4000,
    aiDifficulty: 'medium',
    tableTheme: 'bomb_bunker',
    avatarId: 'bomber',
    isSoloAi: true,
    playerType: 'guest',
    playerId: 'p-self',
    playerName: 'Cao Thu Meo No',
    isGuest: true,
    apiBaseUrl: 'https://api.codeandcafe.com',
    myPlayerId: 'p-self',
    locale: 'vi',
    theme: 'dark',
    themePreset: 'apple-glass',
    ...overrides,
  };
}

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('KittensGameOverlay interactive UI, Nope banner, Defuse/Alter modals, back handler, SSE & bridge mount', () => {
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

  it('renders KittensGameOverlay, plays a turn with Nope banner, builds a Pair Combo, and honors hardware back priority', async () => {
    const onClose = vi.fn();
    const backRef = { current: null as (() => boolean) | null };

    const cfg = makeBaseKittensConfig();
    const seeded = createLocalKittensMatchFromOverlay(cfg, 8101);
    seeded.phase = 'waiting_turn';
    seeded.currentPlayerIndex = 0;
    seeded.players[0].hand = [
      makeKittensCard('see_future', 91),
      makeKittensCard('tacocat', 92),
      makeKittensCard('tacocat', 93),
      makeKittensCard('defuse', 94),
    ];
    // Put face-up Imploding Kitten on top to verify public warning banner
    seeded.drawPile.unshift({ ...makeKittensCard('imploding_kitten', 95), faceUp: true });
    syncDerivedKittensState(seeded);

    act(() => {
      root!.render(
        <KittensGameOverlay
          config={{
            ...cfg,
            initialState: {
              id: 'local-ek-1',
              myActorId: 'p-self',
              gameState: seeded,
            } as unknown as Record<string, unknown>,
          }}
          backHandlerRef={backRef}
          onClose={onClose}
        />,
      );
    });
    await flushMicrotasks();

    // Snowfall suppression root class & face-up imploding warning
    const rootEl = container.querySelector('[data-testid="kittens-game-overlay"]');
    expect(rootEl).not.toBeNull();
    expect(rootEl?.className).toContain('kittens-overlay');
    expect(container.querySelector('[data-testid="ek-imploding-top-warning"]')).not.toBeNull();

    // Select 2 matching Tacocats -> golden Combo x2 CTA lights up -> opens Target Picker
    const taco1 = container.querySelector('[data-testid="ek-hand-card-tacocat_92"]') as HTMLButtonElement;
    const taco2 = container.querySelector('[data-testid="ek-hand-card-tacocat_93"]') as HTMLButtonElement;
    act(() => {
      taco1.click();
      taco2.click();
    });
    const comboBtn = container.querySelector('[data-testid="ek-play-combo-btn"]') as HTMLButtonElement;
    expect(comboBtn).not.toBeNull();
    act(() => {
      comboBtn.click();
    });
    expect(container.querySelector('[data-testid="ek-target-modal"]')).not.toBeNull();

    // Back closes Target Picker first!
    act(() => {
      expect(backRef.current?.()).toBe(true);
    });
    expect(container.querySelector('[data-testid="ek-target-modal"]')).toBeNull();

    // Clear combo selection and tap See the Future -> enters Nope Window banner!
    const clearBtn = container.querySelector('[data-testid="ek-combo-clear-btn"]') as HTMLButtonElement;
    act(() => {
      clearBtn.click();
    });
    const seeBtn = container.querySelector('[data-testid="ek-hand-card-see_future_91"]') as HTMLButtonElement;
    act(() => {
      seeBtn.click();
    });
    expect(container.querySelector('[data-testid="ek-nope-banner"]')).not.toBeNull();

    // Open Rules drawer -> Hardware Back closes Rules
    const rulesBtn = container.querySelector('[data-testid="ek-rules-btn"]') as HTMLButtonElement;
    act(() => {
      rulesBtn.click();
    });
    expect(container.querySelector('[data-testid="ek-rules-drawer"]')).not.toBeNull();
    act(() => {
      expect(backRef.current?.()).toBe(true);
    });
    expect(container.querySelector('[data-testid="ek-rules-drawer"]')).toBeNull();

    // Next Hardware Back opens Leave Confirm -> Confirm calls onClose
    act(() => {
      expect(backRef.current?.()).toBe(true);
    });
    expect(container.querySelector('[data-testid="ek-leave-modal"]')).not.toBeNull();
    const confirmLeave = container.querySelector('[data-testid="ek-leave-confirm-btn"]') as HTMLButtonElement;
    act(() => {
      confirmLeave.click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders interactive Nope slap, Defuse Bomb Placement modal, Alter Future reorder modal, and Victory scoreboard emitting onScoreUpdated', async () => {
    const onScoreUpdated = vi.fn();
    const cfg = makeBaseKittensConfig();

    // 1. Live Nope Window where viewer holds Nope and slaps NOPE!
    const nopeState = createLocalKittensMatchFromOverlay(cfg, 8102);
    nopeState.phase = 'nope_window';
    nopeState.currentPlayerIndex = 1;
    nopeState.players[0].hand = [makeKittensCard('nope', 88)];
    nopeState.pendingAction = {
      kind: 'card',
      actorId: nopeState.players[1].id,
      lastActorId: nopeState.players[1].id,
      cardCode: 'attack',
      nopeCount: 0,
      isCancelled: false,
      nopeChain: [],
      passedActorIds: [],
      deadlineMs: Date.now() + 8000,
    };
    syncDerivedKittensState(nopeState);

    act(() => {
      root!.render(
        <KittensGameOverlay
          key="nope-case"
          config={{
            ...cfg,
            initialState: { id: 'nope-1', myActorId: 'p-self', gameState: nopeState } as unknown as Record<string, unknown>,
          }}
          onClose={() => {}}
        />,
      );
    });
    await flushMicrotasks();

    const nopeBtn = container.querySelector('[data-testid="ek-nope-btn"]') as HTMLButtonElement;
    expect(nopeBtn).not.toBeNull();
    act(() => {
      nopeBtn.click();
    });
    expect(container.querySelector('[data-testid="ek-nope-banner"]')?.textContent).toContain('NOPE x1');

    // 2. Defuse Secret Bomb Placement modal
    const defuseState = createLocalKittensMatchFromOverlay(cfg, 8103);
    defuseState.phase = 'awaiting_defuse_place';
    defuseState.pendingBombCard = makeKittensCard('exploding_kitten', 77);
    defuseState.pendingBombActorId = 'p-self';
    defuseState.pendingBombEndsTurn = true;
    syncDerivedKittensState(defuseState);

    act(() => {
      root!.render(
        <KittensGameOverlay
          key="defuse-case"
          config={{
            ...cfg,
            initialState: { id: 'def-1', myActorId: 'p-self', gameState: defuseState } as unknown as Record<string, unknown>,
          }}
          onClose={() => {}}
        />,
      );
    });
    await flushMicrotasks();

    expect(container.querySelector('[data-testid="ek-defuse-modal"]')).not.toBeNull();
    const pos2Btn = container.querySelector('[data-testid="ek-depth-pos2"]') as HTMLButtonElement;
    act(() => {
      pos2Btn.click();
    });
    expect(container.querySelector('[data-testid="ek-depth-value"]')?.textContent).toContain('#2');
    const confirmPlace = container.querySelector('[data-testid="ek-place-confirm-btn"]') as HTMLButtonElement;
    act(() => {
      confirmPlace.click();
    });
    expect(container.querySelector('[data-testid="ek-defuse-modal"]')).toBeNull();

    // 3. Alter Future 3-Card Reorder modal
    const alterState = createLocalKittensMatchFromOverlay(cfg, 8104);
    alterState.phase = 'awaiting_alter_future';
    alterState.currentPlayerIndex = 0;
    alterState.peekOwnerId = 'p-self';
    alterState.privatePeekCards = alterState.drawPile.slice(0, 3).map((c) => ({ ...c }));
    syncDerivedKittensState(alterState);

    act(() => {
      root!.render(
        <KittensGameOverlay
          key="alter-case"
          config={{
            ...cfg,
            initialState: { id: 'alt-1', myActorId: 'p-self', gameState: alterState } as unknown as Record<string, unknown>,
          }}
          onClose={() => {}}
        />,
      );
    });
    await flushMicrotasks();

    expect(container.querySelector('[data-testid="ek-alter-future-modal"]')).not.toBeNull();
    const swapRight = container.querySelector('[data-testid="ek-alter-right-0"]') as HTMLButtonElement;
    act(() => {
      swapRight.click();
    });
    const confirmOrder = container.querySelector('[data-testid="ek-alter-confirm-btn"]') as HTMLButtonElement;
    act(() => {
      confirmOrder.click();
    });
    expect(container.querySelector('[data-testid="ek-alter-future-modal"]')).toBeNull();
    expect(container.querySelector('[data-testid="ek-see-future-modal"]')).toBeNull();

    // 4. Match Over Victory Scoreboard + onScoreUpdated emission
    const finished = createLocalKittensMatchFromOverlay(cfg, 8105);
    finished.phase = 'match_over';
    finished.winnerId = 'p-self';
    finished.standings = [
      {
        seatIndex: 0,
        playerId: 'p-self',
        playerType: 'guest',
        displayName: 'Cao Thu Meo No',
        avatarId: 'bomber',
        isAi: false,
        rank: 1,
        finalRank: 1,
        survived: true,
        eliminated: false,
        defusesUsed: 2,
        nopesPlayed: 3,
        combosPlayed: 1,
        cardsDrawn: 7,
        eloBefore: 1200,
        eloAfter: 1231,
        eloDelta: 31,
      },
    ];

    act(() => {
      root!.render(
        <KittensGameOverlay
          key="finished-case"
          config={{
            ...cfg,
            initialState: { id: 'fin-1', myActorId: 'p-self', gameState: finished } as unknown as Record<string, unknown>,
          }}
          onScoreUpdated={onScoreUpdated}
          onClose={() => {}}
        />,
      );
    });
    await flushMicrotasks();

    expect(container.querySelector('[data-testid="ek-scoreboard-modal"]')).not.toBeNull();
    expect(onScoreUpdated).toHaveBeenCalledWith(
      expect.objectContaining({
        game: 'kittens',
        won: true,
        survived: true,
        myRank: 1,
        eloDelta: 31,
        defusesUsed: 2,
        nopesPlayed: 3,
      }),
    );
  });

  it('normalizes Go backend Kittens DTOs, subscribes to SSE stream, and mounts via minigame.openKittens bridge', async () => {
    const snap = normalizeServerKittensSnapshot({
      room: {
        id: 'room-ek-1',
        roomCode: 'MEO777',
        status: 'playing',
        mode: 'chaos',
        tableTheme: 'bomb_bunker',
        maxPlayers: 5,
        version: 19,
        myActorId: 'guest:g-1',
        gameState: {
          matchId: 'm-ek-1',
          mode: 'chaos',
          tableTheme: 'bomb_bunker',
          phase: 'waiting_turn',
          turnNumber: 8,
          direction: -1,
          turnsRemaining: 2,
          underAttack: true,
          drawPileCount: 24,
          explodingRemaining: 4,
          bombChancePct: 16.7,
          topCardPublic: { id: 'imploding_kitten_1', code: 'imploding_kitten', category: 'hazard', faceUp: true },
          discardPile: [{ id: 'nope_1', code: 'nope', category: 'interrupt' }],
          players: [
            {
              id: 'guest:g-1',
              seatIndex: 0,
              playerType: 'guest',
              displayName: 'Meo Sieu Cap',
              avatarId: 'king',
              isAi: false,
              hand: [{ id: 'defuse_1', code: 'defuse', category: 'defense' }],
              cardCount: 1,
              alive: true,
            },
            {
              id: 'bot_1',
              seatIndex: 1,
              playerType: 'bot',
              displayName: 'Bot Ninja',
              avatarId: 'ninja',
              isAi: true,
              hand: [],
              cardCount: 6,
              alive: true,
              isBlind: true,
            },
          ],
        },
      },
    });
    expect(snap).not.toBeNull();
    expect(snap?.version).toBe(19);
    expect(snap?.myActorId).toBe('guest:g-1');
    expect(snap?.gameState?.topCardPublic?.code).toBe('imploding_kitten');
    expect(snap?.gameState?.players[1].isBlind).toBe(true);
    expect(snap?.gameState?.players[1].hand).toHaveLength(0);

    // SSE stream test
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
    const unsub = subscribeKittensRoomStream(
      makeBaseKittensConfig({ roomId: 'room-ek-1', guestToken: 'gt-ek-1' }),
      (s) => versions.push(s.version),
    );
    expect(openedUrl).toContain('/api/minigames/kittens/rooms/room-ek-1/stream?guestToken=gt-ek-1');
    listeners.state_update?.forEach((fn) =>
      fn({
        data: JSON.stringify({
          room: {
            id: 'room-ek-1',
            version: 22,
            gameState: {
              matchId: 'm-ek-1',
              mode: 'chaos',
              players: [{ id: 'guest:g-1', displayName: 'Meo Sieu Cap', hand: [], cardCount: 4 }],
            },
          },
        }),
      } as MessageEvent),
    );
    expect(versions).toContain(22);
    unsub();
    (globalThis as unknown as { EventSource: unknown }).EventSource = origES;

    // Full host bridge integration rendering real KittensGameOverlay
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
      if (!host.kittensConfig) return null;
      return (
        <KittensGameOverlay
          config={host.kittensConfig}
          backHandlerRef={host.kittensBackHandlerRef}
          onScoreUpdated={host.handleKittensScoreUpdated}
          onClose={host.handleCloseKittens}
        />
      );
    }

    act(() => {
      root!.render(<BridgeMountHarness />);
    });
    await flushMicrotasks();

    act(() => {
      const res = lynxEl.onNativeModulesCall?.(
        'minigame.openKittens',
        { mode: 'imploding', maxPlayers: 5, tableTheme: 'neon_lab', avatarId: 'wizard' },
        'bridge',
      );
      expect(res).toEqual({ ok: true });
    });
    await flushMicrotasks();

    expect(latestHost!.kittensConfig).not.toBeNull();
    expect(container.querySelector('[data-testid="kittens-game-overlay"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-testid^="ek-seat-"]').length).toBe(4);
  });
});
