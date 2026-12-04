import { MAX_RUN_SEC, TIERS, rollRunSetup } from './data.js';
import { createTetemaruSprite } from './tetemaru-3d.js';

const BEST_SCORE_KEY = 'tetemaru.showcase.merge.best.v1';

// Logical portrait playfield dimensions (1:1 uniform scale)
const JAR_W = 340;
const JAR_H = 420;
const PAD_X = 16;
const PAD_TOP = 10;
const BALCONY_H = 92;
const PAD_BOT = 14;
const WORLD_W = JAR_W + PAD_X * 2; // 372
const WORLD_H = PAD_TOP + BALCONY_H + JAR_H + PAD_BOT; // 536

const JAR_LEFT = PAD_X; // 16
const JAR_RIGHT = JAR_LEFT + JAR_W; // 356
const JAR_TOP = PAD_TOP + BALCONY_H; // 102
const JAR_BOTTOM = JAR_TOP + JAR_H; // 522
const DANGER_Y = JAR_TOP + 62; // 164
const DROP_Y = JAR_TOP - 16; // 86

const FIXED_DT = 1 / 120;
const SOLVER_ITERS = 5;
const BASE_GRAVITY = 1080;
const BASE_RESTITUTION = 0.22;
const DROP_COOLDOWN_SEC = 0.42;
const COMBO_WINDOW_SEC = 1.25;
const rewardLevel = new URLSearchParams(location.search).get('level');
const OVERFLOW_LIMIT_SEC = rewardLevel === 'easy' ? 4 : rewardLevel === 'hard' ? 1.5 : 2.5;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function readBestScore() {
  try {
    const raw = localStorage.getItem(BEST_SCORE_KEY);
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? Math.floor(num) : 0;
  } catch {
    return 0;
  }
}

function writeBestScore(score) {
  try {
    localStorage.setItem(BEST_SCORE_KEY, String(Math.floor(score)));
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = typeof r === 'number' ? [r, r, r, r] : r;
  const [tl, tr, br, bl] = rad;
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
  ctx.lineTo(x + w, y + h - br);
  ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
  ctx.lineTo(x + bl, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
  ctx.lineTo(x, y + tl);
  ctx.quadraticCurveTo(x, y, x + tl, y);
  ctx.closePath();
}

function drawStarShape(ctx, x, y, points, outerR, innerR, rot = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = rot + (i * Math.PI) / points;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export function createMergeEngine({
  canvas,
  sound,
  setup: initialSetup,
  assetBaseUrl,
  onStateChange,
  onGameEnd,
} = {}) {
  if (!canvas) throw new Error('canvas is required');
  const ctx = canvas.getContext('2d');
  const tetemaruSprite = createTetemaruSprite(
    assetBaseUrl || new URL('../../', import.meta.url).href
  );

  let disposed = false;
  let rafId = 0;
  let lastTs = 0;
  let animTime = 0;
  let accumulator = 0;

  const layout = {
    cssW: WORLD_W,
    cssH: WORLD_H,
    dpr: 1,
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  };

  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Game state
  let setup = null;
  let phase = 'idle'; // 'idle' | 'playing' | 'ended'
  let endReason = null; // 'timeup' | 'overflow' | null
  let paused = false;
  let score = 0;
  let bestScore = readBestScore();
  let timeRemainingSec = MAX_RUN_SEC;
  let deadline = 0;

  let currentTier = 0;
  let nextTier = 1;
  let currentIsRainbow = false;
  let itemUsesLeft = 2;
  let maxTierReached = 0;
  let mergeCount = 0;
  let maxChain = 0;
  let goldenCount = 0;

  let comboChain = 0;
  let comboTimer = 0;
  let dropCooldown = 0;
  let overflowTimer = 0;
  let jarShakeTimer = 0;
  let aimX = WORLD_W * 0.5;
  let isPointerDown = false;
  let activePointerId = null;

  let guideStep = 'aim_drop'; // 'aim_drop' | 'first_merge' | 'done'
  let firstMergeTimer = 0;
  let hasDroppedOnce = false;

  let tetemaruWinkTimer = 0;
  let tetemaruBonkTimer = 0;
  let tetemaruLookYaw = 0;

  let balls = [];
  let particles = [];
  let floaters = [];
  let nextBallId = 1;

  function rollDropTier() {
    const maxTier = clamp(setup?.mood?.effect?.maxDropTier ?? 2, 1, 3);
    const weights = maxTier >= 3 ? [0.34, 0.30, 0.22, 0.14] : [0.42, 0.34, 0.24];
    let r = Math.random();
    for (let i = 0; i <= maxTier; i++) {
      r -= weights[i] ?? 0.2;
      if (r <= 0) return i;
    }
    return 0;
  }

  function getActiveRadius() {
    return TIERS[currentTier]?.r ?? 15;
  }

  function clampAimX(x) {
    const r = getActiveRadius();
    return clamp(x, JAR_LEFT + r + 4, JAR_RIGHT - r - 4);
  }

  function getSnapshot() {
    return {
      phase,
      endReason,
      score,
      bestScore,
      timeRemainingSec: Math.max(0, timeRemainingSec),
      maxRunSec: MAX_RUN_SEC,
      nextTier,
      currentTier,
      currentIsRainbow,
      maxTierReached,
      mergeCount,
      maxChain,
      goldenCount,
      itemUsesLeft,
      setup,
      paused,
      dangerRatio: clamp(overflowTimer / OVERFLOW_LIMIT_SEC, 0, 1),
      guideStep,
    };
  }

  function emitState() {
    if (disposed || !onStateChange) return;
    onStateChange(getSnapshot());
  }

  function addFloater(x, y, text, color = '#F2707E', size = 15) {
    floaters.push({ x, y, text, color, size, life: 0.95, maxLife: 0.95 });
  }

  function addBurst(x, y, color, count = 10, speed = 135) {
    if (reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const spd = (0.45 + Math.random() * 0.75) * speed;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 40,
        r: 3 + Math.random() * 3.5,
        color,
        life: 0.45 + Math.random() * 0.25,
        maxLife: 0.7,
      });
    }
  }

  function addScore(points) {
    score += points;
    if (score > bestScore) {
      bestScore = score;
      writeBestScore(bestScore);
    }
  }

  function loadSetup(nextSetup) {
    setup = nextSetup || rollRunSetup();
    phase = 'idle';
    endReason = null;
    paused = false;
    score = 0;
    timeRemainingSec = MAX_RUN_SEC;
    itemUsesLeft = setup.itemUses ?? setup.item?.uses ?? 2;
    maxTierReached = 0;
    mergeCount = 0;
    maxChain = 0;
    goldenCount = 0;
    comboChain = 0;
    comboTimer = 0;
    dropCooldown = 0;
    overflowTimer = 0;
    jarShakeTimer = 0;
    accumulator = 0;

    currentTier = rollDropTier();
    nextTier = rollDropTier();
    currentIsRainbow = false;
    aimX = WORLD_W * 0.5;
    isPointerDown = false;
    activePointerId = null;

    guideStep = 'aim_drop';
    firstMergeTimer = 0;
    hasDroppedOnce = false;
    tetemaruWinkTimer = 0;
    tetemaruBonkTimer = 0;

    balls = [];
    particles = [];
    floaters = [];

    emitState();
  }

  function start() {
    if (!setup) loadSetup(rollRunSetup());
    if (phase === 'playing') return;
    if (phase === 'ended') {
      loadSetup(setup);
    }
    sound?.unlock?.();
    phase = 'playing';
    deadline = Date.now() + MAX_RUN_SEC * 1000;
    paused = false;
    timeRemainingSec = MAX_RUN_SEC;
    guideStep = 'aim_drop';
    hasDroppedOnce = false;
    emitState();
  }

  function dismissGuide() {
    if (guideStep === 'done') return;
    guideStep = 'done';
    firstMergeTimer = 0;
    emitState();
  }

  function setPaused(bool) {
    if (phase !== 'playing') return;
    paused = Boolean(bool);
    isPointerDown = false;
    activePointerId = null;
    emitState();
  }

  function dropBallAt(xPos) {
    if (phase !== 'playing' || paused || dropCooldown > 0) return false;
    sound?.unlock?.();
    const tier = currentTier;
    const r = TIERS[tier].r;
    const x = clamp(xPos, JAR_LEFT + r + 2, JAR_RIGHT - r - 2);

    balls.push({
      id: nextBallId++,
      tier,
      r,
      x,
      y: DROP_Y,
      vx: (Math.random() - 0.5) * 10,
      vy: 45,
      angle: 0,
      angVel: 0,
      isRainbow: currentIsRainbow,
      age: 0,
      popScale: 1.15,
      merged: false,
    });

    if (tier > maxTierReached) maxTierReached = tier;
    currentTier = nextTier;
    nextTier = rollDropTier();
    currentIsRainbow = false;
    dropCooldown = DROP_COOLDOWN_SEC;
    aimX = clampAimX(x);

    if (!hasDroppedOnce) {
      hasDroppedOnce = true;
      if (guideStep === 'aim_drop') {
        guideStep = 'first_merge';
        firstMergeTimer = 12.0;
      }
    }

    sound?.playDrop?.();
    emitState();
    return true;
  }

  function useLuckyItem() {
    if (phase !== 'playing' || paused || itemUsesLeft <= 0) return false;
    const itemId = setup?.item?.id;
    sound?.unlock?.();

    if (itemId === 'rainbow') {
      if (currentIsRainbow) return false;
      currentIsRainbow = true;
      itemUsesLeft -= 1;
      addBurst(aimX, DROP_Y, '#FF7EB6', 14, 150);
      addFloater(aimX, DROP_Y - 18, '🌈 にじいろ!', '#E04F80', 14);
      tetemaruWinkTimer = 0.8;
      sound?.playItem?.();
      emitState();
      return true;
    }

    if (itemId === 'shake') {
      itemUsesLeft -= 1;
      jarShakeTimer = 0.45;
      for (const b of balls) {
        b.vy -= 180 + Math.random() * 140;
        b.vx += (Math.random() - 0.5) * 260;
        b.angVel += (Math.random() - 0.5) * 6;
      }
      overflowTimer = Math.max(0, overflowTimer - 0.8);
      addBurst(WORLD_W * 0.5, JAR_TOP + JAR_H * 0.5, '#FFD460', 16, 180);
      addFloater(WORLD_W * 0.5, JAR_TOP + 90, '✨ ふわふわシェイク!', '#D97706', 15);
      tetemaruWinkTimer = 0.8;
      sound?.playItem?.();
      emitState();
      return true;
    }

    if (itemId === 'clear_tiny') {
      itemUsesLeft -= 1;
      const kept = [];
      let clearedCount = 0;
      let bonus = 0;
      for (const b of balls) {
        if (b.tier <= 1 && !b.isRainbow) {
          clearedCount += 1;
          bonus += TIERS[b.tier].score * 2;
          addBurst(b.x, b.y, TIERS[b.tier].color, 8, 120);
        } else {
          kept.push(b);
        }
      }
      balls = kept;
      if (clearedCount === 0) {
        bonus = 15;
        addBurst(WORLD_W * 0.5, JAR_TOP + 120, '#8DE0C4', 12, 140);
      }
      addScore(bonus);
      overflowTimer = Math.max(0, overflowTimer - 0.7);
      addFloater(WORLD_W * 0.5, JAR_TOP + 110, `🪄 +${bonus}`, '#2F8F78', 16);
      tetemaruWinkTimer = 0.8;
      sound?.playItem?.();
      emitState();
      return true;
    }

    return false;
  }

  function finishGame(reason) {
    if (phase === 'ended') return;
    phase = 'ended';
    endReason = reason;
    isPointerDown = false;
    activePointerId = null;

    if (score > bestScore) {
      bestScore = score;
      writeBestScore(bestScore);
    }

    if (reason === 'timeup') {
      tetemaruWinkTimer = 2.0;
      sound?.playFinish?.(true);
    } else {
      tetemaruBonkTimer = 1.4;
      sound?.playFinish?.(false);
    }

    emitState();
    onGameEnd?.({
      reason,
      score,
      bestScore,
      maxTierReached,
      mergeCount,
      maxChain,
      goldenCount,
      timeRemainingSec: Math.max(0, timeRemainingSec),
    });
  }

  function stepPhysics(dt) {
    const moodEff = setup?.mood?.effect || {};
    const gravity = BASE_GRAVITY * (moodEff.gravityMult || 1);
    const restitution = BASE_RESTITUTION + (moodEff.restitutionBonus || 0);
    const comboMoodMult = moodEff.comboMult || 1;

    // 1. Integrate ball motion
    for (const b of balls) {
      b.age += dt;
      if (b.popScale > 1) {
        b.popScale = Math.max(1, b.popScale - dt * 1.9);
      }
      b.vy += gravity * dt;
      b.vx *= 0.996;
      b.vy *= 0.998;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.angle += b.angVel * dt;
      b.angVel *= 0.985;
      b.merged = false;
    }

    const spawnedMerges = [];

    // 2. Iterative constraint & collision solver
    for (let iter = 0; iter < SOLVER_ITERS; iter++) {
      // Wall & floor collisions
      for (const b of balls) {
        if (b.merged) continue;
        if (b.x - b.r < JAR_LEFT) {
          b.x = JAR_LEFT + b.r;
          if (b.vx < 0) b.vx = -b.vx * restitution;
        } else if (b.x + b.r > JAR_RIGHT) {
          b.x = JAR_RIGHT - b.r;
          if (b.vx > 0) b.vx = -b.vx * restitution;
        }
        if (b.y + b.r > JAR_BOTTOM) {
          b.y = JAR_BOTTOM - b.r;
          if (b.vy > 0) {
            b.vy = Math.abs(b.vy) > 45 ? -b.vy * restitution : 0;
          }
          // Floor rolling friction
          b.vx *= 0.97;
          b.angVel = b.vx / Math.max(10, b.r);
        }
      }

      // Ball-ball collisions & merges
      const n = balls.length;
      for (let i = 0; i < n; i++) {
        const a = balls[i];
        if (a.merged) continue;
        for (let j = i + 1; j < n; j++) {
          const b = balls[j];
          if (b.merged) continue;

          let dx = b.x - a.x;
          let dy = b.y - a.y;
          const minDist = a.r + b.r;
          const distSq = dx * dx + dy * dy;
          if (distSq >= minDist * minDist) continue;

          // Check merge eligibility
          const canSameMerge = !a.isRainbow && !b.isRainbow && a.tier === b.tier && a.tier < TIERS.length - 1;
          const canRainbowMerge =
            (a.isRainbow && !b.isRainbow && b.tier < TIERS.length - 1) ||
            (b.isRainbow && !a.isRainbow && a.tier < TIERS.length - 1) ||
            (a.isRainbow && b.isRainbow);

          if (canSameMerge || canRainbowMerge) {
            a.merged = true;
            b.merged = true;

            let nextT;
            if (a.isRainbow && b.isRainbow) nextT = 1;
            else if (a.isRainbow) nextT = b.tier + 1;
            else if (b.isRainbow) nextT = a.tier + 1;
            else nextT = a.tier + 1;

            nextT = clamp(nextT, 0, TIERS.length - 1);
            const newR = TIERS[nextT].r;
            const mx = clamp((a.x + b.x) * 0.5, JAR_LEFT + newR, JAR_RIGHT - newR);
            const my = Math.min((a.y + b.y) * 0.5, JAR_BOTTOM - newR);

            spawnedMerges.push({
              tier: nextT,
              x: mx,
              y: my,
              vx: clamp((a.vx + b.vx) * 0.35, -140, 140),
              vy: Math.min((a.vy + b.vy) * 0.3, -85),
              wasRainbow: a.isRainbow || b.isRainbow,
            });
            break;
          }

          // Elastic/soft separation
          let dist = Math.sqrt(distSq);
          if (dist < 0.0001) {
            dx = 0.01;
            dy = -0.01;
            dist = Math.hypot(dx, dy);
          }
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = minDist - dist;

          const invMassA = 1 / (a.r * a.r);
          const invMassB = 1 / (b.r * b.r);
          const invMassSum = invMassA + invMassB;

          const slop = 0.12;
          const corr = (Math.max(0, overlap - slop) / invMassSum) * 0.85;
          a.x -= nx * corr * invMassA;
          a.y -= ny * corr * invMassA;
          b.x += nx * corr * invMassB;
          b.y += ny * corr * invMassB;

          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const velAlongNormal = rvx * nx + rvy * ny;
          if (velAlongNormal < 0) {
            const e = velAlongNormal < -45 ? restitution : 0;
            const jImp = (-(1 + e) * velAlongNormal) / invMassSum;
            const impX = jImp * nx;
            const impY = jImp * ny;
            a.vx -= impX * invMassA;
            a.vy -= impY * invMassA;
            b.vx += impX * invMassB;
            b.vy += impY * invMassB;

            // Gentle tangential friction + spin
            const tx = -ny;
            const ty = nx;
            const vt = rvx * tx + rvy * ty;
            const jt = (-vt * 0.16) / invMassSum;
            a.vx -= jt * tx * invMassA;
            a.vy -= jt * ty * invMassA;
            b.vx += jt * tx * invMassB;
            b.vy += jt * ty * invMassB;

            a.angVel = clamp(a.angVel - vt * 0.003, -8, 8);
            b.angVel = clamp(b.angVel + vt * 0.003, -8, 8);
          }
        }
      }
    }

    // 3. Apply spawned merges & final clamping
    if (spawnedMerges.length > 0) {
      balls = balls.filter(b => !b.merged);
      for (const m of spawnedMerges) {
        const spec = TIERS[m.tier];
        balls.push({
          id: nextBallId++,
          tier: m.tier,
          r: spec.r,
          x: m.x,
          y: m.y,
          vx: m.vx,
          vy: m.vy,
          angle: 0,
          angVel: (Math.random() - 0.5) * 2,
          isRainbow: false,
          age: 0.7,
          popScale: 1.32,
          merged: false,
        });

        mergeCount += 1;
        if (m.tier > maxTierReached) maxTierReached = m.tier;
        comboChain = comboTimer > 0 ? comboChain + 1 : 1;
        comboTimer = COMBO_WINDOW_SEC;
        if (comboChain > maxChain) maxChain = comboChain;

        const chainScale = 1 + (comboChain - 1) * 0.25;
        const moodScale = comboChain > 1 ? comboMoodMult : 1;
        const pts = Math.round(spec.score * chainScale * moodScale);
        addScore(pts);

        addBurst(m.x, m.y, spec.color, m.tier >= 6 ? 18 : 11, m.tier >= 6 ? 175 : 130);
        addFloater(m.x, m.y - spec.r * 0.6, `+${pts}`, '#F2707E', m.tier >= 5 ? 17 : 15);
        if (comboChain >= 2) {
          addFloater(m.x, m.y - spec.r * 0.6 - 20, `${comboChain}レンサ！`, '#D97706', 14);
        }

        if (m.tier === TIERS.length - 1) {
          goldenCount += 1;
          tetemaruWinkTimer = 1.6;
          addFloater(m.x, m.y - spec.r - 22, '🎉 きんててまる！！', '#D97706', 18);
          sound?.playBigGoal?.();
        } else {
          tetemaruWinkTimer = Math.max(tetemaruWinkTimer, 0.75);
          sound?.playMerge?.(m.tier, comboChain);
        }

        if (guideStep === 'first_merge') {
          guideStep = 'done';
          firstMergeTimer = 0;
        }
      }
      emitState();
    }

    // Final hard clamp inside jar
    for (const b of balls) {
      b.x = clamp(b.x, JAR_LEFT + b.r, JAR_RIGHT - b.r);
      b.y = Math.min(b.y, JAR_BOTTOM - b.r);
    }
  }

  function updateSimulation(dt) {
    if (tetemaruWinkTimer > 0) tetemaruWinkTimer = Math.max(0, tetemaruWinkTimer - dt);
    if (tetemaruBonkTimer > 0) tetemaruBonkTimer = Math.max(0, tetemaruBonkTimer - dt);
    if (jarShakeTimer > 0) jarShakeTimer = Math.max(0, jarShakeTimer - dt);

    // Smooth lookYaw toward aimX
    const targetYaw = clamp(((aimX - WORLD_W * 0.5) / (JAR_W * 0.5)) * 0.48, -0.5, 0.5);
    tetemaruLookYaw += (targetYaw - tetemaruLookYaw) * Math.min(1, dt * 10);

    // Particles & floaters
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 260 * dt;
      if (p.life <= 0) particles.splice(i, 1);
    }
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i];
      f.life -= dt;
      f.y -= 36 * dt;
      if (f.life <= 0) floaters.splice(i, 1);
    }

    if (phase !== 'playing') return;
    const prevSec = Math.ceil(timeRemainingSec);
    timeRemainingSec = Math.max(0, (deadline - Date.now()) / 1000);
    if (timeRemainingSec === 0) {
      finishGame('timeup');
      return;
    }
    if (paused) {
      if (Math.ceil(timeRemainingSec) !== prevSec) emitState();
      return;
    }

    if (dropCooldown > 0) dropCooldown = Math.max(0, dropCooldown - dt);
    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) comboChain = 0;
    }

    if (guideStep === 'first_merge') {
      firstMergeTimer -= dt;
      if (firstMergeTimer <= 0) {
        guideStep = 'done';
        emitState();
      }
    }

    // Fixed-timestep physics
    accumulator = Math.min(accumulator + dt, FIXED_DT * 6);
    while (accumulator >= FIXED_DT) {
      stepPhysics(FIXED_DT);
      accumulator -= FIXED_DT;
    }

    // Overflow danger check (settled balls above DANGER_Y)
    const prevDanger = overflowTimer > 0;
    const isThreatening = balls.some(b => b.age > 0.85 && b.y - b.r <= DANGER_Y);
    if (isThreatening) {
      const prevWarnBucket = Math.floor(overflowTimer * 1.25);
      overflowTimer += dt;
      if (Math.floor(overflowTimer * 1.25) > prevWarnBucket) {
        sound?.playWarning?.();
      }
      if (overflowTimer >= OVERFLOW_LIMIT_SEC) {
        finishGame('overflow');
        return;
      }
    } else {
      overflowTimer = Math.max(0, overflowTimer - dt * 1.8);
    }

    if (Math.ceil(timeRemainingSec) !== prevSec || prevDanger !== (overflowTimer > 0) || isThreatening) {
      emitState();
    }
  }

  // ---------------- Smooth Vector Art Drawing ----------------

  function drawBall(x, y, r, tier, angle, isRainbow, scaleMult = 1) {
    const spec = TIERS[tier] || TIERS[0];
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scaleMult, scaleMult);

    // Rainbow halo if active
    if (isRainbow) {
      const hue = (animTime * 180) % 360;
      const glow = ctx.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 1.38);
      glow.addColorStop(0, `hsla(${hue}, 95%, 72%, 0.55)`);
      glow.addColorStop(1, `hsla(${(hue + 90) % 360}, 95%, 72%, 0)`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.38, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.rotate(angle);

    // Base glossy sphere gradient
    const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.32, r * 0.12, 0, 0, r);
    if (isRainbow) {
      const h0 = (animTime * 140) % 360;
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.35, `hsl(${h0}, 90%, 76%)`);
      grad.addColorStop(0.72, `hsl(${(h0 + 110) % 360}, 85%, 72%)`);
      grad.addColorStop(1, `hsl(${(h0 + 220) % 360}, 82%, 65%)`);
    } else {
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.28, spec.color);
      grad.addColorStop(1, spec.color);
    }

    ctx.fillStyle = grad;
    ctx.strokeStyle = isRainbow ? '#FFFFFF' : 'rgba(109, 99, 104, 0.25)';
    ctx.lineWidth = isRainbow ? 2.4 : 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Tier-specific cute vector details
    if (isRainbow) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      drawStarShape(ctx, 0, 0, 5, r * 0.52, r * 0.25, -Math.PI / 2);
      ctx.fill();
    } else if (tier === 0) {
      // こんぺいとう
      ctx.fillStyle = spec.accent;
      drawStarShape(ctx, 0, 0, 6, r * 0.62, r * 0.34, 0);
      ctx.fill();
    } else if (tier === 1) {
      // いちご: green leaf crown + seeds
      ctx.fillStyle = spec.accent;
      ctx.beginPath();
      ctx.ellipse(-r * 0.22, -r * 0.66, r * 0.28, r * 0.14, -0.35, 0, Math.PI * 2);
      ctx.ellipse(r * 0.22, -r * 0.66, r * 0.28, r * 0.14, 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFF5D6';
      for (const [sx, sy] of [[-0.32, -0.1], [0.28, -0.15], [0, 0.25], [-0.24, 0.35], [0.26, 0.32]]) {
        ctx.beginPath();
        ctx.arc(sx * r, sy * r, r * 0.08, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (tier === 2) {
      // マカロン cream band
      ctx.fillStyle = spec.accent;
      roundRectPath(ctx, -r * 0.92, -r * 0.18, r * 1.84, r * 0.36, r * 0.18);
      ctx.fill();
    } else if (tier === 3) {
      // プリン caramel cap
      ctx.fillStyle = spec.accent;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.92, Math.PI * 1.12, Math.PI * 1.88);
      ctx.quadraticCurveTo(0, -r * 0.15, -r * 0.86, -r * 0.33);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#2B2327';
      ctx.beginPath();
      ctx.arc(-r * 0.26, r * 0.12, r * 0.08, 0, Math.PI * 2);
      ctx.arc(r * 0.26, r * 0.12, r * 0.08, 0, Math.PI * 2);
      ctx.fill();
    } else if (tier === 4) {
      // ドーナツ icing + sprinkles + center hole
      ctx.fillStyle = spec.accent;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFF7F3';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
      const sprinkles = ['#F2707E', '#8DE0C4', '#FFD460', '#8ED3FF'];
      for (let s = 0; s < 6; s++) {
        const sa = (s * Math.PI) / 3 + 0.2;
        ctx.fillStyle = sprinkles[s % sprinkles.length];
        ctx.beginPath();
        ctx.arc(Math.cos(sa) * r * 0.56, Math.sin(sa) * r * 0.56, r * 0.09, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (tier === 5) {
      // カップケーキ frosting swirl + berry
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, -r * 0.16, r * 0.68, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = spec.accent;
      ctx.beginPath();
      ctx.arc(0, -r * 0.56, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
    } else if (tier === 6) {
      // ほしケーキ
      ctx.fillStyle = spec.accent;
      drawStarShape(ctx, 0, 0.04 * r, 5, r * 0.54, r * 0.26, -Math.PI / 2);
      ctx.fill();
    } else if (tier === 7) {
      // ててまる玉: cute plush ears & face
      ctx.fillStyle = '#F79AA8';
      ctx.beginPath();
      ctx.arc(-r * 0.58, -r * 0.62, r * 0.28, 0, Math.PI * 2);
      ctx.arc(r * 0.58, -r * 0.62, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFF7F3';
      ctx.beginPath();
      ctx.ellipse(0, r * 0.12, r * 0.6, r * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2B2327';
      ctx.beginPath();
      ctx.arc(-r * 0.24, -r * 0.05, r * 0.08, 0, Math.PI * 2);
      ctx.arc(r * 0.24, -r * 0.05, r * 0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(242, 112, 126, 0.55)';
      ctx.beginPath();
      ctx.arc(-r * 0.42, r * 0.14, r * 0.11, 0, Math.PI * 2);
      ctx.arc(r * 0.42, r * 0.14, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
    } else if (tier === 8) {
      // きんててまる: golden crown & joyful face
      ctx.fillStyle = '#FFF9D6';
      ctx.beginPath();
      ctx.ellipse(0, r * 0.12, r * 0.62, r * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
      // Crown
      ctx.fillStyle = '#FFB703';
      ctx.strokeStyle = '#B7791F';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.42, -r * 0.38);
      ctx.lineTo(-r * 0.48, -r * 0.78);
      ctx.lineTo(-r * 0.18, -r * 0.56);
      ctx.lineTo(0, -r * 0.86);
      ctx.lineTo(r * 0.18, -r * 0.56);
      ctx.lineTo(r * 0.48, -r * 0.78);
      ctx.lineTo(r * 0.42, -r * 0.38);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Happy eyes
      ctx.strokeStyle = '#2B2327';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(-r * 0.25, r * 0.02, r * 0.11, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(r * 0.25, r * 0.02, r * 0.11, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    }

    // Specular glossy highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.32, -r * 0.35, r * 0.26, r * 0.14, -0.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function render() {
    if (disposed) return;
    ctx.setTransform(layout.dpr, 0, 0, layout.dpr, 0, 0);
    ctx.clearRect(0, 0, layout.cssW, layout.cssH);

    ctx.save();
    ctx.translate(layout.offsetX, layout.offsetY);
    ctx.scale(layout.scale, layout.scale);

    // Jar shake visual offset
    if (jarShakeTimer > 0 && !reducedMotion) {
      const mag = (jarShakeTimer / 0.45) * 6;
      ctx.translate(Math.sin(animTime * 48) * mag, Math.cos(animTime * 42) * mag * 0.5);
    }

    // Soft pastel balcony backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, WORLD_H);
    bgGrad.addColorStop(0, '#FFF7F3');
    bgGrad.addColorStop(1, '#FCEFF1');
    ctx.fillStyle = bgGrad;
    roundRectPath(ctx, 4, 4, WORLD_W - 8, WORLD_H - 8, 22);
    ctx.fill();

    // Balcony shelf & 3D Tetemaru
    const teteCenterX = WORLD_W * 0.5;
    const teteFootY = PAD_TOP + 76;
    let teteMode = 'idle';
    if (phase === 'ended' && endReason === 'timeup') teteMode = 'celebrate';
    else if (phase === 'ended' && endReason === 'overflow') teteMode = 'bonk';
    else if (tetemaruBonkTimer > 0) teteMode = 'bonk';
    else if (tetemaruWinkTimer > 0) teteMode = 'celebrate';
    else if (overflowTimer > 0.35) teteMode = 'alert';

    tetemaruSprite.drawTo(ctx, teteCenterX, teteFootY, 84, {
      mode: teteMode,
      time: animTime,
      winkTimer: tetemaruWinkTimer,
      lookYaw: tetemaruLookYaw,
      reducedMotion,
    });

    // NEXT preview bubble in upper-right balcony
    {
      const nx = JAR_RIGHT - 38;
      const ny = PAD_TOP + 40;
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.strokeStyle = '#E7DCDD';
      ctx.lineWidth = 2;
      roundRectPath(ctx, nx - 32, ny - 26, 64, 56, 16);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#6D6368';
      ctx.font = '700 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('つぎ', nx, ny - 13);

      const previewR = clamp(TIERS[nextTier].r * 0.62, 10, 18);
      drawBall(nx, ny + 10, previewR, nextTier, 0, false, 1);
      ctx.restore();
    }

    // Danger overflow progress gauge in upper-left balcony when active
    if (overflowTimer > 0.15 && phase === 'playing') {
      const gx = JAR_LEFT + 10;
      const gy = PAD_TOP + 22;
      const ratio = clamp(overflowTimer / OVERFLOW_LIMIT_SEC, 0, 1);
      ctx.save();
      ctx.fillStyle = '#FFE3E8';
      ctx.strokeStyle = '#F2707E';
      ctx.lineWidth = 1.8;
      roundRectPath(ctx, gx, gy, 92, 26, 13);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#F2707E';
      roundRectPath(ctx, gx + 4, gy + 16, 84 * ratio, 6, 3);
      ctx.fill();

      ctx.fillStyle = '#C92A37';
      ctx.font = '700 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('あふれ注意！', gx + 46, gy + 12);
      ctx.restore();
    }

    // Frosted pastel glass jar background
    ctx.save();
    ctx.shadowColor = 'rgba(109, 99, 104, 0.12)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    roundRectPath(ctx, JAR_LEFT, JAR_TOP, JAR_W, JAR_H, [10, 10, 26, 26]);
    ctx.fill();
    ctx.restore();

    // Danger line inside jar
    {
      const dangerRatio = clamp(overflowTimer / OVERFLOW_LIMIT_SEC, 0, 1);
      const pulse = dangerRatio > 0 ? 0.55 + 0.45 * Math.sin(animTime * 10) : 0.35;
      ctx.save();
      ctx.strokeStyle = `rgba(242, 112, 126, ${pulse.toFixed(2)})`;
      ctx.lineWidth = dangerRatio > 0 ? 2.4 : 1.6;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.moveTo(JAR_LEFT + 8, DANGER_Y);
      ctx.lineTo(JAR_RIGHT - 8, DANGER_Y);
      ctx.stroke();
      ctx.restore();
    }

    // Aiming guideline & held ball above jar
    if (phase === 'playing') {
      const heldR = getActiveRadius();
      const clampedX = clampAimX(aimX);

      // Vertical dashed aim guide
      ctx.save();
      ctx.strokeStyle = currentIsRainbow
        ? 'rgba(242, 112, 126, 0.55)'
        : 'rgba(109, 99, 104, 0.25)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(clampedX, DROP_Y + heldR + 4);
      ctx.lineTo(clampedX, JAR_BOTTOM - 8);
      ctx.stroke();
      ctx.restore();

      if (dropCooldown <= 0.12) {
        drawBall(clampedX, DROP_Y, heldR, currentTier, 0, currentIsRainbow, 1);
      }

      // Onboarding aim animation before 1st drop
      if (guideStep === 'aim_drop') {
        const sway = reducedMotion ? 0 : Math.sin(animTime * 3.5) * 44;
        const hintX = WORLD_W * 0.5 + sway;
        const hintY = JAR_TOP + 26;
        ctx.save();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.strokeStyle = '#F2707E';
        ctx.lineWidth = 1.8;
        roundRectPath(ctx, hintX - 74, hintY - 14, 148, 26, 13);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#F2707E';
        ctx.font = '700 11px "Hiragino Maru Gothic ProN", "Nunito", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('👆 左右になぞって離そう！', hintX, hintY - 1);
        ctx.restore();
      }
    }

    // Settled & falling balls clipped inside jar bounds (with top headroom)
    ctx.save();
    roundRectPath(ctx, JAR_LEFT, JAR_TOP - 42, JAR_W, JAR_H + 42, [0, 0, 26, 26]);
    ctx.clip();
    for (const b of balls) {
      drawBall(b.x, b.y, b.r, b.tier, b.angle, b.isRainbow, b.popScale);
    }
    ctx.restore();

    // Jar rim & glass highlight overlay
    ctx.save();
    ctx.strokeStyle = '#E7DCDD';
    ctx.lineWidth = 3;
    roundRectPath(ctx, JAR_LEFT, JAR_TOP, JAR_W, JAR_H, [10, 10, 26, 26]);
    ctx.stroke();

    // Subtle glass reflection
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(JAR_LEFT + 11, JAR_TOP + 24);
    ctx.lineTo(JAR_LEFT + 11, JAR_BOTTOM - 36);
    ctx.stroke();
    ctx.restore();

    // Particles
    for (const p of particles) {
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Floating score / combo popups
    for (const f of floaters) {
      const alpha = clamp((f.life / f.maxLife) * 1.4, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${f.size}px "Hiragino Maru Gothic ProN", "Nunito", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#FFFFFF';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    }

    ctx.restore();
  }

  // ---------------- Pointer Controls ----------------

  function clientToWorldX(clientX) {
    const rect = canvas.getBoundingClientRect();
    const cx = clientX - rect.left;
    return (cx - layout.offsetX) / layout.scale;
  }

  function handlePointerDown(ev) {
    if (disposed || phase !== 'playing' || paused) return;
    if (ev.button !== undefined && ev.button !== 0) return;
    sound?.unlock?.();
    activePointerId = ev.pointerId ?? null;
    isPointerDown = true;
    aimX = clampAimX(clientToWorldX(ev.clientX));
    try {
      canvas.setPointerCapture?.(ev.pointerId);
    } catch {
      // Ignore synthetic pointer events without active pointerId.
    }
  }

  function handlePointerMove(ev) {
    if (disposed || phase !== 'playing' || paused) return;
    if (isPointerDown) {
      if (activePointerId !== null && ev.pointerId !== undefined && ev.pointerId !== activePointerId) {
        return;
      }
      aimX = clampAimX(clientToWorldX(ev.clientX));
    } else if (ev.pointerType === 'mouse') {
      aimX = clampAimX(clientToWorldX(ev.clientX));
    }
  }

  function handlePointerUp(ev) {
    if (disposed || !isPointerDown) return;
    if (activePointerId !== null && ev.pointerId !== undefined && ev.pointerId !== activePointerId) {
      return;
    }
    isPointerDown = false;
    activePointerId = null;
    if (phase === 'playing' && !paused) {
      const wx = clampAimX(clientToWorldX(ev.clientX));
      aimX = wx;
      dropBallAt(wx);
    }
  }

  function handlePointerCancel() {
    isPointerDown = false;
    activePointerId = null;
  }

  // ---------------- Resize & RAF Loop ----------------

  function updateLayout() {
    if (disposed) return;
    const host = canvas.parentElement || canvas;
    const rect = host.getBoundingClientRect();
    const cssW = Math.max(220, Math.floor(rect.width || canvas.clientWidth || WORLD_W));
    const cssH = Math.max(260, Math.floor(rect.height || canvas.clientHeight || WORLD_H));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const scale = Math.min(cssW / WORLD_W, cssH / WORLD_H);
    const offsetX = (cssW - WORLD_W * scale) * 0.5;
    const offsetY = (cssH - WORLD_H * scale) * 0.5;

    layout.cssW = cssW;
    layout.cssH = cssH;
    layout.dpr = dpr;
    layout.scale = scale;
    layout.offsetX = offsetX;
    layout.offsetY = offsetY;

    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
  }

  let resizeObserver = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      updateLayout();
      render();
    });
    resizeObserver.observe(canvas.parentElement || canvas);
  }
  const onWindowResize = () => {
    updateLayout();
    render();
  };
  window.addEventListener('resize', onWindowResize);
  canvas.addEventListener('pointerdown', handlePointerDown);
  canvas.addEventListener('pointermove', handlePointerMove);
  canvas.addEventListener('pointerup', handlePointerUp);
  canvas.addEventListener('pointercancel', handlePointerCancel);

  function frame(ts) {
    if (disposed) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;

    if (!paused) {
      animTime += dt;
    }
    updateSimulation(dt);
    render();
    rafId = requestAnimationFrame(frame);
  }

  loadSetup(initialSetup || rollRunSetup());
  updateLayout();
  rafId = requestAnimationFrame(frame);

  return {
    start,
    loadSetup,
    useLuckyItem,
    setPaused,
    dismissGuide,
    getSnapshot,
    destroy() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', onWindowResize);
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('pointercancel', handlePointerCancel);
      tetemaruSprite.dispose();
    },
  };
}
