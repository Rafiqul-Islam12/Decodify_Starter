import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { addGlow } from '@/core/fx';
import { TEX } from '@/core/textures';
import { TerminalState, type TerminalConfig } from '@/systems/terminalLogic';
import type { GameScene } from '@/scenes/GameScene';

/**
 * A Patch Terminal: stand next to it and press E to rewrite a line of the
 * game's code. Stands on the floor of the tile it is placed in.
 */
export class Terminal extends Phaser.GameObjects.Image {
  readonly session: TerminalState;
  private prompt: Phaser.GameObjects.Text;

  constructor(scene: GameScene, x: number, y: number, config: TerminalConfig) {
    super(scene, x, y + GAME.TILE_SIZE / 2, TEX.terminal);
    this.session = new TerminalState(config);
    this.setOrigin(0.5, 1);
    this.setDepth(DEPTH.items);
    scene.add.existing(this);
    addGlow(this, 0x38f8ff, 3);

    this.prompt = scene.add
      .text(x, this.y - 46, '[E] HACK', {
        fontFamily: GAME.MONO,
        fontSize: '12px',
        color: '#38f8ff',
        backgroundColor: '#0b1220dd',
        padding: { x: 6, y: 3 },
      })
      .setOrigin(0.5, 1)
      .setDepth(DEPTH.effects)
      .setVisible(false);

    scene.hack.addTerminal(this);
  }

  setPrompt(visible: boolean): void {
    this.prompt.setVisible(visible);
  }
}
