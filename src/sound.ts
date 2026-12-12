const SOUND_PREF_KEY = 'gillani_sound_alerts';

let sharedAudioCtx: AudioContext | null = null;
let listenersAttached = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

export function isSoundEnabled(): boolean {
  try {
    return window.localStorage.getItem(SOUND_PREF_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(SOUND_PREF_KEY, enabled ? 'on' : 'off');
  } catch {
    // ignore storage errors
  }
}

export function attachAudioUnlockListeners(): void {
  if (typeof document === 'undefined' || listenersAttached) return;
  listenersAttached = true;
  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  };
  document.addEventListener('pointerdown', unlock, { passive: true });
  document.addEventListener('keydown', unlock, { passive: true });
}

export async function unlockAndTestChime(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    scheduleNotes(ctx, [
      { freq: 587.33, start: 0, duration: 0.14, gain: 0.12, type: 'triangle' },
      { freq: 880, start: 0.11, duration: 0.22, gain: 0.14, type: 'sine' },
    ]);
    return true;
  } catch {
    return false;
  }
}

interface ToneStep {
  freq: number;
  start: number;
  duration: number;
  gain: number;
  type: OscillatorType;
}

function scheduleNotes(ctx: AudioContext, notes: ToneStep[]): void {
  const baseTime = ctx.currentTime + 0.01;
  for (const step of notes) {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = step.type;
    osc.frequency.setValueAtTime(step.freq, baseTime + step.start);

    amp.gain.setValueAtTime(0.0001, baseTime + step.start);
    amp.gain.exponentialRampToValueAtTime(step.gain, baseTime + step.start + 0.018);
    amp.gain.exponentialRampToValueAtTime(0.0001, baseTime + step.start + step.duration);

    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(baseTime + step.start);
    osc.stop(baseTime + step.start + step.duration + 0.02);
  }
}

function playNotesIfEnabled(notes: ToneStep[]): void {
  if (!isSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(() => scheduleNotes(ctx, notes))
      .catch(() => {});
    return;
  }
  scheduleNotes(ctx, notes);
}

/** Warm two-tone kitchen ticket chime (C5 -> G5) */
export function playNewOrderChime(): void {
  playNotesIfEnabled([
    { freq: 523.25, start: 0, duration: 0.18, gain: 0.16, type: 'triangle' },
    { freq: 783.99, start: 0.15, duration: 0.34, gain: 0.18, type: 'sine' },
  ]);
}

/** Crisp service bell double-ring (E5 -> A5 -> E5 -> A5) */
export function playWaiterBellChime(): void {
  playNotesIfEnabled([
    { freq: 659.25, start: 0, duration: 0.16, gain: 0.16, type: 'sine' },
    { freq: 880.0, start: 0.12, duration: 0.24, gain: 0.18, type: 'sine' },
    { freq: 659.25, start: 0.34, duration: 0.16, gain: 0.15, type: 'sine' },
    { freq: 880.0, start: 0.46, duration: 0.3, gain: 0.17, type: 'sine' },
  ]);
}

/** Gentle ready-for-pickup chime (G5 -> B5) */
export function playReadyChime(): void {
  playNotesIfEnabled([
    { freq: 783.99, start: 0, duration: 0.14, gain: 0.12, type: 'sine' },
    { freq: 987.77, start: 0.12, duration: 0.28, gain: 0.14, type: 'sine' },
  ]);
}
