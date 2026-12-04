const MUTE_KEY = 'tetemaru.showcase.dash.muted';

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
 * Create a gentle Web Audio API sound synthesizer for Tetemaru Dash.
 * Uses soft sine and triangle envelopes rather than harsh retro square waves.
 */
export function createSoundEngine() {
  let ctx = null;
  let muted = readMuted();
  let disposed = false;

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

  function tone({ type = 'sine', freqStart, freqEnd = freqStart, delay = 0, duration = 0.14, gainPeak = 0.11 }) {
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
    playJump(isBig = false) {
      if (isBig) {
        tone({ type: 'sine', freqStart: 390, freqEnd: 690, duration: 0.18, gainPeak: 0.11 });
        tone({ type: 'triangle', freqStart: 560, freqEnd: 820, delay: 0.04, duration: 0.14, gainPeak: 0.06 });
      } else {
        tone({ type: 'sine', freqStart: 360, freqEnd: 560, duration: 0.13, gainPeak: 0.1 });
      }
    },
    playDodge() {
      tone({ type: 'sine', freqStart: 587.33, freqEnd: 783.99, duration: 0.11, gainPeak: 0.08 });
    },
    playStar() {
      tone({ type: 'sine', freqStart: 783.99, duration: 0.11, gainPeak: 0.09 });
      tone({ type: 'sine', freqStart: 1046.5, delay: 0.06, duration: 0.15, gainPeak: 0.1 });
      tone({ type: 'triangle', freqStart: 1318.5, delay: 0.11, duration: 0.18, gainPeak: 0.07 });
    },
    playRankUp() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, idx) => {
        tone({ type: 'sine', freqStart: n, delay: idx * 0.07, duration: 0.18, gainPeak: 0.09 });
      });
    },
    playBonk() {
      tone({ type: 'triangle', freqStart: 270, freqEnd: 130, duration: 0.22, gainPeak: 0.12 });
      tone({ type: 'sine', freqStart: 190, freqEnd: 110, delay: 0.05, duration: 0.22, gainPeak: 0.08 });
    },
    playButton() {
      tone({ type: 'sine', freqStart: 520, freqEnd: 640, duration: 0.08, gainPeak: 0.07 });
    },
    dispose() {
      disposed = true;
      if (ctx) {
        ctx.close().catch(() => {});
        ctx = null;
      }
    },
  };
}
