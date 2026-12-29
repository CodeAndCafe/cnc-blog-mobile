import { GUNNY_WEAPONS } from './gunnyCatalog';
import { getLaunchSpeed, getWorldLaunchAngleDeg, simulateProjectile } from './gunnyPhysics';
import { rebuildTerrainFromState } from './gunnyTerrain';
import {
  GUNNY_WORLD,
  type BotDifficulty,
  type GunnyAction,
  type GunnyActor,
  type GunnyGameState,
  type GunnyLaunchConfig,
  type ItemId,
} from './gunnyTypes';

/** Wind-aware ballistic solver evaluating candidate angles & speeds against live destructible terrain. */
export function solveBotShot(
  state: GunnyGameState,
  bot: GunnyActor,
  target: GunnyActor,
  diff: BotDifficulty,
): { angle: number; power: number; facing: -1 | 1; items: ItemId[]; usePow: boolean } {
  const weapon = GUNNY_WEAPONS[bot.weaponId];
  const terrain = rebuildTerrainFromState(state.mapId, state.craters);
  const facing: -1 | 1 = target.x >= bot.x ? 1 : -1;

  // Target aim point (aim for Mathias weak-point during rage charge!)
  const aimX =
    target.bossId === 'mathias' && target.rageState === 'charging'
      ? target.x + (target.facing === -1 ? -44 : 14)
      : target.x;
  const aimY =
    target.bossId === 'mathias' && target.rageState === 'charging'
      ? target.y - target.hitboxHeight - 40
      : target.y - target.hitboxHeight * 0.45;

  // Candidate angles: test mid arcs + high-angle lobs for obstacle clearance
  const candidateAngles: number[] = [];
  const stepA = diff === 'easy' ? 12 : diff === 'medium' ? 8 : 6;
  for (let a = weapon.minAngle; a <= weapon.maxAngle; a += stepA) {
    candidateAngles.push(a);
  }
  if (!candidateAngles.includes(weapon.maxAngle)) {
    candidateAngles.push(weapon.maxAngle);
  }

  let bestDist = Number.POSITIVE_INFINITY;
  let bestAngle = Math.round((weapon.minAngle + weapon.maxAngle) / 2);
  let bestPower = 55;

  // Easy bot under-compensates wind; Hard bot uses exact wind
  const windCompFactor = diff === 'easy' ? 0.45 : diff === 'medium' ? 0.85 : 1.0;
  const simState: GunnyGameState = {
    ...state,
    windTenths: Math.round(state.windTenths * windCompFactor),
  };

  for (const ang of candidateAngles) {
    const worldAngle = getWorldLaunchAngleDeg(ang, facing);
    for (let pwr = 18; pwr <= 98; pwr += 6) {
      const res = simulateProjectile({
        state: simState,
        terrain,
        shooter: { ...bot, facing },
        weapon,
        speed: getLaunchSpeed(pwr),
        worldAngleDeg: worldAngle,
        ballIndex: 0,
        delayMs: 0,
        ballStyle: 'normal',
        isPow: false,
        isFly: false,
        isFrost: false,
        controlBall: false,
        ignoreArmor: false,
        damagePlus: 1,
        shootMinus: 1,
        dryRun: true,
      });
      const dist = Math.hypot(res.impact.x - aimX, res.impact.y - aimY);
      if (dist < bestDist) {
        bestDist = dist;
        bestAngle = ang;
        bestPower = pwr;
      }
    }
  }

  // Refine power +-5 in 1-unit steps around best candidate
  const refineWorld = getWorldLaunchAngleDeg(bestAngle, facing);
  for (let pwr = Math.max(10, bestPower - 5); pwr <= Math.min(100, bestPower + 5); pwr += 1) {
    const res = simulateProjectile({
      state: simState,
      terrain,
      shooter: { ...bot, facing },
      weapon,
      speed: getLaunchSpeed(pwr),
      worldAngleDeg: refineWorld,
      ballIndex: 0,
      delayMs: 0,
      ballStyle: 'normal',
      isPow: false,
      isFly: false,
      isFrost: false,
      controlBall: false,
      ignoreArmor: false,
      damagePlus: 1,
      shootMinus: 1,
      dryRun: true,
    });
    const dist = Math.hypot(res.impact.x - aimX, res.impact.y - aimY);
    if (dist < bestDist) {
      bestDist = dist;
      bestPower = pwr;
    }
  }

  // Difficulty scatter
  const scatter = diff === 'easy' ? 7 : diff === 'medium' ? 3 : 0.8;
  const jitter = ((state.turnNumber * 17 + Math.round(bot.x)) % 11 - 5) / 5;
  const finalPower = Math.max(10, Math.min(100, Math.round(bestPower + jitter * scatter)));

  // Tactical item selection
  const items: ItemId[] = [];
  let remEnergy = bot.energy;
  const usePow = bot.dander >= GUNNY_WORLD.MAX_DANDER && diff !== 'easy';

  if (bot.status.sealTurns <= 0) {
    if (bot.hp < bot.maxHp * 0.42 && (bot.itemCharges.heal ?? 0) > 0 && remEnergy >= 85) {
      items.push('heal');
      remEnergy -= 85;
    }
    const groundInfo = terrain.measureGroundDepth(target.x, target.y);
    const wantsBury = !groundInfo.hitsBedrock && groundInfo.totalDepth > 0 && groundInfo.totalDepth <= 115;

    if (diff === 'hard' && !usePow && wantsBury && remEnergy >= 110) {
      items.push('triple');
      remEnergy -= 110;
      if (remEnergy >= 65) {
        items.push('add_one');
        remEnergy -= 65;
      }
    } else if (diff === 'hard' && !usePow && remEnergy >= 110) {
      items.push('add_two');
      remEnergy -= 110;
      if (remEnergy >= 85) {
        items.push('dmg_50');
        remEnergy -= 85;
      }
    } else if (diff === 'medium' && !usePow && remEnergy >= 65) {
      items.push('add_one');
      remEnergy -= 65;
      if (remEnergy >= 55) {
        items.push('dmg_20');
        remEnergy -= 55;
      }
    }
  }

  return { angle: bestAngle, power: finalPower, facing, items, usePow };
}

export function buildBotTurnActions(state: GunnyGameState, botId: string): GunnyAction[] {
  const bot = state.actors.find((a) => a.id === botId && a.alive);
  if (!bot) return [{ type: 'skip' }];

  const enemies = state.actors.filter((a) => a.alive && a.team !== bot.team && a.status.stealthTurns <= 0);
  const pool = enemies.length > 0 ? enemies : state.actors.filter((a) => a.alive && a.team !== bot.team);
  if (pool.length === 0) return [{ type: 'skip' }];

  // Prioritize low-HP targets (<25%) like BaseGunnyII MonstrousHumanoid
  pool.sort((a, b) => {
    const lowA = a.hp / a.maxHp < 0.25 ? 0 : 1;
    const lowB = b.hp / b.maxHp < 0.25 ? 0 : 1;
    if (lowA !== lowB) return lowA - lowB;
    return Math.abs(a.x - bot.x) - Math.abs(b.x - bot.x);
  });

  const target = pool[0];
  const diff: BotDifficulty = bot.botDifficulty ?? 'medium';
  const plan = solveBotShot(state, bot, target, diff);
  const actions: GunnyAction[] = [];

  for (const itemId of plan.items) {
    actions.push({ type: 'use_item', itemId });
  }
  if (plan.usePow) {
    actions.push({ type: 'toggle_pow' });
  }
  actions.push({
    type: 'fire',
    angle: plan.angle,
    power: plan.power,
    facing: plan.facing,
    turnSecondsUsed: 4,
  });
  return actions;
}

// ---------------------------------------------------------------------------
// Online REST & SSE Sync Client (/api/minigames/gunny/rooms/{id}...)
// ---------------------------------------------------------------------------
function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
}

function asNum(v: unknown, fb = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fb;
}

function asStr(v: unknown, fb = ''): string {
  return typeof v === 'string' ? v : fb;
}

export function normalizeServerGunnyState(raw: unknown): GunnyGameState | null {
  const root = asRecord(raw);
  if (!root) return null;
  const room = asRecord(root.room);
  const st = asRecord(room?.gameState) ?? asRecord(root.gameState) ?? root;
  if (!Array.isArray(st.actors) || st.actors.length === 0) return null;

  const actors: GunnyActor[] = st.actors
    .map((entry): GunnyActor | null => {
      const a = asRecord(entry);
      if (!a) return null;
      const stObj = asRecord(a.statuses) ?? asRecord(a.status);
      const tbObj = asRecord(a.turnBuffs);
      const weaponId = asStr(a.weaponId, 'lugach') as GunnyActor['weaponId'];
      const wSpec = GUNNY_WEAPONS[weaponId] ?? GUNNY_WEAPONS.lugach;
      const rawKind = asStr(a.kind || a.playerType, 'player');
      const kind: GunnyActor['kind'] =
        rawKind === 'boss' || rawKind === 'minion' || rawKind === 'bot' ? rawKind : 'player';
      const ballMode = asStr(tbObj?.ballMode ?? a.turnSpecialBall, 'normal');
      return {
        id: asStr(a.id),
        name: asStr(a.name || a.displayName, 'Gunner'),
        kind,
        team: a.team === 2 ? 2 : 1,
        alive: a.alive !== false,
        koReason: a.koReason === 'abyss' || a.koReason === 'damage' ? a.koReason : null,
        x: asNum(a.x, 240),
        y: asNum(a.y, 500),
        facing: a.facing === -1 ? -1 : 1,
        angle: asNum(a.angle, 45),
        hp: asNum(a.hp, 1650),
        maxHp: Math.max(1, asNum(a.maxHp, 1650)),
        energy: asNum(a.energy, 240),
        maxEnergy: Math.max(1, asNum(a.maxEnergy, 240)),
        dander: asNum(a.dander, 0),
        delay: asNum(a.delay, 0),
        grade: asNum(a.grade, 15),
        baseDamage: asNum(a.baseDamage, wSpec.baseDamage),
        baseGuard: asNum(a.baseGuard, 95),
        attack: asNum(a.attack, 120 + wSpec.atkBonus),
        defence: asNum(a.defence, 90 + wSpec.defBonus),
        agility: asNum(a.agility, 110 + wSpec.agiBonus),
        lucky: asNum(a.lucky, 100 + wSpec.lukBonus),
        weaponId: wSpec.id,
        avatarId: asStr(a.avatarId, 'knight') as GunnyActor['avatarId'],
        bossId: (asStr(a.bossId) || undefined) as GunnyActor['bossId'],
        minionKind: (asStr(a.minionKind) || undefined) as GunnyActor['minionKind'],
        bossCycleIndex: asNum(a.bossCycleIndex, 0),
        rageState: asStr(a.bossRageState || a.rageState, 'idle') as GunnyActor['rageState'],
        rageDamageTaken: asNum(a.bossRageDamageTaken ?? a.rageDamageTaken, 0),
        hitboxHalfW: asNum(a.hitboxHalfW, kind === 'boss' ? 50 : 18),
        hitboxHeight: asNum(a.hitboxHeight, kind === 'boss' ? 120 : 38),
        status: {
          frozenTurns: asNum(stObj?.frozenTurns, 0),
          stealthTurns: asNum(stObj?.hideTurns ?? stObj?.stealthTurns, 0),
          noHoleTurns: asNum(stObj?.noHoleTurns, 0),
          burnTurns: asNum(stObj?.burnTurns, 0),
          burnDamage: asNum(stObj?.burnDamage, 95),
          sealTurns: asNum(stObj?.sealTurns, 0),
          fatigueTurns: asNum(stObj?.fatigueTurns, 0),
        },
        flyCooldown: asNum(a.flyCooldown, 0),
        itemCharges: (asRecord(a.itemCharges) as Partial<Record<ItemId, number>>) ?? {
          frost: 2,
          heal: 2,
          hide: 2,
          guide: 2,
          pierce: 2,
          no_hole: 2,
          vane: 2,
        },
        turnItemsUsed: Array.isArray(tbObj?.usedItems)
          ? (tbObj.usedItems as ItemId[])
          : Array.isArray(a.turnItemsUsed)
            ? (a.turnItemsUsed as ItemId[])
            : [],
        turnShootCount: asNum(tbObj?.shootCount ?? a.turnShootCount, 1),
        turnBallCount: asNum(tbObj?.ballCount ?? a.turnBallCount, 1),
        turnDamagePlus: asNum(tbObj?.damagePlus ?? a.turnDamagePlus, 1),
        turnShootMinus: asNum(tbObj?.shootMinus ?? a.turnShootMinus, 1),
        turnControlBall: Boolean(tbObj?.controlBall ?? a.turnControlBall),
        turnIgnoreArmor: Boolean(tbObj?.ignoreArmor ?? a.turnIgnoreArmor),
        turnPowActive: Boolean(a.powActive ?? a.turnPowActive ?? ballMode === 'pow'),
        turnSpecialBall:
          ballMode === 'fly' || ballMode === 'frost' ? ballMode : 'normal',
        damageDealt: asNum(a.damageDealt, 0),
        kills: asNum(a.kills, 0),
        pitKos: asNum(a.pitKos, 0),
        bestHit: asNum(a.bestHit, 0),
      };
    })
    .filter((a): a is GunnyActor => a !== null);

  if (actors.length === 0) return null;

  const rawWindTenths =
    typeof st.windTenths === 'number'
      ? st.windTenths
      : typeof st.wind === 'number'
        ? Math.round(st.wind * 10)
        : 0;

  return {
    matchId: asStr(st.matchId, 'gunny-online'),
    mode: asStr(st.mode, 'online_pvp') as GunnyGameState['mode'],
    mapId: asStr(st.mapId, 'bridge') as GunnyGameState['mapId'],
    bossId: (asStr(st.bossId) || null) as GunnyGameState['bossId'],
    terrainSeed: asNum(st.terrainSeed, 1),
    phase: st.phase === 'finished' ? 'finished' : 'playing',
    turnNumber: asNum(st.turnNumber, 1),
    activeActorId: asStr(st.activeActorId, actors[0].id),
    windTenths: rawWindTenths,
    nextWindTenths: asNum(st.nextWindTenths, rawWindTenths),
    actors,
    craters: Array.isArray(st.craters) ? (st.craters as GunnyGameState['craters']) : [],
    crystalWalls: Array.isArray(st.crystalWalls)
      ? (st.crystalWalls as GunnyGameState['crystalWalls'])
      : [],
    lastShotReplay: (asRecord(st.lastShotReplay) as GunnyGameState['lastShotReplay']) ?? null,
    telegraphBanner: asStr(st.bossBannerAlert || st.telegraphBanner) || null,
    winnerTeam: st.winnerTeam === 1 ? 1 : st.winnerTeam === 2 ? 2 : null,
    bossCleared: Boolean(
      st.bossCleared ||
        (st.bossId && st.phase === 'finished' && st.winnerTeam === 1),
    ),
    version: asNum(st.version, asNum(st.turnNumber, 1)),
    rngState: asNum(st.rngState, 1337),
  };
}

function buildAuthHeaders(config: GunnyLaunchConfig): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (config.accessToken) headers.Authorization = `Bearer ${config.accessToken}`;
  if (config.guestToken) headers['X-Guest-Token'] = config.guestToken;
  return headers;
}

export async function postGunnyOnlineAction(
  config: GunnyLaunchConfig,
  action: GunnyAction,
): Promise<GunnyGameState | null> {
  if (!config.roomId || !config.apiBaseUrl) return null;
  const res = await fetch(
    `${config.apiBaseUrl}/api/minigames/gunny/rooms/${encodeURIComponent(config.roomId)}/action`,
    {
      method: 'POST',
      headers: buildAuthHeaders(config),
      body: JSON.stringify(action),
    },
  );
  if (!res.ok) throw new Error(`gunny_action_http_${res.status}`);
  const data = (await res.json()) as unknown;
  return normalizeServerGunnyState(data);
}

export async function postGunnyStepAi(config: GunnyLaunchConfig): Promise<GunnyGameState | null> {
  if (!config.roomId || !config.apiBaseUrl) return null;
  const res = await fetch(
    `${config.apiBaseUrl}/api/minigames/gunny/rooms/${encodeURIComponent(config.roomId)}/step-ai`,
    {
      method: 'POST',
      headers: buildAuthHeaders(config),
      body: '{}',
    },
  );
  if (!res.ok) return null;
  const data = (await res.json()) as unknown;
  return normalizeServerGunnyState(data);
}

export async function fetchGunnyRoomSnapshot(
  config: GunnyLaunchConfig,
): Promise<GunnyGameState | null> {
  if (!config.roomId || !config.apiBaseUrl) return null;
  const res = await fetch(
    `${config.apiBaseUrl}/api/minigames/gunny/rooms/${encodeURIComponent(config.roomId)}`,
    {
      method: 'GET',
      headers: buildAuthHeaders(config),
    },
  );
  if (!res.ok) return null;
  const data = (await res.json()) as unknown;
  return normalizeServerGunnyState(data);
}

export async function postGunnyLeaveRoom(config: GunnyLaunchConfig): Promise<void> {
  if (!config.roomId || !config.apiBaseUrl) return;
  try {
    await fetch(
      `${config.apiBaseUrl}/api/minigames/gunny/rooms/${encodeURIComponent(config.roomId)}/leave`,
      {
        method: 'POST',
        headers: buildAuthHeaders(config),
        body: '{}',
      },
    );
  } catch {
    // Non-fatal leave error
  }
}

export function subscribeGunnyRoomStream(
  config: GunnyLaunchConfig,
  onState: (state: GunnyGameState) => void,
): () => void {
  if (!config.roomId || !config.apiBaseUrl || typeof EventSource !== 'function') {
    return () => {};
  }
  const qs = new URLSearchParams();
  if (config.accessToken) qs.set('token', config.accessToken);
  if (config.guestToken) qs.set('guestToken', config.guestToken);
  const query = qs.toString();
  const url = `${config.apiBaseUrl}/api/minigames/gunny/rooms/${encodeURIComponent(config.roomId)}/stream${query ? `?${query}` : ''}`;

  let closed = false;
  let es: EventSource | null = null;
  const handleData = (evt: MessageEvent) => {
    if (closed) return;
    try {
      const parsed = JSON.parse(String(evt.data ?? '{}')) as unknown;
      const next = normalizeServerGunnyState(parsed);
      if (next) onState(next);
    } catch {
      // Ignore malformed SSE packet
    }
  };
  const handleResync = (evt: MessageEvent) => {
    if (closed) return;
    try {
      const parsed = JSON.parse(String(evt.data ?? '{}')) as unknown;
      const next = normalizeServerGunnyState(parsed);
      if (next) {
        onState(next);
        return;
      }
    } catch {
      // Fallback to snapshot fetch
    }
    void fetchGunnyRoomSnapshot(config).then((snap) => {
      if (!closed && snap) onState(snap);
    });
  };

  try {
    es = new EventSource(url);
    es.addEventListener('connected', handleData);
    es.addEventListener('state_update', handleData);
    es.addEventListener('resync', handleResync);
  } catch {
    es = null;
  }

  return () => {
    closed = true;
    try {
      es?.close();
    } catch {
      // Ignore teardown errors
    }
  };
}
