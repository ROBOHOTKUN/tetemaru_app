const MUTE_KEY = 'tetemaru.showcase.bounce.muted';

function readMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeMuted(muted) {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

const BOUNCE_NOTES = [
  523.25, 587.33, 659.25, 783.99, 880.0, 987.77, 1046.5, 1174.66, 1318.5,
];

/**
 * Create a gentle Web Audio API sound synthesizer for Tetemaru Hoshi Bounce.
 * Uses soft sine and triangle envelopes with gentle rate-limiting on rapid impacts.
 */
export function createSoundEngine() {
  let ctx = null;
  let muted = readMuted();
  let disposed = false;
  const lastPlayed = new Map();

  function ensureContext() {
    if (disposed || muted) return null;
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function allowCue(key, minGapMs) {
    const now = performance.now();
    const prev = lastPlayed.get(key) || 0;
    if (now - prev < minGapMs) return false;
    lastPlayed.set(key, now);
    return true;
  }

  function tone({ type = 'sine', freqStart, freqEnd = freqStart, delay = 0, duration = 0.12, gainPeak = 0.09 }) {
    const audio = ensureContext();
    if (!audio) return;
    const t0 = audio.currentTime + delay;
    const t1 = t0 + duration;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t0);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t1);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainPeak, t0 + Math.min(0.016, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(t0);
    osc.stop(t1 + 0.02);
  }

  return {
    unlock() {
      ensureContext();
    },
    isMuted() {
      return muted;
    },
    setMuted(next) {
      muted = Boolean(next);
      writeMuted(muted);
    },
    playLaunch() {
      tone({ type: 'sine', freqStart: 420, freqEnd: 680, duration: 0.11, gainPeak: 0.07 });
    },
    playBounce(combo = 1) {
      if (!allowCue('bounce', 38)) return;
      const idx = Math.max(0, Math.min(BOUNCE_NOTES.length - 1, Math.floor((Number(combo) || 1) / 2)));
      const freq = BOUNCE_NOTES[idx];
      tone({ type: 'sine', freqStart: freq, freqEnd: freq * 1.06, duration: 0.065, gainPeak: 0.042 });
    },
    playBreak() {
      if (!allowCue('break', 45)) return;
      tone({ type: 'triangle', freqStart: 620, freqEnd: 920, duration: 0.09, gainPeak: 0.06 });
    },
    playLaser() {
      if (!allowCue('laser', 65)) return;
      tone({ type: 'sine', freqStart: 960, freqEnd: 520, duration: 0.11, gainPeak: 0.055 });
    },
    playBomb() {
      if (!allowCue('bomb', 75)) return;
      tone({ type: 'triangle', freqStart: 220, freqEnd: 85, duration: 0.22, gainPeak: 0.11 });
      tone({ type: 'sine', freqStart: 540, freqEnd: 760, delay: 0.03, duration: 0.14, gainPeak: 0.06 });
    },
    playPickup() {
      if (!allowCue('pickup', 60)) return;
      tone({ type: 'sine', freqStart: 783.99, duration: 0.08, gainPeak: 0.075 });
      tone({ type: 'sine', freqStart: 1046.5, delay: 0.045, duration: 0.12, gainPeak: 0.08 });
    },
    playSkill() {
      const notes = [587.33, 739.99, 880, 1174.66];
      notes.forEach((n, idx) => {
        tone({ type: 'sine', freqStart: n, delay: idx * 0.045, duration: 0.15, gainPeak: 0.08 });
      });
    },
    playTurnClear() {
      tone({ type: 'sine', freqStart: 523.25, duration: 0.1, gainPeak: 0.07 });
      tone({ type: 'sine', freqStart: 659.25, delay: 0.06, duration: 0.14, gainPeak: 0.075 });
    },
    playFinish(isVictory = true) {
      if (isVictory) {
        const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        notes.forEach((n, idx) => {
          tone({ type: 'sine', freqStart: n, delay: idx * 0.075, duration: 0.22, gainPeak: 0.095 });
        });
      } else {
        const notes = [440, 392, 349.23, 293.66];
        notes.forEach((n, idx) => {
          tone({ type: 'triangle', freqStart: n, delay: idx * 0.1, duration: 0.2, gainPeak: 0.08 });
        });
      }
    },
    playButton() {
      tone({ type: 'sine', freqStart: 520, freqEnd: 640, duration: 0.075, gainPeak: 0.065 });
    },
    dispose() {
      disposed = true;
      lastPlayed.clear();
      if (ctx) {
        ctx.close().catch(() => {});
        ctx = null;
      }
    },
  };
}
