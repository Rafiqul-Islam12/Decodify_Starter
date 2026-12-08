import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { seededRandom } from '@/utils/math';
import type { Theme } from '@/types';

/**
 * Circuit-board parallax backdrop. Three layers, no assets:
 *
 *   far   — a faint grid           (scroll 0.15)
 *   mid   — PCB traces with nodes  (scroll 0.4)
 *   near  — drifting data bits     (scroll 0.6, animated)
 *
 * Everything is drawn once into Graphics objects, so it costs nothing per frame
 * except the handful of bit tweens.
 */
export function createBackground(
  scene: Phaser.Scene,
  theme: Theme,
  widthPx: number,
  heightPx: number = GAME.HEIGHT,
): void {
  scene.cameras.main.setBackgroundColor(theme.sky);

  const extraY = Math.max(0, heightPx - GAME.HEIGHT);

  // ---- far grid ----------------------------------------------------------
  const farW = widthPx * 0.15 + GAME.WIDTH + 96;
  const farH = GAME.HEIGHT + extraY * 0.1 + 96;
  const far = scene.add.graphics().setScrollFactor(0.15, 0.1).setDepth(DEPTH.background);
  far.lineStyle(1, theme.grid, 1);
  for (let x = 0; x <= farW; x += 48) far.lineBetween(x, -48, x, farH);
  for (let y = -48; y <= farH; y += 48) far.lineBetween(0, y, farW, y);

  // A soft glow band at the bottom of the screen, pinned to the camera.
  const glow = scene.add.graphics().setScrollFactor(0).setDepth(DEPTH.background + 1);
  for (let i = 0; i < 8; i++) {
    glow.fillStyle(theme.accent, 0.012 * (i + 1));
    glow.fillRect(0, GAME.HEIGHT - 160 + i * 20, GAME.WIDTH, 160 - i * 20);
  }

  // ---- mid circuit traces -------------------------------------------------
  const midW = widthPx * 0.4 + GAME.WIDTH + 120;
  const midH = GAME.HEIGHT + extraY * 0.4;
  const mid = scene.add.graphics().setScrollFactor(0.4).setDepth(DEPTH.hills);
  const rand = seededRandom(widthPx + 17);
  for (let x = 0; x < midW; x += 64 + Math.floor(rand() * 60)) {
    drawTrace(mid, theme, x, 40 + rand() * (midH - 80), rand);
  }

  // ---- near data bits -----------------------------------------------------
  const nearW = widthPx * 0.6 + GAME.WIDTH;
  const count = Math.min(60, Math.ceil(nearW / 60));
  for (let i = 0; i < count; i++) {
    const x = rand() * nearW;
    const y = rand() * (GAME.HEIGHT + extraY * 0.6);
    const size = rand() < 0.3 ? 3 : 2;
    const bit = scene.add
      .rectangle(x, y, size, size * (rand() < 0.5 ? 1 : 3), theme.data, 0.35 + rand() * 0.35)
      .setScrollFactor(0.6)
      .setDepth(DEPTH.clouds);
    scene.tweens.add({
      targets: bit,
      y: y - 40 - rand() * 60,
      alpha: 0,
      duration: 2400 + rand() * 2600,
      delay: rand() * 2000,
      repeat: -1,
    });
  }
}

/** One PCB trace: horizontal run, a 45° jog, another run, then a pad. */
function drawTrace(g: Phaser.GameObjects.Graphics, theme: Theme, x: number, y: number, rand: () => number): void {
  const points: Array<[number, number]> = [[x, y]];
  let cx = x;
  let cy = y;
  const segments = 2 + Math.floor(rand() * 3);
  for (let s = 0; s < segments; s++) {
    if (s % 2 === 0) {
      cx += 30 + rand() * 80;
    } else {
      const d = (rand() < 0.5 ? -1 : 1) * (16 + rand() * 40);
      cx += Math.abs(d);
      cy += d;
    }
    points.push([cx, cy]);
  }

  g.lineStyle(2, theme.circuit, 0.9);
  g.beginPath();
  g.moveTo(points[0][0], points[0][1]);
  for (const [px, py] of points.slice(1)) g.lineTo(px, py);
  g.strokePath();

  g.fillStyle(theme.circuit, 1);
  g.fillCircle(points[0][0], points[0][1], 3);
  const [ex, ey] = points[points.length - 1];
  g.fillStyle(theme.data, 0.55);
  g.fillCircle(ex, ey, 4);
  g.fillStyle(theme.sky, 1);
  g.fillCircle(ex, ey, 1.5);
}
