import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { bus } from '@/core/EventBus';
import { EXPLOITS, fragmentId, hasExploit, type ExploitId } from '@/systems/exploits';
import { save } from '@/systems/SaveManager';
import type { GameScene } from '@/scenes/GameScene';

/** Gold shimmering word: one piece of a hidden command. */
export class CmdFragment extends Phaser.GameObjects.Text {
  private id: string;
  private taken: boolean;

  constructor(
    scene: GameScene,
    x: number,
    y: number,
    private exploit: ExploitId,
    part: number,
  ) {
    const word = EXPLOITS.find((e) => e.id === exploit)?.parts[part] ?? '???';
    super(scene, x, y, word, {
      fontFamily: GAME.MONO,
      fontSize: '14px',
      fontStyle: 'bold',
      color: '#ffd700',
      stroke: '#3a2c00',
      strokeThickness: 4,
    });
    this.id = fragmentId(exploit, part);
    this.taken = save.hasFragment(this.id);
    scene.add.existing(this);
    this.setOrigin(0.5).setDepth(DEPTH.items);

    if (this.taken) {
      this.setAlpha(0.2);
      return;
    }
    scene.physics.add.existing(this, true);
    scene.groups.fragments.add(this);
    scene.tweens.add({ targets: this, alpha: 0.55, y: y - 5, duration: 600, yoyo: true, repeat: -1 });
  }

  collect(): void {
    if (this.taken) return;
    this.taken = true;
    save.collectFragment(this.id);
    bus.emit('sfx', { name: 'checkpoint' });

    const has = (f: string) => save.hasFragment(f);
    let text = `Fragment recovered: "${this.text}"`;
    if (hasExploit(this.exploit, has)) {
      if (this.exploit === 'secret') save.unlock('secret');
      text =
        this.exploit === 'noclip'
          ? 'EXPLOIT: sudo noclip. Press N to fly through walls for 5s.'
          : 'EXPLOIT: git checkout secret. A new level is on Level Select.';
    }
    bus.emit('toast', { text });
    bus.emit('fragment:found', { word: this.text, complete: hasExploit(this.exploit, has) });
    this.destroy();
  }
}
