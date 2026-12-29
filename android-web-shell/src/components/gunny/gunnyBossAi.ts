import { GUNNY_BOSSES, GUNNY_WEAPONS } from './gunnyCatalog';
import {
  advanceTurnQueue,
  buildGunnerActor,
  checkMatchEnd,
  cloneGunnyState,
} from './gunnyEngine';
import {
  getLaunchSpeed,
  getWorldLaunchAngleDeg,
  nextDeterministicRand,
  simulateProjectile,
} from './gunnyPhysics';
import { type GunnyTerrain, rebuildTerrainFromState } from './gunnyTerrain';
import type {
  GunnyBossEvent,
  GunnyGameState,
  GunnyReplayProjectile,
} from './gunnyTypes';

/** Executes authentic BaseGunnyII Boss Raid cycles (Ant Queen, Gulu King, Bomb King Mathias) + Minions. */
export function executeBossTurn(
  prevState: GunnyGameState,
  bossIdActor: string,
  existingTerrain?: GunnyTerrain,
): GunnyGameState {
  if (prevState.phase === 'finished') return prevState;
  const state = cloneGunnyState(prevState);
  const boss = state.actors.find((a) => a.id === bossIdActor && a.kind === 'boss' && a.alive);
  if (!boss || !boss.bossId) return prevState;

  const terrain = existingTerrain ?? rebuildTerrainFromState(state.mapId, state.craters);
  const players = state.actors.filter((a) => a.alive && a.team === 1);
  if (players.length === 0) {
    checkMatchEnd(state);
    return state;
  }

  const bossSpec = GUNNY_BOSSES[boss.bossId];
  const projectiles: GunnyReplayProjectile[] = [];
  const bossEvents: GunnyBossEvent[] = [];
  const cycle = boss.bossCycleIndex ?? 0;
  const target = players[Math.floor(nextDeterministicRand(state) * players.length)];
  const weapon = GUNNY_WEAPONS.phao;
  state.telegraphBanner = null;

  // Step active minions first (Bomblings march & explode, Worker Ants / Guards chip)
  for (const m of state.actors) {
    if (!m.alive || m.kind !== 'minion') continue;
    const nearestPlayer = [...players].sort((a, b) => Math.abs(a.x - m.x) - Math.abs(b.x - m.x))[0];
    if (!nearestPlayer) continue;
    const dir: -1 | 1 = nearestPlayer.x < m.x ? -1 : 1;
    m.facing = dir;
    for (let s = 0; s < 22; s += 1) {
      const step = terrain.stepWalk(m.x, m.y, dir);
      if (!step.moved || step.fellToAbyss) break;
      m.x = step.x;
      m.y = step.y;
    }
    if (Math.abs(nearestPlayer.x - m.x) <= 110) {
      const dmg = m.minionKind === 'bombling' ? 320 : 120;
      nearestPlayer.hp = Math.max(0, nearestPlayer.hp - dmg);
      if (nearestPlayer.hp <= 0) {
        nearestPlayer.alive = false;
        nearestPlayer.koReason = 'damage';
      }
      if (m.minionKind === 'bombling') {
        m.hp = 0;
        m.alive = false;
        bossEvents.push({
          kind: 'bombling_explode',
          label: 'Bombling tự sát phát nổ!',
          x: m.x,
          y: m.y,
          damage: dmg,
          targetIds: [nearestPlayer.id],
        });
      }
    }
  }

  // Anti-cheese proximity punish slam!
  const closePlayer = players.find((p) =>
    boss.bossId === 'ant_queen' ? p.x > 1140 : Math.abs(p.x - boss.x) < 160,
  );
  if (closePlayer) {
    const slamDmg = 520;
    closePlayer.hp = Math.max(0, closePlayer.hp - slamDmg);
    if (closePlayer.hp <= 0) {
      closePlayer.alive = false;
      closePlayer.koReason = 'damage';
    }
    bossEvents.push({
      kind: 'quake',
      label: `${boss.name} đập cận chiến (-${slamDmg} HP)!`,
      x: closePlayer.x,
      y: closePlayer.y,
      damage: slamDmg,
      targetIds: [closePlayer.id],
    });
  } else if (boss.bossId === 'ant_queen') {
    const step = cycle % 3;
    if (step === 0) {
      const activeMinions = state.actors.filter((a) => a.alive && a.kind === 'minion').length;
      const toSpawn = Math.min(2, 4 - activeMinions);
      for (let i = 0; i < toSpawn; i += 1) {
        const sx = 980 + i * 90;
        const sy = terrain.findGroundY(sx, 360) ?? 610;
        state.actors.push({
          ...buildGunnerActor({
            id: `minion-ant-${state.turnNumber}-${i}`,
            name: 'Kiến Thợ',
            kind: 'bot',
            team: 2,
            weaponId: 'lugach',
            avatarId: 'knight',
            x: sx,
            y: sy,
            facing: -1,
            initialDelay: 9999,
          }),
          kind: 'minion',
          minionKind: 'worker_ant',
          hp: bossSpec.minionHp,
          maxHp: bossSpec.minionHp,
        });
      }
      bossEvents.push({ kind: 'summon', label: 'Kiến Chúa triệu hồi Kiến Thợ!', x: boss.x, y: boss.y });
    } else if (step === 1) {
      const dx = Math.abs(boss.x - target.x);
      const estPower = Math.max(25, Math.min(92, Math.round(dx / 13.5)));
      for (let i = 0; i < 2; i += 1) {
        projectiles.push(
          simulateProjectile({
            state,
            terrain,
            shooter: boss,
            weapon,
            speed: getLaunchSpeed(estPower + (i === 0 ? -3 : 4)),
            worldAngleDeg: getWorldLaunchAngleDeg(52, -1),
            ballIndex: i,
            delayMs: i * 260,
            ballStyle: 'acid',
            isPow: false,
            isFly: false,
            isFrost: false,
            controlBall: false,
            ignoreArmor: false,
            damagePlus: 0.9,
            shootMinus: 1,
            overrideCraterRadius: 24,
            overrideBlastRadius: 62,
          }),
        );
      }
    } else {
      boss.hp = Math.min(boss.maxHp, boss.hp + 280);
      bossEvents.push({ kind: 'heal', label: 'Kiến Chúa hồi phục +280 HP!', x: boss.x, y: boss.y });
    }
    boss.bossCycleIndex = cycle + 1;
  } else if (boss.bossId === 'gulu_king') {
    const step = cycle % 4;
    if (step === 0) {
      state.crystalWalls = [];
      for (const p of players) {
        p.hp = Math.max(0, p.hp - 165);
        if (p.hp <= 0) {
          p.alive = false;
          p.koReason = 'damage';
        }
      }
      bossEvents.push({
        kind: 'quake',
        label: 'Vua Gà Gulu tung Địa Chấn Hoàng Gia!',
        x: boss.x,
        y: boss.y,
        damage: 165,
        targetIds: players.map((p) => p.id),
      });
    } else if (step === 1) {
      const dx = Math.abs(boss.x - target.x);
      const estPower = Math.max(25, Math.min(92, Math.round(dx / 13.8)));
      projectiles.push(
        simulateProjectile({
          state,
          terrain,
          shooter: boss,
          weapon,
          speed: getLaunchSpeed(estPower),
          worldAngleDeg: getWorldLaunchAngleDeg(48, -1),
          ballIndex: 0,
          delayMs: 0,
          ballStyle: 'frost',
          isPow: false,
          isFly: false,
          isFrost: true,
          controlBall: true,
          ignoreArmor: false,
          damagePlus: 1,
          shootMinus: 1,
        }),
      );
      const wallX = boss.x - 110;
      const wallY = terrain.findGroundY(wallX, 380) ?? boss.y;
      state.crystalWalls.push({
        id: `ice-wall-${state.turnNumber}`,
        x: wallX,
        y: wallY,
        width: 36,
        height: 185,
        hp: 420,
        maxHp: 420,
      });
      state.telegraphBanner = 'Cảnh báo: Vua Gà Gulu chuẩn bị Phá Băng 3x lượt sau!';
      bossEvents.push({
        kind: 'crystal_wall',
        label: 'Vua Gà dựng Tường Băng Pha Lê & bắn Đạn Băng!',
        x: wallX,
        y: wallY,
      });
    } else if (step === 2) {
      const frozenPlayers = players.filter((p) => p.status.frozenTurns > 0);
      if (frozenPlayers.length > 0) {
        for (const fp of frozenPlayers) {
          fp.status.frozenTurns = 0;
          fp.hp = Math.max(0, fp.hp - 620);
          if (fp.hp <= 0) {
            fp.alive = false;
            fp.koReason = 'damage';
          }
        }
        bossEvents.push({
          kind: 'shatter',
          label: 'PHÁ BĂNG 3x! Sát thương chí mạng lên mục tiêu đóng băng!',
          damage: 620,
          targetIds: frozenPlayers.map((p) => p.id),
        });
      } else {
        const sx = 960;
        const sy = terrain.findGroundY(sx, 380) ?? 560;
        state.actors.push({
          ...buildGunnerActor({
            id: `minion-gulu-${state.turnNumber}`,
            name: 'Lính Gà Gulu',
            kind: 'bot',
            team: 2,
            weaponId: 'lugach',
            avatarId: 'knight',
            x: sx,
            y: sy,
            facing: -1,
            initialDelay: 9999,
          }),
          kind: 'minion',
          minionKind: 'gulu_guard',
          hp: bossSpec.minionHp,
          maxHp: bossSpec.minionHp,
        });
        bossEvents.push({ kind: 'summon', label: 'Vua Gà triệu hồi Lính Gà Hộ Vệ!' });
      }
    } else {
      boss.hp = Math.min(boss.maxHp, boss.hp + 380);
      const dx = Math.abs(boss.x - target.x);
      const estPower = Math.max(25, Math.min(92, Math.round(dx / 13.6)));
      for (let i = 0; i < 2; i += 1) {
        projectiles.push(
          simulateProjectile({
            state,
            terrain,
            shooter: boss,
            weapon,
            speed: getLaunchSpeed(estPower + (i === 0 ? -2 : 3)),
            worldAngleDeg: getWorldLaunchAngleDeg(46, -1),
            ballIndex: i,
            delayMs: i * 240,
            ballStyle: 'boss_cannon',
            isPow: false,
            isFly: false,
            isFrost: false,
            controlBall: false,
            ignoreArmor: false,
            damagePlus: 0.95,
            shootMinus: 1,
            overrideCraterRadius: 28,
            overrideBlastRadius: 64,
          }),
        );
      }
      bossEvents.push({ kind: 'heal', label: 'Vua Gà hồi +380 HP & khai hỏa pháo kép!' });
    }
    boss.bossCycleIndex = cycle + 1;
  } else if (boss.bossId === 'mathias') {
    const step = cycle % 5;
    if (step === 0) {
      const side: -1 | 1 = target.x < 800 ? -1 : 1;
      boss.sweepSide = side;
      const hitPlayers = players.filter((p) => (side === -1 ? p.x < 800 : p.x >= 800));
      for (const hp of hitPlayers) {
        hp.hp = Math.max(0, hp.hp - 240);
        if (hp.hp <= 0) {
          hp.alive = false;
          hp.koReason = 'damage';
        }
      }
      bossEvents.push({
        kind: 'sweep',
        label: `Mathias quét Biển Lửa nửa bản đồ ${side === -1 ? 'TRÁI' : 'PHẢI'}!`,
        damage: 240,
        targetIds: hitPlayers.map((p) => p.id),
      });
    } else if (step === 1) {
      for (let i = 0; i < 2; i += 1) {
        const sx = 960 - i * 110;
        const sy = terrain.findGroundY(sx, 360) ?? 580;
        state.actors.push({
          ...buildGunnerActor({
            id: `minion-bomb-${state.turnNumber}-${i}`,
            name: 'Bombling',
            kind: 'bot',
            team: 2,
            weaponId: 'luudan',
            avatarId: 'mage',
            x: sx,
            y: sy,
            facing: -1,
            initialDelay: 9999,
          }),
          kind: 'minion',
          minionKind: 'bombling',
          hp: bossSpec.minionHp,
          maxHp: bossSpec.minionHp,
        });
      }
      bossEvents.push({ kind: 'summon', label: 'Mathias thả 2 Bombling cảm tử!' });
    } else if (step === 2) {
      target.status.sealTurns = 1;
      const dx = Math.abs(boss.x - target.x);
      const estPower = Math.max(25, Math.min(92, Math.round(dx / 13.6)));
      projectiles.push(
        simulateProjectile({
          state,
          terrain,
          shooter: boss,
          weapon,
          speed: getLaunchSpeed(estPower),
          worldAngleDeg: getWorldLaunchAngleDeg(50, -1),
          ballIndex: 0,
          delayMs: 0,
          ballStyle: 'boss_cannon',
          isPow: false,
          isFly: false,
          isFrost: false,
          controlBall: false,
          ignoreArmor: false,
          damagePlus: 0.9,
          shootMinus: 1,
          overrideCraterRadius: 30,
          overrideBlastRadius: 64,
        }),
      );
      bossEvents.push({ kind: 'quake', label: `Mathias nguyền Phong Ấn ${target.name}!` });
    } else if (step === 3) {
      boss.rageState = 'charging';
      boss.rageDamageTaken = 0;
      state.telegraphBanner = 'Bắn trúng điểm yếu hoặc đóng Băng để ngắt chiêu!';
      bossEvents.push({
        kind: 'rage_charge',
        label: 'Mathias tụ năng lượng Vương Miện Bom! Ngắt chiêu ngay!',
        x: boss.x,
        y: boss.y - boss.hitboxHeight,
      });
    } else {
      if (boss.rageState === 'stunned') {
        boss.rageState = 'idle';
        const stunBonus = 360;
        boss.hp = Math.max(0, boss.hp - stunBonus);
        if (boss.hp <= 0) {
          boss.alive = false;
          boss.koReason = 'damage';
        }
        bossEvents.push({
          kind: 'rage_interrupt',
          label: `NGẮT CHIÊU THÀNH CÔNG! Mathias choáng (-${stunBonus} HP)!`,
          x: boss.x,
          y: boss.y,
          damage: stunBonus,
        });
      } else {
        boss.rageState = 'idle';
        for (const p of players) {
          p.hp = Math.max(0, p.hp - 850);
          if (p.hp <= 0) {
            p.alive = false;
            p.koReason = 'damage';
          }
        }
        bossEvents.push({
          kind: 'rage_wipe',
          label: 'BOM HỦY DIỆT! Mathias gây -850 HP toàn chiến trường!',
          damage: 850,
          targetIds: players.map((p) => p.id),
        });
      }
    }
    boss.bossCycleIndex = cycle + 1;
  }

  boss.delay += bossSpec.delay;
  state.lastShotReplay = {
    seq: (prevState.lastShotReplay?.seq ?? 0) + 1,
    shooterId: boss.id,
    shooterName: boss.name,
    weaponId: 'phao',
    usedItems: [],
    isPow: false,
    isFly: false,
    isFrost: false,
    angle: 48,
    power: 60,
    facing: -1,
    windBefore: state.windTenths / 10,
    projectiles,
    bossEvents,
  };

  advanceTurnQueue(state);
  state.version += 1;
  return state;
}
