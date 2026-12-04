const MUTE_KEY = 'tetemaru.showcase.td.muted';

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
 * Create a gentle Web Audio API sound synthesizer for Tetemaru Tower Defense.
 * Uses soft sine and triangle envelopes with gentle rate-limiting on rapid combat cues.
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

  function tone({ type = 'sine', freqStart, freqEnd = freqStart, delay = 0, duration = 0.14, gainPeak = 0.1 }) {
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
    playBuild() {
      tone({ type: 'sine', freqStart: 420, freqEnd: 630, duration: 0.11, gainPeak: 0.09 });
      tone({ type: 'triangle', freqStart: 630, freqEnd: 840, delay: 0.05, duration: 0.12, gainPeak: 0.07 });
    },
    playUpgrade() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, idx) => {
        tone({ type: 'sine', freqStart: n, delay: idx * 0.055, duration: 0.15, gainPeak: 0.085 });
      });
    },
    playSell() {
      tone({ type: 'sine', freqStart: 660, freqEnd: 520, duration: 0.1, gainPeak: 0.08 });
      tone({ type: 'triangle', freqStart: 520, freqEnd: 410, delay: 0.06, duration: 0.12, gainPeak: 0.07 });
    },
    playShot(towerId = 'bottle') {
      if (!allowCue(`shot:${towerId}`, 65)) return;
      if (towerId === 'snow') {
        tone({ type: 'sine', freqStart: 880, freqEnd: 1180, duration: 0.09, gainPeak: 0.045 });
      } else if (towerId === 'sun') {
        tone({ type: 'triangle', freqStart: 460, freqEnd: 680, duration: 0.14, gainPeak: 0.055 });
      } else if (towerId === 'fan') {
        tone({ type: 'triangle', freqStart: 540, freqEnd: 380, duration: 0.12, gainPeak: 0.05 });
      } else if (towerId === 'rocket') {
        tone({ type: 'triangle', freqStart: 320, freqEnd: 640, duration: 0.16, gainPeak: 0.06 });
      } else {
        tone({ type: 'sine', freqStart: 640, freqEnd: 780, duration: 0.07, gainPeak: 0.045 });
      }
    },
    playHit() {
      if (!allowCue('hit', 55)) return;
      tone({ type: 'sine', freqStart: 440, freqEnd: 310, duration: 0.055, gainPeak: 0.04 });
    },
    playPropBreak() {
      tone({ type: 'triangle', freqStart: 480, freqEnd: 720, duration: 0.11, gainPeak: 0.085 });
      tone({ type: 'sine', freqStart: 780, freqEnd: 980, delay: 0.05, duration: 0.12, gainPeak: 0.07 });
    },
    playTreasure() {
      const notes = [659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((n, idx) => {
        tone({ type: idx % 2 === 0 ? 'sine' : 'triangle', freqStart: n, delay: idx * 0.06, duration: 0.17, gainPeak: 0.09 });
      });
    },
    playTetemaruHurt() {
      tone({ type: 'triangle', freqStart: 290, freqEnd: 145, duration: 0.22, gainPeak: 0.12 });
      tone({ type: 'sine', freqStart: 200, freqEnd: 115, delay: 0.05, duration: 0.22, gainPeak: 0.085 });
    },
    playWaveStart() {
      tone({ type: 'sine', freqStart: 440, freqEnd: 554.37, duration: 0.12, gainPeak: 0.085 });
      tone({ type: 'sine', freqStart: 659.25, freqEnd: 880, delay: 0.09, duration: 0.18, gainPeak: 0.095 });
    },
    playVictory() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((n, idx) => {
        tone({ type: 'sine', freqStart: n, delay: idx * 0.08, duration: 0.22, gainPeak: 0.1 });
      });
    },
    playDefeat() {
      const notes = [440, 392, 349.23, 293.66];
      notes.forEach((n, idx) => {
        tone({ type: 'triangle', freqStart: n, delay: idx * 0.11, duration: 0.22, gainPeak: 0.085 });
      });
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
