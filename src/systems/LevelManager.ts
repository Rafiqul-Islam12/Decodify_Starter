import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { resolveTheme } from '@/config/theme';
import { createEntity } from '@/core/Registry';
import { TEX } from '@/core/textures';
import { levelHeight, levelWidth, kindForChar } from '@/data/legend';
import { Spring } from '@/entities/Spring';
import { Spikes } from '@/entities/Spikes';
import { tileCenter } from '@/utils/math';
import type { GameScene } from '@/scenes/GameScene';
import type { Goal } from '@/entities/Goal';
import type { LevelDef, TileKind } from '@/types';

/**
 * Turns a level definition into a playable world.
 *
 * Responsibilities:
 *  - draw tiles
 *  - build *merged* static bodies for solid and one-way runs
 *  - place objects through the entity registry
 *  - answer `isSolidAt()` for enemies and other systems
 *
 * It knows nothing about the player, HUD, or scoring.
 */
export class LevelManager {
  readonly tileSize: number;
  readonly widthTiles: number;
  readonly heightTiles: number;
  readonly widthPx: number;
  readonly heightPx: number;

  readonly solids: Phaser.Physics.Arcade.StaticGroup;
  readonly oneways: Phaser.Physics.Arcade.StaticGroup;
  /** Corrupted blocks: solid, except to a player who is phasing (dashing). */
  readonly corrupts: Phaser.Physics.Arcade.StaticGroup;

  goal?: Goal;

  private solidGrid = new Set<string>();
  private corruptGrid = new Set<string>();
  private corruptImages: Phaser.GameObjects.Image[] = [];
  private dynamicSolids: Array<(px: number, py: number) => boolean> = [];
  private spawned: Phaser.GameObjects.GameObject[] = [];

  constructor(
    private scene: GameScene,
    private def: LevelDef,
  ) {
    this.tileSize = def.tileSize ?? GAME.TILE_SIZE;
    this.widthTiles = levelWidth(def);
    this.heightTiles = levelHeight(def);
    this.widthPx = this.widthTiles * this.tileSize;
    this.heightPx = this.heightTiles * this.tileSize;

    this.solids = scene.physics.add.staticGroup();
    this.oneways = scene.physics.add.staticGroup();
    this.corrupts = scene.physics.add.staticGroup();
  }

  build(): void {
    this.buildTiles();
    this.buildBodies();
    this.spawnObjects();
    this.animateCorruption();

    this.scene.physics.world.setBounds(0, 0, this.widthPx, this.heightPx);
  }

  /** Tile coordinates -> centre of that tile, in pixels. */
  tileToWorld(tx: number, ty: number): { x: number; y: number } {
    return { x: tileCenter(tx, this.tileSize), y: tileCenter(ty, this.tileSize) };
  }

  /** Is the tile under this world position solid? Used for ledge detection. */
  isSolidAt(px: number, py: number): boolean {
    const col = Math.floor(px / this.tileSize);
    const row = Math.floor(py / this.tileSize);
    return this.solidGrid.has(`${col},${row}`) || this.dynamicSolids.some((test) => test(px, py));
  }

  /** Let a non-tile object (a hackable block) count as floor. */
  addDynamicSolid(test: (px: number, py: number) => boolean): void {
    this.dynamicSolids.push(test);
  }

  /** Does this rectangle (in pixels) touch any corrupt tile? */
  overlapsCorrupt(left: number, top: number, right: number, bottom: number): boolean {
    if (this.corruptGrid.size === 0) return false;
    const c0 = Math.floor((left + 1) / this.tileSize);
    const c1 = Math.floor((right - 1) / this.tileSize);
    const r0 = Math.floor((top + 1) / this.tileSize);
    const r1 = Math.floor((bottom - 1) / this.tileSize);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (this.corruptGrid.has(`${c},${r}`)) return true;
      }
    }
    return false;
  }

  private kindAt(x: number, y: number): TileKind | null {
    const row = this.def.map[y];
    if (!row) return null;
    const char = row[x] ?? '.';
    return kindForChar(this.def, char);
  }

  private buildTiles(): void {
    // Tiles are drawn in greys; the theme colour turns them into this layer's neon.
    const tint = resolveTheme(this.def.theme).tile;
    for (let y = 0; y < this.heightTiles; y++) {
      for (let x = 0; x < this.widthTiles; x++) {
        const kind = this.kindAt(x, y);
        if (!kind) continue;

        const px = tileCenter(x, this.tileSize);
        const py = tileCenter(y, this.tileSize);

        switch (kind) {
          case 'solid': {
            this.solidGrid.add(`${x},${y}`);
            const exposedTop = this.kindAt(x, y - 1) !== 'solid';
            this.scene.add
              .image(px, py, exposedTop ? TEX.tileGrass : TEX.tileDirt)
              .setDepth(DEPTH.tiles)
              .setTint(tint);
            break;
          }
          case 'oneway':
            this.scene.add.image(px, py, TEX.tileOneway).setDepth(DEPTH.oneway).setTint(tint);
            break;
          case 'spike':
            this.spawned.push(new Spikes(this.scene, px, py));
            break;
          case 'spring':
            this.spawned.push(new Spring(this.scene, px, py));
            break;
          case 'corrupt':
            // Enemies treat corruption as ground, so it counts for ledge checks.
            this.solidGrid.add(`${x},${y}`);
            this.corruptGrid.add(`${x},${y}`);
            this.corruptImages.push(
              this.scene.add.image(px, py, TEX.tileCorrupt).setDepth(DEPTH.tiles),
            );
            break;
        }
      }
    }
  }

  /**
   * One body per contiguous run of tiles, not one per tile. Fewer bodies means
   * fewer collision checks and no "catching" on seams between tiles.
   */
  private buildBodies(): void {
    for (let y = 0; y < this.heightTiles; y++) {
      this.buildRunsInRow(y, 'solid', this.solids);
      this.buildRunsInRow(y, 'oneway', this.oneways, true);
      this.buildRunsInRow(y, 'corrupt', this.corrupts);
    }
  }

  /**
   * Red flicker: all corrupt tiles pulse together, and every so often a few of
   * them swap to a "torn" frame for a moment.
   */
  private animateCorruption(): void {
    if (this.corruptImages.length === 0) return;
    const images = this.corruptImages;
    this.scene.tweens.add({
      targets: images,
      alpha: 0.62,
      duration: 70,
      yoyo: true,
      repeat: -1,
      repeatDelay: 380,
      ease: 'Stepped',
    });
    this.scene.time.addEvent({
      delay: 140,
      loop: true,
      callback: () => {
        for (const image of images) {
          const torn = Math.random() < 0.12;
          image.setTexture(torn ? TEX.tileCorruptAlt : TEX.tileCorrupt);
          image.x = tileCenter(Math.floor(image.x / this.tileSize), this.tileSize) + (torn ? 2 : 0);
        }
      },
    });
  }

  private buildRunsInRow(
    y: number,
    kind: TileKind,
    group: Phaser.Physics.Arcade.StaticGroup,
    oneWay = false,
  ): void {
    let runStart = -1;

    const close = (endExclusive: number) => {
      if (runStart < 0) return;
      const count = endExclusive - runStart;
      const width = count * this.tileSize;
      const cx = runStart * this.tileSize + width / 2;
      const cy = y * this.tileSize + this.tileSize / 2;

      const rect = this.scene.add.rectangle(cx, cy, width, this.tileSize, 0x000000, 0);
      this.scene.physics.add.existing(rect, true);
      const body = rect.body as Phaser.Physics.Arcade.StaticBody;
      if (oneWay) {
        // Only the top face collides: jump up through it, stand on top.
        body.checkCollision.down = false;
        body.checkCollision.left = false;
        body.checkCollision.right = false;
      }
      group.add(rect);
      runStart = -1;
    };

    for (let x = 0; x <= this.widthTiles; x++) {
      const matches = x < this.widthTiles && this.kindAt(x, y) === kind;
      if (matches && runStart < 0) runStart = x;
      if (!matches) close(x);
    }
  }

  private spawnObjects(): void {
    for (const spec of this.def.objects ?? []) {
      const world = {
        ...spec,
        x: tileCenter(spec.x, this.tileSize),
        y: tileCenter(spec.y, this.tileSize),
      };

      const object = createEntity(this.scene, world);
      if (!object) continue;
      this.spawned.push(object);

      if (spec.type === 'goal') this.goal = object as Goal;
    }
  }
}
