import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MINIGAME_UNO_LOCAL_STATS_KEY,
  UNO_AVATAR_OPTIONS,
  UNO_DEFAULT_RULES,
  UNO_MODE_OPTIONS,
  UNO_TABLE_THEME_OPTIONS,
  readLocalUnoStats,
  recordLocalUnoResult,
  setApiBaseUrl,
  setAuthToken,
} from '../api/client';
import { resetNativeStorageForTest } from '../lib/nativeStorage';
import { resetSnowfallSuppressionCountForTest } from '../lib/snowfallSurface';
import { MiniGameScreen } from '../screens/MiniGameScreen';
import { AppProvider } from '../store/AppContext';
import {
  isMinigameSurfacePresent,
  isSnowfallSuppressedSurfacePresent,
} from '../../android-web-shell/src/winter/snowfallSurface';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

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

describe('UNO Dai Chien Mobile Hub, 3-Locale Parity, Catalogs & Bridge Launch', () => {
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

  it('switches to UNO tab, toggles Party house rules, selects avatar/theme/score, renders leaderboard & history, and invokes minigame.openUno', async () => {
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
      if (url.includes('/api/minigames/guest-session')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              guestToken: 'guest-uno-tok',
              guest: { id: 'guest-u1', displayName: 'Cao Thu UNO', avatarSeed: 'UN' },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/minigames/uno/leaderboard')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              entries: [
                {
                  rank: 1,
                  playerType: 'user',
                  playerId: 'u-uno-1',
                  displayName: 'Hieu UNO',
                  eloRating: 1610,
                  matchesPlayed: 22,
                  wins: 16,
                  classicWins: 8,
                  partyWins: 5,
                  noMercyWins: 3,
                  unoCatches: 9,
                  mercyKos: 4,
                },
              ],
              total: 1,
              myEntry: {
                rank: 4,
                playerType: 'guest',
                playerId: 'guest-u1',
                displayName: 'Cao Thu UNO',
                eloRating: 1265,
                matchesPlayed: 5,
                wins: 3,
                unoCatches: 2,
                mercyKos: 1,
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/minigames/uno/history')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              matches: [
                {
                  id: 'm-uno-1',
                  roomCode: 'UNO777',
                  mode: 'no_mercy',
                  roundsPlayed: 2,
                  winnerName: 'Cao Thu UNO',
                  myRank: 1,
                  myScore: 340,
                  myEloDelta: 28,
                  won: true,
                  mercyEliminated: false,
                },
              ],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/minigames/uno/rooms') && init?.method === 'POST') {
        return Promise.resolve(new Response('{}', { status: 503 }));
      }
      return Promise.resolve(
        new Response(JSON.stringify({ entries: [], total: 0, myEntry: null }), { status: 200 }),
      );
    }) as unknown as typeof fetch;

    const { getAllByText, getByText } = render(
      <AppProvider initialLocale="vi" initialRoute={{ name: 'minigame' }}>
        <MiniGameScreen />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('UNO HD')).toBeTruthy();
    });
    fireEvent.tap(getByText('UNO HD'));

    await waitFor(() => {
      expect(getByText('Bảng Xếp Hạng UNO Đại Chiến')).toBeTruthy();
      expect(getByText('Hieu UNO')).toBeTruthy();
      expect(getByText('#UNO777 | 2 ván | Cao Thu UNO')).toBeTruthy();
    });

    // Select Party mode and verify all 7 house rules chips appear
    fireEvent.tap(getByText('Luật Nhà Party'));
    await waitFor(() => {
      expect(getByText('Cộng dồn +2')).toBeTruthy();
      expect(getByText('Cộng dồn +4')).toBeTruthy();
      expect(getByText('7 Đổi bài & 0 Xoay vòng')).toBeTruthy();
      expect(getByText('Jump-In cướp lượt')).toBeTruthy();
      expect(getByText('Rút đến khi đánh được')).toBeTruthy();
      expect(getByText('Tố cáo Wild +4')).toBeTruthy();
      expect(getByText('Bắt đánh lá vừa rút')).toBeTruthy();
    });

    // Toggle Draw Until Playable ON and pick 200 pts, 3 players, Oni chibi, Royal theme
    fireEvent.tap(getByText('Rút đến khi đánh được'));
    fireEvent.tap(getByText('3 người'));
    fireEvent.tap(getByText('200 điểm'));
    fireEvent.tap(getByText('Tiểu Quỷ Đỏ'));
    fireEvent.tap(getByText('Hoàng Gia Giải Đấu'));

    // Launch Solo AI
    fireEvent.tap(getByText('Đánh Ngay với Bot AI'));
    await waitFor(() => {
      const openCall = bridgeCalls.find((c) => c.name === 'minigame.openUno');
      expect(openCall).toBeTruthy();
      expect(openCall?.data.mode).toBe('party');
      expect(openCall?.data.maxPlayers).toBe(3);
      expect(openCall?.data.targetScore).toBe(200);
      expect(openCall?.data.avatarId).toBe('oni');
      expect(openCall?.data.tableTheme).toBe('royal');
      expect(openCall?.data.rules).toMatchObject({
        mode: 'party',
        stackDraw2: true,
        stackDraw4: true,
        sevenZeroSwap: true,
        jumpIn: true,
        drawUntilPlayable: true,
        targetScore: 200,
      });
    });

    // Verify local UNO stats persistence
    const updated = recordLocalUnoResult({
      game: 'uno',
      mode: 'no_mercy',
      won: true,
      score: 420,
      eloDelta: 30,
      unoCatches: 2,
      mercyKos: 1,
    });
    expect(updated.wins).toBe(1);
    expect(updated.noMercyWins).toBe(1);
    expect(updated.unoCatches).toBe(2);
    expect(updated.mercyKos).toBe(1);
    expect(readLocalUnoStats().eloRating).toBe(1230);
    expect(window.localStorage.getItem(MINIGAME_UNO_LOCAL_STATS_KEY)).toBeTruthy();
    expect(getAllByText('UNO Đại Chiến').length).toBeGreaterThanOrEqual(1);
  });

  it('verifies UNO catalogs, default presets, .uno-overlay snowfall suppression, and 100% 3-locale key parity', () => {
    expect(UNO_MODE_OPTIONS).toHaveLength(3);
    expect(UNO_TABLE_THEME_OPTIONS).toHaveLength(4);
    expect(UNO_AVATAR_OPTIONS).toHaveLength(6);
    expect(UNO_DEFAULT_RULES.classic.wild4Challenge).toBe(true);
    expect(UNO_DEFAULT_RULES.no_mercy.mercyLimit).toBe(25);
    expect(UNO_DEFAULT_RULES.no_mercy.crossTierStacking).toBe(true);

    const root = document.createElement('div');
    const ov = document.createElement('div');
    ov.className = 'uno-overlay';
    root.appendChild(ov);
    expect(isMinigameSurfacePresent(root)).toBe(true);
    expect(isSnowfallSuppressedSurfacePresent(root)).toBe(true);

    const viJson = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/vi.json'), 'utf8'),
    ) as { minigame: { uno: Record<string, string> } };
    const enJson = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/en.json'), 'utf8'),
    ) as { minigame: { uno: Record<string, string> } };
    const jaJson = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/ja.json'), 'utf8'),
    ) as { minigame: { uno: Record<string, string> } };
    expect(Object.keys(viJson.minigame.uno).sort()).toEqual(
      Object.keys(enJson.minigame.uno).sort(),
    );
    expect(Object.keys(jaJson.minigame.uno).sort()).toEqual(
      Object.keys(enJson.minigame.uno).sort(),
    );
  });
});
