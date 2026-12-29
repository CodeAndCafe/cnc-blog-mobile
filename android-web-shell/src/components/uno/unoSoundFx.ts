let sharedUnoAudioCtx: AudioContext | null = null;

function getUnoAudioContext(): AudioContext | null {
  try {
    const Ctor =
      typeof window !== 'undefined'
        ? (window.AudioContext ??
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (!Ctor) return null;
    if (!sharedUnoAudioCtx) sharedUnoAudioCtx = new Ctor();
    if (sharedUnoAudioCtx.state === 'suspended') {
      void sharedUnoAudioCtx.resume().catch(() => {});
    }
    return sharedUnoAudioCtx;
  } catch {
    return null;
  }
}

export type UnoSfxKind =
  | 'card_slide'
  | 'card_slap'
  | 'reverse_chime'
  | 'skip_whoosh'
  | 'stack_charge'
  | 'wild_prism'
  | 'uno_fanfare'
  | 'catch_alarm'
  | 'bluff_caught'
  | 'mercy_ko'
  | 'emote_pop'
  | 'victory'
  | 'defeat';

export function playUnoSound(kind: UnoSfxKind, muted: boolean): void {
  if (muted) return;
  const ctx = getUnoAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;

    const tone = (
      freq: number,
      start: number,
      dur: number,
      type: OscillatorType,
      gainVal: number,
      endFreq?: number,
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      if (endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), start + dur);
      }
      gain.gain.setValueAtTime(gainVal, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur);
    };

    const noiseSwipe = (start: number, dur: number, gainVal: number, filterHz: number) => {
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(filterHz, start);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(gainVal, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(start);
    };

    switch (kind) {
      case 'card_slide':
        noiseSwipe(now, 0.08, 0.09, 1800);
        tone(420, now, 0.05, 'sine', 0.04, 560);
        break;
      case 'card_slap':
        noiseSwipe(now, 0.07, 0.14, 1100);
        tone(220, now, 0.08, 'triangle', 0.12, 95);
        break;
      case 'reverse_chime':
        tone(440, now, 0.1, 'triangle', 0.09, 659);
        tone(659, now + 0.08, 0.12, 'triangle', 0.09, 440);
        break;
      case 'skip_whoosh':
        noiseSwipe(now, 0.12, 0.11, 2200);
        tone(680, now, 0.11, 'sine', 0.09, 240);
        break;
      case 'stack_charge':
        tone(240, now, 0.11, 'sawtooth', 0.1, 480);
        tone(360, now + 0.06, 0.16, 'triangle', 0.11, 720);
        break;
      case 'wild_prism':
        tone(523, now, 0.1, 'sine', 0.09);
        tone(659, now + 0.06, 0.1, 'sine', 0.09);
        tone(784, now + 0.12, 0.12, 'sine', 0.1);
        tone(1046, now + 0.18, 0.16, 'triangle', 0.1);
        break;
      case 'uno_fanfare':
        tone(523, now, 0.09, 'triangle', 0.13);
        tone(659, now + 0.08, 0.09, 'triangle', 0.13);
        tone(784, now + 0.16, 0.12, 'triangle', 0.14);
        tone(1046, now + 0.25, 0.28, 'sine', 0.15);
        break;
      case 'catch_alarm':
        tone(320, now, 0.1, 'square', 0.09, 220);
        tone(240, now + 0.11, 0.14, 'square', 0.1, 160);
        break;
      case 'bluff_caught':
        tone(740, now, 0.09, 'sawtooth', 0.1, 988);
        tone(523, now + 0.09, 0.18, 'triangle', 0.12, 392);
        break;
      case 'mercy_ko':
        tone(130, now, 0.34, 'sawtooth', 0.17, 36);
        noiseSwipe(now, 0.36, 0.18, 420);
        break;
      case 'emote_pop':
        tone(540, now, 0.06, 'sine', 0.07, 820);
        break;
      case 'victory':
        tone(523, now, 0.11, 'triangle', 0.12);
        tone(659, now + 0.1, 0.11, 'triangle', 0.12);
        tone(784, now + 0.2, 0.14, 'triangle', 0.13);
        tone(1046, now + 0.32, 0.32, 'sine', 0.14);
        break;
      case 'defeat':
        tone(349, now, 0.16, 'triangle', 0.1, 293);
        tone(293, now + 0.16, 0.24, 'triangle', 0.1, 196);
        break;
    }
  } catch {
    // Non-fatal Web Audio error
  }
}
