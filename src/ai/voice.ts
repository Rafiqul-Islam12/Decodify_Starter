import { settings } from '@/systems/Settings';
import type { Speaker } from '@/types';

/**
 * Optional voice: ECHO (and The Corruptor) read aloud with the browser's own
 * speechSynthesis. Offline, free, off by default (Pause menu toggle). Missing
 * support simply means silence.
 */

function synth(): SpeechSynthesis | null {
  try {
    return typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
  } catch {
    return null;
  }
}

export function voiceSupported(): boolean {
  return synth() !== null;
}

export function speak(text: string, speaker: Speaker = 'ECHO'): void {
  const s = synth();
  if (!s || !settings.voice || !text) return;
  try {
    s.cancel();
    const utterance = new SpeechSynthesisUtterance(text.replace(/[{}<>*_#`]/g, ''));
    utterance.rate = speaker === 'CORRUPTOR' ? 0.85 : 1.1;
    utterance.pitch = speaker === 'CORRUPTOR' ? 0.4 : 1.3;
    utterance.volume = Math.max(0, Math.min(1, settings.volume));
    s.speak(utterance);
  } catch {
    // never let speech break the game
  }
}

export function stopSpeaking(): void {
  try {
    synth()?.cancel();
  } catch {
    // ignore
  }
}
