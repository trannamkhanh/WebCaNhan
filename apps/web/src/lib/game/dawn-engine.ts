import {
  UPGRADE_CATALOG,
  WEAPON_CATALOG,
  type Enemy,
  type EnemyKind,
  type GameInput,
  type GamePhase,
  type GameWorld,
  type SurvivalDurationMin,
  type UpgradeDefinition,
  type UpgradeId,
  type WeaponConfig,
  type WeaponId,
} from "./dawn-types";

const MAX_DT_SEC = 0.05;
const MAX_ENEMIES = 110;
const MAX_PARTICLES = 140;
const ORBITAL_RADIUS = 58;

export function getWeaponConfig(id: WeaponId): WeaponConfig {
  return WEAPON_CATALOG.find((w) => w.id === id) ?? WEAPON_CATALOG[0];
}

export function computeXpForNextLevel(level: number): number {
  return Math.round(14 + (level - 1) * 9 + Math.pow(level - 1, 1.35) * 3.5);
}

export function createInitialWorld(
  weaponId: WeaponId = "revolver",
  durationMin: SurvivalDurationMin = 5
): GameWorld {
  const weapon = getWeaponConfig(weaponId);
  return {
    phase: "playing",
    durationSec: durationMin * 60,
    elapsedSec: 0,
    kills: 0,
    nextId: 1,
    spawnTimer: 0.4,
    nextBossSec: 120,
    screenShake: 0,
    muzzleFlash: 0,
    player: {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      aimAngle: 0,
      radius: 13,
      hp: 4,
      maxHp: 4,
      invulnTimer: 0,
      moveSpeed: 195,
      pickupRadius: 82,
      weaponId: weapon.id,
      damage: weapon.damage,
      fireIntervalSec: weapon.fireIntervalSec,
      fireCooldown: 0,
      magazineSize: weapon.magazineSize,
      ammo: weapon.magazineSize,
      reloadSec: weapon.reloadSec,
      reloadTimer: 0,
      isReloading: false,
      bulletSpeed: weapon.bulletSpeed,
      projectiles: weapon.projectiles,
      spreadRad: weapon.spreadRad,
      pierce: weapon.pierce,
      knockback: weapon.knockback,
      bulletRadius: weapon.bulletRadius,
      lightningLevel: 0,
      orbitalCount: 0,
      orbitalAngle: 0,
      frostLevel: 0,
      reloadNovaLevel: 0,
      level: 1,
      xp: 0,
      xpToNext: computeXpForNextLevel(1),
    },
    enemies: [],
    bullets: [],
    enemyBullets: [],
    gems: [],
    hearts: [],
    lightningArcs: [],
    shockwaves: [],
    particles: [],
    floatingTexts: [],
    upgradeLevels: {},
    pendingChoices: [],
    soundEvents: [],
  };
}

export function rollUpgradeChoices(
  world: GameWorld,
  count: number = 3,
  rng: () => number = Math.random
): UpgradeDefinition[] {
  const available = UPGRADE_CATALOG.filter(
    (u) => (world.upgradeLevels[u.id] ?? 0) < u.maxLevel
  );
  const pool = available.length > 0 ? [...available] : [UPGRADE_CATALOG[0]];
  const picked: UpgradeDefinition[] = [];
  const limit = Math.min(count, pool.length);

  for (let i = 0; i < limit; i += 1) {
    const idx = Math.floor(rng() * pool.length);
    const [item] = pool.splice(idx, 1);
    if (item) picked.push(item);
  }
  return picked;
}

export function applyUpgrade(world: GameWorld, upgradeId: UpgradeId): void {
  const currentLvl = world.upgradeLevels[upgradeId] ?? 0;
  world.upgradeLevels[upgradeId] = currentLvl + 1;
  const p = world.player;

  switch (upgradeId) {
    case "damage":
      p.damage = Math.round(p.damage * 1.35);
      break;
    case "fire_rate":
      p.fireIntervalSec = Math.max(0.08, p.fireIntervalSec * 0.78);
      break;
    case "multishot":
      p.projectiles += 1;
      p.spreadRad = Math.min(0.75, Math.max(p.spreadRad, 0.16) + 0.05);
      break;
    case "pierce":
      p.pierce += 1;
      p.bulletSpeed = Math.min(1050, Math.round(p.bulletSpeed * 1.15));
      break;
    case "reload_speed":
      p.magazineSize += 4;
      p.reloadSec = Math.max(0.32, p.reloadSec * 0.78);
      p.ammo = p.magazineSize;
      p.isReloading = false;
      p.reloadTimer = 0;
      break;
    case "lightning":
      p.lightningLevel += 1;
      break;
    case "frost":
      p.frostLevel += 1;
      break;
    case "orbitals":
      p.orbitalCount += 2;
      break;
    case "reload_nova":
      p.reloadNovaLevel += 1;
      break;
    case "swiftness":
      p.moveSpeed = Math.round(p.moveSpeed * 1.14);
      p.pickupRadius = Math.round(p.pickupRadius * 1.4);
      break;
    case "vitality":
      p.maxHp += 1;
      p.hp = Math.min(p.maxHp, p.hp + 2);
      world.soundEvents.push("heal");
      break;
  }

  world.pendingChoices = [];
  if (world.phase === "level_up") {
    world.phase = "playing";
  }
}

function addParticles(
  world: GameWorld,
  x: number,
  y: number,
  color: string,
  count: number,
  speedScale = 1
) {
  for (let i = 0; i < count; i += 1) {
    if (world.particles.length >= MAX_PARTICLES) {
      world.particles.shift();
    }
    const ang = Math.random() * Math.PI * 2;
    const spd = (45 + Math.random() * 145) * speedScale;
    const life = 0.22 + Math.random() * 0.26;
    world.particles.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      size: 2 + Math.random() * 3,
      color,
      lifeSec: life,
      maxLifeSec: life,
    });
  }
}

function addFloatingText(
  world: GameWorld,
  x: number,
  y: number,
  text: string,
  color: string
) {
  if (world.floatingTexts.length > 35) {
    world.floatingTexts.shift();
  }
  world.floatingTexts.push({
    x: x + (Math.random() - 0.5) * 14,
    y: y - 8,
    vy: -42,
    text,
    color,
    lifeSec: 0.55,
    maxLifeSec: 0.55,
  });
}

function spawnEnemy(
  world: GameWorld,
  kind: EnemyKind,
  spawnDist: number,
  rng: () => number
) {
  const angle = rng() * Math.PI * 2;
  const x = world.player.x + Math.cos(angle) * spawnDist;
  const y = world.player.y + Math.sin(angle) * spawnDist;
  const minutes = world.elapsedSec / 60;
  const hpScale = 1 + minutes * 0.42;

  let hp = 24 * hpScale;
  let speed = 82 + Math.min(60, minutes * 8);
  let radius = 12;
  let xpValue = 4;

  if (kind === "eye") {
    hp = 32 * hpScale;
    speed = 70 + Math.min(35, minutes * 5);
    radius = 13;
    xpValue = 7;
  } else if (kind === "brute") {
    hp = 96 * hpScale;
    speed = 54 + Math.min(25, minutes * 4);
    radius = 20;
    xpValue = 16;
  } else if (kind === "boss") {
    hp = 420 * (1 + minutes * 0.55);
    speed = 66;
    radius = 30;
    xpValue = 60;
  }

  world.enemies.push({
    id: world.nextId++,
    kind,
    x,
    y,
    vx: 0,
    vy: 0,
    radius,
    hp: Math.round(hp),
    maxHp: Math.round(hp),
    speed,
    xpValue,
    hitFlash: 0,
    slowTimer: 0,
    shootCooldown: kind === "boss" ? 1.8 : 2.1 + rng() * 1.4,
    orbitalHitCooldown: 0,
  });
}

function handleEnemyDeath(world: GameWorld, enemy: Enemy, rng: () => number) {
  world.kills += 1;
  world.soundEvents.push("kill");
  const burstColor =
    enemy.kind === "boss"
      ? "#fb7185"
      : enemy.kind === "brute"
        ? "#c084fc"
        : enemy.kind === "eye"
          ? "#f43f5e"
          : "#94a3b8";
  addParticles(
    world,
    enemy.x,
    enemy.y,
    burstColor,
    enemy.kind === "boss" ? 26 : enemy.kind === "brute" ? 12 : 7,
    enemy.kind === "boss" ? 1.6 : 1
  );

  if (enemy.kind === "boss") {
    world.screenShake = Math.max(world.screenShake, 12);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      world.gems.push({
        id: world.nextId++,
        x: enemy.x + Math.cos(a) * 24,
        y: enemy.y + Math.sin(a) * 24,
        value: 14,
        tier: "large",
        magnetized: false,
      });
    }
    world.hearts.push({
      id: world.nextId++,
      x: enemy.x,
      y: enemy.y,
      lifeSec: 25,
    });
  } else {
    const tier =
      enemy.xpValue >= 14 ? "large" : enemy.xpValue >= 7 ? "medium" : "small";
    world.gems.push({
      id: world.nextId++,
      x: enemy.x,
      y: enemy.y,
      value: enemy.xpValue,
      tier,
      magnetized: false,
    });
    if (enemy.kind === "brute" && rng() < 0.22) {
      world.hearts.push({
        id: world.nextId++,
        x: enemy.x + 12,
        y: enemy.y,
        lifeSec: 20,
      });
    }
  }
}

function damageEnemy(
  world: GameWorld,
  enemy: Enemy,
  rawDamage: number,
  knockX: number,
  knockY: number,
  frostLevel: number,
  color = "#fafafa"
): boolean {
  const bonusMult = enemy.slowTimer > 0 && frostLevel > 0 ? 1 + frostLevel * 0.15 : 1;
  const dmg = Math.max(1, Math.round(rawDamage * bonusMult));
  enemy.hp -= dmg;
  enemy.hitFlash = 0.11;
  const knockResistance =
    enemy.kind === "boss" ? 0.12 : enemy.kind === "brute" ? 0.45 : 1;
  enemy.vx += knockX * knockResistance;
  enemy.vy += knockY * knockResistance;
  if (frostLevel > 0) {
    enemy.slowTimer = Math.max(enemy.slowTimer, 1.8 + frostLevel * 0.5);
  }
  addFloatingText(world, enemy.x, enemy.y - enemy.radius, String(dmg), color);
  return enemy.hp <= 0;
}

function triggerChainLightning(
  world: GameWorld,
  sourceEnemy: Enemy,
  level: number,
  rng: () => number
) {
  const maxJumps = 1 + level;
  const rangeSq = Math.pow(175 + level * 25, 2);
  const visited = new Set<number>([sourceEnemy.id]);
  let originX = sourceEnemy.x;
  let originY = sourceEnemy.y;
  const boltDmg = Math.max(8, Math.round(world.player.damage * (0.45 + level * 0.14)));

  world.soundEvents.push("lightning");

  for (let jump = 0; jump < maxJumps; jump += 1) {
    let best: Enemy | null = null;
    let bestDistSq = rangeSq;
    for (const candidate of world.enemies) {
      if (candidate.hp <= 0 || visited.has(candidate.id)) continue;
      const dx = candidate.x - originX;
      const dy = candidate.y - originY;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = candidate;
      }
    }
    if (!best) break;
    visited.add(best.id);
    world.lightningArcs.push({
      x1: originX,
      y1: originY,
      x2: best.x,
      y2: best.y,
      lifeSec: 0.16,
      maxLifeSec: 0.16,
    });
    const died = damageEnemy(world, best, boltDmg, 0, 0, 0, "#38bdf8");
    if (died) {
      handleEnemyDeath(world, best, rng);
    }
    originX = best.x;
    originY = best.y;
  }
}

function triggerReloadNova(world: GameWorld, rng: () => number) {
  const level = world.player.reloadNovaLevel;
  if (level <= 0) return;
  const radius = 120 + level * 35;
  const dmg = Math.round(world.player.damage * (1.2 + level * 0.55));
  world.shockwaves.push({
    x: world.player.x,
    y: world.player.y,
    radius: 14,
    maxRadius: radius,
    color: "#fb7185",
    lifeSec: 0.3,
    maxLifeSec: 0.3,
  });
  world.screenShake = Math.max(world.screenShake, 6);
  for (const enemy of world.enemies) {
    if (enemy.hp <= 0) continue;
    const dx = enemy.x - world.player.x;
    const dy = enemy.y - world.player.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= radius + enemy.radius) {
      const nx = dist > 0.001 ? dx / dist : 1;
      const ny = dist > 0.001 ? dy / dist : 0;
      const died = damageEnemy(
        world,
        enemy,
        dmg,
        nx * 260,
        ny * 260,
        world.player.frostLevel,
        "#fb7185"
      );
      if (died) {
        handleEnemyDeath(world, enemy, rng);
      }
    }
  }
}

function findNearestEnemyAngle(world: GameWorld): number | null {
  let bestDistSq = Infinity;
  let bestAngle: number | null = null;
  for (const e of world.enemies) {
    if (e.hp <= 0) continue;
    const dx = e.x - world.player.x;
    const dy = e.y - world.player.y;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestAngle = Math.atan2(dy, dx);
    }
  }
  return bestAngle;
}

function startReload(world: GameWorld) {
  const p = world.player;
  if (p.isReloading || p.ammo >= p.magazineSize) return;
  p.isReloading = true;
  p.reloadTimer = p.reloadSec;
  world.soundEvents.push("reload_start");
}

function fireWeapon(world: GameWorld) {
  const p = world.player;
  const weapon = getWeaponConfig(p.weaponId);
  const count = Math.max(1, p.projectiles);
  const baseAngle = p.aimAngle;

  for (let i = 0; i < count; i += 1) {
    const offset =
      count === 1
        ? (Math.random() - 0.5) * p.spreadRad * 0.4
        : ((i / (count - 1)) - 0.5) * p.spreadRad;
    const angle = baseAngle + offset;
    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);

    world.bullets.push({
      id: world.nextId++,
      x: p.x + dirX * (p.radius + 7),
      y: p.y + dirY * (p.radius + 7),
      vx: dirX * p.bulletSpeed,
      vy: dirY * p.bulletSpeed,
      radius: p.bulletRadius,
      damage: p.damage,
      pierceLeft: p.pierce,
      knockback: p.knockback,
      lifeSec: 1.35,
      hitIds: new Set<number>(),
      frostLevel: p.frostLevel,
      lightningLevel: p.lightningLevel,
      color: p.frostLevel > 0 ? "#67e8f9" : weapon.accentHex,
    });
  }

  p.ammo -= 1;
  p.fireCooldown = p.fireIntervalSec;
  world.muzzleFlash = 0.06;
  world.screenShake = Math.max(
    world.screenShake,
    p.weaponId === "shotgun" ? 4.5 : 2
  );
  world.soundEvents.push(
    p.weaponId === "shotgun"
      ? "shoot_shotgun"
      : p.weaponId === "crossbow"
        ? "shoot_crossbow"
        : "shoot_revolver"
  );

  if (p.ammo <= 0) {
    startReload(world);
  }
}

export function stepWorld(
  world: GameWorld,
  input: GameInput,
  rawDtSec: number,
  rng: () => number = Math.random
): GamePhase {
  world.soundEvents.length = 0;
  if (world.phase !== "playing") return world.phase;

  const dt = Math.min(MAX_DT_SEC, Math.max(0.001, rawDtSec));
  const p = world.player;

  // 1. Timer & Victory Check
  world.elapsedSec += dt;
  if (world.elapsedSec >= world.durationSec) {
    world.elapsedSec = world.durationSec;
    world.phase = "victory";
    world.soundEvents.push("victory");
    return world.phase;
  }

  // Decay juice timers
  world.screenShake = Math.max(0, world.screenShake - dt * 26);
  world.muzzleFlash = Math.max(0, world.muzzleFlash - dt);
  p.invulnTimer = Math.max(0, p.invulnTimer - dt);
  p.fireCooldown = Math.max(0, p.fireCooldown - dt);

  // 2. Aiming (Manual cursor or Auto-aim nearest when autoFire active)
  const wantShoot = input.firing || input.autoFire;
  if (input.autoFire && !input.firing) {
    const autoAngle = findNearestEnemyAngle(world);
    if (autoAngle !== null) {
      p.aimAngle = autoAngle;
    } else if (Math.hypot(input.moveX, input.moveY) > 0.1) {
      p.aimAngle = Math.atan2(input.moveY, input.moveX);
    }
  } else {
    const dx = input.aimScreenX - input.canvasWidth / 2;
    const dy = input.aimScreenY - input.canvasHeight / 2;
    if (Math.hypot(dx, dy) > 2) {
      p.aimAngle = Math.atan2(dy, dx);
    }
  }

  // 3. Movement (classic 20 Minutes Till Dawn slight slowdown while firing)
  let mx = input.moveX;
  let my = input.moveY;
  const mag = Math.hypot(mx, my);
  if (mag > 1) {
    mx /= mag;
    my /= mag;
  }
  const firingSlowFactor = wantShoot && !p.isReloading ? 0.84 : 1;
  p.vx = mx * p.moveSpeed * firingSlowFactor;
  p.vy = my * p.moveSpeed * firingSlowFactor;
  p.x += p.vx * dt;
  p.y += p.vy * dt;

  // 4. Reload & Firing
  if (input.manualReload) {
    startReload(world);
  }
  if (p.isReloading) {
    p.reloadTimer -= dt;
    if (p.reloadTimer <= 0) {
      p.isReloading = false;
      p.reloadTimer = 0;
      p.ammo = p.magazineSize;
      world.soundEvents.push("reload_done");
      triggerReloadNova(world, rng);
    }
  } else if (wantShoot && p.fireCooldown <= 0 && p.ammo > 0) {
    const hasTargetForAuto = !input.autoFire || input.firing || world.enemies.length > 0;
    if (hasTargetForAuto) {
      fireWeapon(world);
    }
  }

  // 5. Wave Director (Spawns)
  const spawnDist =
    Math.hypot(input.canvasWidth, input.canvasHeight) * 0.55 + 75;
  const minutes = world.elapsedSec / 60;
  world.spawnTimer -= dt;
  if (world.spawnTimer <= 0 && world.enemies.length < MAX_ENEMIES) {
    const baseInterval = Math.max(0.24, 1.05 - minutes * 0.11);
    world.spawnTimer = baseInterval;
    const packSize = minutes >= 3 ? 3 : minutes >= 1.2 ? 2 : 1;
    for (let i = 0; i < packSize && world.enemies.length < MAX_ENEMIES; i += 1) {
      const r = rng();
      let kind: EnemyKind = "crawler";
      if (minutes >= 1.5 && r < 0.14) {
        kind = "brute";
      } else if (minutes >= 0.45 && r < 0.36) {
        kind = "eye";
      }
      spawnEnemy(world, kind, spawnDist, rng);
    }
  }

  if (world.elapsedSec >= world.nextBossSec) {
    world.nextBossSec += 120;
    spawnEnemy(world, "boss", spawnDist + 30, rng);
    addFloatingText(world, p.x, p.y - 45, "TRÙM BÓNG ĐÊM XUẤT HIỆN!", "#fb7185");
    world.screenShake = Math.max(world.screenShake, 8);
  }

  // 6. Player Bullets Update & Collision
  for (let i = world.bullets.length - 1; i >= 0; i -= 1) {
    const b = world.bullets[i];
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.lifeSec -= dt;
    if (b.lifeSec <= 0) {
      world.bullets.splice(i, 1);
      continue;
    }

    let removeBullet = false;
    for (const enemy of world.enemies) {
      if (enemy.hp <= 0 || b.hitIds.has(enemy.id)) continue;
      const dx = enemy.x - b.x;
      const dy = enemy.y - b.y;
      const hitDist = enemy.radius + b.radius;
      if (dx * dx + dy * dy <= hitDist * hitDist) {
        b.hitIds.add(enemy.id);
        const speed = Math.hypot(b.vx, b.vy) || 1;
        const died = damageEnemy(
          world,
          enemy,
          b.damage,
          (b.vx / speed) * b.knockback,
          (b.vy / speed) * b.knockback,
          b.frostLevel,
          b.frostLevel > 0 ? "#67e8f9" : "#fef3c7"
        );
        addParticles(world, b.x, b.y, b.color, 4, 0.7);
        world.soundEvents.push("hit");

        if (b.lightningLevel > 0) {
          triggerChainLightning(world, enemy, b.lightningLevel, rng);
        }
        if (died) {
          handleEnemyDeath(world, enemy, rng);
        }

        if (b.pierceLeft > 0) {
          b.pierceLeft -= 1;
        } else {
          removeBullet = true;
          break;
        }
      }
    }
    if (removeBullet) {
      world.bullets.splice(i, 1);
    }
  }

  // 7. Orbiting Blades (Quả cầu hộ vệ)
  if (p.orbitalCount > 0) {
    p.orbitalAngle += dt * 3.1;
    const orbitalDmg = Math.max(10, Math.round(p.damage * 0.75));
    for (let k = 0; k < p.orbitalCount; k += 1) {
      const a = p.orbitalAngle + (k / p.orbitalCount) * Math.PI * 2;
      const ox = p.x + Math.cos(a) * ORBITAL_RADIUS;
      const oy = p.y + Math.sin(a) * ORBITAL_RADIUS;
      for (const enemy of world.enemies) {
        if (enemy.hp <= 0 || enemy.orbitalHitCooldown > 0) continue;
        const dx = enemy.x - ox;
        const dy = enemy.y - oy;
        const hitR = enemy.radius + 9;
        if (dx * dx + dy * dy <= hitR * hitR) {
          enemy.orbitalHitCooldown = 0.35;
          const dist = Math.hypot(enemy.x - p.x, enemy.y - p.y) || 1;
          const died = damageEnemy(
            world,
            enemy,
            orbitalDmg,
            ((enemy.x - p.x) / dist) * 160,
            ((enemy.y - p.y) / dist) * 160,
            p.frostLevel,
            "#c4b5fd"
          );
          if (died) {
            handleEnemyDeath(world, enemy, rng);
          }
        }
      }
    }
  }

  // 8. Enemy AI, Separation, Shooting & Player Contact
  for (let i = world.enemies.length - 1; i >= 0; i -= 1) {
    const e = world.enemies[i];
    if (e.hp <= 0) {
      world.enemies.splice(i, 1);
      continue;
    }

    e.hitFlash = Math.max(0, e.hitFlash - dt);
    e.slowTimer = Math.max(0, e.slowTimer - dt);
    e.orbitalHitCooldown = Math.max(0, e.orbitalHitCooldown - dt);

    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const dist = Math.hypot(dx, dy) || 1;
    const slowMult = e.slowTimer > 0 ? 0.55 : 1;
    let moveMult = 1;
    if (e.kind === "eye" && dist < 210) {
      moveMult = 0.25;
    }

    const targetVx = (dx / dist) * e.speed * slowMult * moveMult;
    const targetVy = (dy / dist) * e.speed * slowMult * moveMult;
    e.vx += (targetVx - e.vx) * Math.min(1, dt * 6);
    e.vy += (targetVy - e.vy) * Math.min(1, dt * 6);
    e.x += e.vx * dt;
    e.y += e.vy * dt;

    // Ranged enemy projectiles
    if (e.kind === "eye" || e.kind === "boss") {
      e.shootCooldown -= dt;
      if (e.shootCooldown <= 0 && dist < 440) {
        if (e.kind === "eye") {
          e.shootCooldown = 2.6 + rng() * 0.9;
          const bSpd = 185;
          world.enemyBullets.push({
            id: world.nextId++,
            x: e.x,
            y: e.y,
            vx: (dx / dist) * bSpd,
            vy: (dy / dist) * bSpd,
            radius: 5,
            lifeSec: 3.4,
          });
        } else {
          e.shootCooldown = 2.5;
          const ringCount = 8;
          const baseA = Math.atan2(dy, dx);
          for (let j = 0; j < ringCount; j += 1) {
            const a = baseA + (j / ringCount) * Math.PI * 2;
            world.enemyBullets.push({
              id: world.nextId++,
              x: e.x,
              y: e.y,
              vx: Math.cos(a) * 175,
              vy: Math.sin(a) * 175,
              radius: 5.5,
              lifeSec: 3.6,
            });
          }
        }
      }
    }

    // Contact damage to player
    if (dist <= e.radius + p.radius - 2 && p.invulnTimer <= 0) {
      p.hp -= 1;
      p.invulnTimer = 1.05;
      world.screenShake = Math.max(world.screenShake, 10);
      world.soundEvents.push("hurt");
      addParticles(world, p.x, p.y, "#f43f5e", 14, 1.3);
      if (p.hp <= 0) {
        p.hp = 0;
        world.phase = "gameover";
        return world.phase;
      }
    }
  }

  // Light enemy-to-enemy soft separation so swarms look organic, not stacked on 1 pixel
  for (let i = 0; i < world.enemies.length; i += 1) {
    const a = world.enemies[i];
    for (let j = i + 1; j < world.enemies.length; j += 1) {
      const b = world.enemies[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const minDist = a.radius + b.radius;
      const dSq = dx * dx + dy * dy;
      if (dSq > 0.001 && dSq < minDist * minDist) {
        const d = Math.sqrt(dSq);
        const push = (minDist - d) * 0.35;
        const nx = dx / d;
        const ny = dy / d;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
      }
    }
  }

  // 9. Enemy Bullets Update & Collision
  for (let i = world.enemyBullets.length - 1; i >= 0; i -= 1) {
    const eb = world.enemyBullets[i];
    eb.x += eb.vx * dt;
    eb.y += eb.vy * dt;
    eb.lifeSec -= dt;
    if (eb.lifeSec <= 0) {
      world.enemyBullets.splice(i, 1);
      continue;
    }
    const dx = p.x - eb.x;
    const dy = p.y - eb.y;
    const hitR = p.radius + eb.radius - 2;
    if (dx * dx + dy * dy <= hitR * hitR) {
      world.enemyBullets.splice(i, 1);
      if (p.invulnTimer <= 0) {
        p.hp -= 1;
        p.invulnTimer = 1.05;
        world.screenShake = Math.max(world.screenShake, 10);
        world.soundEvents.push("hurt");
        addParticles(world, p.x, p.y, "#f43f5e", 14, 1.3);
        if (p.hp <= 0) {
          p.hp = 0;
          world.phase = "gameover";
          return world.phase;
        }
      }
    }
  }

  // 10. XP Gems & Level-Up Check
  const pickupSq = p.pickupRadius * p.pickupRadius;
  for (let i = world.gems.length - 1; i >= 0; i -= 1) {
    const g = world.gems[i];
    const dx = p.x - g.x;
    const dy = p.y - g.y;
    const dSq = dx * dx + dy * dy;
    if (dSq <= pickupSq) {
      g.magnetized = true;
    }
    if (g.magnetized) {
      const d = Math.sqrt(dSq) || 1;
      const pullSpeed = 420;
      g.x += (dx / d) * pullSpeed * dt;
      g.y += (dy / d) * pullSpeed * dt;
    }
    if (dSq <= (p.radius + 10) * (p.radius + 10)) {
      world.gems.splice(i, 1);
      p.xp += g.value;
      world.soundEvents.push("xp");
    }
  }

  if (p.xp >= p.xpToNext) {
    p.xp -= p.xpToNext;
    p.level += 1;
    p.xpToNext = computeXpForNextLevel(p.level);
    world.pendingChoices = rollUpgradeChoices(world, 3, rng);
    world.phase = "level_up";
    world.soundEvents.push("level_up");
    return world.phase;
  }

  // 11. Heart Pickups
  for (let i = world.hearts.length - 1; i >= 0; i -= 1) {
    const h = world.hearts[i];
    h.lifeSec -= dt;
    if (h.lifeSec <= 0) {
      world.hearts.splice(i, 1);
      continue;
    }
    const dx = p.x - h.x;
    const dy = p.y - h.y;
    if (dx * dx + dy * dy <= (p.radius + 14) * (p.radius + 14)) {
      world.hearts.splice(i, 1);
      p.hp = Math.min(p.maxHp, p.hp + 1);
      world.soundEvents.push("heal");
      addFloatingText(world, p.x, p.y - 20, "+1 HP", "#34d399");
    }
  }

  // 12. Visual FX decay
  for (let i = world.lightningArcs.length - 1; i >= 0; i -= 1) {
    world.lightningArcs[i].lifeSec -= dt;
    if (world.lightningArcs[i].lifeSec <= 0) world.lightningArcs.splice(i, 1);
  }
  for (let i = world.shockwaves.length - 1; i >= 0; i -= 1) {
    const sw = world.shockwaves[i];
    sw.lifeSec -= dt;
    const progress = 1 - Math.max(0, sw.lifeSec / sw.maxLifeSec);
    sw.radius = 14 + (sw.maxRadius - 14) * progress;
    if (sw.lifeSec <= 0) world.shockwaves.splice(i, 1);
  }
  for (let i = world.particles.length - 1; i >= 0; i -= 1) {
    const pt = world.particles[i];
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vx *= 0.92;
    pt.vy *= 0.92;
    pt.lifeSec -= dt;
    if (pt.lifeSec <= 0) world.particles.splice(i, 1);
  }
  for (let i = world.floatingTexts.length - 1; i >= 0; i -= 1) {
    const ft = world.floatingTexts[i];
    ft.y += ft.vy * dt;
    ft.lifeSec -= dt;
    if (ft.lifeSec <= 0) world.floatingTexts.splice(i, 1);
  }

  return world.phase;
}

export function formatCountdownMMSS(remainingSec: number): string {
  const safe = Math.max(0, Math.ceil(remainingSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
