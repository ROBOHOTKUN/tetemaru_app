const MUTE_KEY = 'tetemaru.showcase.crane.muted';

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

/**
 * Create a gentle Web Audio API sound synthesizer for Tetemaru Crane.
 * Uses soft sine and triangle envelopes with gentle rate-limiting on motor ticks.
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
    playMoveTick() {
      if (!allowCue('moveTick', 95)) return;
      tone({ type: 'sine', freqStart: 380, freqEnd: 420, duration: 0.035, gainPeak: 0.032 });
    },
    playDrop() {
      tone({ type: 'sine', freqStart: 540, freqEnd: 290, duration: 0.16, gainPeak: 0.075 });
    },
    playGrab() {
      tone({ type: 'triangle', freqStart: 320, freqEnd: 440, duration: 0.08, gainPeak: 0.075 });
      tone({ type: 'sine', freqStart: 510, delay: 0.04, duration: 0.07, gainPeak: 0.055 });
    },
    playSlip() {
      tone({ type: 'triangle', freqStart: 420, freqEnd: 210, duration: 0.18, gainPeak: 0.08 });
      tone({ type: 'sine', freqStart: 270, freqEnd: 170, delay: 0.06, duration: 0.16, gainPeak: 0.06 });
    },
    playGet(isRare = false) {
      if (isRare) {
        const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        notes.forEach((n, idx) => {
          tone({ type: 'sine', freqStart: n, delay: idx * 0.06, duration: 0.2, gainPeak: 0.095 });
        });
      } else {
        const notes = [587.33, 783.99, 1046.5];
        notes.forEach((n, idx) => {
          tone({ type: 'sine', freqStart: n, delay: idx * 0.055, duration: 0.16, gainPeak: 0.085 });
        });
      }
    },
    playMystery() {
      const notes = [523.25, 622.25, 783.99, 987.77, 1174.66];
      notes.forEach((n, idx) => {
        tone({
          type: idx % 2 === 0 ? 'sine' : 'triangle',
          freqStart: n,
          delay: idx * 0.05,
          duration: 0.18,
          gainPeak: 0.085,
        });
      });
    },
    playPower() {
      const notes = [587.33, 739.99, 880, 1174.66];
      notes.forEach((n, idx) => {
        tone({ type: 'sine', freqStart: n, delay: idx * 0.045, duration: 0.15, gainPeak: 0.08 });
      });
    },
    playFinish(caughtCount = 0) {
      if (caughtCount > 0) {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((n, idx) => {
          tone({ type: 'sine', freqStart: n, delay: idx * 0.08, duration: 0.22, gainPeak: 0.095 });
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
