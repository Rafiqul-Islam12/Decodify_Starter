import type { Theme, ThemeName } from '@/types';

/**
 * Visual themes: one neon-terminal palette per system layer that Patch
 * repairs. A level picks one with `"theme": "heap"`.
 *
 * Colours are plain numbers so you can pass them straight to Phaser.
 */
export const THEMES: Record<ThemeName, Theme> = {
  /** Boot Sector: cold cyan, the first light of a waking machine. */
  boot: {
    sky: 0x050b14,
    grid: 0x0e2638,
    circuit: 0x16506b,
    data: 0x3cf2ff,
    accent: 0x38f8ff,
    tile: 0x8aeeff,
  },
  /** Memory Heap: violet, cluttered, leaking. */
  heap: {
    sky: 0x0c0616,
    grid: 0x26103c,
    circuit: 0x4a1e6e,
    data: 0xd67bff,
    accent: 0xd16bff,
    tile: 0xcda4ff,
  },
  /** Network Stack: packet-green. */
  network: {
    sky: 0x03100a,
    grid: 0x0a3020,
    circuit: 0x12603a,
    data: 0x5bff9c,
    accent: 0x4dff8f,
    tile: 0x95ffc6,
  },
  /** Recycle Bin: amber, half-deleted. */
  recycle: {
    sky: 0x120a03,
    grid: 0x36200b,
    circuit: 0x6a3d12,
    data: 0xffb547,
    accent: 0xffa630,
    tile: 0xffd395,
  },
  /** Kernel Core: hot red, the source of the corruption. */
  kernel: {
    sky: 0x14040a,
    grid: 0x3a0c1a,
    circuit: 0x6e1530,
    data: 0xff5a7a,
    accent: 0xff3d6e,
    tile: 0xffa3b8,
  },
};

export const DEFAULT_THEME: ThemeName = 'boot';

export function resolveTheme(name?: string): Theme {
  if (name && name in THEMES) return THEMES[name as ThemeName];
  return THEMES[DEFAULT_THEME];
}
