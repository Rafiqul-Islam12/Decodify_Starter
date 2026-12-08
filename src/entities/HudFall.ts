import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { bus } from '@/core/EventBus';
import type { GameScene } from '@/scenes/GameScene';

const FALL_MS = 900;

/**
 * The meta moment: when Patch passes `triggerX`, the level name drops out of
 * the HUD into the world and becomes a one-way platform.
 *
 * `landX` is the centre of where it lands, `landTop` the platform's surface.
 */
export class HudFall extends Phaser.GameObjects.Text {
  private fallen = false;

  constructor(scene: GameScene, triggerX: number, private landX: number, private landTop: number) {
    super(scene, 0, 0, scene.levelDef.name, {
      fontFamily: GAME.FONT,
      fontSize: '30px',
      fontStyle: 'bold',
      color: '#ffffff',
      stroke: '#38f8ff',
      strokeThickness: 3,
    });
    scene.add.existing(this);
    this.setOrigin(0.5, 0).setDepth(DEPTH.platforms).setVisible(false);
    scene.addTicker(() => {
      if (!this.fallen && scene.player.x >= triggerX) this.drop(scene);
    });
  }

  private drop(scene: GameScene): void {
    this.fallen = true;
    bus.emit('hud:title-drop', { levelId: scene.levelDef.id });
    bus.emit('sfx', { name: 'rewind' });

    const camera = scene.cameras.main;
    this.setPosition(camera.scrollX + GAME.WIDTH / 2, camera.scrollY + 9).setVisible(true);
    scene.tweens.add({ targets: this, x: this.landX, duration: FALL_MS, ease: 'Sine.easeInOut' });
    scene.tweens.add({
      targets: this,
      y: this.landTop - 4,
      duration: FALL_MS,
      ease: 'Bounce.easeOut',
      onComplete: () => this.solidify(scene),
    });
  }

  private solidify(scene: GameScene): void {
    const zone = scene.add.zone(this.landX, this.landTop + 6, this.width, 12);
    scene.physics.add.existing(zone, true);
    const body = zone.body as Phaser.Physics.Arcade.StaticBody;
    body.checkCollision.down = body.checkCollision.left = body.checkCollision.right = false;
    scene.groups.blocks.add(zone);
    scene.cameras.main.shake(120, 0.006);
    bus.emit('sfx', { name: 'land' });
  }
}
