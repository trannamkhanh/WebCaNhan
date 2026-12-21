import { describe, expect, it } from "vitest";
import {
  applyUpgrade,
  createInitialWorld,
  formatCountdownMMSS,
  rollUpgradeChoices,
  stepWorld,
} from "./dawn-engine";
import type { GameInput } from "./dawn-types";

function makeInput(overrides: Partial<GameInput> = {}): GameInput {
  return {
    moveX: 0,
    moveY: 0,
    aimScreenX: 500,
    aimScreenY: 300,
    canvasWidth: 800,
    canvasHeight: 600,
    firing: false,
    autoFire: false,
    manualReload: false,
    ...overrides,
  };
}

describe("Dawn survival game engine", () => {
  it("fires projectiles, consumes ammo, triggers reload, and refills magazine cleanly", () => {
    const world = createInitialWorld("shotgun", 5);
    expect(world.player.magazineSize).toBe(5);
    expect(world.player.ammo).toBe(5);

    // Fire 1 shotgun blast (5 spread pellets)
    stepWorld(world, makeInput({ firing: true }), 0.016, () => 0.5);
    expect(world.player.ammo).toBe(4);
    expect(world.bullets).toHaveLength(5);

    // Trigger manual reload & advance past reloadSec (1.2s)
    stepWorld(world, makeInput({ manualReload: true }), 0.016, () => 0.5);
    expect(world.player.isReloading).toBe(true);

    for (let i = 0; i < 30; i += 1) {
      stepWorld(world, makeInput(), 0.05, () => 0.5);
    }
    expect(world.player.isReloading).toBe(false);
    expect(world.player.ammo).toBe(5);
  });

  it("collects XP gems to trigger level_up with 3 unique upgrade choices and applies upgrades cleanly", () => {
    const world = createInitialWorld("revolver", 5);
    world.gems.push({
      id: 999,
      x: 4,
      y: 0,
      value: world.player.xpToNext + 2,
      tier: "large",
      magnetized: true,
    });

    stepWorld(world, makeInput(), 0.016, () => 0.3);
    expect(world.phase).toBe("level_up");
    expect(world.player.level).toBe(2);
    expect(world.pendingChoices).toHaveLength(3);
    expect(new Set(world.pendingChoices.map((c) => c.id)).size).toBe(3);

    const baseDamage = world.player.damage;
    applyUpgrade(world, "damage");
    expect(world.phase).toBe("playing");
    expect(world.player.damage).toBeGreaterThan(baseDamage);
    expect(world.upgradeLevels.damage).toBe(1);

    const choices = rollUpgradeChoices(world, 3, () => 0.1);
    expect(choices).toHaveLength(3);
  });

  it("transitions to victory when surviving full duration and formats countdown cleanly", () => {
    const world = createInitialWorld("crossbow", 5);
    world.elapsedSec = 299.98;

    stepWorld(world, makeInput(), 0.04, () => 0.5);
    expect(world.phase).toBe("victory");
    expect(formatCountdownMMSS(0)).toBe("00:00");
    expect(formatCountdownMMSS(300)).toBe("05:00");
    expect(formatCountdownMMSS(65)).toBe("01:05");
  });

  it("transitions to gameover when player HP drops to zero from enemy contact", () => {
    const world = createInitialWorld("revolver", 5);
    world.player.hp = 1;
    world.enemies.push({
      id: 500,
      kind: "crawler",
      x: 2,
      y: 0,
      vx: 0,
      vy: 0,
      radius: 12,
      hp: 30,
      maxHp: 30,
      speed: 80,
      xpValue: 4,
      hitFlash: 0,
      slowTimer: 0,
      shootCooldown: 2,
      orbitalHitCooldown: 0,
    });

    stepWorld(world, makeInput(), 0.016, () => 0.5);
    expect(world.player.hp).toBe(0);
    expect(world.phase).toBe("gameover");
  });
});
