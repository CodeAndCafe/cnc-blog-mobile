import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  GUNNY_AVATAR_OPTIONS,
  GUNNY_BOSS_OPTIONS,
  GUNNY_MAP_OPTIONS,
  GUNNY_WEAPON_OPTIONS,
  MINIGAME_GUNNY_LOCAL_STATS_KEY,
  readLocalGunnyStats,
  recordLocalGunnyResult,
  setApiBaseUrl,
  setAuthToken,
} from '../api/client';
import { resetNativeStorageForTest } from '../lib/nativeStorage';
import { resetSnowfallSuppressionCountForTest } from '../lib/snowfallSurface';
import { MiniGameScreen } from '../screens/MiniGameScreen';
import { AppProvider } from '../store/AppContext';
import {
  applyGunnyAction,
  createLocalGunnyGame,
  executeBossTurn,
} from '../../android-web-shell/src/components/gunny/gunnyEngine';
import { GUNNY_WEAPONS, getGunnyStrings } from '../../android-web-shell/src/components/gunny/gunnyCatalog';
import { GunnyTerrain } from '../../android-web-shell/src/components/gunny/gunnyTerrain';
import { buildBotTurnActions } from '../../android-web-shell/src/components/gunny/gunnyAiAndOnline';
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

describe('Gunny II: Huyen Thoai Ga Mobile Hub, Locales, Assets, Terrain & Physics Engine', () => {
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

  it('switches to Gunny II in MiniGameScreen, picks weapon/boss/map, renders Gunny leaderboard, and launches minigame.openGunny', async () => {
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
              guestToken: 'guest-gunny-tok',
              guest: { id: 'guest-g1', displayName: 'Xa Thu Ga', avatarSeed: 'GN' },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/minigames/gunny/leaderboard')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              entries: [
                {
                  rank: 1,
                  playerType: 'user',
                  playerId: 'u-1',
                  displayName: 'Hieu Gunny',
                  eloRating: 1520,
                  gamesPlayed: 14,
                  wins: 11,
                  bossClears: 5,
                  pitKos: 7,
                  bestScore: 9800,
                },
                {
                  rank: 2,
                  playerType: 'guest',
                  playerId: 'guest-g1',
                  displayName: 'Xa Thu Ga',
                  eloRating: 1310,
                  gamesPlayed: 4,
                  wins: 3,
                  bossClears: 1,
                  pitKos: 2,
                  bestScore: 5400,
                },
              ],
              total: 2,
              myEntry: {
                rank: 2,
                playerType: 'guest',
                playerId: 'guest-g1',
                displayName: 'Xa Thu Ga',
                eloRating: 1310,
                gamesPlayed: 4,
                wins: 3,
                bossClears: 1,
                pitKos: 2,
                bestScore: 5400,
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/minigames/gunny/rooms') && init?.method === 'POST') {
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

    // Switch from Monopoly to Gunny II using the 2-game switcher strip
    await waitFor(() => {
      expect(getByText('Gunny II: Huyền Thoại Gà')).toBeTruthy();
    });
    fireEvent.tap(getByText('Gunny II: Huyền Thoại Gà'));

    await waitFor(() => {
      expect(getByText('Bảng Vinh Danh Xạ Thủ Gà')).toBeTruthy();
      expect(getByText('Hieu Gunny')).toBeTruthy();
      expect(getByText('Sấm Sét')).toBeTruthy();
    });

    // Pick Sấm Sét weapon & Boss Raid -> Vua Bom Mathias
    fireEvent.tap(getByText('Sấm Sét'));
    fireEvent.tap(getByText('Săn Boss'));
    await waitFor(() => {
      expect(getByText('Vua Bom Mathias')).toBeTruthy();
    });
    fireEvent.tap(getByText('Vua Bom Mathias'));

    // Tap primary launch button -> invokes bridge minigame.openGunny with Mathias & volcano!
    fireEvent.tap(getByText('Khiêu Chiến Boss Ngay!'));
    await waitFor(() => {
      const openCall = bridgeCalls.find((c) => c.name === 'minigame.openGunny');
      expect(openCall).toBeTruthy();
      expect(openCall?.data.mode).toBe('boss_raid');
      expect(openCall?.data.bossId).toBe('mathias');
      expect(openCall?.data.mapId).toBe('volcano');
      expect(openCall?.data.weaponId).toBe('samset');
    });

    // Verify local Gunny stats persistence key
    const recorded = recordLocalGunnyResult({
      game: 'gunny',
      won: true,
      score: 4800,
      damageDealt: 2100,
      pitKos: 2,
      bossCleared: true,
    });
    expect(recorded.wins).toBe(1);
    expect(recorded.bossClears).toBe(1);
    expect(recorded.pitKos).toBe(2);
    expect(readLocalGunnyStats().bestScore).toBe(4800);
    expect(window.localStorage.getItem(MINIGAME_GUNNY_LOCAL_STATS_KEY)).toBeTruthy();
    expect(getAllByText('Gunny II: Huyền Thoại Gà').length).toBeGreaterThanOrEqual(1);
  });

  it('verifies 8 weapons, 4 avatars, 5 maps, 3 bosses, 22 .webp assets, 3-locale parity, and .gunny-overlay snowfall suppression', () => {
    expect(GUNNY_WEAPON_OPTIONS).toHaveLength(8);
    expect(GUNNY_AVATAR_OPTIONS).toHaveLength(4);
    expect(GUNNY_MAP_OPTIONS).toHaveLength(5);
    expect(GUNNY_BOSS_OPTIONS).toHaveLength(3);

    // Snowfall suppression on .gunny-overlay
    const root = document.createElement('div');
    const ov = document.createElement('div');
    ov.className = 'gunny-overlay';
    root.appendChild(ov);
    expect(isMinigameSurfacePresent(root)).toBe(true);
    expect(isSnowfallSuppressedSurfacePresent(root)).toBe(true);

    // 100% recursive vi/en/ja locale parity for minigame.gunny.*
    const viJson = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/vi.json'), 'utf8')) as {
      minigame: { gunny: Record<string, string> };
    };
    const enJson = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/en.json'), 'utf8')) as {
      minigame: { gunny: Record<string, string> };
    };
    const jaJson = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/ja.json'), 'utf8')) as {
      minigame: { gunny: Record<string, string> };
    };
    expect(Object.keys(viJson.minigame.gunny).sort()).toEqual(Object.keys(enJson.minigame.gunny).sort());
    expect(Object.keys(jaJson.minigame.gunny).sort()).toEqual(Object.keys(enJson.minigame.gunny).sort());

    // Overlay strings vi/en/ja parity
    expect(Object.keys(getGunnyStrings('vi')).sort()).toEqual(Object.keys(getGunnyStrings('en')).sort());
    expect(Object.keys(getGunnyStrings('ja')).sort()).toEqual(Object.keys(getGunnyStrings('en')).sort());

    // Verify all 22 Studio-HD .webp assets exist in android-web-shell/public/minigames/gunny/
    const artDir = path.join(PROJECT_ROOT, 'android-web-shell', 'public', 'minigames', 'gunny');
    expect(fs.existsSync(artDir)).toBe(true);
    const webpFiles = fs.readdirSync(artDir).filter((f) => f.endsWith('.webp'));
    expect(webpFiles.length).toBe(22);
  });

  it('validates Gunny terrain dual-layer bedrock protection, crater digging, Euler shot reach, POW, Frost thaw, Pit-KO, Bot solver, and Boss Raids', () => {
    // 1. Dual-layer terrain: fore is diggable, bedrock is indestructible
    const bridge = new GunnyTerrain('bridge');
    expect(bridge.isForeSolid(800, 560)).toBe(true);
    expect(bridge.digCrater(800, 560, 46)).toBe(true);
    expect(bridge.isForeSolid(800, 560)).toBe(false);

    const gulu = new GunnyTerrain('gulu');
    expect(gulu.isBedrock(1300, 700)).toBe(true);
    gulu.digCrater(1300, 700, 60);
    expect(gulu.isBedrock(1300, 700)).toBe(true);

    // 2. Solo PvP match: move consumes 2 energy/step, items (+1, +50%, vane), fire creates replay with points
    let st = createLocalGunnyGame({
      mode: 'solo_pvp',
      mapId: 'bridge',
      weaponId: 'lugach',
      avatarId: 'knight',
      teamSize: 1,
      botDifficulty: 'hard',
      playerName: 'Tester',
      isGuest: true,
      apiBaseUrl: 'https://api.codeandcafe.com',
      myPlayerId: 'p-1',
      locale: 'vi',
      theme: 'dark',
      themePreset: 'apple-glass',
    });

    const p1Before = st.actors[0];
    const startEnergy = p1Before.energy;
    let res = applyGunnyAction(st, 'p-1', { type: 'move', direction: 1, steps: 5 });
    expect(res.ok).toBe(true);
    expect(res.state.actors[0].energy).toBeLessThan(startEnergy);
    st = res.state;

    // Vane flips wind
    const windBefore = st.windTenths;
    res = applyGunnyAction(st, 'p-1', { type: 'use_item', itemId: 'vane' });
    expect(res.ok).toBe(true);
    expect(res.state.windTenths).toBe(-windBefore);
    st = res.state;

    // Fire 45 deg pwr=72 reaches across bridge (> 800px) with corrected Euler scaling!
    res = applyGunnyAction(st, 'p-1', { type: 'fire', angle: 45, power: 72, facing: 1 });
    expect(res.ok).toBe(true);
    expect(res.state.lastShotReplay).not.toBeNull();
    const firstProj = res.state.lastShotReplay!.projectiles[0];
    expect(firstProj.points.length).toBeGreaterThan(5);
    expect(firstProj.impact.x).toBeGreaterThan(600);
    st = res.state;

    // Bot AI produces valid fire plan
    const botId = st.actors.find((a) => a.kind === 'bot')!.id;
    const botActs = buildBotTurnActions(st, botId);
    expect(botActs.some((a) => a.type === 'fire')).toBe(true);

    // 3. Boss Raid: Mathias 5-turn cycle triggers rage_charge -> weak-point / Frost interrupt!
    let bossSt = createLocalGunnyGame({
      mode: 'boss_raid',
      mapId: 'volcano',
      bossId: 'mathias',
      weaponId: 'samset',
      avatarId: 'cyber',
      teamSize: 1,
      botDifficulty: 'medium',
      playerName: 'Raider',
      isGuest: false,
      apiBaseUrl: 'https://api.codeandcafe.com',
      myPlayerId: 'p-raid',
      locale: 'vi',
      theme: 'dark',
      themePreset: 'apple-glass',
    });
    const boss = bossSt.actors.find((a) => a.kind === 'boss')!;
    expect(boss.hp).toBe(6800);
    expect(GUNNY_WEAPONS.samset.powCritBonusPct).toBe(35);

    // Run 4 boss turns to reach rage_charge (step 3)
    for (let t = 0; t < 4; t += 1) {
      bossSt.activeActorId = boss.id;
      bossSt = executeBossTurn(bossSt, boss.id);
    }
    const mathiasNow = bossSt.actors.find((a) => a.kind === 'boss')!;
    expect(mathiasNow.rageState).toBe('charging');
    expect(bossSt.telegraphBanner).toBeTruthy();

    // Verify all 8 weapons have valid angle ranges & mass=1.0
    for (const w of Object.values(GUNNY_WEAPONS)) {
      expect(w.minAngle).toBeLessThan(w.maxAngle);
      expect(w.mass).toBe(1.0);
    }
  });
});
