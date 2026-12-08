import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { input, type TouchAction } from '@/systems/InputManager';

/**
 * On-screen controls for touch devices.
 *
 * They talk to the same InputManager as the keyboard, so the player code does
 * not know or care which one is in use. Add buttons here for new actions.
 *
 * Layout: move pad bottom-left; jump, dash, rewind and the terminal key (E)
 * bottom-right. The middle of the bottom edge is left free for the ECHO box.
 */
export class TouchControls {
  private objects: Phaser.GameObjects.GameObject[] = [];

  constructor(private scene: Phaser.Scene) {
    scene.input.addPointer(3);

    const right = GAME.WIDTH;
    const bottom = GAME.HEIGHT;
    this.makeButton(76, bottom - 76, 38, '◀', 'left');
    this.makeButton(168, bottom - 76, 38, '▶', 'right');
    this.makeButton(right - 84, bottom - 92, 46, '⤒', 'jump');
    this.makeButton(right - 190, bottom - 62, 30, 'DASH', 'dash', 13);
    this.makeButton(right - 190, bottom - 150, 26, '⟲', 'rewind');
    this.makeButton(right - 84, bottom - 196, 30, 'E', 'interact', 22, 0x38f8ff);
  }

  private makeButton(
    x: number,
    y: number,
    radius: number,
    glyph: string,
    action: TouchAction,
    fontSize = Math.round(radius * 0.8),
    color = 0xffffff,
  ): void {
    const circle = this.scene.add
      .circle(x, y, radius, color, 0.16)
      .setStrokeStyle(2, color, 0.45)
      .setScrollFactor(0)
      .setDepth(DEPTH.hud)
      .setInteractive({ useHandCursor: false });

    const label = this.scene.add
      .text(x, y, glyph, {
        fontFamily: GAME.FONT,
        fontSize: `${fontSize}px`,
        color: '#ffffff',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(DEPTH.hud);

    const press = (down: boolean) => {
      input.setTouch(action, down);
      circle.setFillStyle(color, down ? 0.34 : 0.16);
    };

    circle.on('pointerdown', () => press(true));
    circle.on('pointerup', () => press(false));
    circle.on('pointerout', () => press(false));
    circle.on('pointerupoutside', () => press(false));

    this.objects.push(circle, label);
  }

  destroy(): void {
    input.setTouch('left', false);
    input.setTouch('right', false);
    input.setTouch('jump', false);
    this.objects.forEach((object) => object.destroy());
    this.objects = [];
  }
}
