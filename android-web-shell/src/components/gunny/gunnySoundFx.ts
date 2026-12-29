let sharedGunnyAudioCtx: AudioContext | null = null;

function getGunnyAudioContext(): AudioContext | null {
  try {
    const Ctor =
      typeof window !== 'undefined'
        ? (window.AudioContext ??
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (!Ctor) return null;
    if (!sharedGunnyAudioCtx) sharedGunnyAudioCtx = new Ctor();
    if (sharedGunnyAudioCtx.state === 'suspended') {
      void sharedGunnyAudioCtx.resume().catch(() => {});
    }
    return sharedGunnyAudioCtx;
  } catch {
    return null;
  }
}

export type GunnySfxKind =
  | 'fire'
  | 'pow'
  | 'explosion'
  | 'frost'
  | 'heal'
  | 'fly'
  | 'vane'
  | 'item'
  | 'crit'
  | 'pit_ko'
  | 'boss_warn'
  | 'move_tick'
  | 'victory'
  | 'defeat';

export function playGunnySound(kind: GunnySfxKind, muted: boolean): void {
  if (muted) return;
  const ctx = getGunnyAudioContext();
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
      filter.type = 'lowpass';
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
      case 'fire':
        tone(340, now, 0.14, 'sawtooth', 0.13, 95);
        noiseBurst(now, 0.12, 0.12, 1200);
        break;
      case 'pow':
        tone(220, now, 0.12, 'sawtooth', 0.12, 520);
        tone(440, now + 0.08, 0.18, 'triangle', 0.14, 880);
        tone(660, now + 0.16, 0.25, 'sine', 0.13, 1320);
        break;
      case 'explosion':
        tone(125, now, 0.28, 'triangle', 0.18, 34);
        noiseBurst(now, 0.32, 0.18, 650);
        break;
      case 'frost':
        tone(1280, now, 0.14, 'sine', 0.1, 1760);
        tone(960, now + 0.06, 0.2, 'triangle', 0.09, 640);
        break;
      case 'heal':
        tone(523, now, 0.12, 'sine', 0.1);
        tone(659, now + 0.09, 0.14, 'sine', 0.1);
        tone(784, now + 0.18, 0.2, 'sine', 0.11);
        break;
      case 'fly':
        tone(320, now, 0.22, 'sine', 0.09, 780);
        break;
      case 'vane':
        tone(420, now, 0.14, 'triangle', 0.1, 680);
        tone(680, now + 0.1, 0.14, 'triangle', 0.09, 420);
        break;
      case 'item':
        tone(640, now, 0.07, 'sine', 0.09, 840);
        break;
      case 'crit':
        tone(780, now, 0.08, 'square', 0.11, 1180);
        tone(1046, now + 0.06, 0.16, 'triangle', 0.12);
        break;
      case 'pit_ko':
        tone(480, now, 0.38, 'sawtooth', 0.13, 68);
        tone(140, now + 0.32, 0.22, 'triangle', 0.16, 42);
        break;
      case 'boss_warn':
        tone(180, now, 0.18, 'sawtooth', 0.13, 145);
        tone(180, now + 0.22, 0.24, 'sawtooth', 0.14, 120);
        break;
      case 'move_tick':
        tone(220, now, 0.03, 'triangle', 0.05, 160);
        break;
      case 'victory':
        tone(523, now, 0.12, 'triangle', 0.12);
        tone(659, now + 0.11, 0.12, 'triangle', 0.12);
        tone(784, now + 0.22, 0.15, 'triangle', 0.13);
        tone(1046, now + 0.35, 0.3, 'sine', 0.14);
        break;
      case 'defeat':
        tone(311, now, 0.18, 'sawtooth', 0.09, 261);
        tone(246, now + 0.18, 0.24, 'sawtooth', 0.09, 174);
        break;
    }
  } catch {
    // Non-fatal Web Audio error
  }
}
