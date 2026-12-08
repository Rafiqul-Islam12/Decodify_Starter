import Phaser from 'phaser';
import { assist, decideTweak } from '@/ai/director';
import { echo } from '@/ai/echo';
import { HintLadder, hintText, type HintStage } from '@/ai/hints';
import { HINT_PREFIX } from '@/ai/lines';
import { DEPTH, GAME, SCENES } from '@/config/game';
import { TUNING } from '@/config/physics';
import { resolveTheme } from '@/config/theme';
import { createBackground } from '@/core/background';
import { bus } from '@/core/EventBus';
import { addGlow } from '@/core/fx';
import { TEX } from '@/core/textures';
import { createPlayer } from '@/content/player';
import { Checkpoint } from '@/entities/Checkpoint';
import { Coin as CoinEntity } from '@/entities/Coin';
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
import { GHOST_STEP_MS, save, type GhostRun } from '@/systems/SaveManager';
import { ASSIST_SPEED, settings } from '@/systems/Settings';
import { TuningPanel } from '@/ui/TuningPanel';
import { glitchIn } from '@/core/fx';
import { rankFor } from '@/systems/rank';
import type { DeathCause, LevelDef, RunResult } from '@/types';

/** Hints survive restarts of the same level; a new level starts a new ladder. */
const ladder = new HintLadder();
let ladderLevel = '';

/** Idle this long near a terminal (or anywhere) before ECHO offers a hint, ms. */
const IDLE_NEAR_TERMINAL_MS = 12_000;
const IDLE_ANYWHERE_MS = 25_000;
const BUG_MILESTONES = [5, 10, 20, 40];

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
  /** 1, or ASSIST_SPEED while assist mode is on. */
  private speed = 1;
  private unsubscribers: Array<() => void> = [];
  /** Idle tracking for adaptive hints. */
  private idleMs = 0;
  private idleNearMs = 0;
  private lastPos = { x: 0, y: 0 };
  /** Speedrun ghost: this attempt's path and the best run's replay. */
  private ghostPath: number[] = [];
  private ghostClock = 0;
  private ghostReplay?: { run: GhostRun; sprite: Phaser.GameObjects.Sprite };
  private isKernel = false;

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
    assist.forLevel(def.id);
    if (ladderLevel !== def.id) {
      ladder.reset();
      ladderLevel = def.id;
    }
    echo.newEpoch();
    this.idleMs = 0;
    this.idleNearMs = 0;
    this.ghostPath = [];
    this.ghostClock = 0;
    this.ghostReplay = undefined;
    this.isKernel = def.id === '1-5';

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
    addGlow(this.player.glowTarget(), theme.accent, 1.5);
    if (this.level.goal) addGlow(this.level.goal, theme.accent, 3);
    this.lastPos = { x: spawn.x, y: spawn.y };

    // Whatever the Glitch Director added earlier in this level comes back.
    for (const cp of assist.checkpoints) this.spawnAssistCheckpoint(cp.x, cp.y, false);
    for (const coin of assist.coins) new CoinEntity(this, coin.x, coin.y);
    this.setupGhost(def.id);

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
    this.applySpeed();
    this.listen();
    glitchIn(this);

    if (gameState.freshEntry) {
      this.time.delayedCall(1600, () => echo.event('level_start', {}, true));
    }
    if (this.isKernel) {
      echo.primeCorruptor({
        deathsThisRun: gameState.runDeaths,
        timeThisRun: Math.round(gameState.runMs / 1000),
        tokens: gameState.coins,
        levelsCleared: gameState.cleared.length,
      });
      this.time.delayedCall(gameState.freshEntry ? 5200 : 1500, () => echo.corruptor());
    }

    // Keys pressed while a menu was open must not fire a jump on return.
    const onResume = () => {
      input.clearTransient();
      this.applySpeed();
    };
    this.events.on('resume', onResume);

    this.events.once('shutdown', () => {
      this.events.off('resume', onResume);
      this.unsubscribers.forEach((off) => off());
      this.unsubscribers = [];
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

    // Assist mode slows the world (physics, tweens, timers) to 0.7x.
    const scaled = delta * this.speed;
    gameState.tick(delta);
    for (const tick of this.tickers) tick(scaled);
    this.hack.update(scaled);
    // The touch "E" button (keyboard E is handled in bindKeys).
    if (input.consumeInteract()) this.hack.openNearest();
    this.player.update(time, delta);
    this.carryRiders();
    this.trackIdle(delta);
    this.updateGhost(delta);

    // Fell out of the map: downward normally, upward when gravity is flipped.
    const fellUp = this.player.gravityDir < 0 && this.player.y < -160;
    if (this.player.y > this.level.heightPx + 120 || fellUp) this.killPlayer('pit');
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
      this.killPlayer('spike');
    });

    this.physics.add.overlap(this.player, this.groups.lethal, (_p, object) => {
      const cause = (object as Phaser.GameObjects.GameObject).getData?.('cause') as DeathCause | undefined;
      this.killPlayer(cause ?? 'hazard');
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
    this.input.keyboard?.on('keydown-H', () => {
      if (!this.finished) this.showHint(ladder.onRequest(), true);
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
      this.hitstop(55);
      return;
    }

    if (!player.hurt(enemy.x, this.time.now)) return;
    bus.emit('sfx', { name: 'hurt' });
    bus.emit('player:hurt', { x: player.x, y: player.y });
    this.burst(player.x, player.y, 0xff6b6b, 5);
    const alive = gameState.loseLife();
    this.onLifeLost('enemy');
    if (!alive) {
      this.markBug();
      this.gameOver();
    }
  }

  /** Freeze physics for a few frames: makes a stomp land. */
  private hitstop(ms: number): void {
    const world = this.physics.world;
    if (world.isPaused) return;
    world.pause();
    this.time.delayedCall(ms, () => {
      if (this.sys.isActive() && world.isPaused) world.resume();
    });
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
    const area = this.areaAt(checkpoint.spawnX, checkpoint.spawnY);
    bus.emit('checkpoint:reached', { x: checkpoint.spawnX, y: checkpoint.spawnY, area });
    if (this.isKernel) {
      echo.corruptor();
      return;
    }
    // Fast pace (tiles per second of progress) earns a "speed" quip instead.
    const tall = this.level.heightTiles > this.level.widthTiles;
    const progressTiles = tall
      ? (this.levelDef.playerStart.y * this.level.tileSize - checkpoint.spawnY) / this.level.tileSize
      : checkpoint.spawnX / this.level.tileSize - this.levelDef.playerStart.x;
    const pace = progressTiles / Math.max(1, gameState.attemptMs / 1000);
    echo.event(pace > (tall ? 2.2 : 4.2) && progressTiles > 12 ? 'speed' : 'checkpoint', { area });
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

  private killPlayer(cause: DeathCause = 'hazard'): void {
    if (this.dying || this.finished) return;
    this.dying = true;

    this.markBug();
    this.player.kill();
    const alive = gameState.loseLife();
    this.onLifeLost(cause);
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

    const assisted = gameState.stats.assisted || settings.assist;
    const timeMs = Math.round(gameState.attemptMs);
    const rank = assisted ? undefined : rankFor(timeMs, gameState.stats.deaths, this.levelDef.par);
    const newBest = save.recordBest(this.levelDef.id, {
      coins: gameState.levelCoins,
      score: gameState.score,
      ...(assisted ? {} : { timeMs, rank }),
    });
    if (newBest) this.saveGhost(timeMs);
    if (!gameState.cleared.includes(this.levelDef.id)) gameState.cleared.push(this.levelDef.id);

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
      timeMs: Math.round(gameState.attemptMs),
      deaths: gameState.stats.deaths,
      rewinds: gameState.stats.rewinds,
      tokensSpent: gameState.stats.tokensSpent,
      terminals: gameState.stats.terminals,
      assisted: gameState.stats.assisted || settings.assist,
    };

    this.scene.stop(SCENES.HUD);
    this.scene.start(SCENES.RESULT, result);
  }

  private pauseGame(): void {
    if (this.finished || this.dying) return;
    this.scene.pause();
    this.scene.launch(SCENES.PAUSE, { levelId: this.levelDef.id });
    this.scene.bringToTop(SCENES.PAUSE);
    this.scene.bringToTop(SCENES.FX);
  }

  /* ------------------------------------------------- ECHO, hints, Director */

  /** Bus listeners that live as long as this level attempt. */
  private listen(): void {
    this.unsubscribers.push(
      bus.on('terminal:solved', () => echo.event('terminal', {}, true)),
      bus.on('fragment:found', ({ complete }) =>
        echo.event('fragment', { extra: { exploitComplete: complete } }, true),
      ),
      bus.on('settings:changed', ({ key }) => {
        if (key === 'assist') this.applySpeed();
      }),
    );
  }

  /** Assist mode: 0.7x world speed and infinite lives. */
  private applySpeed(): void {
    const on = settings.assist;
    this.speed = on ? ASSIST_SPEED : 1;
    this.physics.world.timeScale = 1 / this.speed;
    this.tweens.timeScale = this.speed;
    this.time.timeScale = this.speed;
    this.anims.globalTimeScale = this.speed;
    gameState.setInfiniteLives(on);
  }

  /** A coarse label for "where": 10-tile columns, or 6-tile bands in tall levels. */
  areaAt(x: number, y: number): string {
    const tx = Math.floor(x / this.level.tileSize);
    const ty = Math.floor(y / this.level.tileSize);
    return this.level.heightTiles > this.level.widthTiles ? `y${Math.floor(ty / 6)}` : `x${Math.floor(tx / 10)}`;
  }

  /** Every lost life: ECHO reacts, hints escalate, the Director may step in. */
  private onLifeLost(cause: DeathCause): void {
    const { x, y } = this.player;
    const area = this.areaAt(x, Math.min(y, this.level.heightPx - 1));
    bus.emit('player:died', { cause, x, y, area });

    const stage = ladder.onDeath(area);
    if (stage) {
      this.time.delayedCall(900, () => this.showHint(stage, false, cause, area));
    } else if (this.isKernel && Math.random() < 0.5) {
      echo.corruptor();
    } else if (BUG_MILESTONES.includes(gameState.runDeaths)) {
      echo.event('bugs', { cause, area });
    } else {
      echo.event('death', { cause, area });
    }

    const deathsHere = ladder.deathsIn(area);
    if (assist.due(area, deathsHere)) {
      assist.mark(area, deathsHere);
      void this.runDirector(cause, area, deathsHere, x);
    }
  }

  private showHint(stage: HintStage, manual: boolean, cause?: DeathCause, area?: string): void {
    const authored = hintText(this.levelDef.hints, stage);
    const label = ['nudge', 'clue', 'solution'][stage - 1];
    echo.rephrase(
      `Rephrase the ${label} hint for the player, in ECHO's voice, keeping every fact. ${
        manual ? 'They asked for help.' : 'They keep failing here.'
      }`,
      `${HINT_PREFIX[stage - 1]}${authored}`,
      { cause, area, extra: { hintStage: stage, allHints: (this.levelDef.hints ?? []).join(' | ') } },
    );
  }

  /** Idling near a terminal or anywhere: hint ladder + an idle quip. */
  private trackIdle(delta: number): void {
    const moved = Math.abs(this.player.x - this.lastPos.x) + Math.abs(this.player.y - this.lastPos.y) > 2;
    this.lastPos = { x: this.player.x, y: this.player.y };
    if (moved) {
      this.idleMs = 0;
      this.idleNearMs = 0;
      return;
    }
    this.idleMs += delta;
    if (this.hack.nearTerminal) this.idleNearMs += delta;
    const nearTerminal = this.idleNearMs >= IDLE_NEAR_TERMINAL_MS;
    if (!nearTerminal && this.idleMs < IDLE_ANYWHERE_MS) return;
    this.idleMs = 0;
    this.idleNearMs = 0;
    const area = this.areaAt(this.player.x, this.player.y);
    bus.emit('player:idle', { nearTerminal, area });
    const stage = ladder.onIdle();
    if (stage) this.showHint(stage, false, undefined, area);
    else echo.event('idle', { area });
  }

  /** Ask the Glitch Director (model or rules) and apply its clamped tweak. */
  private async runDirector(cause: DeathCause, area: string, deathsHere: number, deathX: number): Promise<void> {
    const levelId = this.levelDef.id;
    const objects = this.levelDef.objects ?? [];
    const size = this.level.tileSize;
    const checkpointNearby = objects.some(
      (o) => o.type === 'checkpoint' && o.x * size <= deathX && deathX - o.x * size < 14 * size,
    ) || assist.checkpoints.some((c) => c.x * size <= deathX && deathX - c.x * size < 14 * size);
    const { tweak, source } = await decideTweak({
      cause,
      deathsHere,
      tokens: gameState.coins,
      tokensNeeded: this.hack.tokensNeededAfter(this.respawnPoint?.x ?? 0),
      checkpointNearby,
      hasEnemies: this.groups.enemies.countActive() > 0,
      hasGoo: objects.some((o) => o.type === 'hazard.leak'),
    });
    // The level may have changed while we waited.
    if (!this.sys.isActive() || this.levelDef.id !== levelId || this.finished) return;

    const changed = assist.apply(tweak);
    const parts: string[] = [];
    if (changed.enemy) parts.push(`enemies ${Math.round(assist.enemyScale * 100)}%`);
    if (changed.goo) parts.push(`leak ${Math.round(assist.gooScale * 100)}%`);
    if (changed.checkpoint && this.addAssistCheckpoint(deathX)) parts.push('+1 save point');
    if (changed.tokens > 0) {
      this.addAssistCoins(changed.tokens);
      parts.push(`+${changed.tokens} tokens`);
    }
    if (parts.length === 0) return;
    const summary = parts.join(', ');
    bus.emit('director:applied', { summary });
    const line = tweak.line && source === 'ai' ? tweak.line : undefined;
    if (line) echo.say('ECHO', `${line} [${summary}]`, 'ai');
    else {
      const { text } = echo.fallback('director');
      echo.say('ECHO', `${text} [${summary}]`, 'bank');
    }
  }

  /** Is this tile free to stand in (empty, with floor below)? */
  private standable(col: number, row: number): boolean {
    const map = this.levelDef.map;
    const kind = (c: number, r: number) => {
      const ch = map[r]?.[c];
      return ch === undefined ? 'solid' : (this.levelDef.legend[ch] ?? null);
    };
    const here = kind(col, row);
    const below = kind(col, row + 1);
    return here === null && kind(col, row - 1) !== 'solid' && (below === 'solid' || below === 'oneway');
  }

  /** Find floor a few tiles before the death spot and put a save point there. */
  private addAssistCheckpoint(deathX: number): boolean {
    const size = this.level.tileSize;
    const deathCol = Math.floor(deathX / size);
    const fromCol = Math.floor((this.respawnPoint?.x ?? 0) / size) + 2;
    for (let col = deathCol - 3; col >= Math.max(1, fromCol); col--) {
      for (let row = this.level.heightTiles - 2; row >= 1; row--) {
        if (!this.standable(col, row)) continue;
        if (assist.checkpoints.some((c) => Math.abs(c.x - col) < 3)) return false;
        assist.checkpoints.push({ x: col, y: row });
        this.spawnAssistCheckpoint(col, row, true);
        return true;
      }
    }
    return false;
  }

  private spawnAssistCheckpoint(col: number, row: number, announce: boolean): void {
    const { x, y } = this.level.tileToWorld(col, row);
    const checkpoint = new Checkpoint(this, x, y);
    checkpoint.setTint(0xffd166);
    if (announce) this.burst(x, y - 20, 0xffd166, 10);
  }

  /** Drop tokens on floor near where Patch will respawn. */
  private addAssistCoins(count: number): void {
    const size = this.level.tileSize;
    const base = this.respawnPoint ?? this.level.tileToWorld(this.levelDef.playerStart.x, this.levelDef.playerStart.y);
    const baseCol = Math.floor(base.x / size);
    let placed = 0;
    for (let offset = 1; offset < 12 && placed < count; offset++) {
      const col = baseCol + offset;
      for (let row = Math.floor(base.y / size) + 2; row >= 1; row--) {
        if (!this.standable(col, row)) continue;
        assist.coins.push({ x: col, y: row });
        const { x, y } = this.level.tileToWorld(col, row);
        new CoinEntity(this, x, y);
        this.burst(x, y, 0xffd166, 4);
        placed += 1;
        break;
      }
    }
  }

  /* --------------------------------------------------------- speedrun ghost */

  private setupGhost(levelId: string): void {
    const run = settings.ghost ? save.ghostFor(levelId) : undefined;
    if (!run || run.points.length < 4) return;
    const sprite = this.add
      .sprite(run.points[0], run.points[1], this.player.texture.key, 0)
      .setDepth(DEPTH.player - 3)
      .setAlpha(0.28)
      .setTint(0x7ef2ff)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.ghostReplay = { run, sprite };
  }

  private updateGhost(delta: number): void {
    this.ghostClock += delta;
    const index = Math.floor(this.ghostClock / GHOST_STEP_MS);
    // Record: one sample per step (x, y rounded).
    while (this.ghostPath.length / 2 <= index && this.ghostPath.length < 2 * 6000) {
      this.ghostPath.push(Math.round(this.player.x), Math.round(this.player.y));
    }
    const replay = this.ghostReplay;
    if (!replay) return;
    const points = replay.run.points;
    const count = points.length / 2;
    const i = Math.min(index, count - 1);
    const j = Math.min(i + 1, count - 1);
    const t = Math.min(1, (this.ghostClock - i * GHOST_STEP_MS) / GHOST_STEP_MS);
    const x = points[2 * i] + (points[2 * j] - points[2 * i]) * t;
    const y = points[2 * i + 1] + (points[2 * j + 1] - points[2 * i + 1]) * t;
    replay.sprite.setFlipX(points[2 * j] < points[2 * i]);
    replay.sprite.setPosition(x, y);
    replay.sprite.setVisible(index < count + 20);
  }

  private saveGhost(timeMs: number): void {
    if (this.ghostPath.length >= 4) save.saveGhost(this.levelDef.id, { timeMs, points: this.ghostPath });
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

