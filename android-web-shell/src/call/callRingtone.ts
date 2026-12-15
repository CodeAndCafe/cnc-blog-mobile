type AudioContextCtor = new () => AudioContext;

interface ActiveToneSession {
  timerId: number | null;
  ctx: AudioContext | null;
  stopped: boolean;
}

let activeSession: ActiveToneSession | null = null;

function resolveAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function playDualToneBurst(
  ctx: AudioContext,
  freqA: number,
  freqB: number,
  durationSec: number,
  gainPeak: number,
): void {
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    const gain = ctx.createGain();

    oscA.type = 'sine';
    oscB.type = 'sine';
    oscA.frequency.setValueAtTime(freqA, now);
    oscB.frequency.setValueAtTime(freqB, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.04);
    gain.gain.setValueAtTime(gainPeak, Math.max(now + 0.05, now + durationSec - 0.06));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    oscA.connect(gain);
    oscB.connect(gain);
    gain.connect(ctx.destination);

    oscA.start(now);
    oscB.start(now);
    oscA.stop(now + durationSec + 0.02);
    oscB.stop(now + durationSec + 0.02);
  } catch {
    // Ignore Web Audio autoplay or device audio restrictions
  }
}

export function stopCallTone(): void {
  const session = activeSession;
  activeSession = null;
  if (!session) {
    return;
  }
  session.stopped = true;
  if (session.timerId !== null) {
    window.clearInterval(session.timerId);
    session.timerId = null;
  }
  if (session.ctx) {
    const ctx = session.ctx;
    session.ctx = null;
    try {
      void ctx.close().catch(() => {});
    } catch {
      // Ignore AudioContext close errors
    }
  }
}

export function startIncomingRingtone(): void {
  stopCallTone();
  const Ctor = resolveAudioContextCtor();
  if (!Ctor) {
    return;
  }
  try {
    const ctx = new Ctor();
    const session: ActiveToneSession = { timerId: null, ctx, stopped: false };
    activeSession = session;

    const triggerRing = () => {
      if (session.stopped || !session.ctx) {
        return;
      }
      playDualToneBurst(session.ctx, 440, 480, 0.9, 0.08);
    };

    triggerRing();
    session.timerId = window.setInterval(triggerRing, 2400);
  } catch {
    stopCallTone();
  }
}

export function startOutgoingRingback(): void {
  stopCallTone();
  const Ctor = resolveAudioContextCtor();
  if (!Ctor) {
    return;
  }
  try {
    const ctx = new Ctor();
    const session: ActiveToneSession = { timerId: null, ctx, stopped: false };
    activeSession = session;

    const triggerRingback = () => {
      if (session.stopped || !session.ctx) {
        return;
      }
      playDualToneBurst(session.ctx, 425, 450, 0.85, 0.045);
    };

    triggerRingback();
    session.timerId = window.setInterval(triggerRingback, 3200);
  } catch {
    stopCallTone();
  }
}
