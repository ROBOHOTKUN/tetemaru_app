const MUTE_KEY = 'tetemaru.showcase.merge.muted';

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

const MERGE_SCALE = [
  392.0, 440.0, 493.88, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5,
];

/**
 * Create a gentle Web Audio API sound synthesizer for Tetemaru Gyutto Merge.
 * Uses soft sine and triangle envelopes with gentle rate-limiting.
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

  function tone({ type = 'sine', freqStart, freqEnd = freqStart, delay = 0, duration = 0.14, gainPeak = 0.095 }) {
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
    gain.gain.linearRampToValueAtTime(gainPeak, t0 + Math.min(0.018, duration * 0.25));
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
    playDrop() {
      tone({ type: 'sine', freqStart: 480, freqEnd: 310, duration: 0.09, gainPeak: 0.07 });
    },
    playMerge(tier = 1, chain = 1) {
      if (!allowCue('merge', 45)) return;
      const idx = Math.max(0, Math.min(MERGE_SCALE.length - 1, Number(tier) || 0));
      const chainLift = 1 + Math.min(4, Math.max(0, (Number(chain) || 1) - 1)) * 0.06;
      const base = MERGE_SCALE[idx] * chainLift;
      tone({ type: 'sine', freqStart: base, freqEnd: base * 1.25, duration: 0.13, gainPeak: 0.085 });
      tone({ type: 'triangle', freqStart: base * 1.5, delay: 0.04, duration: 0.12, gainPeak: 0.05 });
    },
    playBigGoal() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
      notes.forEach((n, idx) => {
        tone({
          type: idx % 2 === 0 ? 'sine' : 'triangle',
          freqStart: n,
          delay: idx * 0.06,
          duration: 0.22,
          gainPeak: 0.095,
        });
      });
    },
    playItem() {
      const notes = [587.33, 783.99, 987.77, 1174.66];
      notes.forEach((n, idx) => {
        tone({ type: 'sine', freqStart: n, delay: idx * 0.045, duration: 0.15, gainPeak: 0.08 });
      });
    },
    playWarning() {
      if (!allowCue('warning', 750)) return;
      tone({ type: 'triangle', freqStart: 392, freqEnd: 330, duration: 0.11, gainPeak: 0.065 });
      tone({ type: 'triangle', freqStart: 392, freqEnd: 330, delay: 0.14, duration: 0.11, gainPeak: 0.065 });
    },
    playFinish(isTimeUp = true) {
      if (isTimeUp) {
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
