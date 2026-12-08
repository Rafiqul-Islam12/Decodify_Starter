import { bus } from '@/core/EventBus';

/**
 * Player preferences that live outside the save file: assist mode, volume and
 * the ECHO voice. Persisted in localStorage, safe in Node (tests) and in
 * private browsing (falls back to defaults).
 */

const SETTINGS_KEY = 'decodify.settings.v1';

export interface SettingsData {
  /** Assist mode: 0.7x game speed and infinite lives. */
  assist: boolean;
  /** Master volume, 0..1. */
  volume: number;
  /** Read ECHO lines aloud with speechSynthesis. Off by default. */
  voice: boolean;
  /** Show the best-run ghost when replaying a level. */
  ghost: boolean;
}

const DEFAULTS: SettingsData = { assist: false, volume: 0.8, voice: false, ghost: true };

/** Game speed while assist mode is on. */
export const ASSIST_SPEED = 0.7;

function load(): SettingsData {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULTS };
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<SettingsData>;
    return {
      assist: typeof raw.assist === 'boolean' ? raw.assist : DEFAULTS.assist,
      volume:
        typeof raw.volume === 'number' && Number.isFinite(raw.volume)
          ? Math.min(1, Math.max(0, raw.volume))
          : DEFAULTS.volume,
      voice: typeof raw.voice === 'boolean' ? raw.voice : DEFAULTS.voice,
      ghost: typeof raw.ghost === 'boolean' ? raw.ghost : DEFAULTS.ghost,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

class Settings {
  private data: SettingsData = load();

  get assist(): boolean {
    return this.data.assist;
  }

  get volume(): number {
    return this.data.volume;
  }

  get voice(): boolean {
    return this.data.voice;
  }

  get ghost(): boolean {
    return this.data.ghost;
  }

  set<K extends keyof SettingsData>(key: K, value: SettingsData[K]): void {
    this.data[key] = value;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.data));
      }
    } catch {
      // Private mode: the setting still applies for this session.
    }
    bus.emit('settings:changed', { key });
  }
}

export const settings = new Settings();
