import { TEX } from '@/core/textures';
import { Enemy } from '@/entities/Enemy';
import type { GameScene } from '@/scenes/GameScene';

const BIG_SPEED = 48;
const SMALL_SPEED = 92;
const SMALL_SCALE = 0.65;
/** Newborn children cannot hurt, so the stomp that made them is not punished. */
const HATCH_MS = 450;

/**
 * ForkBomb: a process that forks when you kill it.
 *
 * Stomp the big one and it splits into two small, faster copies that pop out to
 * either side. The small ones die normally.
 */
export class ForkBomb extends Enemy {
  private dir: number;
  /** While in the air after hatching, keep the launch velocity. */
  private airborneUntilLanded = false;

  constructor(
    scene: GameScene,
    x: number,
    y: number,
    readonly small = false,
    dir = -1,
  ) {
    super(scene, x, y, TEX.forkBomb, 0);
    this.dir = dir;
    this.speed = small ? SMALL_SPEED : BIG_SPEED;
    this.points = small ? 50 : 150;
    scene.groups.enemies.add(this);
    this.body.setSize(26, 26);
    this.body.setOffset(3, 6);
    if (small) this.setScale(SMALL_SCALE);
    this.play('forkbomb-pulse');
  }

  override kill(): void {
    if (!this.alive) return;
    const scene = this.scene as GameScene;
    const { x, y } = this;
    super.kill();
    if (this.small) return;

    // Spawn on the next tick: we are inside a physics overlap callback here.
    scene.time.delayedCall(0, () => {
      for (const side of [-1, 1]) {
        const child = new ForkBomb(scene, x + side * 14, y - 4, true, side);
        child.harmlessUntil = scene.time.now + HATCH_MS;
        child.airborneUntilLanded = true;
        child.setVelocity(side * 150, -260);
      }
    });
  }

  protected tick(): void {
    if (this.airborneUntilLanded) {
      if (!this.body.blocked.down || this.body.velocity.y < 0) return;
      this.airborneUntilLanded = false;
    }

    if (this.body.blocked.left) this.dir = 1;
    if (this.body.blocked.right) this.dir = -1;

    // Turn at ledges, but only while standing on something.
    const level = (this.scene as GameScene).level;
    if (level && this.body.blocked.down) {
      const aheadX = this.body.center.x + this.dir * (this.body.halfWidth + 4);
      if (!level.isSolidAt(aheadX, this.body.bottom + 4)) this.dir *= -1;
    }

    this.setVelocityX(this.dir * this.moveSpeed);
    this.setFlipX(this.dir > 0);
  }
}
