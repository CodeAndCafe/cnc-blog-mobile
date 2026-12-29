import { GUNNY_MAPS, GUNNY_WEAPONS } from './gunnyCatalog';
import type { GunnyTerrain } from './gunnyTerrain';
import {
  GUNNY_WORLD,
  type GunnyActor,
  type GunnyCrystalWall,
  type GunnyGameState,
  type GunnyProjectileHit,
  type GunnyReplayProjectile,
  type WeaponSpec,
} from './gunnyTypes';

export function nextDeterministicRand(state: GunnyGameState): number {
  let s = (state.rngState || 1337) >>> 0;
  s ^= s << 13;
  s ^= s >>> 17;
  s ^= s << 5;
  state.rngState = (s >>> 0) || 1;
  return (state.rngState >>> 0) / 4294967296;
}

export function getLaunchSpeed(power: number): number {
  const clamped = Math.max(0, Math.min(100, power));
  return 120 + clamped * 11.5;
}

export function getWorldLaunchAngleDeg(angleDeg: number, facing: -1 | 1): number {
  return facing === 1 ? -angleDeg : -(180 - angleDeg);
}

export function isPointInActorHitbox(
  px: number,
  py: number,
  actor: GunnyActor,
): { hit: boolean; hitWeakPoint: boolean } {
  if (!actor.alive) return { hit: false, hitWeakPoint: false };

  // Mathias raised glowing crown weak-point hitbox during rage charge
  if (actor.bossId === 'mathias' && actor.rageState === 'charging') {
    const wpX = actor.x + (actor.facing === -1 ? -46 : 12);
    const wpY = actor.y - actor.hitboxHeight - 44;
    if (px >= wpX - 36 && px <= wpX + 36 && py >= wpY - 26 && py <= wpY + 26) {
      return { hit: true, hitWeakPoint: true };
    }
  }

  const left = actor.x - actor.hitboxHalfW;
  const right = actor.x + actor.hitboxHalfW;
  const top = actor.y - actor.hitboxHeight;
  const bottom = actor.y;
  return {
    hit: px >= left && px <= right && py >= top && py <= bottom,
    hitWeakPoint: false,
  };
}

export function isPointInCrystalWall(
  px: number,
  py: number,
  walls: ReadonlyArray<GunnyCrystalWall>,
): GunnyCrystalWall | null {
  for (const w of walls) {
    if (w.hp <= 0) continue;
    if (px >= w.x - w.width / 2 && px <= w.x + w.width / 2 && py >= w.y - w.height && py <= w.y) {
      return w;
    }
  }
  return null;
}

export function computeGunnyDamage(params: {
  attacker: GunnyActor;
  target: GunnyActor;
  dist: number;
  blastRadius: number;
  damagePlus: number;
  shootMinus: number;
  ignoreArmor: boolean;
  extraCritPct: number;
  rollCrit: number; // 0..100
}): { baseDamage: number; totalDamage: number; isCrit: boolean } {
  const {
    attacker,
    target,
    dist,
    blastRadius,
    damagePlus,
    shootMinus,
    ignoreArmor,
    extraCritPct,
    rollCrit,
  } = params;
  if (dist >= blastRadius) {
    return { baseDamage: 0, totalDamage: 0, isCrit: false };
  }

  const effGuard = ignoreArmor ? 0 : Math.max(0, target.baseGuard - 3 * attacker.grade);
  const dr1 = (0.95 * effGuard) / (500 + effGuard);
  const effDef = ignoreArmor ? 0 : Math.max(0, target.defence - attacker.lucky);
  const dr2 = effDef <= 0 ? 0 : (0.95 * effDef) / (600 + effDef);
  const mitigation = 1 - (dr1 + dr2 - dr1 * dr2);
  const falloff = Math.max(0.75, 1 - dist / (blastRadius * 4));

  const rawBase =
    attacker.baseDamage *
    (1 + attacker.attack * 0.001) *
    mitigation *
    damagePlus *
    shootMinus *
    falloff;
  const baseDamage = Math.max(1, Math.round(rawBase));

  const critChancePct = Math.min(
    90,
    (attacker.lucky * 75) / (800 + attacker.lucky) + extraCritPct,
  );
  const isCrit = rollCrit < critChancePct;
  const critBonus = isCrit ? Math.floor((0.5 + attacker.lucky * 0.0003) * baseDamage) : 0;
  return { baseDamage, totalDamage: baseDamage + critBonus, isCrit };
}

export interface SimulateSingleBallParams {
  state: GunnyGameState;
  terrain: GunnyTerrain;
  shooter: GunnyActor;
  weapon: WeaponSpec;
  speed: number;
  worldAngleDeg: number;
  ballIndex: number;
  delayMs: number;
  ballStyle: GunnyReplayProjectile['ballStyle'];
  isPow: boolean;
  isFly: boolean;
  isFrost: boolean;
  controlBall: boolean;
  ignoreArmor: boolean;
  damagePlus: number;
  shootMinus: number;
  overrideBlastRadius?: number;
  overrideCraterRadius?: number;
  dryRun?: boolean;
}

/** Exact BaseGunnyII 25Hz (dt=0.04s) semi-implicit Euler ballistic simulator. */
export function simulateProjectile(params: SimulateSingleBallParams): GunnyReplayProjectile {
  const {
    state,
    terrain,
    shooter,
    weapon,
    speed,
    worldAngleDeg,
    ballIndex,
    delayMs,
    ballStyle,
    isPow,
    isFly,
    isFrost,
    controlBall,
    ignoreArmor,
    damagePlus,
    shootMinus,
    dryRun = false,
  } = params;

  const mapSpec = GUNNY_MAPS[state.mapId];
  const rad = (worldAngleDeg * Math.PI) / 180;
  let x = shooter.x + shooter.facing * 20;
  let y = shooter.y - Math.min(28, shooter.hitboxHeight * 0.65);
  let vx = Math.cos(rad) * speed;
  let vy = Math.sin(rad) * speed;

  const wind = state.windTenths / 10;
  const effMass = Math.max(0.25, weapon.mass) * 10.0;
  let arf = mapSpec.drag * weapon.drag;
  let gf = mapSpec.weight * 10.0 * weapon.weight * effMass;
  let wf = wind * 18.0 * weapon.wind * effMass;
  let guidedLock = false;

  const points: Array<{ x: number; y: number; t: number }> = [
    { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, t: 0 },
  ];

  let hitType: 'terrain' | 'entity' | 'out_of_bounds' | 'wall' = 'out_of_bounds';
  let impactX = x;
  let impactY = y;
  let hitWall: GunnyCrystalWall | null = null;
  let hitWeakPointActorId: string | null = null;

  for (let step = 1; step <= GUNNY_WORLD.MAX_SIM_STEPS; step += 1) {
    const prevX = x;
    const prevY = y;

    // Homing / Guided lock on descent within 160px of nearest living enemy
    if (controlBall && !guidedLock && !isFly && vy > 0) {
      let nearest: GunnyActor | null = null;
      let nearestDist: number = GUNNY_WORLD.GUIDE_LOCK_RADIUS;
      for (const actor of state.actors) {
        if (!actor.alive || actor.team === shooter.team) continue;
        const tx = actor.x;
        const ty = actor.y - actor.hitboxHeight * 0.5;
        const d = Math.hypot(tx - x, ty - y);
        if (d < nearestDist) {
          nearestDist = d;
          nearest = actor;
        }
      }
      if (nearest) {
        const dx = nearest.x - x;
        const dy = nearest.y - nearest.hitboxHeight * 0.5 - y;
        const len = Math.max(1, Math.hypot(dx, dy));
        vx = (dx / len) * GUNNY_WORLD.GUIDE_LOCK_SPEED;
        vy = (dy / len) * GUNNY_WORLD.GUIDE_LOCK_SPEED;
        arf = 0;
        gf = 0;
        wf = 0;
        guidedLock = true;
      }
    }

    const ax = (wf - arf * vx) / effMass;
    vx += ax * GUNNY_WORLD.DT;
    x += vx * GUNNY_WORLD.DT;

    const ay = (gf - arf * vy) / effMass;
    vy += ay * GUNNY_WORLD.DT;
    y += vy * GUNNY_WORLD.DT;

    // 3px collision sweep along (prevX, prevY) -> (x, y)
    const distSeg = Math.hypot(x - prevX, y - prevY);
    const subSteps = Math.max(1, Math.ceil(distSeg / 3));
    let collided = false;

    for (let s = 1; s <= subSteps; s += 1) {
      const ratio = s / subSteps;
      const sx = prevX + (x - prevX) * ratio;
      const sy = prevY + (y - prevY) * ratio;

      if (sx < -60 || sx > GUNNY_WORLD.WIDTH + 60 || sy > GUNNY_WORLD.HEIGHT + 40) {
        impactX = sx;
        impactY = sy;
        hitType = 'out_of_bounds';
        collided = true;
        break;
      }

      // Check crystal walls first
      const wall = isPointInCrystalWall(sx, sy, state.crystalWalls);
      if (wall) {
        impactX = sx;
        impactY = sy;
        hitType = 'wall';
        hitWall = wall;
        collided = true;
        break;
      }

      // Check living entities (skip shooter for first 3 ticks)
      if (!isFly && step > 2) {
        for (const actor of state.actors) {
          if (!actor.alive) continue;
          if (actor.id === shooter.id && step < 7) continue;
          const box = isPointInActorHitbox(sx, sy, actor);
          if (box.hit) {
            impactX = sx;
            impactY = sy;
            hitType = 'entity';
            if (box.hitWeakPoint) hitWeakPointActorId = actor.id;
            collided = true;
            break;
          }
        }
        if (collided) break;
      }

      // 6x6 AABB terrain check (-3,-3,+3,+3)
      if (
        sy >= 0 &&
        (terrain.isSolid(sx - 3, sy - 3) ||
          terrain.isSolid(sx + 3, sy - 3) ||
          terrain.isSolid(sx - 3, sy + 3) ||
          terrain.isSolid(sx + 3, sy + 3))
      ) {
        impactX = sx;
        impactY = sy;
        hitType = 'terrain';
        collided = true;
        break;
      }
    }

    points.push({
      x: Math.round((collided ? impactX : x) * 10) / 10,
      y: Math.round((collided ? impactY : y) * 10) / 10,
      t: Math.round(step * GUNNY_WORLD.DT * 100) / 100,
    });
    if (collided) break;
  }

  const hits: GunnyProjectileHit[] = [];
  let dug = false;
  const craterRadius = isFly
    ? 0
    : isFrost
      ? 14
      : (params.overrideCraterRadius ?? (isPow ? weapon.powCraterRadius : weapon.craterRadius));
  const blastRadius = isFly
    ? 0
    : isFrost
      ? 68
      : (params.overrideBlastRadius ?? (isPow ? weapon.blastRadius + 16 : weapon.blastRadius));

  if (dryRun || hitType === 'out_of_bounds') {
    return {
      index: ballIndex,
      delayMs,
      ballStyle,
      ...(guidedLock ? { guidedLock: true } : {}),
      points,
      impact: {
        x: Math.round(impactX),
        y: Math.round(impactY),
        hitType,
        craterRadius,
        dug: false,
        hits,
      },
    };
  }

  // Paper Airplane teleport!
  if (isFly) {
    const safeX = Math.max(28, Math.min(GUNNY_WORLD.WIDTH - 28, Math.round(impactX)));
    const groundY = terrain.findGroundY(safeX, Math.max(20, impactY - 14));
    if (groundY !== null) {
      shooter.x = safeX;
      shooter.y = groundY;
    }
    return {
      index: ballIndex,
      delayMs,
      ballStyle: 'fly',
      points,
      impact: {
        x: Math.round(impactX),
        y: Math.round(impactY),
        hitType,
        craterRadius: 0,
        dug: false,
        hits,
      },
    };
  }

  // Damage crystal wall if hit
  if (hitType === 'wall' && hitWall) {
    hitWall.hp = Math.max(0, hitWall.hp - Math.round(shooter.baseDamage * damagePlus));
    state.crystalWalls = state.crystalWalls.filter((w) => w.hp > 0);
  }

  // Check if any affected target has no_hole protection
  let suppressDig = isFrost || hitType === 'wall';
  for (const actor of state.actors) {
    if (!actor.alive) continue;
    const dist = Math.hypot(actor.x - impactX, actor.y - actor.hitboxHeight * 0.45 - impactY);
    if (dist <= blastRadius + actor.hitboxHalfW && actor.status.noHoleTurns > 0) {
      suppressDig = true;
    }
  }

  if (!suppressDig && craterRadius > 0) {
    dug = terrain.digCrater(impactX, impactY, craterRadius);
    if (dug) {
      state.craters.push({
        x: Math.round(impactX),
        y: Math.round(impactY),
        radius: craterRadius,
      });
    }
  }

  // Resolve splash damage, status effects & post-blast gravity settling
  for (const target of state.actors) {
    if (!target.alive) continue;
    const targetCenterY = target.y - target.hitboxHeight * 0.45;
    const rawDist = Math.hypot(target.x - impactX, targetCenterY - impactY);
    const effectiveDist = Math.max(0, rawDist - target.hitboxHalfW * 0.55);
    const inBlast = effectiveDist < blastRadius;

    let dmgApplied = 0;
    let isCrit = false;
    let thawed = false;
    let froze = false;
    let burned = false;

    if (inBlast) {
      // Break stealth and no_hole on direct hit
      if (target.status.stealthTurns > 0) target.status.stealthTurns = 0;

      if (isFrost) {
        if (target.bossId === 'mathias' && target.rageState === 'charging') {
          target.rageState = 'stunned';
        }
        target.status.frozenTurns = 2;
        froze = true;
      } else if (target.status.frozenTurns > 0) {
        // Authentic Gunny Frost rule: hit deals 0 dmg and IMMEDIATELY thaws target!
        target.status.frozenTurns = 0;
        thawed = true;
      } else {
        const res = computeGunnyDamage({
          attacker: shooter,
          target,
          dist: effectiveDist,
          blastRadius,
          damagePlus,
          shootMinus,
          ignoreArmor,
          extraCritPct: isPow ? weapon.powCritBonusPct : 0,
          rollCrit: nextDeterministicRand(state) * 100,
        });
        dmgApplied = res.totalDamage;
        isCrit = res.isCrit;

        // Mathias weak-point bonus & interrupt tracking
        if (target.bossId === 'mathias' && target.rageState === 'charging') {
          if (hitWeakPointActorId === target.id) {
            dmgApplied = Math.round(dmgApplied * 1.65);
            isCrit = true;
            target.rageState = 'stunned';
          } else {
            target.rageDamageTaken = (target.rageDamageTaken ?? 0) + dmgApplied;
            if (target.rageDamageTaken >= 450) {
              target.rageState = 'stunned';
            }
          }
        }

        // Self/friendly splash cannot kill (only abyss fall kills)
        if (target.team === shooter.team && dmgApplied >= target.hp) {
          dmgApplied = Math.max(0, target.hp - 1);
          isCrit = false;
        }

        target.hp = Math.max(0, target.hp - dmgApplied);
        if (target.hp > 0) {
          const rageGain = Math.floor((res.baseDamage * 0.4 + 5) / 2);
          target.dander = Math.min(GUNNY_WORLD.MAX_DANDER, target.dander + Math.max(0, rageGain));
        }

        if (isPow && weapon.powAppliesFrost && target.hp > 0) {
          target.status.frozenTurns = 1;
          froze = true;
        }
        if (isPow && weapon.powAppliesBurn && target.hp > 0) {
          target.status.burnTurns = 2;
          target.status.burnDamage = 95;
          burned = true;
        }

        if (target.team !== shooter.team) {
          shooter.damageDealt += dmgApplied;
          if (dmgApplied > shooter.bestHit) shooter.bestHit = dmgApplied;
        }
      }
    }

    // Post-blast gravity settling for any living near crater or blast
    let abyssKo = false;
    if (target.hp > 0 && (inBlast || (dug && Math.abs(target.x - impactX) <= craterRadius + 24))) {
      const groundY = terrain.findGroundY(target.x, target.y - 4);
      if (groundY === null) {
        // INSTANT ABYSS PIT-KO (bypasses shields & self-dmg clamp!)
        target.hp = 0;
        target.alive = false;
        target.koReason = 'abyss';
        target.y = GUNNY_WORLD.ABYSS_Y;
        abyssKo = true;
        if (target.team !== shooter.team) {
          shooter.pitKos += 1;
          shooter.kills += 1;
        }
      } else {
        target.y = groundY;
      }
    }

    let killed = abyssKo;
    if (!abyssKo && target.hp <= 0 && target.alive) {
      target.alive = false;
      target.koReason = 'damage';
      killed = true;
      if (target.team !== shooter.team) {
        shooter.kills += 1;
      }
    }

    if (inBlast || abyssKo) {
      hits.push({
        targetId: target.id,
        damage: dmgApplied,
        isCrit,
        ...(thawed ? { thawed: true } : {}),
        ...(froze ? { froze: true } : {}),
        ...(burned ? { burned: true } : {}),
        ...(killed ? { killed: true } : {}),
        ...(abyssKo ? { abyssKo: true } : {}),
        newHp: target.hp,
        newX: Math.round(target.x),
        newY: Math.round(target.y),
      });
    }
  }

  return {
    index: ballIndex,
    delayMs,
    ballStyle,
    ...(guidedLock ? { guidedLock: true } : {}),
    points,
    impact: {
      x: Math.round(impactX),
      y: Math.round(impactY),
      hitType,
      craterRadius,
      dug,
      hits,
    },
  };
}
