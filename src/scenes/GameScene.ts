import Phaser from 'phaser';
import { DEPTH, GAME, SCENES } from '@/config/game';
import { TUNING } from '@/config/physics';
import { resolveTheme } from '@/config/theme';
import { createBackground } from '@/core/background';
import { bus } from '@/core/EventBus';
import { addGlow } from '@/core/fx';
import { TEX } from '@/core/textures';
import { createPlayer } from '@/content/player';
import type { Checkpoint } from '@/entities/Checkpoint';
import type { CmdFragment } from '@/entities/CmdFragment';
import type { Coin } from '@/entities/Coin';
import type { Enemy } from '@/entities/Enemy';
import type { MovingPlatform } from '@/entities/MovingPlatform';
import type { Npc } from '@/entities/Npc';
import type { Player } from '@/entities/Player';
import type { Spring } from '@/entities/Spring';
import { getLevel, nextLevel } from '@/levels/worlds';
import { bugLog, type Bug } from '@/systems/bugLog';
import { gameState } from '@/systems/GameState';
import { HackSystem } from '@/systems/HackSystem';
import { input } from '@/systems/InputManager';
import { LevelManager } from '@/systems/LevelManager';
import { save } from '@/systems/SaveManager';
import { TuningPanel } from '@/ui/TuningPanel';
import type { LevelDef, RunResult } from '@/types';

export interface WorldGroups {
  coins: Phaser.Physics.Arcade.Group;
  enemies: Phaser.Physics.Arcade.Group;
  npcs: Phaser.Physics.Arcade.StaticGroup;
  springs: Phaser.Physics.Arcade.StaticGroup;
  hazards: Phaser.Physics.Arcade.StaticGroup;
  platforms: Phaser.Physics.Arcade.Group;
  checkpoints: Phaser.Physics.Arcade.StaticGroup;
  /** Hackable data blocks (bridges, doors). */
  blocks: Phaser.Physics.Arcade.StaticGroup;
  /** Moving or timed things that kill on touch: firewall beams, memory goo. */
  lethal: Phaser.Physics.Arcade.Group;
  fragments: Phaser.Physics.Arcade.StaticGroup;
}

interface GameSceneData {
  levelId?: string;
}

/**
 * The level scene: builds the world, owns the player, and resolves every
 * interaction (collect, stomp, hurt, bounce, finish).
 *
 * Deliberately flat — you can read it top to bottom. Systems live in
 * `src/systems` so this file stays about *rules*, not plumbing.
 */
export class GameScene extends Phaser.Scene {
  groups!: WorldGroups;
  level!: LevelManager;
  player!: Player;
  levelDef!: LevelDef;
  /** Terminals, hack targets and gravity zones for the current level. */
  hack!: HackSystem;

  private finished = false;
  private dying = false;
  /** Per-frame callbacks from entities that are not self-updating sprites. */
  private tickers: Array<(delta: number) => void> = [];
  private respawnHooks: Array<(x: number, y: number) => void> = [];
  /** Moving hazards that can say "this spot would kill Patch right now". */
  private lethalProbes: Array<(x: number, y: number) => boolean> = [];
  /** Set by the last save terminal touched; undefined means "restart the level". */
  private respawnPoint?: { x: number; y: number };
  private tuning?: TuningPanel;
  /** Last-seen platform positions, so we can compute their per-frame motion. */
  private platformPrev = new Map<MovingPlatform, { x: number; y: number }>();

  constructor() {
    super(SCENES.GAME);
  }

  create(data: GameSceneData): void {
    const levelId = data.levelId ?? gameState.currentLevelId;
    const def = getLevel(levelId);
    if (!def) {
      this.scene.start(SCENES.LEVEL_SELECT);
      return;
    }

    this.levelDef = def;
    this.finished = false;
    this.dying = false;
    this.platformPrev.clear();
    gameState.startLevel(def.id);
    input.clearTransient();

    this.physics.world.gravity.y = TUNING.gravity;

    const theme = resolveTheme(def.theme);
    createBackground(
      this,
      theme,
      (def.map[0]?.length ?? 0) * GAME.TILE_SIZE,
      def.map.length * GAME.TILE_SIZE,
    );

    this.groups = {
      coins: this.physics.add.group({ allowGravity: false }),
      enemies: this.physics.add.group(),
      npcs: this.physics.add.staticGroup(),
      springs: this.physics.add.staticGroup(),
      hazards: this.physics.add.staticGroup(),
      platforms: this.physics.add.group({ allowGravity: false }),
      checkpoints: this.physics.add.staticGroup(),
      blocks: this.physics.add.staticGroup(),
      lethal: this.physics.add.group({ allowGravity: false }),
      fragments: this.physics.add.staticGroup(),
    };
    this.tickers = [];
    this.respawnHooks = [];
    this.lethalProbes = [];
    this.hack = new HackSystem(this);
    this.respawnPoint = undefined;

    this.level = new LevelManager(this, def);
    this.level.build();
    this.hack.applyInitial();

    const spawn = this.level.tileToWorld(def.playerStart.x, def.playerStart.y);
    this.player = createPlayer(this, spawn.x, spawn.y);
    addGlow(this.player, theme.accent, 1.5);
    if (this.level.goal) addGlow(this.level.goal, theme.accent, 3);

    for (const bug of bugLog.forLevel(def.id)) this.drawBug(bug);

    this.setupCamera();
    this.setupCollisions();

    // HUD is a parallel scene so it never scrolls or fades with the camera.
    this.scene.launch(SCENES.HUD, { levelId: def.id });
    this.scene.bringToTop(SCENES.HUD);

    bus.emit('level:started', {
      levelId: def.id,
      name: def.name,
      hint: def.hint,
      lives: gameState.lives,
      coins: gameState.coins,
      score: gameState.score,
    });

    this.bindKeys();

    // Keys pressed while a menu was open must not fire a jump on return.
    const onResume = () => input.clearTransient();
    this.events.on('resume', onResume);

    this.events.once('shutdown', () => {
      this.events.off('resume', onResume);
      this.scene.stop(SCENES.TERMINAL);
      this.scene.stop(SCENES.HUD);
      this.tuning?.destroy();
      this.tuning = undefined;
    });
  }

  override update(time: number, delta: number): void {
    if (!this.level || !this.player) return;

    // Live-tunable gravity.
    this.physics.world.gravity.y = TUNING.gravity;

    if (this.finished || this.dying) return;

    for (const tick of this.tickers) tick(delta);
    this.hack.update(delta);
    // The touch "E" button (keyboard E is handled in bindKeys).
    if (input.consumeInteract()) this.hack.openNearest();
    this.player.update(time, delta);
    this.carryRiders();

    // Fell out of the map: downward normally, upward when gravity is flipped.
    const fellUp = this.player.gravityDir < 0 && this.player.y < -160;
    if (this.player.y > this.level.heightPx + 120 || fellUp) this.killPlayer();
  }

  /** Register an entity's per-frame update. Cleared when the level rebuilds. */
  addTicker(tick: (delta: number) => void): void {
    this.tickers.push(tick);
  }

  /** Register a check for "would standing here kill Patch right now?". */
  addLethalProbe(probe: (x: number, y: number) => boolean): void {
    this.lethalProbes.push(probe);
  }

  /** Used by Rewind so it never drops Patch back into the rising goo. */
  isLethalAt(x: number, y: number): boolean {
    return this.lethalProbes.some((probe) => probe(x, y));
  }

  /** Called just before Patch respawns at a save terminal. */
  addRespawnHook(hook: (x: number, y: number) => void): void {
    this.respawnHooks.push(hook);
  }

  /* ------------------------------------------------------------- setup */

  private setupCamera(): void {
    const cam = this.cameras.main;
    cam.setBounds(0, 0, this.level.widthPx, Math.max(this.level.heightPx, GAME.HEIGHT));
    cam.startFollow(this.player, true, 0.14, 0.14);
    cam.setDeadzone(150, 90);
    cam.fadeIn(220, 0, 0, 0);
  }

  private setupCollisions(): void {
    // `sudo noclip` switches every wall off for Patch.
    const walls = () => !this.player.noclipping;
    this.physics.add.collider(this.player, this.level.solids, undefined, walls);
    this.physics.add.collider(this.player, this.level.oneways, undefined, walls);
    this.physics.add.collider(this.player, this.groups.platforms, undefined, walls);
    // Corrupt blocks are solid unless the player is phasing (Glitch Dash).
    this.physics.add.collider(this.player, this.level.corrupts, undefined, () => {
      return walls() && !this.player.isPhasing();
    });
    this.physics.add.collider(this.groups.enemies, this.level.corrupts);
    this.physics.add.collider(this.player, this.groups.blocks, undefined, walls);
    this.physics.add.overlap(this.player, this.groups.fragments, (_p, object) => {
      (object as CmdFragment).collect();
    });
    this.physics.add.collider(this.groups.enemies, this.groups.blocks);

    this.physics.add.collider(this.groups.enemies, this.level.solids);
    this.physics.add.collider(this.groups.enemies, this.level.oneways);
    this.physics.add.collider(this.groups.enemies, this.groups.platforms);
    this.physics.add.collider(this.groups.enemies, this.groups.enemies);

    this.physics.add.overlap(this.player, this.groups.coins, (_p, object) => {
      this.handleCoin(object as Coin);
    });

    this.physics.add.overlap(this.player, this.groups.enemies, (_p, object) => {
      this.handleEnemy(object as Enemy);
    });

    this.physics.add.overlap(this.player, this.groups.hazards, () => {
      this.killPlayer();
    });

    this.physics.add.overlap(this.player, this.groups.lethal, () => {
      this.killPlayer();
    });

    this.physics.add.overlap(this.player, this.groups.springs, (_p, object) => {
      this.handleSpring(object as Spring);
    });

    this.physics.add.overlap(this.player, this.groups.checkpoints, (_p, object) => {
      this.handleCheckpoint(object as Checkpoint);
    });

    this.physics.add.overlap(this.player, this.groups.npcs, (_p, object) => {
      (object as Npc).talk(this.time.now);
    });

    if (this.level.goal) {
      this.physics.add.overlap(this.player, this.level.goal, () => {
        this.completeLevel();
      });
    }
  }

  private bindKeys(): void {
    this.input.keyboard?.on('keydown-ESC', () => this.pauseGame());
    this.input.keyboard?.on('keydown-P', () => this.pauseGame());
    this.input.keyboard?.on('keydown-R', () => {
      if (!this.finished) this.scene.restart({ levelId: this.levelDef.id });
    });
    this.input.keyboard?.on('keydown-E', () => {
      if (!this.finished && !this.dying) this.hack.openNearest();
    });
    this.input.keyboard?.on('keydown-BACKTICK', () => {
      if (!this.tuning) this.tuning = new TuningPanel(this);
      this.tuning.toggle();
    });
  }

  /* ------------------------------------------------------- interaction */

  private handleCoin(coin: Coin): void {
    if (!coin.collect()) return;
    gameState.addCoin();
    bus.emit('sfx', { name: 'coin' });
    this.burst(coin.x, coin.y, 0xffd166, 6);
  }

  private handleEnemy(enemy: Enemy): void {
    if (!enemy.alive || this.time.now < enemy.harmlessUntil) return;

    const player = this.player;
    // "Stomping" means landing on it in the direction Patch is falling.
    const dir = player.gravityDir;
    const onTop =
      dir > 0
        ? player.body.bottom <= enemy.body.top + 18
        : player.body.top >= enemy.body.bottom - 18;
    const stomping = player.body.velocity.y * dir > 40 && onTop;

    if (stomping) {
      enemy.kill();
      player.bounce();
      gameState.addScore(enemy.points);
      bus.emit('sfx', { name: 'stomp' });
      this.burst(enemy.x, enemy.y, 0x9a6cff, 8);
      this.cameras.main.shake(70, 0.0035);
      return;
    }

    if (!player.hurt(enemy.x, this.time.now)) return;
    bus.emit('sfx', { name: 'hurt' });
    this.burst(player.x, player.y, 0xff6b6b, 5);
    if (!gameState.loseLife()) {
      this.markBug();
      this.gameOver();
    }
  }

  private handleSpring(spring: Spring): void {
    const player = this.player;
    // Only launch when not already travelling upward: avoids re-triggering.
    if (player.body.velocity.y < -50 || !spring.canTrigger()) return;
    spring.trigger();
    player.springBounce();
    bus.emit('sfx', { name: 'spring' });
    this.burst(spring.x, spring.y - 8, 0xff8ba5, 6);
  }

  private handleCheckpoint(checkpoint: Checkpoint): void {
    if (this.player.dead || !checkpoint.activate()) return;
    this.respawnPoint = { x: checkpoint.spawnX, y: checkpoint.spawnY };
    this.burst(checkpoint.x, checkpoint.y - 30, 0x5bff9c, 12);
  }

  /** Respawn in place at the last save terminal; the level is left as it is. */
  private respawnAtCheckpoint(point: { x: number; y: number }): void {
    for (const hook of this.respawnHooks) hook(point.x, point.y);
    this.player.revive(point.x, point.y, this.time.now);
    this.dying = false;
    input.clearTransient();
    this.cameras.main.flash(160, 91, 255, 156);
    this.burst(point.x, point.y, 0x5bff9c, 10);
    bus.emit('sfx', { name: 'checkpoint' });
  }

  /* ------------------------------------------------------------- state */

  private killPlayer(): void {
    if (this.dying || this.finished) return;
    this.dying = true;

    this.markBug();
    this.player.kill();
    const alive = gameState.loseLife();
    this.cameras.main.shake(140, 0.009);

    bus.emit('sfx', { name: 'death' });

    this.time.delayedCall(780, () => {
      if (!alive) this.gameOver();
      else if (this.respawnPoint) this.respawnAtCheckpoint(this.respawnPoint);
      else this.scene.restart({ levelId: this.levelDef.id });
    });
  }

  /** Leave a "BUG #n" note where Patch died (kept on screen for pit deaths). */
  private markBug(): void {
    const x = Phaser.Math.Clamp(this.player.x, 36, this.level.widthPx - 36);
    const y = Phaser.Math.Clamp(this.player.y, 70, this.level.heightPx - 20);
    this.drawBug(bugLog.add(this.levelDef.id, x, y));
  }

  private drawBug(bug: Bug): void {
    this.add
      .text(bug.x, bug.y, `BUG #${bug.n}`, {
        fontFamily: GAME.MONO,
        fontSize: '12px',
        color: '#ff6b81',
      })
      .setOrigin(0.5)
      .setAlpha(0.8)
      .setDepth(DEPTH.player - 2);
  }

  private gameOver(): void {
    if (this.finished) return;
    this.time.delayedCall(120, () => this.finishRun('gameover'));
  }

  private completeLevel(): void {
    if (this.finished || this.dying) return;
    this.finished = true;

    this.player.body.setVelocity(0, 0);
    this.player.body.enable = false;

    save.recordBest(this.levelDef.id, {
      coins: gameState.levelCoins,
      score: gameState.score,
    });

    const next = nextLevel(this.levelDef.id);
    if (next) save.unlock(next.id);

    bus.emit('level:complete', {
      levelId: this.levelDef.id,
      coins: gameState.levelCoins,
      score: gameState.score,
      lives: gameState.lives,
    });

    this.burst(this.player.x, this.player.y - 24, 0x7ef2d0, 18);
    this.cameras.main.flash(180, 255, 255, 255);
    bus.emit('sfx', { name: 'complete' });

    this.time.delayedCall(550, () => this.finishRun('complete'));
  }

  private finishRun(outcome: RunResult['outcome']): void {
    if (this.finished && outcome === 'gameover') return;
    this.finished = true;

    const result: RunResult = {
      outcome,
      levelId: this.levelDef.id,
      coins: gameState.coins,
      score: gameState.score,
      lives: outcome === 'gameover' ? 0 : gameState.lives,
    };

    this.scene.stop(SCENES.HUD);
    this.scene.start(SCENES.RESULT, result);
  }

  private pauseGame(): void {
    if (this.finished || this.dying) return;
    this.scene.pause();
    this.scene.launch(SCENES.PAUSE, { levelId: this.levelDef.id });
  }

  /* -------------------------------------------------------- platform ride */

  /**
   * Carry whoever stands on a moving platform by its per-frame motion.
   *
   * We cannot use `platform.body.deltaX()` here: Arcade resets its delta after
   * the physics step, so by the time the scene's `update` runs it is always 0.
   * Instead we remember where each platform was last frame and move the rider
   * by the difference.
   */
  private carryRiders(): void {
    const body = this.player.body;
    const seen = new Set<MovingPlatform>();

    for (const child of this.groups.platforms.getChildren()) {
      const platform = child as MovingPlatform;
      const platformBody = platform.body;
      if (!platformBody || !platformBody.enable) continue;

      seen.add(platform);
      const prev = this.platformPrev.get(platform);
      const dx = prev ? platform.x - prev.x : 0;
      const dy = prev ? platform.y - prev.y : 0;
      this.platformPrev.set(platform, { x: platform.x, y: platform.y });
      if (dx === 0 && dy === 0) continue;

      if (!body.blocked.down) continue;
      if (Math.abs(body.bottom - platformBody.top) > 8) continue;
      if (body.right <= platformBody.left || body.left >= platformBody.right) continue;

      this.player.x += dx;
      this.player.y += dy;
    }

    for (const platform of this.platformPrev.keys()) {
      if (!seen.has(platform)) this.platformPrev.delete(platform);
    }
  }

  /* ------------------------------------------------------------ effects */

  private burst(x: number, y: number, tint: number, quantity: number): void {
    const emitter = this.add.particles(x, y, TEX.particle, {
      speed: { min: 60, max: 190 },
      angle: { min: 200, max: 340 },
      lifespan: 420,
      gravityY: 520,
      scale: { start: 0.9, end: 0 },
      alpha: { start: 1, end: 0 },
      tint,
      emitting: false,
    });
    emitter.setDepth(DEPTH.effects);
    emitter.explode(quantity);
    this.time.delayedCall(700, () => emitter.destroy());
  }
}
