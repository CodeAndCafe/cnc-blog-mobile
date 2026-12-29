let sharedKittensAudioCtx: AudioContext | null = null;

function getKittensAudioContext(): AudioContext | null {
  try {
    const Ctor =
      typeof window !== 'undefined'
        ? (window.AudioContext ??
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (!Ctor) return null;
    if (!sharedKittensAudioCtx) sharedKittensAudioCtx = new Ctor();
    if (sharedKittensAudioCtx.state === 'suspended') {
      void sharedKittensAudioCtx.resume().catch(() => {});
    }
    return sharedKittensAudioCtx;
  } catch {
    return null;
  }
}

export type KittensSfxKind =
  | 'card_flick'
  | 'fuse_tick'
  | 'defuse_laser'
  | 'nope_horn'
  | 'yup_chime'
  | 'cat_meow'
  | 'shuffle_riffle'
  | 'future_shimmer'
  | 'explosion_boom'
  | 'implosion_whoosh'
  | 'combo_flash'
  | 'blind_curse'
  | 'emote_pop'
  | 'victory'
  | 'defeat';

export function playKittensSound(kind: KittensSfxKind, muted: boolean): void {
  if (muted) return;
  const ctx = getKittensAudioContext();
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
        osc.frequency.exponentialRampToValueAtTime(Math.max(28, endFreq), start + dur);
      }
      gain.gain.setValueAtTime(gainVal, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur);
    };

    const noiseBurst = (start: number, dur: number, gainVal: number, filterHz: number) => {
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
      case 'card_flick':
        noiseBurst(now, 0.065, 0.09, 1900);
        tone(410, now, 0.05, 'triangle', 0.05, 580);
        break;
      case 'fuse_tick':
        tone(960, now, 0.035, 'square', 0.04, 720);
        noiseBurst(now + 0.01, 0.03, 0.04, 3400);
        break;
      case 'defuse_laser':
        tone(340, now, 0.14, 'sine', 0.09, 1080);
        tone(680, now + 0.1, 0.18, 'triangle', 0.1, 1320);
        break;
      case 'nope_horn':
        tone(220, now, 0.16, 'sawtooth', 0.12, 145);
        tone(165, now + 0.11, 0.2, 'sawtooth', 0.11, 110);
        break;
      case 'yup_chime':
        tone(523, now, 0.09, 'triangle', 0.11, 659);
        tone(784, now + 0.08, 0.14, 'sine', 0.12, 1046);
        break;
      case 'cat_meow':
        tone(540, now, 0.11, 'triangle', 0.08, 760);
        tone(760, now + 0.11, 0.14, 'triangle', 0.07, 460);
        break;
      case 'shuffle_riffle':
        noiseBurst(now, 0.045, 0.08, 2200);
        noiseBurst(now + 0.05, 0.045, 0.08, 2500);
        noiseBurst(now + 0.1, 0.055, 0.09, 2000);
        break;
      case 'future_shimmer':
        tone(660, now, 0.1, 'sine', 0.07);
        tone(880, now + 0.07, 0.11, 'sine', 0.08);
        tone(1175, now + 0.14, 0.16, 'sine', 0.09);
        break;
      case 'explosion_boom':
        tone(120, now, 0.42, 'sawtooth', 0.19, 32);
        tone(75, now + 0.04, 0.48, 'sine', 0.2, 28);
        noiseBurst(now, 0.45, 0.22, 340);
        break;
      case 'implosion_whoosh':
        tone(780, now, 0.28, 'sine', 0.12, 95);
        noiseBurst(now, 0.3, 0.14, 900);
        tone(95, now + 0.26, 0.22, 'sawtooth', 0.14, 42);
        break;
      case 'combo_flash':
        tone(440, now, 0.08, 'triangle', 0.1, 660);
        tone(660, now + 0.07, 0.12, 'triangle', 0.11, 990);
        break;
      case 'blind_curse':
        tone(310, now, 0.15, 'sawtooth', 0.08, 190);
        tone(240, now + 0.13, 0.18, 'triangle', 0.08, 140);
        break;
      case 'emote_pop':
        tone(560, now, 0.06, 'sine', 0.07, 840);
        break;
      case 'victory':
        tone(523, now, 0.1, 'triangle', 0.12);
        tone(659, now + 0.09, 0.1, 'triangle', 0.12);
        tone(784, now + 0.18, 0.13, 'triangle', 0.13);
        tone(1046, now + 0.29, 0.32, 'sine', 0.14);
        break;
      case 'defeat':
        tone(349, now, 0.16, 'triangle', 0.1, 293);
        tone(293, now + 0.16, 0.25, 'triangle', 0.1, 185);
        break;
    }
  } catch {
    // Non-fatal Web Audio error
  }
}
