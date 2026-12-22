// Minimal WebAudio feedback: short soft blips for find/miss/victory. No
// background music — just interaction confirmation. The context is lazy
// (created on the first gesture-driven call, per autoplay policy) and the
// mute state persists per device.
const MUTED_KEY = "georush:sfx-muted";

let ctx: AudioContext | null = null;
let muted = false;
try {
  muted = localStorage.getItem(MUTED_KEY) === "1";
} catch {
  // Storage can throw in private modes; sounds just start unmuted.
}

function audio(): AudioContext | null {
  if (muted) {
    return null;
  }
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") {
      void ctx.resume();
    }
    return ctx;
  } catch {
    return null;
  }
}

function blip(freq: number, delay: number, duration: number, gain: number): void {
  const audioCtx = audio();
  if (!audioCtx) {
    return;
  }
  const osc = audioCtx.createOscillator();
  const amp = audioCtx.createGain();
  osc.type = "sine";
  osc.frequency.value = freq;
  const at = audioCtx.currentTime + delay;
  amp.gain.setValueAtTime(0, at);
  amp.gain.linearRampToValueAtTime(gain, at + 0.01);
  amp.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  osc.connect(amp);
  amp.connect(audioCtx.destination);
  osc.start(at);
  osc.stop(at + duration + 0.05);
}

const COMBO_NOTES: readonly (readonly [number, number] | readonly [number, number, number])[] = [
  [660, 880],
  [740, 988],
  [831, 1109],
  [932, 1245],
  [1047, 1319, 1568],
];

export const sfx = {
  get muted(): boolean {
    return muted;
  },
  toggle(): boolean {
    muted = !muted;
    try {
      localStorage.setItem(MUTED_KEY, muted ? "1" : "0");
    } catch {
      // Preference is best-effort; the toggle still works this session.
    }
    return muted;
  },
  correct(streak = 1): void {
    const notes = COMBO_NOTES[Math.min(Math.max(streak, 1) - 1, COMBO_NOTES.length - 1)];
    if (notes.length === 3) {
      blip(notes[0], 0, 0.12, 0.07);
      blip(notes[1], 0.07, 0.12, 0.06);
      blip(notes[2], 0.14, 0.18, 0.06);
    } else {
      blip(notes[0], 0, 0.12, 0.07);
      blip(notes[1], 0.07, 0.14, 0.06);
    }
  },
  comboBreak(): void {
    blip(220, 0, 0.12, 0.06);
    blip(145, 0.09, 0.16, 0.05);
  },
  waterTap(): void {
    blip(320, 0, 0.045, 0.018);
  },
  miss(): void {
    blip(150, 0, 0.16, 0.05);
  },
  /** Slot-machine tick for the map-roll sweep; pitch rises as it slows. */
  tick(progress: number): void {
    blip(440 + progress * 260, 0, 0.04, 0.028);
  },
  win(): void {
    blip(523, 0, 0.14, 0.07);
    blip(659, 0.12, 0.14, 0.07);
    blip(784, 0.24, 0.24, 0.08);
  },
  heartbeat(secondsLeft: number): void {
    const tight = secondsLeft <= 5;
    blip(95, 0, 0.1, 0.045);
    blip(78, tight ? 0.09 : 0.11, 0.11, 0.045);
  },
  timesUp(): void {
    blip(260, 0, 0.16, 0.07);
    blip(195, 0.12, 0.2, 0.07);
    blip(130, 0.26, 0.38, 0.08);
  },
  /** Versus skip: a crisp neutral shuffle, never a reward chime. */
  skip(): void {
    blip(390, 0, 0.07, 0.03);
    blip(310, 0.05, 0.07, 0.03);
  },
  /** Lead change: bright when you take it, tense when you lose it. */
  leadChange(gained: boolean): void {
    if (gained) {
      blip(587, 0, 0.08, 0.045);
      blip(784, 0.07, 0.12, 0.045);
    } else {
      blip(330, 0, 0.09, 0.04);
      blip(277, 0.09, 0.12, 0.04);
    }
  },
  /** Opponent enters the home stretch: one urgent, short alarm sting. */
  finalStretch(): void {
    blip(784, 0, 0.09, 0.05);
    blip(988, 0.09, 0.09, 0.05);
    blip(1175, 0.18, 0.14, 0.05);
  },
};
