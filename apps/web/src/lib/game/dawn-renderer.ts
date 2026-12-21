import type { GameWorld } from "./dawn-types";

const GRID_STEP = 64;
const ORBITAL_RADIUS = 58;

/**
 * Renders the 20 Minutes Till Dawn-inspired nocturnal arena cleanly at 60 FPS.
 */
export function renderDawnWorld(
  ctx: CanvasRenderingContext2D,
  world: GameWorld,
  width: number,
  height: number,
  aimScreenX: number,
  aimScreenY: number,
  showCrosshair: boolean
): void {
  const p = world.player;
  const shakeX =
    world.screenShake > 0 ? (Math.random() - 0.5) * world.screenShake * 1.4 : 0;
  const shakeY =
    world.screenShake > 0 ? (Math.random() - 0.5) * world.screenShake * 1.4 : 0;

  const camX = p.x - width / 2 + shakeX;
  const camY = p.y - height / 2 + shakeY;

  // 1. Deep Nocturnal Floor
  ctx.fillStyle = "#0e1017";
  ctx.fillRect(0, 0, width, height);

  // Subtle world-space gothic grid + cross markers
  const startGridX = Math.floor(camX / GRID_STEP) * GRID_STEP;
  const startGridY = Math.floor(camY / GRID_STEP) * GRID_STEP;
  ctx.strokeStyle = "#171b26";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = startGridX; gx < camX + width + GRID_STEP; gx += GRID_STEP) {
    const sx = gx - camX;
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, height);
  }
  for (let gy = startGridY; gy < camY + height + GRID_STEP; gy += GRID_STEP) {
    const sy = gy - camY;
    ctx.moveTo(0, sy);
    ctx.lineTo(width, sy);
  }
  ctx.stroke();

  // Subtle ambient lantern vision halo (flat translucent rings — crisp nocturnal vibe)
  const playerSx = p.x - camX;
  const playerSy = p.y - camY;
  ctx.fillStyle = "rgba(251, 191, 36, 0.035)";
  ctx.beginPath();
  ctx.arc(playerSx, playerSy, 210, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(251, 191, 36, 0.045)";
  ctx.beginPath();
  ctx.arc(playerSx, playerSy, 115, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(-camX, -camY);

  // 2. Shockwave Rings
  for (const sw of world.shockwaves) {
    const alpha = Math.max(0, sw.lifeSec / sw.maxLifeSec);
    ctx.strokeStyle = sw.color;
    ctx.globalAlpha = alpha * 0.85;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // 3. XP Gems
  for (const g of world.gems) {
    const r = g.tier === "large" ? 6 : g.tier === "medium" ? 4.5 : 3.5;
    ctx.fillStyle =
      g.tier === "large"
        ? "#c084fc"
        : g.tier === "medium"
          ? "#38bdf8"
          : "#34d399";
    ctx.beginPath();
    ctx.moveTo(g.x, g.y - r);
    ctx.lineTo(g.x + r, g.y);
    ctx.lineTo(g.x, g.y + r);
    ctx.lineTo(g.x - r, g.y);
    ctx.closePath();
    ctx.fill();
  }

  // 4. Heart Pickups
  for (const h of world.hearts) {
    ctx.fillStyle = "#f43f5e";
    ctx.beginPath();
    ctx.arc(h.x - 3.5, h.y - 2, 4.5, 0, Math.PI * 2);
    ctx.arc(h.x + 3.5, h.y - 2, 4.5, 0, Math.PI * 2);
    ctx.lineTo(h.x, h.y + 7);
    ctx.closePath();
    ctx.fill();
  }

  // 5. Enemies
  for (const e of world.enemies) {
    const baseFill =
      e.hitFlash > 0
        ? "#ffffff"
        : e.slowTimer > 0
          ? "#38bdf8"
          : e.kind === "boss"
            ? "#9f1239"
            : e.kind === "brute"
              ? "#581c87"
              : e.kind === "eye"
                ? "#be123c"
                : "#272e40";

    const strokeCol =
      e.kind === "boss"
        ? "#fb7185"
        : e.kind === "brute"
          ? "#c084fc"
          : e.kind === "eye"
            ? "#fda4af"
            : "#64748b";

    // Shadow ellipse
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.beginPath();
    ctx.ellipse(
      e.x,
      e.y + e.radius * 0.85,
      e.radius * 0.85,
      e.radius * 0.35,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // Body silhouette
    ctx.fillStyle = baseFill;
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = e.kind === "boss" ? 3 : 1.75;
    ctx.beginPath();
    if (e.kind === "brute" || e.kind === "boss") {
      // Hexagonal horned silhouette
      const sides = e.kind === "boss" ? 8 : 6;
      for (let s = 0; s < sides; s += 1) {
        const a = (s / sides) * Math.PI * 2;
        const px = e.x + Math.cos(a) * e.radius;
        const py = e.y + Math.sin(a) * e.radius;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else {
      ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();

    // Glowing Crimson Eyes (signature dark gothic vibe)
    const lookA = Math.atan2(p.y - e.y, p.x - e.x);
    if (e.kind === "eye") {
      ctx.fillStyle = "#fef2f2";
      ctx.beginPath();
      ctx.arc(e.x, e.y, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#e11d48";
      ctx.beginPath();
      ctx.arc(
        e.x + Math.cos(lookA) * 2.5,
        e.y + Math.sin(lookA) * 2.5,
        2.8,
        0,
        Math.PI * 2
      );
      ctx.fill();
    } else {
      const eyeOffset = e.radius * 0.35;
      const perpX = -Math.sin(lookA) * eyeOffset;
      const perpY = Math.cos(lookA) * eyeOffset;
      const fwdX = Math.cos(lookA) * (e.radius * 0.25);
      const fwdY = Math.sin(lookA) * (e.radius * 0.25);
      ctx.fillStyle = e.kind === "boss" ? "#fde047" : "#fb7185";
      ctx.beginPath();
      ctx.arc(e.x + fwdX + perpX, e.y + fwdY + perpY, 2.2, 0, Math.PI * 2);
      ctx.arc(e.x + fwdX - perpX, e.y + fwdY - perpY, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Mini HP bar for damaged Brutes & Bosses
    if ((e.kind === "brute" || e.kind === "boss") && e.hp < e.maxHp) {
      const barW = e.radius * 2.2;
      const barH = e.kind === "boss" ? 5 : 3.5;
      const bx = e.x - barW / 2;
      const by = e.y - e.radius - 10;
      ctx.fillStyle = "rgba(0,0,0,0.65)";
      ctx.fillRect(bx, by, barW, barH);
      ctx.fillStyle = "#f43f5e";
      ctx.fillRect(bx, by, barW * Math.max(0, e.hp / e.maxHp), barH);
    }
  }

  // 6. Orbiting Runes
  if (p.orbitalCount > 0) {
    for (let k = 0; k < p.orbitalCount; k += 1) {
      const a = p.orbitalAngle + (k / p.orbitalCount) * Math.PI * 2;
      const ox = p.x + Math.cos(a) * ORBITAL_RADIUS;
      const oy = p.y + Math.sin(a) * ORBITAL_RADIUS;
      ctx.fillStyle = "#c4b5fd";
      ctx.strokeStyle = "#7c3aed";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ox + Math.cos(a) * 8, oy + Math.sin(a) * 8);
      ctx.lineTo(ox + Math.cos(a + 2.2) * 6, oy + Math.sin(a + 2.2) * 6);
      ctx.lineTo(ox + Math.cos(a - 2.2) * 6, oy + Math.sin(a - 2.2) * 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // 7. Player Survivor + Weapon Barrel + Reload Arc
  const invulnBlink =
    p.invulnTimer > 0 && Math.floor(p.invulnTimer * 18) % 2 === 0;
  if (!invulnBlink) {
    // Player shadow
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + p.radius * 0.85, 11, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cloak & body
    ctx.fillStyle = "#f8fafc";
    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Hood/visor dot facing aim
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(
      p.x + Math.cos(p.aimAngle) * 5,
      p.y + Math.sin(p.aimAngle) * 5,
      4.5,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // Weapon barrel
    const gunStart = p.radius - 1;
    const gunEnd = p.radius + 12;
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(
      p.x + Math.cos(p.aimAngle) * gunStart,
      p.y + Math.sin(p.aimAngle) * gunStart
    );
    ctx.lineTo(
      p.x + Math.cos(p.aimAngle) * gunEnd,
      p.y + Math.sin(p.aimAngle) * gunEnd
    );
    ctx.stroke();

    // Muzzle flash
    if (world.muzzleFlash > 0) {
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.arc(
        p.x + Math.cos(p.aimAngle) * (gunEnd + 4),
        p.y + Math.sin(p.aimAngle) * (gunEnd + 4),
        6,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  }

  // Reload ring right around player (signature 20 Minutes Till Dawn feedback!)
  if (p.isReloading && p.reloadSec > 0) {
    const progress = 1 - Math.max(0, p.reloadTimer / p.reloadSec);
    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius + 9, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(
      p.x,
      p.y,
      p.radius + 9,
      -Math.PI / 2,
      -Math.PI / 2 + progress * Math.PI * 2
    );
    ctx.stroke();
  }

  // 8. Player Bullets
  for (const b of world.bullets) {
    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
    ctx.fill();
  }

  // 9. Enemy Crimson Orbs
  for (const eb of world.enemyBullets) {
    ctx.fillStyle = "#f43f5e";
    ctx.strokeStyle = "#fecdd3";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(eb.x, eb.y, eb.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // 10. Chain Lightning Bolts
  for (const arc of world.lightningArcs) {
    const alpha = Math.max(0, arc.lifeSec / arc.maxLifeSec);
    ctx.strokeStyle = "#38bdf8";
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 2.5;
    const midX = (arc.x1 + arc.x2) / 2 + (Math.random() - 0.5) * 18;
    const midY = (arc.y1 + arc.y2) / 2 + (Math.random() - 0.5) * 18;
    ctx.beginPath();
    ctx.moveTo(arc.x1, arc.y1);
    ctx.lineTo(midX, midY);
    ctx.lineTo(arc.x2, arc.y2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // 11. Particles
  for (const pt of world.particles) {
    const alpha = Math.max(0, pt.lifeSec / pt.maxLifeSec);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pt.color;
    ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
  }
  ctx.globalAlpha = 1;

  // 12. Floating Damage Numbers
  ctx.font = "700 11px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  for (const ft of world.floatingTexts) {
    const alpha = Math.max(0, ft.lifeSec / ft.maxLifeSec);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, ft.x, ft.y);
  }
  ctx.globalAlpha = 1;

  ctx.restore();

  // 13. Custom Crisp Crosshair on Desktop
  if (showCrosshair && world.phase === "playing") {
    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(aimScreenX, aimScreenY, 8, 0, Math.PI * 2);
    ctx.moveTo(aimScreenX - 13, aimScreenY);
    ctx.lineTo(aimScreenX - 5, aimScreenY);
    ctx.moveTo(aimScreenX + 5, aimScreenY);
    ctx.lineTo(aimScreenX + 13, aimScreenY);
    ctx.moveTo(aimScreenX, aimScreenY - 13);
    ctx.lineTo(aimScreenX, aimScreenY - 5);
    ctx.moveTo(aimScreenX, aimScreenY + 5);
    ctx.lineTo(aimScreenX, aimScreenY + 13);
    ctx.stroke();
  }
}
