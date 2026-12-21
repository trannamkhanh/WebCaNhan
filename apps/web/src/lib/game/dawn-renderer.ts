import { getDawnSpriteAtlas, type DawnSpriteAtlas } from "./dawn-sprites";
import type { Enemy, GameWorld } from "./dawn-types";

const CHUNK_SIZE = 180;
const ORBITAL_RADIUS = 58;
const EMBER_COUNT = 26;

/**
 * Deterministic fast 2D integer hash for endless procedural gothic forest props.
 */
function hash2D(ix: number, iy: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

type SortableRenderItem =
  | {
      kind: "prop";
      footY: number;
      x: number;
      y: number;
      sprite: HTMLCanvasElement;
      glowHex?: string;
    }
  | {
      kind: "enemy";
      footY: number;
      enemy: Enemy;
    }
  | {
      kind: "player";
      footY: number;
    };

function drawAdditiveGlow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  innerColor: string
) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
  g.addColorStop(0, innerColor);
  g.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function drawPlayerActor(
  ctx: CanvasRenderingContext2D,
  world: GameWorld,
  atlas: DawnSpriteAtlas | null,
  time: number,
  animFrame: 0 | 1
) {
  const p = world.player;
  const invulnBlink =
    p.invulnTimer > 0 && Math.floor(p.invulnTimer * 18) % 2 === 0;
  if (invulnBlink) return;

  const speed = Math.hypot(p.vx, p.vy);
  const moving = speed > 10;
  const hFrame: 0 | 1 = moving ? animFrame : Math.floor(time * 2.2) % 2 === 0 ? 0 : 1;
  const aimLeft = Math.cos(p.aimAngle) < 0;
  const stepBob = moving ? Math.abs(Math.sin(time * 13)) * 3 : Math.sin(time * 3) * 0.8;

  // Ground contact shadow
  ctx.fillStyle = "rgba(4, 7, 12, 0.65)";
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + 17, 16, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Flowing pixel crimson scarf trail behind hunter when running
  if (moving) {
    const dirX = -p.vx / speed;
    const dirY = -p.vy / speed;
    const sway = Math.sin(time * 16) * 4;
    ctx.fillStyle = "#d91b42";
    ctx.fillRect(
      Math.round(p.x + dirX * 14 - 4 + sway * 0.3),
      Math.round(p.y + dirY * 10 - 2),
      6,
      6
    );
    ctx.fillStyle = "#9f1239";
    ctx.fillRect(
      Math.round(p.x + dirX * 22 - 3 + sway * 0.6),
      Math.round(p.y + dirY * 16),
      4,
      4
    );
  }

  if (atlas) {
    const hunterSprite = atlas.hunter[hFrame];
    ctx.save();
    ctx.translate(Math.round(p.x), Math.round(p.y - 4 - stepBob));
    if (aimLeft) ctx.scale(-1, 1);
    ctx.drawImage(
      hunterSprite,
      Math.round(-hunterSprite.width / 2),
      Math.round(-hunterSprite.height / 2)
    );
    ctx.restore();

    // Rotating crisp pixel weapon with kickback recoil
    const weaponSprite =
      p.weaponId === "shotgun"
        ? atlas.weaponShotgun
        : p.weaponId === "crossbow"
          ? atlas.weaponCrossbow
          : atlas.weaponRevolver;
    const recoilPx = world.muzzleFlash > 0 ? 5 : 0;
    const gunDist = 14 - recoilPx;

    ctx.save();
    ctx.translate(
      Math.round(p.x + Math.cos(p.aimAngle) * gunDist),
      Math.round(p.y + 1 - stepBob * 0.5 + Math.sin(p.aimAngle) * gunDist)
    );
    ctx.rotate(p.aimAngle);
    if (aimLeft) ctx.scale(1, -1);
    ctx.drawImage(
      weaponSprite,
      Math.round(-weaponSprite.width * 0.32),
      Math.round(-weaponSprite.height / 2)
    );
    ctx.restore();
  }

  // Crisp Pixel Muzzle Starburst + Warm Flash
  if (world.muzzleFlash > 0) {
    const mx = p.x + Math.cos(p.aimAngle) * 30;
    const my = p.y + 1 + Math.sin(p.aimAngle) * 30;

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    drawAdditiveGlow(ctx, mx, my, 42, "rgba(251, 191, 36, 0.45)");
    ctx.restore();

    ctx.fillStyle = "#fef08a";
    ctx.fillRect(Math.round(mx - 9), Math.round(my - 3), 18, 6);
    ctx.fillRect(Math.round(mx - 3), Math.round(my - 9), 6, 18);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(Math.round(mx - 4), Math.round(my - 4), 8, 8);
  }

  // Reload progress bar directly over the Hunter
  if (p.isReloading && p.reloadSec > 0) {
    const progress = 1 - Math.max(0, p.reloadTimer / p.reloadSec);
    const barW = 40;
    const bx = Math.round(p.x - barW / 2);
    const by = Math.round(p.y - 35);
    ctx.fillStyle = "#07090e";
    ctx.fillRect(bx - 2, by - 2, barW + 4, 8);
    ctx.fillStyle = "#243042";
    ctx.fillRect(bx, by, barW, 4);
    ctx.fillStyle = "#fbbf24";
    ctx.fillRect(bx, by, Math.round(barW * progress), 4);
  }
}

function drawEnemyActor(
  ctx: CanvasRenderingContext2D,
  enemy: Enemy,
  playerX: number,
  atlas: DawnSpriteAtlas | null,
  time: number
) {
  const floatY =
    enemy.kind === "eye"
      ? Math.sin(time * 7.5 + enemy.id) * 5
      : enemy.kind === "boss"
        ? Math.sin(time * 4 + enemy.id) * 3
        : Math.abs(Math.sin(time * 9 + enemy.id)) * -2;

  // Ground shadow
  ctx.fillStyle = "rgba(4, 7, 12, 0.58)";
  ctx.beginPath();
  ctx.ellipse(
    enemy.x,
    enemy.y + enemy.radius * 0.92,
    enemy.radius * 0.95,
    enemy.radius * 0.36,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  // Boss ominous crimson ground aura
  if (enemy.kind === "boss") {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    drawAdditiveGlow(
      ctx,
      enemy.x,
      enemy.y,
      66 + Math.sin(time * 5) * 6,
      "rgba(225, 29, 72, 0.25)"
    );
    ctx.restore();
  }

  if (atlas) {
    const eFrame: 0 | 1 =
      Math.floor(time * (enemy.kind === "eye" ? 8 : 5.5) + enemy.id) % 2 === 0
        ? 0
        : 1;
    const isFlash = enemy.hitFlash > 0;
    const sprite =
      enemy.kind === "boss"
        ? (isFlash ? atlas.bossFlash : atlas.boss)[eFrame]
        : enemy.kind === "brute"
          ? (isFlash ? atlas.bruteFlash : atlas.brute)[eFrame]
          : enemy.kind === "eye"
            ? (isFlash ? atlas.eyeFlash : atlas.eye)[eFrame]
            : (isFlash ? atlas.crawlerFlash : atlas.crawler)[eFrame];

    const facingLeft = enemy.x > playerX;

    ctx.save();
    ctx.translate(Math.round(enemy.x), Math.round(enemy.y + floatY));
    if (facingLeft) {
      ctx.scale(-1, 1);
    }
    ctx.drawImage(
      sprite,
      Math.round(-sprite.width / 2),
      Math.round(-sprite.height / 2)
    );
    ctx.restore();

    // Frost ice crystal aura overlay when slowed
    if (enemy.slowTimer > 0) {
      ctx.strokeStyle = "#67e8f9";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(enemy.x, enemy.y + floatY, enemy.radius + 4, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Crisp pixel HP bar for damaged Brutes
  if (enemy.kind === "brute" && enemy.hp < enemy.maxHp) {
    const barW = 42;
    const bx = Math.round(enemy.x - barW / 2);
    const by = Math.round(enemy.y - enemy.radius - 16);
    ctx.fillStyle = "#07090e";
    ctx.fillRect(bx - 1, by - 1, barW + 2, 6);
    ctx.fillStyle = "#e11d48";
    ctx.fillRect(
      bx,
      by,
      Math.round(barW * Math.max(0, enemy.hp / enemy.maxHp)),
      4
    );
  }
}

/**
 * Renders the 16-bit Gothic Pixel-Art arena inspired by 20 Minutes Till Dawn:
 * - Uniform 3x crisp pixel sprites (zero mixels, imageSmoothingEnabled = false)
 * - Y-sorted endless midnight forest (dead trees, gothic pines, tombstones, glowing mushrooms)
 * - Additive dynamic lighting for bullets, muzzle flashes, lightning & crystals
 * - Flickering warm lantern darkness vignette & drifting midnight forest embers
 */
export function renderDawnWorld(
  ctx: CanvasRenderingContext2D,
  world: GameWorld,
  width: number,
  height: number,
  aimScreenX: number,
  aimScreenY: number,
  showCrosshair: boolean,
  visualTimeSec?: number
): void {
  const atlas = getDawnSpriteAtlas();
  const p = world.player;
  const time = visualTimeSec ?? world.elapsedSec;
  const animFrame: 0 | 1 = Math.floor(time * 6.5) % 2 === 0 ? 0 : 1;

  const shakeX =
    world.screenShake > 0 ? (Math.random() - 0.5) * world.screenShake * 1.5 : 0;
  const shakeY =
    world.screenShake > 0 ? (Math.random() - 0.5) * world.screenShake * 1.5 : 0;

  // Subtle ambient camera pan on the Start Menu so the midnight forest feels alive
  const menuDriftX = world.phase === "menu" ? Math.sin(time * 0.28) * 32 : 0;
  const menuDriftY = world.phase === "menu" ? Math.cos(time * 0.21) * 20 : 0;

  const camX = p.x - width / 2 + shakeX + menuDriftX;
  const camY = p.y - height / 2 + shakeY + menuDriftY;

  ctx.imageSmoothingEnabled = false;

  // 1. Iconic 20 Minutes Till Dawn Midnight Teal-Slate Forest Ground
  ctx.fillStyle = "#141e27";
  ctx.fillRect(0, 0, width, height);

  const startCx = Math.floor(camX / CHUNK_SIZE) - 1;
  const endCx = Math.floor((camX + width) / CHUNK_SIZE) + 1;
  const startCy = Math.floor(camY / CHUNK_SIZE) - 1;
  const endCy = Math.floor((camY + height) / CHUNK_SIZE) + 1;

  const ySortedActors: SortableRenderItem[] = [];

  ctx.save();
  ctx.translate(-camX, -camY);

  // 2. Ground Layer: Organic Earth Patches, Cracked Rune Stones, Grass & Collecting Tall Props
  for (let cy = startCy; cy <= endCy; cy += 1) {
    for (let cx = startCx; cx <= endCx; cx += 1) {
      const h1 = hash2D(cx, cy);
      const h2 = hash2D(cx + 97, cy - 53);
      const h3 = hash2D(cx - 31, cy + 173);
      const h4 = hash2D(cx * 3 + 11, cy * 5 - 19);
      const baseX = cx * CHUNK_SIZE;
      const baseY = cy * CHUNK_SIZE;

      // Subtle dark moss/earth patches (snapped to 3px pixel grid)
      if (h1 > 0.35) {
        ctx.fillStyle = h4 > 0.5 ? "#101820" : "#18242f";
        const px = Math.round((baseX + h2 * 96) / 3) * 3;
        const py = Math.round((baseY + h3 * 96) / 3) * 3;
        const pw = (10 + Math.round(h1 * 12)) * 3;
        const ph = (5 + Math.round(h2 * 6)) * 3;
        ctx.fillRect(px, py, pw, ph);
      }

      // Scattered pebbles (3px pixel dots)
      ctx.fillStyle = "#1e2e3d";
      ctx.fillRect(
        Math.round((baseX + h3 * 150) / 3) * 3,
        Math.round((baseY + h1 * 150) / 3) * 3,
        3,
        3
      );
      if (h4 > 0.45) {
        ctx.fillRect(
          Math.round((baseX + h4 * 140) / 3) * 3,
          Math.round((baseY + h2 * 140) / 3) * 3,
          6,
          3
        );
      }

      if (atlas) {
        // Grass tuft in most chunks
        if (h2 > 0.22) {
          ctx.drawImage(
            atlas.grassTuft,
            Math.round(baseX + h1 * 135),
            Math.round(baseY + h3 * 135)
          );
        }

        // Flat ground props (skulls & ancient rune stones)
        const distOrigin = Math.hypot(baseX + 90, baseY + 90);
        if (distOrigin > 150) {
          if (h4 < 0.08) {
            const rx = Math.round(baseX + h2 * 110);
            const ry = Math.round(baseY + h1 * 110);
            ctx.drawImage(atlas.runeStone, rx, ry);
            // Faint arcane blue glow on rune stone
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            drawAdditiveGlow(
              ctx,
              rx + atlas.runeStone.width / 2,
              ry + atlas.runeStone.height / 2,
              26,
              "rgba(56, 189, 248, 0.14)"
            );
            ctx.restore();
          } else if (h1 >= 0.3 && h1 < 0.39) {
            ctx.drawImage(
              atlas.skullProp,
              Math.round(baseX + h2 * 120),
              Math.round(baseY + h1 * 120)
            );
          }

          // Tall Y-sorted props (gnarled dead trees, gothic pines, tombstones, crimson mushrooms)
          if (h1 < 0.13) {
            const tx = Math.round(baseX + h2 * 85);
            const ty = Math.round(baseY + h3 * 85);
            ySortedActors.push({
              kind: "prop",
              x: tx,
              y: ty,
              footY: ty + atlas.treeDead.height - 6,
              sprite: atlas.treeDead,
            });
          } else if (h1 >= 0.13 && h1 < 0.21) {
            const tx = Math.round(baseX + h3 * 90);
            const ty = Math.round(baseY + h2 * 90);
            ySortedActors.push({
              kind: "prop",
              x: tx,
              y: ty,
              footY: ty + atlas.treePine.height - 5,
              sprite: atlas.treePine,
            });
          } else if (h1 >= 0.21 && h1 < 0.27) {
            const tx = Math.round(baseX + h3 * 105);
            const ty = Math.round(baseY + h2 * 105);
            ySortedActors.push({
              kind: "prop",
              x: tx,
              y: ty,
              footY: ty + atlas.tombstone.height - 4,
              sprite: atlas.tombstone,
            });
          } else if (h1 >= 0.27 && h1 < 0.32) {
            const mx = Math.round(baseX + h2 * 125);
            const my = Math.round(baseY + h3 * 125);
            ySortedActors.push({
              kind: "prop",
              x: mx,
              y: my,
              footY: my + atlas.mushroomProp.height - 2,
              sprite: atlas.mushroomProp,
              glowHex: "rgba(244, 63, 94, 0.18)",
            });
          }
        }
      }
    }
  }

  // 3. Shockwave Rings (Reload Nova)
  for (const sw of world.shockwaves) {
    const alpha = Math.max(0, sw.lifeSec / sw.maxLifeSec);
    ctx.strokeStyle = sw.color;
    ctx.globalAlpha = alpha * 0.9;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#fff1f2";
    ctx.beginPath();
    ctx.arc(sw.x, sw.y, Math.max(4, sw.radius - 6), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // 4. XP Gems (Sparkling floating faceted pixel crystals with additive halo)
  for (const g of world.gems) {
    const bob = Math.sin(time * 5.5 + g.id) * 2.5;
    const gx = Math.round(g.x);
    const gy = Math.round(g.y + bob);

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    drawAdditiveGlow(
      ctx,
      gx,
      gy,
      g.tier === "large" ? 20 : 13,
      g.tier === "large"
        ? "rgba(192, 132, 252, 0.32)"
        : g.tier === "medium"
          ? "rgba(56, 189, 248, 0.28)"
          : "rgba(52, 211, 153, 0.25)"
    );
    ctx.restore();

    if (atlas) {
      const sp =
        g.tier === "large"
          ? atlas.gemLarge
          : g.tier === "medium"
            ? atlas.gemMedium
            : atlas.gemSmall;
      ctx.drawImage(
        sp,
        Math.round(gx - sp.width / 2),
        Math.round(gy - sp.height / 2)
      );
    }
  }

  // 5. Heart Pickups (Bobbing glowing ruby pixel heart)
  for (const h of world.hearts) {
    const bob = Math.sin(time * 6 + h.id) * 3;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    drawAdditiveGlow(ctx, h.x, h.y + bob, 22, "rgba(244, 63, 94, 0.35)");
    ctx.restore();
    if (atlas) {
      ctx.drawImage(
        atlas.heart,
        Math.round(h.x - atlas.heart.width / 2),
        Math.round(h.y + bob - atlas.heart.height / 2)
      );
    }
  }

  // 6. Queue Enemies & Player into Y-Sorted Depth Buffer (Painter's Algorithm!)
  let activeBoss: Enemy | null = null;
  for (const e of world.enemies) {
    if (e.kind === "boss") activeBoss = e;
    ySortedActors.push({
      kind: "enemy",
      footY: e.y + e.radius * 0.9,
      enemy: e,
    });
  }
  ySortedActors.push({
    kind: "player",
    footY: p.y + 15,
  });

  ySortedActors.sort((a, b) => a.footY - b.footY);

  for (const item of ySortedActors) {
    if (item.kind === "prop") {
      // Soft ground shadow beneath tall trees/tombstones
      ctx.fillStyle = "rgba(4, 7, 12, 0.45)";
      ctx.beginPath();
      ctx.ellipse(
        item.x + item.sprite.width / 2,
        item.footY + 2,
        item.sprite.width * 0.38,
        Math.max(4, item.sprite.width * 0.12),
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();

      if (item.glowHex) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        drawAdditiveGlow(
          ctx,
          item.x + item.sprite.width / 2,
          item.y + item.sprite.height / 2,
          24,
          item.glowHex
        );
        ctx.restore();
      }
      ctx.drawImage(item.sprite, item.x, item.y);
    } else if (item.kind === "enemy") {
      drawEnemyActor(ctx, item.enemy, p.x, atlas, time);
    } else {
      drawPlayerActor(ctx, world, atlas, time, animFrame);
    }
  }

  // 7. Orbiting Rune Blades with Luminous Motion Arc
  if (p.orbitalCount > 0) {
    for (let k = 0; k < p.orbitalCount; k += 1) {
      const a = p.orbitalAngle + (k / p.orbitalCount) * Math.PI * 2;
      const ox = p.x + Math.cos(a) * ORBITAL_RADIUS;
      const oy = p.y + Math.sin(a) * ORBITAL_RADIUS;

      ctx.strokeStyle = "rgba(192, 132, 252, 0.4)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, ORBITAL_RADIUS, a - 0.55, a);
      ctx.stroke();

      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      drawAdditiveGlow(ctx, ox, oy, 18, "rgba(192, 132, 252, 0.3)");
      ctx.restore();

      if (atlas) {
        ctx.save();
        ctx.translate(Math.round(ox), Math.round(oy));
        ctx.rotate(a + Math.PI / 2);
        ctx.drawImage(
          atlas.blade,
          Math.round(-atlas.blade.width / 2),
          Math.round(-atlas.blade.height / 2)
        );
        ctx.restore();
      }
    }
  }

  // 8. Glowing Elongated Player Bullet Streaks (Additive Lighting!)
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const b of world.bullets) {
    const spd = Math.hypot(b.vx, b.vy) || 1;
    const tailLen = p.weaponId === "crossbow" ? 22 : 16;
    const tx = b.x - (b.vx / spd) * tailLen;
    const ty = b.y - (b.vy / spd) * tailLen;

    // Soft dynamic glow around projectile head
    drawAdditiveGlow(ctx, b.x, b.y, 18, `${b.color}55`);

    // Outer luminous streak
    ctx.strokeStyle = b.color;
    ctx.lineWidth = b.radius * 2.1;
    ctx.lineCap = "round";
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    // Blazing white-ivory core
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = Math.max(2, b.radius * 0.9);
    ctx.beginPath();
    ctx.moveTo((tx + b.x) / 2, (ty + b.y) / 2);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();

  // 9. Enemy Crimson Glowing Orbs (High visibility against midnight teal!)
  for (const eb of world.enemyBullets) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    drawAdditiveGlow(ctx, eb.x, eb.y, eb.radius + 11, "rgba(244, 63, 94, 0.45)");
    ctx.restore();

    ctx.fillStyle = "#e11d48";
    ctx.beginPath();
    ctx.arc(eb.x, eb.y, eb.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fff1f2";
    ctx.beginPath();
    ctx.arc(eb.x - 1, eb.y - 1, eb.radius * 0.48, 0, Math.PI * 2);
    ctx.fill();
  }

  // 10. Jagged Multi-Segment Chain Lightning Bolts
  if (world.lightningArcs.length > 0) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const arc of world.lightningArcs) {
      const alpha = Math.max(0, arc.lifeSec / arc.maxLifeSec);
      const dx = arc.x2 - arc.x1;
      const dy = arc.y2 - arc.y1;
      const p1x = arc.x1 + dx * 0.33 + (Math.random() - 0.5) * 20;
      const p1y = arc.y1 + dy * 0.33 + (Math.random() - 0.5) * 20;
      const p2x = arc.x1 + dx * 0.66 + (Math.random() - 0.5) * 20;
      const p2y = arc.y1 + dy * 0.66 + (Math.random() - 0.5) * 20;

      ctx.globalAlpha = alpha * 0.55;
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(arc.x1, arc.y1);
      ctx.lineTo(p1x, p1y);
      ctx.lineTo(p2x, p2y);
      ctx.lineTo(arc.x2, arc.y2);
      ctx.stroke();

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = "#f0f9ff";
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  // 11. Crisp 3px Pixel Particles (blood splatters, bullet sparks, bone shards)
  for (const pt of world.particles) {
    const alpha = Math.max(0, pt.lifeSec / pt.maxLifeSec);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pt.color;
    const s = Math.max(3, Math.round(pt.size / 3) * 3);
    ctx.fillRect(Math.round(pt.x - s / 2), Math.round(pt.y - s / 2), s, s);
  }
  ctx.globalAlpha = 1;

  // 12. Crisp Outlined Floating Damage Numbers
  ctx.font = "800 13px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  for (const ft of world.floatingTexts) {
    const alpha = Math.max(0, ft.lifeSec / ft.maxLifeSec);
    ctx.globalAlpha = alpha;
    const fx = Math.round(ft.x);
    const fy = Math.round(ft.y);
    ctx.fillStyle = "#07090e";
    ctx.fillText(ft.text, fx + 1, fy + 1);
    ctx.fillText(ft.text, fx - 1, fy + 1);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, fx, fy);
  }
  ctx.globalAlpha = 1;

  ctx.restore();

  // 13. Ambient Drifting Midnight Forest Embers & Pale Fireflies (Screen Space)
  for (let i = 0; i < EMBER_COUNT; i += 1) {
    const hA = hash2D(i * 17, 41);
    const hB = hash2D(i * 29, 83);
    const speedX = 8 + hA * 14;
    const speedY = -6 - hB * 11;
    const ex =
      (((hA * width + time * speedX - camX * 0.25) % width) + width) % width;
    const ey =
      (((hB * height + time * speedY - camY * 0.25) % height) + height) % height;
    const pulse = 0.25 + 0.45 * Math.abs(Math.sin(time * (1.8 + hA * 2) + i));
    ctx.globalAlpha = pulse;
    ctx.fillStyle = i % 3 === 0 ? "#fde68a" : "#7dd3fc";
    ctx.fillRect(Math.round(ex), Math.round(ey), 3, 3);
  }
  ctx.globalAlpha = 1;

  // 14. Authentic 20 Minutes Till Dawn Lantern Darkness Vignette + Warm Halo
  const playerSx = p.x - camX;
  const playerSy = p.y - camY;
  const flicker = Math.sin(time * 9) * 7 + Math.cos(time * 14) * 3.5;

  // Subtle warm additive lantern light around hunter
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  drawAdditiveGlow(
    ctx,
    playerSx,
    playerSy,
    130 + flicker,
    "rgba(251, 191, 36, 0.08)"
  );
  ctx.restore();

  const lanternInner = 145 + flicker;
  const lanternOuter = Math.max(width, height) * 0.72;
  const vignette = ctx.createRadialGradient(
    playerSx,
    playerSy,
    lanternInner,
    playerSx,
    playerSy,
    lanternOuter
  );
  vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
  vignette.addColorStop(0.38, "rgba(8, 12, 20, 0.18)");
  vignette.addColorStop(0.74, "rgba(5, 8, 14, 0.58)");
  vignette.addColorStop(1, "rgba(3, 5, 10, 0.86)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);

  // Subtle Crimson Screen Edge Flash when recently damaged
  if (p.invulnTimer > 0.75) {
    const hurtAlpha = ((p.invulnTimer - 0.75) / 0.3) * 0.4;
    ctx.strokeStyle = `rgba(244, 63, 94, ${hurtAlpha.toFixed(2)})`;
    ctx.lineWidth = 14;
    ctx.strokeRect(0, 0, width, height);
  }

  // 15. Dramatic Top Boss Health Bar (whenever a Boss is alive)
  if (activeBoss) {
    const barW = Math.min(360, width - 48);
    const bx = Math.round((width - barW) / 2);
    const by = 14;
    ctx.fillStyle = "rgba(7, 9, 14, 0.88)";
    ctx.fillRect(bx - 3, by - 3, barW + 6, 18);
    ctx.strokeStyle = "#fb7185";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx - 3, by - 3, barW + 6, 18);

    const ratio = Math.max(0, activeBoss.hp / activeBoss.maxHp);
    ctx.fillStyle = "#e11d48";
    ctx.fillRect(bx, by, Math.round(barW * ratio), 12);
    ctx.fillStyle = "#fda4af";
    ctx.fillRect(bx, by, Math.round(barW * ratio), 3);

    ctx.font = "700 10px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.fillText("CHÚA TỂ BÓNG TỐI", width / 2, by + 9.5);
  }

  // 16. Custom Retro Aiming Reticle with Inline Ammo Pips (20MTD Signature!)
  if (showCrosshair && world.phase === "playing") {
    const cx = Math.round(aimScreenX);
    const cy = Math.round(aimScreenY);
    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - 7, cy - 7, 14, 14);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(cx - 1, cy - 1, 2, 2);

    // Mini ammo pips right beneath the reticle
    const maxPips = Math.min(10, p.magazineSize);
    const filledPips = Math.round(
      (p.ammo / Math.max(1, p.magazineSize)) * maxPips
    );
    const totalW = maxPips * 4 - 1;
    const startX = Math.round(cx - totalW / 2);
    for (let i = 0; i < maxPips; i += 1) {
      ctx.fillStyle = p.isReloading
        ? "#64748b"
        : i < filledPips
          ? "#fbbf24"
          : "rgba(255,255,255,0.22)";
      ctx.fillRect(startX + i * 4, cy + 12, 3, 3);
    }
  }
}
