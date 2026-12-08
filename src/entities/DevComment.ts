import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { decodeText } from '@/systems/decodeText';
import type { GameScene } from '@/scenes/GameScene';

const RADIUS = 220;
const MS_PER_LETTER = 28;

/** A developer's comment left on the wall; it decodes as Patch comes near. */
export class DevComment extends Phaser.GameObjects.Text {
  private full: string;
  private revealed = 0;
  private elapsed = 0;

  constructor(scene: GameScene, x: number, y: number, text: string) {
    super(scene, x, y, '', {
      fontFamily: GAME.MONO,
      fontSize: '14px',
      color: '#7fd6a0',
      backgroundColor: '#04120bcc',
      padding: { x: 8, y: 6 },
    });
    this.full = text
      .split('\n')
      .map((line) => `// ${line}`)
      .join('\n');
    scene.add.existing(this);
    this.setOrigin(0.5).setDepth(DEPTH.tiles + 2).setAlpha(0.75);
    this.setText(decodeText(this.full, 0, 0));
    scene.addTicker((delta) => this.tick(scene, delta));
  }

  private tick(scene: GameScene, delta: number): void {
    if (this.revealed >= this.full.length) return;
    this.elapsed += delta;
    const near =
      Phaser.Math.Distance.Between(this.x, this.y, scene.player.x, scene.player.y) < RADIUS;
    if (near) {
      this.revealed += delta / MS_PER_LETTER;
      this.setAlpha(1);
    }
    this.setText(decodeText(this.full, this.revealed, Math.floor(this.elapsed / 90)));
  }
}
