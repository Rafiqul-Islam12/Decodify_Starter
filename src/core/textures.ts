import Phaser from 'phaser';
import { seededRandom } from '@/utils/math';

/**
 * All art in the starter is **generated at runtime** with the canvas API.
 *
 * That is a deliberate choice:
 *  - no external asset downloads, no licensing questions
 *  - every pixel is replaceable — see docs/ASSETS.md
 *  - participants can read exactly how a sprite is made
 *
 * To use your own art, drop a PNG in `public/assets/` and either load it in
 * PreloadScene or replace a generator here.
 */

export const TEX = {
  hero: 'hero',
  walker: 'walker',
  npc: 'npc',
  coin: 'coin',
  goal: 'goal',
  spring: 'spring',
  spike: 'spike',
  platform: 'platform',
  particle: 'particle',
  tileGrass: 'tile-grass',
  tileDirt: 'tile-dirt',
  tileOneway: 'tile-oneway',
  checkpoint: 'checkpoint',
  terminal: 'terminal',
  forkBomb: 'forkbomb',
  tileData: 'tile-data',
  arrow: 'arrow',
  tileCorrupt: 'tile-corrupt',
  tileCorruptAlt: 'tile-corrupt-alt',
} as const;

/** The hero sheet is 8 frames of 32×32, laid out left to right. */
export const HERO_FRAME_SIZE = 32;
export const HERO_FRAME_COUNT = 8;

type Ctx = CanvasRenderingContext2D;

function makeCanvas(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  draw: (ctx: Ctx) => void,
): void {
  if (scene.textures.exists(key)) return;
  const texture = scene.textures.createCanvas(key, width, height);
  if (!texture) return;
  const ctx = texture.getContext();
  ctx.imageSmoothingEnabled = false;
  draw(ctx);
  texture.refresh();
}

function rounded(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function circle(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.closePath();
}

/* ------------------------------------------------------------------ tiles */

/*
 * Solid and one-way tiles are drawn in neutral greys with white highlights.
 * `LevelManager` tints them with the level theme's `tile` colour, so one set
 * of textures reads as cyan in the Boot Sector and red in the Kernel Core.
 */

function drawCircuitBlock(ctx: Ctx): void {
  ctx.fillStyle = '#222934';
  ctx.fillRect(0, 0, 32, 32);
  ctx.fillStyle = '#2d3542';
  ctx.fillRect(1, 1, 30, 30);

  // traces
  const rand = seededRandom(11);
  ctx.strokeStyle = '#6c7786';
  ctx.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    const y = 6 + Math.floor(rand() * 20) + 0.5;
    const x0 = Math.floor(rand() * 10);
    const x1 = 14 + Math.floor(rand() * 16);
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
    ctx.lineTo(x1 + 4, y + (rand() < 0.5 ? -4 : 4));
    ctx.stroke();
    ctx.fillStyle = '#9aa4b1';
    ctx.fillRect(x1 + 3, y + (y > 16 ? 3 : -5), 2, 2);
  }

  // corner rivets
  ctx.fillStyle = '#3b4450';
  [2, 28].forEach((x) => [2, 28].forEach((y) => ctx.fillRect(x, y, 2, 2)));

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.strokeRect(0.5, 0.5, 31, 31);
}

function drawCircuitTop(ctx: Ctx): void {
  drawCircuitBlock(ctx);
  // neon top edge: this is what the theme tint turns into a glowing rim
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 32, 3);
  ctx.fillStyle = '#b9c3cf';
  ctx.fillRect(0, 3, 32, 1);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.fillRect(0, 4, 32, 2);
  // pin notches
  ctx.fillStyle = '#222934';
  for (let x = 3; x < 32; x += 8) ctx.fillRect(x, 1, 2, 1);
}

function drawOneway(ctx: Ctx): void {
  ctx.clearRect(0, 0, 32, 32);
  ctx.fillStyle = '#2f3743';
  ctx.fillRect(0, 6, 32, 7);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 6, 32, 2);
  ctx.fillStyle = '#8f99a6';
  for (let x = 1; x < 32; x += 4) ctx.fillRect(x, 13, 2, 2);
}

/**
 * Corrupted block: red static with torn scanlines. Not theme-tinted on
 * purpose: corruption always reads as red. `torn` is the glitch variant that
 * LevelManager flashes for a frame at a time.
 */
function drawCorrupt(ctx: Ctx, torn: boolean): void {
  ctx.clearRect(0, 0, 32, 32);
  ctx.fillStyle = '#3a0612';
  ctx.fillRect(0, 0, 32, 32);
  const rand = seededRandom(torn ? 91 : 37);
  // static noise
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = rand() < 0.5 ? '#ff2d55' : '#7a0f26';
    ctx.fillRect(Math.floor(rand() * 32), Math.floor(rand() * 32), 2, 1);
  }
  // horizontal tears
  ctx.fillStyle = torn ? '#38f8ff' : '#ff5a7a';
  for (let i = 0; i < 3; i++) {
    const y = Math.floor(rand() * 30);
    const x = Math.floor(rand() * 12);
    ctx.fillRect(x, y, 10 + Math.floor(rand() * 18), 2);
  }
  if (torn) {
    ctx.clearRect(20, 6, 8, 5);
    ctx.clearRect(2, 21, 6, 4);
  }
  // hazard frame: a dashed border so it reads as "not normal ground"
  ctx.fillStyle = '#ff2d55';
  for (let i = 0; i < 32; i += 6) {
    ctx.fillRect(i, 0, 3, 2);
    ctx.fillRect(i + 3, 30, 3, 2);
    ctx.fillRect(0, i + 3, 2, 3);
    ctx.fillRect(30, i, 2, 3);
  }
}

function drawSpike(ctx: Ctx): void {
  // "error shards": jagged red crystals on a dark socket
  ctx.clearRect(0, 0, 32, 32);
  ctx.fillStyle = '#3a0d16';
  ctx.fillRect(1, 26, 30, 6);
  ctx.fillStyle = '#ff2d55';
  ctx.fillRect(1, 26, 30, 1);
  const heights = [12, 15, 11, 14];
  for (let i = 0; i < 4; i++) {
    const x = 2 + i * 7;
    const top = heights[i];
    ctx.fillStyle = '#ff2d55';
    ctx.beginPath();
    ctx.moveTo(x, 26);
    ctx.lineTo(x + 3.5, top);
    ctx.lineTo(x + 7, 26);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffb3c1';
    ctx.fillRect(x + 3, top + 4, 1, 26 - top - 6);
  }
}

function drawSpring(ctx: Ctx): void {
  // "jump pad": a socket with a bright launch plate and up-chevrons
  ctx.clearRect(0, 0, 32, 32);
  ctx.fillStyle = '#1b2330';
  ctx.fillRect(3, 25, 26, 7);
  ctx.fillStyle = '#d4ff3c';
  rounded(ctx, 4, 19, 24, 5, 2);
  ctx.fill();
  ctx.strokeStyle = '#d4ff3c';
  ctx.lineWidth = 2;
  [16, 11].forEach((y) => {
    ctx.beginPath();
    ctx.moveTo(10, y + 4);
    ctx.lineTo(16, y);
    ctx.lineTo(22, y + 4);
    ctx.stroke();
  });
  ctx.fillStyle = '#7a9a10';
  ctx.fillRect(6, 27, 20, 2);
}

function drawPlatform(ctx: Ctx): void {
  // a floating data slab
  ctx.clearRect(0, 0, 96, 24);
  ctx.fillStyle = '#141b26';
  rounded(ctx, 0, 2, 96, 18, 4);
  ctx.fill();
  ctx.fillStyle = '#7ef2ff';
  ctx.fillRect(2, 3, 92, 2);
  ctx.fillStyle = 'rgba(126, 242, 255, 0.25)';
  ctx.fillRect(2, 5, 92, 2);
  ctx.fillStyle = '#7ef2ff';
  for (let x = 10; x < 90; x += 14) ctx.fillRect(x, 12, 6, 2);
  ctx.fillStyle = '#ff5a7a';
  ctx.fillRect(88, 11, 3, 3);
}

/* ------------------------------------------------------------------- items */

function drawCoin(ctx: Ctx): void {
  // a "data bit": a hex chip with a 1 on it
  ctx.clearRect(0, 0, 24, 24);
  const hex = (r: number) => {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i + Math.PI / 6;
      const px = 12 + Math.cos(a) * r;
      const py = 12 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };
  hex(11);
  ctx.fillStyle = '#ffe14d';
  ctx.fill();
  hex(8);
  ctx.fillStyle = '#2a2200';
  ctx.fill();
  ctx.fillStyle = '#ffe14d';
  ctx.fillRect(11, 7, 3, 10);
  ctx.fillRect(9, 8, 2, 2);
  ctx.fillRect(9, 16, 7, 2);
}

function drawGoal(ctx: Ctx): void {
  // the exit port: two rails with an upward beam between them
  ctx.clearRect(0, 0, 32, 96);
  const beam = ctx.createLinearGradient(0, 0, 0, 96);
  beam.addColorStop(0, 'rgba(126, 242, 255, 0.05)');
  beam.addColorStop(1, 'rgba(126, 242, 255, 0.55)');
  ctx.fillStyle = beam;
  ctx.fillRect(8, 6, 16, 88);

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  for (let y = 20; y < 90; y += 18) {
    ctx.beginPath();
    ctx.moveTo(11, y + 5);
    ctx.lineTo(16, y);
    ctx.lineTo(21, y + 5);
    ctx.stroke();
  }

  ctx.fillStyle = '#1b2330';
  ctx.fillRect(3, 4, 5, 92);
  ctx.fillRect(24, 4, 5, 92);
  ctx.fillStyle = '#7ef2ff';
  ctx.fillRect(6, 4, 2, 92);
  ctx.fillRect(24, 4, 2, 92);
  ctx.fillStyle = '#e8f0f8';
  ctx.fillRect(2, 0, 28, 5);
  ctx.fillStyle = '#7ef2ff';
  ctx.fillRect(13, 1, 6, 3);
}

function drawNpc(ctx: Ctx): void {
  // a friendly process: a little monitor on legs
  ctx.clearRect(0, 0, 32, 32);
  ctx.fillStyle = '#c9d4e0';
  rounded(ctx, 5, 5, 22, 17, 3);
  ctx.fill();
  ctx.fillStyle = '#0b1a14';
  rounded(ctx, 7, 7, 18, 12, 2);
  ctx.fill();
  // face
  ctx.fillStyle = '#5bff9c';
  ctx.fillRect(11, 11, 2, 2);
  ctx.fillRect(19, 11, 2, 2);
  ctx.fillRect(12, 15, 8, 1);
  ctx.fillStyle = 'rgba(91, 255, 156, 0.18)';
  ctx.fillRect(7, 9, 18, 1);
  ctx.fillRect(7, 13, 18, 1);
  // stand + feet
  ctx.fillStyle = '#7d8896';
  ctx.fillRect(14, 22, 4, 4);
  ctx.fillStyle = '#2a3140';
  rounded(ctx, 8, 26, 7, 4, 2);
  ctx.fill();
  rounded(ctx, 17, 26, 7, 4, 2);
  ctx.fill();
}

function drawWalker(ctx: Ctx): void {
  // a "bug": a red beetle with twitching legs (two 32×32 frames)
  ctx.clearRect(0, 0, 64, 32);
  const frame = (ox: number, step: number) => {
    // legs
    ctx.strokeStyle = '#5a0f22';
    ctx.lineWidth = 2;
    [9, 16, 23].forEach((lx, i) => {
      const kick = (i + step) % 2 === 0 ? 2 : -1;
      ctx.beginPath();
      ctx.moveTo(ox + lx, 24);
      ctx.lineTo(ox + lx - 2 + kick, 30);
      ctx.stroke();
    });
    // shell
    ctx.fillStyle = '#ff3d6e';
    rounded(ctx, ox + 5, 10, 22, 16, 8);
    ctx.fill();
    ctx.fillStyle = '#ff8aa6';
    rounded(ctx, ox + 8, 11, 16, 5, 3);
    ctx.fill();
    ctx.fillStyle = '#5a0f22';
    ctx.fillRect(ox + 15, 12, 2, 13);
    // glitch pixels on the shell
    ctx.fillStyle = '#38f8ff';
    ctx.fillRect(ox + 9 + step * 2, 19, 2, 2);
    ctx.fillRect(ox + 21 - step * 2, 21, 2, 1);
    // head + eyes
    ctx.fillStyle = '#2b0a14';
    rounded(ctx, ox + 3, 15, 8, 8, 3);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(ox + 4, 17, 2, 2);
    ctx.fillRect(ox + 7, 17, 2, 2);
    // antennae
    ctx.strokeStyle = '#ff3d6e';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ox + 5, 15);
    ctx.lineTo(ox + 2, 9 + step);
    ctx.moveTo(ox + 8, 15);
    ctx.lineTo(ox + 8, 8 + step);
    ctx.stroke();
  };
  frame(0, 0);
  frame(32, 1);
}

/**
 * Patch, the debugger bot. Eight 32×32 frames:
 *   0 idle | 1 2 3 4 run | 5 jump | 6 fall | 7 hurt
 */
function drawHero(ctx: Ctx): void {
  const shell = '#e8f0f8';
  const shellDark = '#9fb0c2';
  const visor = '#0b1220';
  const eye = '#38f8ff';
  const foot = '#2a3140';

  const drawFrame = (index: number) => {
    const ox = index * HERO_FRAME_SIZE;
    ctx.save();
    ctx.clearRect(ox, 0, 32, 32);

    const isRun = index >= 1 && index <= 4;
    const phase = isRun ? index - 1 : 0;
    const bob = isRun && phase % 2 === 1 ? 1 : 0;
    const hurt = index === 7;

    let footA = 26;
    let footB = 26;
    let offA = -6;
    let offB = 2;
    if (isRun) {
      const swing = [0, 2, 0, -2][phase] ?? 0;
      const lift = [0, 1, 0, 1][phase] ?? 0;
      offA = -6 + swing;
      offB = 2 - swing;
      footA = 26 - lift;
      footB = 26 - (1 - lift);
    } else if (index === 5) {
      footA = 24;
      footB = 24;
      offA = -5;
      offB = 1;
    } else if (index === 6 || hurt) {
      offA = -8;
      offB = 4;
    }

    // feet with glowing soles
    ctx.fillStyle = foot;
    rounded(ctx, ox + 16 + offA, footA, 6, 4, 2);
    ctx.fill();
    rounded(ctx, ox + 16 + offB, footB, 6, 4, 2);
    ctx.fill();
    ctx.fillStyle = eye;
    ctx.fillRect(ox + 17 + offA, footA + 3, 4, 1);
    ctx.fillRect(ox + 17 + offB, footB + 3, 4, 1);

    // antenna
    ctx.strokeStyle = shellDark;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ox + 16, 8 + bob);
    ctx.lineTo(ox + 18, 3 + bob);
    ctx.stroke();
    ctx.fillStyle = hurt ? '#ff3d6e' : eye;
    ctx.fillRect(ox + 17, 1 + bob, 3, 3);

    // body shell
    ctx.fillStyle = shell;
    rounded(ctx, ox + 8, 7 + bob, 16, 20, 6);
    ctx.fill();
    ctx.fillStyle = shellDark;
    rounded(ctx, ox + 8, 21 + bob, 16, 6, 4);
    ctx.fill();

    // visor
    ctx.fillStyle = visor;
    rounded(ctx, ox + 10, 10 + bob, 14, 8, 3);
    ctx.fill();

    if (hurt) {
      ctx.strokeStyle = '#ff3d6e';
      ctx.lineWidth = 1.4;
      [14, 20].forEach((x) => {
        ctx.beginPath();
        ctx.moveTo(ox + x - 1.6, 12 + bob);
        ctx.lineTo(ox + x + 1.6, 16 + bob);
        ctx.moveTo(ox + x + 1.6, 12 + bob);
        ctx.lineTo(ox + x - 1.6, 16 + bob);
        ctx.stroke();
      });
    } else {
      ctx.fillStyle = eye;
      ctx.fillRect(ox + 13, 12 + bob, 3, 4);
      ctx.fillRect(ox + 19, 12 + bob, 3, 4);
    }

    // chest LED
    ctx.fillStyle = hurt ? '#ff3d6e' : '#5bff9c';
    ctx.fillRect(ox + 15, 20 + bob, 2, 2);

    // arms
    ctx.fillStyle = shellDark;
    if (index === 5) {
      rounded(ctx, ox + 5, 9 + bob, 4, 8, 2);
      ctx.fill();
      rounded(ctx, ox + 23, 15 + bob, 4, 7, 2);
      ctx.fill();
    } else {
      rounded(ctx, ox + 5, 15 + bob, 4, 7, 2);
      ctx.fill();
      rounded(ctx, ox + 23, 15 + bob, 4, 7, 2);
      ctx.fill();
    }

    // outline
    ctx.strokeStyle = 'rgba(11, 18, 32, 0.7)';
    ctx.lineWidth = 1;
    rounded(ctx, ox + 8, 7 + bob, 16, 20, 6);
    ctx.stroke();

    ctx.restore();
  };

  for (let i = 0; i < HERO_FRAME_COUNT; i++) drawFrame(i);
}

/**
 * The save terminal (checkpoint). Two 32×48 frames: 0 = idle (red prompt),
 * 1 = saved (green check).
 */
function drawCheckpoint(ctx: Ctx): void {
  ctx.clearRect(0, 0, 64, 48);
  const frame = (ox: number, saved: boolean) => {
    const glow = saved ? '#5bff9c' : '#ff5a7a';
    // pedestal
    ctx.fillStyle = '#1b2330';
    ctx.fillRect(ox + 11, 30, 10, 14);
    ctx.fillStyle = '#2d3542';
    ctx.fillRect(ox + 6, 42, 20, 6);
    ctx.fillStyle = glow;
    ctx.fillRect(ox + 8, 46, 16, 1);
    // monitor
    ctx.fillStyle = '#c9d4e0';
    rounded(ctx, ox + 2, 4, 28, 26, 3);
    ctx.fill();
    ctx.fillStyle = '#0b1220';
    rounded(ctx, ox + 5, 7, 22, 18, 2);
    ctx.fill();
    ctx.fillStyle = glow;
    if (saved) {
      // check mark
      ctx.fillRect(ox + 10, 16, 3, 3);
      ctx.fillRect(ox + 13, 18, 3, 3);
      ctx.fillRect(ox + 16, 15, 3, 3);
      ctx.fillRect(ox + 19, 12, 3, 3);
    } else {
      // "> _" prompt
      ctx.fillRect(ox + 9, 12, 2, 2);
      ctx.fillRect(ox + 11, 14, 2, 2);
      ctx.fillRect(ox + 9, 16, 2, 2);
      ctx.fillRect(ox + 15, 17, 6, 2);
    }
    // scan line + power LED
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(ox + 5, 10, 22, 1);
    ctx.fillStyle = glow;
    ctx.fillRect(ox + 24, 27, 2, 2);
  };
  frame(0, false);
  frame(32, true);
}

/** Patch Terminal: a cyan console with a keyboard, clearly not a checkpoint. */
function drawTerminal(ctx: Ctx): void {
  ctx.clearRect(0, 0, 36, 40);
  ctx.fillStyle = '#38f8ff';
  rounded(ctx, 2, 1, 32, 24, 3);
  ctx.fill();
  ctx.fillStyle = '#03141c';
  ctx.fillRect(4, 3, 28, 20);
  // </> glyph
  ctx.strokeStyle = '#38f8ff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(12, 8);
  ctx.lineTo(7, 13);
  ctx.lineTo(12, 18);
  ctx.moveTo(24, 8);
  ctx.lineTo(29, 13);
  ctx.lineTo(24, 18);
  ctx.moveTo(20, 7);
  ctx.lineTo(16, 19);
  ctx.stroke();
  // neck + keyboard
  ctx.fillStyle = '#1b2330';
  ctx.fillRect(14, 25, 8, 8);
  ctx.fillStyle = '#2d3542';
  rounded(ctx, 3, 32, 30, 8, 2);
  ctx.fill();
  ctx.fillStyle = '#9ff6ff';
  for (let x = 6; x < 30; x += 4) ctx.fillRect(x, 34, 2, 2);
  ctx.fillRect(11, 37, 14, 1);
}

/** Hackable data block (tiled). */
function drawDataBlock(ctx: Ctx): void {
  ctx.clearRect(0, 0, 32, 32);
  ctx.fillStyle = '#0c3a4a';
  ctx.fillRect(0, 0, 32, 32);
  ctx.fillStyle = '#38f8ff';
  ctx.fillRect(0, 0, 32, 2);
  ctx.fillStyle = '#7ef2ff';
  const rand = seededRandom(5);
  for (let y = 7; y < 30; y += 7) {
    for (let x = 3; x < 28; x += 7) {
      if (rand() < 0.6) ctx.fillRect(x, y, 2, 4);
      ctx.fillRect(x + 3, y + 3, 2, 1);
    }
  }
  ctx.strokeStyle = 'rgba(56, 248, 255, 0.5)';
  ctx.strokeRect(0.5, 0.5, 31, 31);
}

/** One downward chevron, tiled inside gravity zones. */
function drawArrow(ctx: Ctx): void {
  ctx.clearRect(0, 0, 32, 32);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(10, 12);
  ctx.lineTo(16, 18);
  ctx.lineTo(22, 12);
  ctx.stroke();
}

/** ForkBomb: a spiky orange process with a fork glyph. Two 32×32 frames. */
function drawForkBomb(ctx: Ctx): void {
  ctx.clearRect(0, 0, 64, 32);
  const frame = (ox: number, pulse: number) => {
    // spikes
    ctx.strokeStyle = '#ff9f1c';
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI / 4) * i;
      const len = 14 + (i % 2 === pulse ? 2 : 0);
      ctx.beginPath();
      ctx.moveTo(ox + 16 + Math.cos(a) * 9, 19 + Math.sin(a) * 9);
      ctx.lineTo(ox + 16 + Math.cos(a) * len, 19 + Math.sin(a) * len);
      ctx.stroke();
    }
    // core
    circle(ctx, ox + 16, 19, 11);
    ctx.fillStyle = '#ff9f1c';
    ctx.fill();
    circle(ctx, ox + 16, 19, 8 - pulse);
    ctx.fillStyle = '#2a1500';
    ctx.fill();
    // fork glyph: one line splitting into two
    ctx.strokeStyle = '#ffe14d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ox + 16, 25);
    ctx.lineTo(ox + 16, 19);
    ctx.lineTo(ox + 11, 14);
    ctx.moveTo(ox + 16, 19);
    ctx.lineTo(ox + 21, 14);
    ctx.stroke();
  };
  frame(0, 0);
  frame(32, 1);
}

/* ------------------------------------------------------------------- entry */

export function createGameTextures(scene: Phaser.Scene): void {
  makeCanvas(scene, TEX.tileDirt, 32, 32, drawCircuitBlock);
  makeCanvas(scene, TEX.tileGrass, 32, 32, drawCircuitTop);
  makeCanvas(scene, TEX.tileOneway, 32, 32, drawOneway);
  makeCanvas(scene, TEX.tileCorrupt, 32, 32, (ctx) => drawCorrupt(ctx, false));
  makeCanvas(scene, TEX.tileCorruptAlt, 32, 32, (ctx) => drawCorrupt(ctx, true));
  makeCanvas(scene, TEX.spike, 32, 32, drawSpike);
  makeCanvas(scene, TEX.spring, 32, 32, drawSpring);
  makeCanvas(scene, TEX.platform, 96, 24, drawPlatform);
  makeCanvas(scene, TEX.coin, 24, 24, drawCoin);
  makeCanvas(scene, TEX.goal, 32, 96, drawGoal);
  makeCanvas(scene, TEX.npc, 32, 32, drawNpc);
  makeCanvas(scene, TEX.walker, 64, 32, drawWalker);
  makeCanvas(scene, TEX.particle, 8, 8, (ctx) => {
    circle(ctx, 4, 4, 4);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  });

  // Hero and walker are strips, so we slice them into frames manually.
  makeCanvas(scene, TEX.hero, HERO_FRAME_SIZE * HERO_FRAME_COUNT, HERO_FRAME_SIZE, (ctx) => {
    drawHero(ctx);
  });
  addStripFrames(scene, TEX.hero, HERO_FRAME_COUNT, HERO_FRAME_SIZE);

  addStripFrames(scene, TEX.walker, 2, 32);

  makeCanvas(scene, TEX.terminal, 36, 40, drawTerminal);
  makeCanvas(scene, TEX.tileData, 32, 32, drawDataBlock);
  makeCanvas(scene, TEX.arrow, 32, 32, drawArrow);
  makeCanvas(scene, TEX.forkBomb, 64, 32, drawForkBomb);
  addStripFrames(scene, TEX.forkBomb, 2, 32);
  makeCanvas(scene, TEX.checkpoint, 64, 48, drawCheckpoint);
  addStripFrames(scene, TEX.checkpoint, 2, 32, 48);
}

function addStripFrames(
  scene: Phaser.Scene,
  key: string,
  count: number,
  size: number,
  height: number = size,
): void {
  const texture = scene.textures.get(key);
  if (texture.frameTotal > 1) return;
  for (let i = 0; i < count; i++) {
    texture.add(i, 0, i * size, 0, size, height);
  }
}
