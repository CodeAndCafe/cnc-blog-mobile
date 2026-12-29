import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '@testing-library/jest-dom/vitest';
import { act, createEvent, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MINIGAME_GUEST_TOKEN_KEY,
  setApiBaseUrl,
  setAuthToken,
  saveStoredGuestToken,
} from '../api/client';
import { App } from '../App';
import { BottomTabBar } from '../components/BottomTabBar';
import { NavIcon } from '../components/NavIcons';
import { resetNativeStorageForTest } from '../lib/nativeStorage';
import { resetSnowfallSuppressionCountForTest } from '../lib/snowfallSurface';
import { MiniGameScreen } from '../screens/MiniGameScreen';
import { AppProvider } from '../store/AppContext';
import {
  BOARD_TILES,
  CHANCE_CARDS,
  COMMUNITY_CHEST_CARDS,
  MONOPOLY_CONSTANTS,
  getTileShortName,
  resolveCardSentiment,
} from '../../android-web-shell/src/components/monopoly/boardData';
import {
  applyMonopolyAction,
  buildSoloBotRoster,
  calculateTileRent,
  cloneState,
  computeRuleMode,
  createLocalMonopolyGame,
  type RngProvider,
} from '../../android-web-shell/src/components/monopoly/MonopolyEngine';
import {
  computeTileStepPath,
  getTileRectNorm,
  hitTestTileFromNorm,
} from '../../android-web-shell/src/components/monopoly/monopolyBoardMath';
import { getMonopolyStrings } from '../../android-web-shell/src/components/monopoly/monopolyStrings';
import {
  computeBotAction,
  getNeededActorIdForBotStep,
} from '../../android-web-shell/src/components/monopoly/MonopolyAiAndOnline';
import {
  isMinigameSurfacePresent,
  isSnowfallSuppressedSurfacePresent,
} from '../../android-web-shell/src/winter/snowfallSurface';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

function makeFixedRng(rolls: number[]): RngProvider {
  let idx = 0;
  return {
    rollDie: () => {
      const val = rolls[idx % rolls.length] ?? 3;
      idx += 1;
      return val;
    },
    shuffle: <T,>(arr: readonly T[]) => [...arr],
  };
}

function getLynxObj(): Record<string, unknown> {
  const g = globalThis as unknown as { lynx?: Record<string, unknown> };
  if (!g.lynx) g.lynx = {};
  return g.lynx;
}

function getNativeModulesHolder() {
  return globalThis as unknown as {
    NativeModules?: {
      bridge?: {
        call?: (
          name: string,
          data: Record<string, unknown>,
          callback?: (...args: unknown[]) => void,
        ) => void;
      };
    };
  };
}

function walkNonTestFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      out.push(...walkNonTestFiles(full));
    } else if (entry.isFile() && !entry.name.includes('.test.')) {
      out.push(full);
    }
  }
  return out;
}

describe('Mini Game 5th Tab, Hub, Guest/Member Leaderboard & Vietnamese Monopoly Engine', () => {
  const originalFetch = globalThis.fetch;
  let prevGlobalProps: unknown;
  let prevNativeModules: unknown;

  beforeEach(() => {
    prevGlobalProps = getLynxObj().__globalProps;
    prevNativeModules = getNativeModulesHolder().NativeModules;
    getLynxObj().__globalProps = {};
    window.localStorage.clear();
    resetNativeStorageForTest();
    resetSnowfallSuppressionCountForTest();
    setApiBaseUrl('https://api.codeandcafe.com');
    setAuthToken(null);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    getLynxObj().__globalProps = prevGlobalProps;
    getNativeModulesHolder().NativeModules = prevNativeModules as ReturnType<
      typeof getNativeModulesHolder
    >['NativeModules'];
    resetNativeStorageForTest();
    resetSnowfallSuppressionCountForTest();
    setAuthToken(null);
    vi.restoreAllMocks();
  });

  it('renders 5 crisp tabs in BottomTabBar (vi/en/ja), resolves minigame NavIcon, and opens MiniGameScreen for Guests without login wall', async () => {
    const bridgeCalls: Array<{ name: string; data: Record<string, unknown> }> = [];
    getNativeModulesHolder().NativeModules = {
      bridge: {
        call: vi.fn((name, data, cb) => {
          bridgeCalls.push({ name, data });
          cb?.({ ok: true });
        }),
      },
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ posts: [], totalPosts: 0, totalPage: 1, currentPage: 1 }), {
            status: 200,
          }),
        );
      }
      if (url.includes('/api/minigames/guest-session') && init?.method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              guestToken: 'signed-guest-tok-1',
              guest: {
                id: 'guest-uuid-1',
                displayName: 'Khách Hà Nội',
                avatarSeed: 'HN01',
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/minigames/guest-session') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body ?? '{}')) as { displayName?: string };
        return Promise.resolve(
          new Response(
            JSON.stringify({
              guestToken: 'signed-guest-tok-1',
              guest: {
                id: 'guest-uuid-1',
                displayName: body.displayName || 'Tỷ Phú Sài Gòn',
                avatarSeed: 'HN01',
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/minigames/monopoly/leaderboard')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              entries: [
                {
                  rank: 1,
                  playerType: 'user',
                  playerId: 'u-1',
                  displayName: 'Lương Minh Hiếu',
                  username: 'hieulm',
                  elo: 1480,
                  bestScore: 18500,
                  gamesPlayed: 12,
                  wins: 9,
                  peakNetWorth: 42000,
                },
                {
                  rank: 2,
                  playerType: 'guest',
                  playerId: 'guest-uuid-1',
                  displayName: 'Khách Hà Nội',
                  elo: 1320,
                  bestScore: 14200,
                  gamesPlayed: 5,
                  wins: 3,
                  peakNetWorth: 31000,
                },
                {
                  rank: 3,
                  playerType: 'user',
                  playerId: 'u-3',
                  displayName: 'Hồ Thanh Phước',
                  elo: 1290,
                  bestScore: 12900,
                  gamesPlayed: 8,
                  wins: 4,
                  peakNetWorth: 28000,
                },
              ],
              total: 3,
              myEntry: {
                rank: 2,
                playerType: 'guest',
                playerId: 'guest-uuid-1',
                displayName: 'Khách Hà Nội',
                elo: 1320,
                bestScore: 14200,
                gamesPlayed: 5,
                wins: 3,
                peakNetWorth: 31000,
              },
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const { container, getAllByText, getByText } = render(<App />);

    // All 5 tabs rendered in default Vietnamese locale
    const tabItems = container.querySelectorAll('.bottom-tab-item');
    expect(tabItems.length).toBe(5);
    expect(getByText('Trang chủ')).toBeTruthy();
    expect(getByText('Mini Game')).toBeTruthy();
    expect(getByText('Tin nhắn')).toBeTruthy();
    expect(getByText('Viết bài')).toBeTruthy();
    expect(getByText('Tài khoản')).toBeTruthy();

    // Tap Mini Game tab as a Guest -> opens MiniGameScreen directly (zero login wall!)
    fireEvent.tap(getByText('Mini Game'));
    await waitFor(() => {
      expect(getByText('Ai Là Tỷ Phú?')).toBeTruthy();
      expect(getByText('Bảng Xếp Hạng Tỷ Phú')).toBeTruthy();
      expect(getByText('Lương Minh Hiếu')).toBeTruthy();
    });

    // Snowfall suppressed when MiniGameScreen mounts
    expect(
      bridgeCalls.some(
        (c) =>
          c.name === 'surface.setSnowfallSuppressed' &&
          c.data.suppressed === true &&
          c.data.surface === 'minigame',
      ),
    ).toBe(true);

    // Inline guest nickname rename
    fireEvent.tap(getByText('Đổi tên'));
    const nameInput = container.querySelector('[placeholder="Nhập tên hiển thị..."]')!;
    const inputEvt = createEvent('bindEvent:input', nameInput, {});
    Object.assign(inputEvt, { detail: { value: 'Tỷ Phú Sài Gòn' } });
    act(() => {
      nameInput.dispatchEvent(inputEvt);
    });
    fireEvent.tap(getByText('Lưu tên'));
    await waitFor(() => {
      expect(getAllByText('Tỷ Phú Sài Gòn').length).toBeGreaterThanOrEqual(1);
    });

    // Tap "Chơi Ngay với Bot AI" -> invokes bridge minigame.openMonopoly
    fireEvent.tap(getByText('Chơi Ngay với Bot AI'));
    await waitFor(() => {
      expect(bridgeCalls.some((c) => c.name === 'minigame.openMonopoly')).toBe(true);
    });

    // Verify minigame NavIcon resolves hex colors cleanly
    const iconView = render(
      <AppProvider initialTheme="dark" initialLocale="ja">
        <NavIcon name="minigame" size={21} color="var(--color-01)" filled />
        <BottomTabBar />
      </AppProvider>,
    );
    const imgSrc = iconView.container.querySelector('image')?.getAttribute('src') ?? '';
    expect(imgSrc.startsWith('data:image/svg+xml,')).toBe(true);
    expect(decodeURIComponent(imgSrc)).not.toContain('var(--');
    expect(iconView.getByText('ミニゲーム')).toBeTruthy();
    iconView.unmount();
  });

  it('shows Claim Guest Stats CTA for logged-in members when a guest token is stored and calls POST /api/minigames/guest-session/claim', async () => {
    saveStoredGuestToken('signed-guest-claimable');
    let claimedCalled = false;

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/minigames/guest-session/claim') && init?.method === 'POST') {
        claimedCalled = true;
        return Promise.resolve(new Response(JSON.stringify({ claimed: true }), { status: 200 }));
      }
      if (url.includes('/api/minigames/monopoly/leaderboard')) {
        return Promise.resolve(
          new Response(JSON.stringify({ entries: [], total: 0, myEntry: null }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 200 }));
    }) as unknown as typeof fetch;

    getLynxObj().__globalProps = {
      apiBaseUrl: 'https://api.codeandcafe.com',
      token: 'member-jwt-1',
      userId: 'user-uuid-1',
      locale: 'vi',
    };

    const { getByText } = render(
      <AppProvider initialLocale="vi" initialRoute={{ name: 'minigame' }}>
        <MiniGameScreen />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Gộp thành tích Khách')).toBeTruthy();
    });
    fireEvent.tap(getByText('Gộp thành tích Khách'));
    await waitFor(() => {
      expect(claimedCalled).toBe(true);
      expect(getByText('Đã gộp thành tích Khách vào tài khoản!')).toBeTruthy();
    });
    expect(window.localStorage.getItem(MINIGAME_GUEST_TOKEN_KEY)).toBeNull();
  });

  it('detects minigame & monopoly surfaces in snowfallSurface.ts and enforces all hard codebase invariants', () => {
    const root = document.createElement('div');
    const mg = document.createElement('div');
    mg.className = 'minigame-screen';
    root.appendChild(mg);
    expect(isMinigameSurfacePresent(root)).toBe(true);
    expect(isSnowfallSuppressedSurfacePresent(root)).toBe(true);

    // Hard invariants: extractStr=false, <= 1000 lines, 0 em/en-dashes, 0 legacy amber hex, 3-locale parity
    const lynxConfig = fs.readFileSync(path.join(PROJECT_ROOT, 'lynx.config.ts'), 'utf8');
    expect(lynxConfig).not.toMatch(/extractStr\s*:\s*true/);
    const legacyAmberHex = '#' + 'f59e0b';

    const allNonTestFiles = [
      ...walkNonTestFiles(path.join(PROJECT_ROOT, 'src')),
      ...walkNonTestFiles(path.join(PROJECT_ROOT, 'android-web-shell', 'src')),
      ...walkNonTestFiles(path.join(PROJECT_ROOT, 'web-preview', 'src')),
    ];
    for (const filePath of allNonTestFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      const lines = content.split(/\r?\n/).length;
      expect(lines, `${path.relative(PROJECT_ROOT, filePath)} exceeded 1000 lines (${lines})`).toBeLessThanOrEqual(
        1000,
      );
      expect(content.includes('\u2014'), `em-dash in ${filePath}`).toBe(false);
      expect(content.includes('\u2013'), `en-dash in ${filePath}`).toBe(false);
      expect(content.toLowerCase().includes(legacyAmberHex), `legacy amber in ${filePath}`).toBe(false);
    }

    const viJson = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/vi.json'), 'utf8')) as Record<string, Record<string, string>>;
    const enJson = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/en.json'), 'utf8')) as Record<string, Record<string, string>>;
    const jaJson = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/ja.json'), 'utf8')) as Record<string, Record<string, string>>;
    expect(viJson.tabs.minigame).toBe('Mini Game');
    expect(enJson.tabs.minigame).toBe('Mini Game');
    expect(jaJson.tabs.minigame).toBe('ミニゲーム');
    expect(Object.keys(viJson.minigame).sort()).toEqual(Object.keys(enJson.minigame).sort());
    expect(Object.keys(jaJson.minigame).sort()).toEqual(Object.keys(enJson.minigame).sort());
  });

  it('enforces Vietnamese Monopoly 40-tile board, 3rd doubles jail, mandatory auction, rent, housing shortage downgrade, CH11 chain draw, 10% mortgage transfer, and anti-fake-bankruptcy', () => {
    expect(BOARD_TILES).toHaveLength(40);
    expect(BOARD_TILES[0].nameVi).toBe('Bắt Đầu');
    expect(BOARD_TILES[39].nameVi).toBe('Landmark 81');
    expect(CHANCE_CARDS).toHaveLength(16);
    expect(COMMUNITY_CHEST_CARDS).toHaveLength(16);
    // 1:1 Card ID parity with Go backend cards_vn.go
    expect(CHANCE_CARDS.find((c) => c.id === 'CH04')?.targetTile).toBe(39);
    expect(CHANCE_CARDS.find((c) => c.id === 'CH05')?.targetTile).toBe(5);
    expect(CHANCE_CARDS.find((c) => c.id === 'CH09')).toMatchObject({ effect: 'collect_bank', amount: 500 });
    expect(CHANCE_CARDS.find((c) => c.id === 'CH12')?.effect).toBe('go_to_jail');
    expect(COMMUNITY_CHEST_CARDS.find((c) => c.id === 'CC07')).toMatchObject({ effect: 'collect_bank', amount: 1000 });
    expect(COMMUNITY_CHEST_CARDS.find((c) => c.id === 'CC08')).toMatchObject({ effect: 'collect_bank', amount: 200 });
    expect(COMMUNITY_CHEST_CARDS.find((c) => c.id === 'CC09')).toMatchObject({ effect: 'collect_each_player', amount: 100 });
    expect(COMMUNITY_CHEST_CARDS.find((c) => c.id === 'CC10')).toMatchObject({ effect: 'collect_bank', amount: 1000 });
    expect(COMMUNITY_CHEST_CARDS.find((c) => c.id === 'CC11')).toMatchObject({ effect: 'pay_bank', amount: 500 });
    expect(COMMUNITY_CHEST_CARDS.find((c) => c.id === 'CC12')).toMatchObject({ effect: 'collect_bank', amount: 250 });
    expect(COMMUNITY_CHEST_CARDS.find((c) => c.id === 'CC13')).toMatchObject({ effect: 'pay_bank', amount: 1000 });

    const roster = buildSoloBotRoster({
      playerId: 'p1',
      playerType: 'guest',
      playerName: 'An',
      tokenId: 'nonla',
      maxPlayers: 2,
      botDifficulty: 'medium',
    });

    // 1. 3 consecutive doubles -> instant Jail BEFORE moving, NO GO salary
    let st = createLocalMonopolyGame({ players: roster, rng: makeFixedRng([6, 6, 1, 2]) });
    const p0 = st.players[0].id;
    st.players[0].position = 38;
    st.players[0].doublesCount = 2;
    const cashBefore = st.players[0].cash;
    let res = applyMonopolyAction(st, p0, { type: 'roll_dice' }, makeFixedRng([3, 3]));
    expect(res.ok).toBe(true);
    expect(res.state.players[0].inJail).toBe(true);
    expect(res.state.players[0].position).toBe(MONOPOLY_CONSTANTS.JAIL_TILE);
    expect(res.state.players[0].cash).toBe(cashBefore); // No GO salary!

    // 2. Monopoly x2 rent on unimproved tile even if sibling mortgaged + Railroads counting mortgaged
    st = createLocalMonopolyGame({ players: roster, rng: makeFixedRng([6, 5, 1, 2]) });
    const ownerId = st.players[0].id;
    st.properties[1].ownerId = ownerId;
    st.properties[3].ownerId = ownerId;
    st.properties[3].mortgaged = true;
    expect(calculateTileRent(st, 1, 7)).toBe(40); // Base 20 x2 = 40 even though tile 3 is mortgaged!
    st.properties[5].ownerId = ownerId;
    st.properties[15].ownerId = ownerId;
    st.properties[15].mortgaged = true;
    expect(calculateTileRent(st, 5, 7)).toBe(500); // 2 railroads owned (counting mortgaged) -> 500K!

    // 3. Mandatory Auction when declining property
    st.phase = 'buy_decision';
    st.pendingBuyTileIndex = 6;
    res = applyMonopolyAction(st, ownerId, { type: 'decline_property' });
    expect(res.ok).toBe(true);
    expect(res.state.phase).toBe('auction');
    expect(res.state.activeAuction?.minNextBid).toBe(10);

    // 4. Housing shortage hotel downgrade conserves bank houses & hotels
    st = createLocalMonopolyGame({ players: roster, rng: makeFixedRng([6, 5, 1, 2]) });
    const builderId = st.players[0].id;
    st.properties[37].ownerId = builderId;
    st.properties[39].ownerId = builderId;
    st.properties[37].hotel = true;
    st.properties[39].hotel = true;
    st.bankHotelsRemaining = 10;
    st.bankHousesRemaining = 2; // Shortage: cannot downgrade 1 hotel to 4 houses!
    res = applyMonopolyAction(st, builderId, { type: 'sell_house', tileIndex: 39 });
    expect(res.ok).toBe(true);
    expect(res.state.properties[37].hotel).toBe(false);
    expect(res.state.properties[39].hotel).toBe(false);
    expect(res.state.properties[37].houses).toBe(1);
    expect(res.state.properties[39].houses).toBe(1);
    expect(res.state.bankHousesRemaining).toBe(0);
    expect(res.state.bankHotelsRemaining).toBe(12);

    // 5. CH11 tile 36 -> 33 backward 3 spaces chain draw into Community Chest
    st = createLocalMonopolyGame({ players: roster, rng: makeFixedRng([6, 5, 1, 2]) });
    st.players[0].position = 36;
    st.phase = 'card_reveal';
    st.lastDrawnCard = { card: CHANCE_CARDS.find((c) => c.id === 'CH11')!, playerId: st.players[0].id };
    res = applyMonopolyAction(st, st.players[0].id, { type: 'acknowledge_card' });
    expect(res.ok).toBe(true);
    expect(res.state.players[0].position).toBe(33);
    expect(res.state.phase).toBe('card_reveal');
    expect(res.state.lastDrawnCard?.card.deck).toBe('community_chest');

    // 6. 10% Mortgage Transfer on Trade
    st = createLocalMonopolyGame({ players: roster, rng: makeFixedRng([6, 5, 1, 2]) });
    const pA = st.players[0].id;
    const pB = st.players[1].id;
    st.properties[1].ownerId = pA;
    st.properties[1].mortgaged = true;
    res = applyMonopolyAction(st, pA, {
      type: 'propose_trade',
      toPlayerId: pB,
      offerCash: 0,
      requestCash: 100,
      offerTiles: [1],
      requestTiles: [],
      offerGoojf: 0,
      requestGoojf: 0,
    });
    expect(res.ok).toBe(true);
    res = applyMonopolyAction(res.state, pB, {
      type: 'accept_trade',
      tradeId: res.state.activeTrade!.id,
    });
    expect(res.ok).toBe(true);
    expect(res.state.phase).toBe('mortgage_transfer');
    expect(res.state.pendingMortgageTransfers[0]?.transferFee10).toBe(30); // 10% of 300K mortgage value

    // 7. Anti-fake-bankruptcy gate blocks declaring bankruptcy while owning unmortgaged property
    st = createLocalMonopolyGame({ players: roster, rng: makeFixedRng([6, 5, 1, 2]) });
    st.players[0].cash = 100;
    st.properties[1].ownerId = st.players[0].id;
    st.phase = 'debt_resolution';
    st.pendingDebt = {
      id: 'd1',
      debtorId: st.players[0].id,
      creditorId: null,
      amount: 500,
      reason: 'Tax',
      resumePhase: 'turn_end',
    };
    const fakeBk = applyMonopolyAction(st, st.players[0].id, { type: 'declare_bankruptcy' });
    expect(fakeBk.ok).toBe(false);
    expect(fakeBk.error).toBe('must_liquidate_first');

    // 8. M3 Regression: 3-player auction_pass MUST advance to next bidder (not skip back to index 0)
    const roster3 = buildSoloBotRoster({
      playerId: 'p1',
      playerType: 'guest',
      playerName: 'An',
      tokenId: 'nonla',
      maxPlayers: 3,
      botDifficulty: 'medium',
    });
    let st3 = createLocalMonopolyGame({ players: roster3, rng: makeFixedRng([6, 5, 4, 3, 2, 1]) });
    const [b0, b1, b2] = st3.players.map((p) => p.id);
    st3.phase = 'buy_decision';
    st3.pendingBuyTileIndex = 1;
    res = applyMonopolyAction(st3, b0, { type: 'decline_property' });
    expect(res.ok).toBe(true);
    expect(res.state.activeAuction?.currentBidderId).toBe(b0);
    res = applyMonopolyAction(res.state, b0, { type: 'auction_bid', amount: 100 });
    expect(res.ok).toBe(true);
    expect(res.state.activeAuction?.currentBidderId).toBe(b1);
    res = applyMonopolyAction(res.state, b1, { type: 'auction_pass' });
    expect(res.ok).toBe(true);
    expect(res.state.activeAuction?.currentBidderId).toBe(b2);

    // 9. M4 Regression: build_house/unmortgage blocked during debt_resolution & auction, sell/mortgage allowed for debtor
    st3 = createLocalMonopolyGame({ players: roster3, rng: makeFixedRng([6, 5, 4, 3, 2, 1]) });
    st3.properties[1].ownerId = b0;
    st3.properties[3].ownerId = b0;
    st3.properties[3].mortgaged = true;
    st3.players[0].cash = 5000;
    st3.phase = 'debt_resolution';
    st3.pendingDebt = {
      id: 'd-guard',
      debtorId: b0,
      creditorId: null,
      amount: 6000,
      reason: 'Tax',
      resumePhase: 'turn_end',
    };
    expect(applyMonopolyAction(st3, b0, { type: 'build_house', tileIndex: 1 }).ok).toBe(false);
    expect(applyMonopolyAction(st3, b0, { type: 'unmortgage_property', tileIndex: 3 }).ok).toBe(false);
    expect(applyMonopolyAction(st3, b0, { type: 'mortgage_property', tileIndex: 1 }).ok).toBe(true);
    expect(applyMonopolyAction(st3, b1, { type: 'mortgage_property', tileIndex: 1 }).ok).toBe(false);

    // 10. M5a Regression: CC09 Birthday queues debt for every insolvent opponent
    st3 = createLocalMonopolyGame({ players: roster3, rng: makeFixedRng([6, 5, 4, 3, 2, 1]) });
    st3.players[1].cash = 20;
    st3.players[2].cash = 10;
    st3.phase = 'card_reveal';
    st3.lastDrawnCard = {
      card: COMMUNITY_CHEST_CARDS.find((c) => c.id === 'CC09')!,
      playerId: st3.players[0].id,
    };
    res = applyMonopolyAction(st3, st3.players[0].id, { type: 'acknowledge_card' });
    expect(res.ok).toBe(true);
    expect(res.state.phase).toBe('debt_resolution');
    expect(res.state.pendingDebt?.debtorId).toBe(st3.players[1].id);
    expect(res.state.pendingDebtQueue?.length).toBe(1);
    expect(res.state.pendingDebtQueue?.[0]?.debtorId).toBe(st3.players[2].id);
  });

  it('simulates 25 full AI games across 2-4 players with zero deadlocks and strict bank supply conservation', () => {
    for (let g = 0; g < 25; g += 1) {
      const count = 2 + (g % 3);
      const diff = (['easy', 'medium', 'hard'] as const)[g % 3];
      const roster = buildSoloBotRoster({
        playerId: 'bot-0',
        playerType: 'guest',
        playerName: 'Bot 0',
        tokenId: 'nonla',
        maxPlayers: count,
        botDifficulty: diff,
      }).map((p) => ({ ...p, playerType: 'bot' as const, botDifficulty: diff }));

      let st = createLocalMonopolyGame({
        players: roster,
        botDifficulty: diff,
        rules: { freeParkingPot: false, doubleGoSalary: false, turnLimit: 60 },
      });

      let steps = 0;
      while (st.phase !== 'game_over' && steps < 900) {
        const actorId = getNeededActorIdForBotStep(st);
        expect(actorId, `Game ${g} stalled at phase ${st.phase}`).not.toBeNull();
        const actPayload = computeBotAction(st, actorId!);
        expect(actPayload, `Game ${g} had null bot action at phase ${st.phase}`).not.toBeNull();
        const res = applyMonopolyAction(st, actorId!, actPayload!);
        expect(res.ok, `Game ${g} failed action ${actPayload!.type}: ${res.error}`).toBe(true);
        st = res.state;
        steps += 1;

        expect(st.bankHousesRemaining).toBeGreaterThanOrEqual(0);
        expect(st.bankHousesRemaining).toBeLessThanOrEqual(MONOPOLY_CONSTANTS.MAX_BANK_HOUSES);
        expect(st.bankHotelsRemaining).toBeGreaterThanOrEqual(0);
        expect(st.bankHotelsRemaining).toBeLessThanOrEqual(MONOPOLY_CONSTANTS.MAX_BANK_HOTELS);
      }

      expect(st.phase).toBe('game_over');
      expect(st.winnerId).not.toBeNull();
      expect(st.standings.length).toBe(count);
    }
  });

  it('guarantees structural cloneState deep immutability, >= 5x speedup vs JSON clone, perimeter corner stepping, exact 40-tile ray-pick inverse, and vi/en/ja parity', () => {
    const roster = buildSoloBotRoster({
      playerId: 'p-1',
      playerType: 'user',
      playerName: 'An',
      tokenId: 'nonla',
      maxPlayers: 4,
      botDifficulty: 'hard',
    });
    const rich = createLocalMonopolyGame({ players: roster, botDifficulty: 'hard' });
    rich.players[0].goojfCards.push('chance');
    rich.properties[1].ownerId = 'p-1';
    rich.properties[1].houses = 3;
    rich.properties[39].ownerId = 'p-1';
    rich.properties[39].hotel = true;
    rich.lastDice = [4, 6];
    rich.activeAuction = {
      id: 'auc-1',
      tileIndex: 5,
      reason: 'declined_purchase',
      queueRemainingTileIndices: [15, 25],
      currentBid: 200,
      minNextBid: 210,
      highestBidderId: 'p-1',
      activeBidderIds: ['p-1', 'bot-1'],
      passedPlayerIds: ['bot-2'],
      currentBidderId: 'bot-1',
      startedAt: new Date().toISOString(),
    };
    rich.activeTrade = {
      id: 'tr-1',
      fromPlayerId: 'p-1',
      toPlayerId: 'bot-1',
      offerCash: 500,
      requestCash: 100,
      offerTiles: [1],
      requestTiles: [3],
      offerGoojf: 1,
      requestGoojf: 0,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    rich.pendingDebt = {
      id: 'debt-1',
      debtorId: 'bot-1',
      creditorId: null,
      creditorSplit: [{ playerId: 'p-1', amount: 500 }],
      amount: 500,
      reason: 'Chairman',
      resumePhase: 'post_jail_bail',
      pendingJailRoll: [2, 5],
    };
    rich.pendingDebtQueue = [
      {
        id: 'debt-2',
        debtorId: 'bot-2',
        creditorId: 'p-1',
        amount: 100,
        reason: 'Birthday',
        resumePhase: 'turn_end',
      },
    ];
    rich.pendingMortgageTransfers = [
      {
        id: 'mt-1',
        playerId: 'p-1',
        tileIndex: 3,
        mortgagePrincipal: 300,
        transferFee10: 30,
        unmortgageTotal110: 330,
        source: 'trade',
      },
    ];
    rich.lastDrawnCard = { playerId: 'p-1', card: CHANCE_CARDS[0] };
    for (let i = 0; i < 65; i += 1) {
      rich.events.push({
        seq: i + 10,
        type: 'dice_rolled',
        actorId: 'p-1',
        dice: [3, 4],
        messageVi: `Lượt ${i}`,
        messageEn: `Turn ${i}`,
        timestamp: new Date().toISOString(),
      });
    }

    const beforeSnapshot = JSON.stringify(rich);
    const cloned = cloneState(rich);
    expect(cloned).toEqual(rich);

    // Mutate EVERY nested branch on cloned and assert ZERO mutation leaks back into rich!
    cloned.rules.freeParkingPot = true;
    cloned.players[0].cash = 99999;
    cloned.players[0].goojfCards.push('community_chest');
    cloned.properties[1].houses = 0;
    cloned.properties[1].mortgaged = true;
    cloned.lastDice![0] = 1;
    cloned.activeAuction!.activeBidderIds.push('bot-3');
    cloned.activeAuction!.queueRemainingTileIndices.pop();
    cloned.activeTrade!.offerTiles.push(39);
    cloned.pendingDebt!.creditorSplit![0].amount = 1;
    cloned.pendingDebt!.pendingJailRoll![0] = 6;
    cloned.pendingDebtQueue![0].amount = 999;
    cloned.pendingMortgageTransfers[0].transferFee10 = 999;
    cloned.lastDrawnCard!.card.titleVi = 'MUTATED';
    cloned.chanceDeck.pop();
    cloned.communityDeck.push('XX');
    cloned.events[rich.events.length - 1].dice![0] = 6;
    cloned.events.pop();

    expect(JSON.stringify(rich)).toBe(beforeSnapshot);

    // Benchmark structural cloneState vs JSON.parse(JSON.stringify)
    const WARMUP = 150;
    const ITERS = 1200;
    for (let i = 0; i < WARMUP; i += 1) {
      cloneState(rich);
      JSON.parse(JSON.stringify(rich));
    }
    const tJson0 = performance.now();
    for (let i = 0; i < ITERS; i += 1) {
      JSON.parse(JSON.stringify(rich));
    }
    const jsonMs = Math.max(0.01, performance.now() - tJson0);

    const tStruct0 = performance.now();
    for (let i = 0; i < ITERS; i += 1) {
      cloneState(rich);
    }
    const structMs = Math.max(0.01, performance.now() - tStruct0);
    const speedup = jsonMs / structMs;
    expect(speedup, `Expected cloneState >= 5x faster than JSON clone (got ${speedup.toFixed(2)}x)`).toBeGreaterThanOrEqual(5);

    // Tile-by-tile perimeter corner stepping (no diagonal chord teleportation)
    expect(computeTileStepPath(8, 12)).toEqual([9, 10, 11, 12]);
    expect(computeTileStepPath(38, 3)).toEqual([39, 0, 1, 2, 3]);
    expect(computeTileStepPath(36, 33)).toEqual([35, 34, 33]);
    expect(computeTileStepPath(30, 10, { directJail: true })).toEqual([10]);

    // Exact inverse 40-tile ray-pick hit testing
    for (let i = 0; i < 40; i += 1) {
      const r = getTileRectNorm(i);
      expect(hitTestTileFromNorm(r.cx, r.cy)).toBe(i);
    }
    expect(hitTestTileFromNorm(0.5, 0.5)).toBe(-1);

    // 100% vi/en/ja parity across all UI strings & all 40 tile short labels
    const sVi = getMonopolyStrings('vi');
    const sEn = getMonopolyStrings('en');
    const sJa = getMonopolyStrings('ja');
    expect(Object.keys(sVi).sort()).toEqual(Object.keys(sEn).sort());
    expect(Object.keys(sVi).sort()).toEqual(Object.keys(sJa).sort());
    for (const tile of BOARD_TILES) {
      expect(getTileShortName(tile, 'vi').length).toBeGreaterThan(0);
      expect(getTileShortName(tile, 'en').length).toBeGreaterThan(0);
      expect(getTileShortName(tile, 'ja').length).toBeGreaterThan(0);
    }
  });

  it('enforces deferred card_reveal, dynamic card sentiments, explicit jail_entry_confirm across all 3 triggers, returnGoojf origin deck, and all 4 VN rules', () => {
    // 1. All 32 cards carry explicit sentiment tags
    for (const c of [...CHANCE_CARDS, ...COMMUNITY_CHEST_CARDS]) {
      expect(['positive', 'negative', 'neutral']).toContain(c.sentiment);
    }

    const roster = buildSoloBotRoster({
      playerId: 'p1',
      playerType: 'guest',
      playerName: 'An',
      tokenId: 'nonla',
      maxPlayers: 2,
      botDifficulty: 'hard',
    });

    // 2. Deferred card_reveal: landing on Chance (tile 7) pauses in card_reveal BEFORE modifying cash
    let st = createLocalMonopolyGame({ players: roster, rng: makeFixedRng([6, 5, 1, 2]) });
    const p0 = st.players[0].id;
    const p1 = st.players[1].id;
    st.chanceDeck = ['CH09', ...st.chanceDeck.filter((id) => id !== 'CH09')];
    const cashBeforeCard = st.players[0].cash;
    let res = applyMonopolyAction(st, p0, { type: 'roll_dice' }, makeFixedRng([3, 4]));
    expect(res.ok).toBe(true);
    expect(res.state.phase).toBe('card_reveal');
    expect(res.state.lastDrawnCard?.card.id).toBe('CH09');
    expect(res.state.lastDrawnCard?.sentiment).toBe('positive');
    expect(res.state.lastDrawnCard?.tileIndex).toBe(7);
    expect(res.state.players[0].cash).toBe(cashBeforeCard); // Deferred!
    res = applyMonopolyAction(res.state, p0, { type: 'acknowledge_card' });
    expect(res.ok).toBe(true);
    expect(res.state.players[0].cash).toBe(cashBeforeCard + 500);

    // 3. Dynamic sentiment on travel card CH04 (Landmark 81): unowned -> positive, opponent-owned -> negative, opponent in jail w/ noRentInJail -> neutral
    const ch04 = CHANCE_CARDS.find((c) => c.id === 'CH04')!;
    expect(resolveCardSentiment(st, ch04, p0)).toBe('positive');
    st.properties[39].ownerId = p1;
    expect(resolveCardSentiment(st, ch04, p0)).toBe('negative');
    st.rules.noRentInJail = true;
    st.players[1].inJail = true;
    expect(resolveCardSentiment(st, ch04, p0)).toBe('neutral');

    // 4. Explicit jail_entry_confirm across ALL 3 Jail triggers (NEVER auto-use GOOJF!)
    // Trigger A: Tile 30 (Go To Jail) -> confirm_jail_use_goojf returns CH10 to bottom of live chanceDeck
    st = createLocalMonopolyGame({ players: roster, rng: makeFixedRng([6, 5, 1, 2]) });
    st.players[0].position = 26;
    st.players[0].goojfCards = ['chance'];
    st.chanceDeck = st.chanceDeck.filter((id) => id !== 'CH10');
    res = applyMonopolyAction(st, p0, { type: 'roll_dice' }, makeFixedRng([1, 3]));
    expect(res.ok).toBe(true);
    expect(res.state.phase).toBe('jail_entry_confirm');
    expect(res.state.pendingJailEntry?.source).toBe('go_to_jail_tile');
    expect(res.state.players[0].goojfCards.length).toBe(1); // Not auto-consumed!
    expect(applyMonopolyAction(res.state, p0, {
      type: 'propose_trade',
      toPlayerId: p1,
      offerCash: 100,
      requestCash: 0,
      offerTiles: [],
      requestTiles: [],
      offerGoojf: 1,
      requestGoojf: 0,
    }).ok).toBe(false); // Trade blocked during jail_entry_confirm!
    res = applyMonopolyAction(res.state, p0, { type: 'confirm_jail_use_goojf' });
    expect(res.ok).toBe(true);
    expect(res.state.players[0].inJail).toBe(false);
    expect(res.state.players[0].position).toBe(MONOPOLY_CONSTANTS.JAIL_TILE);
    expect(res.state.players[0].goojfCards.length).toBe(0);
    expect(res.state.chanceDeck[res.state.chanceDeck.length - 1]).toBe('CH10');

    // Trigger B: Card CH12 -> confirm_jail_enter keeps GOOJF card intact and enters Jail
    st = createLocalMonopolyGame({ players: roster, rng: makeFixedRng([6, 5, 1, 2]) });
    st.players[0].goojfCards = ['community_chest'];
    st.phase = 'card_reveal';
    st.lastDrawnCard = { card: CHANCE_CARDS.find((c) => c.id === 'CH12')!, playerId: p0 };
    res = applyMonopolyAction(st, p0, { type: 'acknowledge_card' });
    expect(res.ok).toBe(true);
    expect(res.state.phase).toBe('jail_entry_confirm');
    expect(res.state.pendingJailEntry?.source).toBe('card');
    res = applyMonopolyAction(res.state, p0, { type: 'confirm_jail_enter' });
    expect(res.ok).toBe(true);
    expect(res.state.players[0].inJail).toBe(true);
    expect(res.state.players[0].goojfCards).toEqual(['community_chest']);

    // Trigger C: 3rd consecutive doubles with GOOJF -> pauses in jail_entry_confirm
    st = createLocalMonopolyGame({ players: roster, rng: makeFixedRng([6, 5, 1, 2]) });
    st.players[0].doublesCount = 2;
    st.players[0].goojfCards = ['community_chest'];
    st.communityDeck = st.communityDeck.filter((id) => id !== 'CC05');
    res = applyMonopolyAction(st, p0, { type: 'roll_dice' }, makeFixedRng([4, 4]));
    expect(res.ok).toBe(true);
    expect(res.state.phase).toBe('jail_entry_confirm');
    expect(res.state.pendingJailEntry?.source).toBe('three_doubles');
    res = applyMonopolyAction(res.state, p0, { type: 'confirm_jail_use_goojf' });
    expect(res.ok).toBe(true);
    expect(res.state.communityDeck[res.state.communityDeck.length - 1]).toBe('CC05');

    // 5. All 4 Authentic Vietnamese Cờ Tỷ Phú Rules + pure Official ruleMode check
    expect(computeRuleMode({ freeParkingPot: false, doubleGoSalary: false, turnLimit: 0 })).toBe('official');
    expect(computeRuleMode({ freeParkingPot: false, doubleGoSalary: false, turnLimit: 0, incomeTaxChoice: true })).toBe('house');
    expect(computeRuleMode({ freeParkingPot: false, doubleGoSalary: false, turnLimit: 0, noRentInJail: true })).toBe('house');
    expect(computeRuleMode({ freeParkingPot: false, doubleGoSalary: false, turnLimit: 0, skipAuctionOnDecline: true })).toBe('house');
    expect(computeRuleMode({ freeParkingPot: false, doubleGoSalary: false, turnLimit: 0, vietnamQuickWin: true })).toBe('house');
    expect(computeRuleMode({ freeParkingPot: false, doubleGoSalary: false, turnLimit: 35 })).toBe('house');

    // Rule A: incomeTaxChoice at tile 04 (Thuế Thu Nhập)
    st = createLocalMonopolyGame({
      players: roster,
      rules: { incomeTaxChoice: true },
      rng: makeFixedRng([6, 5, 1, 2]),
    });
    st.players[0].cash = 10_000;
    res = applyMonopolyAction(st, p0, { type: 'roll_dice' }, makeFixedRng([1, 3]));
    expect(res.ok).toBe(true);
    expect(res.state.phase).toBe('tax_choice');
    expect(res.state.pendingTaxChoice).toMatchObject({ fixedAmount: 2000, percentAmount: 1000 });
    res = applyMonopolyAction(res.state, p0, { type: 'choose_income_tax', taxChoice: 'percent' });
    expect(res.ok).toBe(true);
    expect(res.state.players[0].cash).toBe(9_000);

    // Rule B: noRentInJail waives rent when owner is in Jail
    st = createLocalMonopolyGame({
      players: roster,
      rules: { noRentInJail: true },
      rng: makeFixedRng([6, 5, 1, 2]),
    });
    st.properties[3].ownerId = p1;
    st.players[1].inJail = true;
    const cashPreRent = st.players[0].cash;
    res = applyMonopolyAction(st, p0, { type: 'roll_dice' }, makeFixedRng([1, 2]));
    expect(res.ok).toBe(true);
    expect(res.state.players[0].cash).toBe(cashPreRent);
    expect(res.state.events.some((e) => e.type === 'rent_waived')).toBe(true);

    // Rule C: skipAuctionOnDecline skips auction cleanly
    st = createLocalMonopolyGame({
      players: roster,
      rules: { skipAuctionOnDecline: true },
      rng: makeFixedRng([6, 5, 1, 2]),
    });
    st.phase = 'buy_decision';
    st.pendingBuyTileIndex = 6;
    res = applyMonopolyAction(st, p0, { type: 'decline_property' });
    expect(res.ok).toBe(true);
    expect(res.state.phase).toBe('turn_end');
    expect(res.state.activeAuction).toBeNull();

    // Rule D: vietnamQuickWin triggers instant win on all 4 Railroads OR 3 Color Monopolies
    st = createLocalMonopolyGame({
      players: roster,
      rules: { vietnamQuickWin: true, turnLimit: 35 },
      rng: makeFixedRng([6, 5, 1, 2]),
    });
    st.properties[5].ownerId = p0;
    st.properties[15].ownerId = p0;
    st.properties[25].ownerId = p0;
    st.phase = 'buy_decision';
    st.pendingBuyTileIndex = 35;
    res = applyMonopolyAction(st, p0, { type: 'buy_property' });
    expect(res.ok).toBe(true);
    expect(res.state.phase).toBe('game_over');
    expect(res.state.winnerId).toBe(p0);
    expect(res.state.events.some((e) => e.type === 'vietnam_quick_win')).toBe(true);

    // 6. Late-game Bot AI preserves GOOJF when facing built opponent monopolies!
    st = createLocalMonopolyGame({
      players: roster.map((p) => ({ ...p, playerType: 'bot', botDifficulty: 'hard' })),
      botDifficulty: 'hard',
      rng: makeFixedRng([6, 5, 1, 2]),
    });
    // Mark almost all tiles owned and give opponent a built monopoly
    for (const idx of [1, 3, 6, 8, 9, 11, 13, 14, 16, 18, 19, 21, 23, 24, 26, 27, 29, 31, 32, 34, 37, 39, 5, 15]) {
      st.properties[idx].ownerId = p1;
    }
    st.properties[37].houses = 3;
    st.properties[39].houses = 3;
    st.players[0].goojfCards = ['chance'];
    st.phase = 'jail_entry_confirm';
    st.pendingJailEntry = {
      playerId: p0,
      source: 'go_to_jail_tile',
      reasonVi: 'Vào Tù',
      goojfCount: 1,
    };
    expect(computeBotAction(st, p0)).toEqual({ type: 'confirm_jail_enter' });

    // 7. 10 full AI games with ALL 4 Vietnamese house rules + 35-turn limit -> 0 deadlocks
    for (let g = 0; g < 10; g += 1) {
      let vnState = createLocalMonopolyGame({
        players: roster.map((p) => ({ ...p, playerType: 'bot', botDifficulty: 'medium' })),
        rules: {
          freeParkingPot: true,
          doubleGoSalary: true,
          incomeTaxChoice: true,
          noRentInJail: true,
          skipAuctionOnDecline: g % 2 === 0,
          vietnamQuickWin: true,
          turnLimit: 35,
        },
      });
      let steps = 0;
      while (vnState.phase !== 'game_over' && steps < 600) {
        const actor = getNeededActorIdForBotStep(vnState);
        expect(actor).not.toBeNull();
        const actPayload = computeBotAction(vnState, actor!);
        expect(actPayload).not.toBeNull();
        const r = applyMonopolyAction(vnState, actor!, actPayload!);
        expect(r.ok, `VN game ${g} action ${actPayload!.type} failed: ${r.error}`).toBe(true);
        vnState = r.state;
        steps += 1;
      }
      expect(vnState.phase).toBe('game_over');
    }
  });

  it('applies 1-click Vietnamese rule presets (Chuẩn Xếp Hạng, Cổ Điển VN, Thắng Nhanh ZingPlay) in MiniGameScreen and forwards rules to bridge', async () => {
    const bridgeCalls: Array<{ name: string; data: Record<string, unknown> }> = [];
    getNativeModulesHolder().NativeModules = {
      bridge: {
        call: vi.fn((name, data, cb) => {
          bridgeCalls.push({ name, data });
          cb?.({ ok: true });
        }),
      },
    };
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ entries: [], total: 0, myEntry: null }), { status: 200 }),
    ) as unknown as typeof fetch;

    const { getByText } = render(
      <AppProvider initialLocale="vi" initialRoute={{ name: 'minigame' }}>
        <MiniGameScreen />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Chuẩn Xếp Hạng')).toBeTruthy();
      expect(getByText('Cổ Điển VN')).toBeTruthy();
      expect(getByText('Thắng Nhanh ZingPlay')).toBeTruthy();
    });

    fireEvent.tap(getByText('Thắng Nhanh ZingPlay'));
    await waitFor(() => {
      expect(getByText('35 lượt')).toBeTruthy();
      expect(getByText('Thắng nhanh 3 Bộ Màu hoặc đủ 4 Nhà Ga')).toBeTruthy();
    });

    fireEvent.tap(getByText('Chơi Ngay với Bot AI'));
    await waitFor(() => {
      const openCall = bridgeCalls.find((c) => c.name === 'minigame.openMonopoly');
      expect(openCall).toBeTruthy();
      expect(openCall?.data.rules).toMatchObject({
        doubleGoSalary: true,
        turnLimit: 35,
        vietnamQuickWin: true,
      });
    });
  });
});
