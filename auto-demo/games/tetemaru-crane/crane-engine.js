import {
  MAX_RUN_SEC,
  createRng,
  rollCraneSetup,
  generatePrizePile,
  rollMysteryReward,
} from './data.js';
import { createTetemaruSprite } from './tetemaru-3d.js';

const BEST_SCORE_KEY = 'tetemaru.showcase.crane.best.v1';

// Logical cabinet coordinates (1:1 uniform scale)
const CAB_W = 360;
const CAB_H = 430;
const RAIL_Y = 42;
const CHUTE_LEFT = 14;
const CHUTE_RIGHT = 104;
const CHUTE_CENTER_X = 58;
const DIVIDER_X = 108;
const DIVIDER_HALF_W = 3;
const DIVIDER_TOP = 310;
const PILE_LEFT = 112;
const PILE_RIGHT = 346;
const FLOOR_Y = 406;
const CHUTE_TRIGGER_Y = 350;

const CRANE_MIN_X = 124;
const CRANE_MAX_X = 328;
const CLAW_HOME_Y = 86;
const CLAW_START_X = 148;
const rewardLevel = new URLSearchParams(location.search).get('level');
const BASE_GRIP = rewardLevel === 'easy' ? 0.66 : rewardLevel === 'hard' ? 0.46 : 0.56;
const BASE_MOVE_SPEED = 135;
const DROP_SPEED = 205;
const LIFT_SPEED = 145;
const RETURN_SPEED = 175;

const FIXED_DT = 1 / 120;
const SOLVER_ITERS = 5;
const GRAVITY = 940;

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
    // Ignore storage errors in restricted contexts.
  }
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawStar(ctx, x, y, points, outerR, innerR, rot = -Math.PI / 2) {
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

export function createCraneEngine({
  canvas,
  sound,
  setup: initialSetup,
  assetBaseUrl,
  onStateChange,
  onPrizeGet,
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
    cssW: CAB_W,
    cssH: CAB_H,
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
  let rng = createRng('CRANE');
  let phase = 'idle'; // 'idle' | 'playing' | 'ended'
  let endReason = null; // 'complete' | 'all_clear' | 'timeup' | null
  let craneState = 'ready'; // 'ready' | 'dropping' | 'closing' | 'lifting' | 'returning' | 'releasing' | 'settling'
  let paused = false;

  let playsLeft = 5;
  let totalPlays = 5;
  let score = 0;
  let bestScore = readBestScore();
  let timeRemainingSec = MAX_RUN_SEC;
  let deadline = 0;
  let timeoutId;

  let powerUsesLeft = 2;
  let superGripActive = false;
  let wideClawActive = false;
  let caughtPrizes = [];

  let craneX = CLAW_START_X;
  let clawY = CLAW_HOME_Y;
  let armOpen = 1; // 1 = open, 0 = closed
  let moveDir = 0;
  let stateTimer = 0;

  let grabbedPrize = null;
  let slipTargetY = null; // null if holding firmly, else Y height where it slips
  let wobblePhase = 0;

  let isDraggingCanvas = false;
  let activePointerId = null;

  let guideStep = 'move_claw'; // 'move_claw' | 'drop_claw' | 'watch_grab' | 'done'
  let tetemaruWinkTimer = 0;
  let tetemaruBonkTimer = 0;
  let tetemaruLookYaw = 0;

  let prizes = [];
  let effects = [];

  function getSnapshot() {
    return {
      phase,
      endReason,
      craneState,
      playsLeft,
      totalPlays,
      score,
      bestScore,
      timeRemainingSec: Math.max(0, timeRemainingSec),
      maxRunSec: MAX_RUN_SEC,
      caughtPrizes: caughtPrizes.slice(),
      powerUsesLeft,
      superGripActive,
      wideClawActive,
      setup,
      paused,
      guideStep,
    };
  }

  function emitState() {
    if (disposed || !onStateChange) return;
    onStateChange(getSnapshot());
  }

  function addScore(pts) {
    score += pts;
    if (score > bestScore) {
      bestScore = score;
      writeBestScore(bestScore);
    }
  }

  function addFloater(x, y, text, color = '#F2707E', size = 14) {
    effects.push({
      kind: 'text',
      x,
      y,
      text,
      color,
      size,
      life: 1.0,
      maxLife: 1.0,
    });
  }

  function addBurst(x, y, color, count = 12, speed = 150) {
    if (reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const spd = (0.45 + Math.random() * 0.8) * speed;
      effects.push({
        kind: 'particle',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 45,
        r: 2.8 + Math.random() * 3,
        color,
        life: 0.45 + Math.random() * 0.25,
        maxLife: 0.7,
      });
    }
  }

  function loadSetup(nextSetup) {
    clearTimeout(timeoutId);
    setup = nextSetup || rollCraneSetup();
    rng = createRng(`${setup.seed}-PILE`);
    phase = 'idle';
    endReason = null;
    craneState = 'ready';
    paused = false;

    totalPlays = setup.totalPlays ?? 5;
    playsLeft = totalPlays;
    score = 0;
    timeRemainingSec = MAX_RUN_SEC;
    powerUsesLeft = setup.powerUses ?? setup.power?.uses ?? 2;
    superGripActive = false;
    wideClawActive = false;
    caughtPrizes = [];

    craneX = CLAW_START_X;
    clawY = CLAW_HOME_Y;
    armOpen = 1;
    moveDir = 0;
    stateTimer = 0;
    grabbedPrize = null;
    slipTargetY = null;
    isDraggingCanvas = false;
    activePointerId = null;

    guideStep = 'move_claw';
    tetemaruWinkTimer = 0;
    tetemaruBonkTimer = 0;
    effects = [];
    accumulator = 0;

    prizes = generatePrizePile(rng, setup.rule).map(p => ({
      ...p,
      vx: 0,
      vy: 0,
      angle: (rng() - 0.5) * 0.4,
      angVel: 0,
      grabbed: false,
    }));

    // Let pile settle slightly so preview looks natural right on Title screen
    for (let s = 0; s < 40; s++) {
      stepPhysics(FIXED_DT, false);
    }

    emitState();
  }

  function start() {
    if (!setup) loadSetup(rollCraneSetup());
    if (phase === 'playing') return;
    if (phase === 'ended') {
      loadSetup(setup);
    }
    sound?.unlock?.();
    phase = 'playing';
    craneState = 'ready';
    paused = false;
    timeRemainingSec = MAX_RUN_SEC;
    deadline = Date.now() + MAX_RUN_SEC * 1000;
    timeoutId = setTimeout(() => finishRun('timeup'), MAX_RUN_SEC * 1000);
    guideStep = 'move_claw';
    emitState();
  }

  function dismissGuide() {
    if (guideStep === 'done') return;
    guideStep = 'done';
    emitState();
  }

  function setPaused(bool) {
    if (phase !== 'playing') return;
    paused = Boolean(bool);
    moveDir = 0;
    isDraggingCanvas = false;
    activePointerId = null;
    emitState();
  }

  function setMoveDir(dir) {
    const nextDir = dir < 0 ? -1 : dir > 0 ? 1 : 0;
    moveDir = nextDir;
    if (nextDir !== 0 && phase === 'playing' && !paused && craneState === 'ready') {
      sound?.unlock?.();
      if (guideStep === 'move_claw') {
        guideStep = 'drop_claw';
        emitState();
      }
    }
  }

  function dropClaw() {
    if (phase !== 'playing' || paused || craneState !== 'ready' || playsLeft <= 0) {
      return false;
    }
    sound?.unlock?.();
    moveDir = 0;
    isDraggingCanvas = false;
    activePointerId = null;
    playsLeft -= 1;
    craneState = 'dropping';
    if (guideStep === 'move_claw' || guideStep === 'drop_claw') {
      guideStep = 'watch_grab';
    }
    sound?.playDrop?.();
    emitState();
    return true;
  }

  function usePower() {
    if (phase !== 'playing' || paused || powerUsesLeft <= 0) return false;
    const powerId = setup?.power?.id;
    sound?.unlock?.();

    if (powerId === 'super_grip') {
      if (craneState !== 'ready' || superGripActive) return false;
      superGripActive = true;
      powerUsesLeft -= 1;
      addBurst(craneX, clawY + 12, '#F2707E', 12, 130);
      addFloater(craneX, clawY - 12, '💪 ぎゅっと強化!', '#E04F62', 14);
      sound?.playPower?.();
      emitState();
      return true;
    }

    if (powerId === 'wide_claw') {
      if (craneState !== 'ready' || wideClawActive) return false;
      wideClawActive = true;
      powerUsesLeft -= 1;
      addBurst(craneX, clawY + 12, '#8ED3FF', 12, 130);
      addFloater(craneX, clawY - 12, '🧲 マグネット拡張!', '#3B7DD8', 14);
      sound?.playPower?.();
      emitState();
      return true;
    }

    if (powerId === 'pile_bounce') {
      if (craneState !== 'ready') return false;
      powerUsesLeft -= 1;
      for (const p of prizes) {
        if (p.grabbed) continue;
        p.vy -= 210 + Math.random() * 140;
        p.vx += (Math.random() - 0.5) * 230;
        p.angVel += (Math.random() - 0.5) * 6;
      }
      addBurst(228, 320, '#FFD24C', 16, 170);
      addFloater(228, 250, '🔀 景品シャッフル!', '#D97706', 15);
      sound?.playPower?.();
      emitState();
      return true;
    }

    return false;
  }

  function finishRun(reason) {
    if (phase === 'ended') return;
    clearTimeout(timeoutId);
    if (reason === 'timeup') timeRemainingSec = 0;
    phase = 'ended';
    endReason = reason;
    moveDir = 0;
    isDraggingCanvas = false;
    activePointerId = null;

    if (score > bestScore) {
      bestScore = score;
      writeBestScore(bestScore);
    }

    if (caughtPrizes.length > 0 || reason === 'all_clear') {
      tetemaruWinkTimer = 1.8;
    } else {
      tetemaruBonkTimer = 1.2;
    }
    sound?.playFinish?.(caughtPrizes.length);

    emitState();
    onGameEnd?.({
      reason,
      score,
      bestScore,
      caughtPrizes: caughtPrizes.slice(),
      playsLeft,
      totalPlays,
      timeRemainingSec: Math.max(0, timeRemainingSec),
    });
  }

  function evaluateGrab() {
    const grabX = craneX;
    const grabY = clawY + 16;
    const extraReach = wideClawActive ? 17 : 0;

    let best = null;
    let bestScore = Infinity;
    for (const p of prizes) {
      if (p.grabbed) continue;
      const dx = Math.abs(p.x - grabX);
      const dy = Math.abs(p.y - grabY);
      const maxDx = p.r + 16 + extraReach;
      const maxDy = p.r + 22 + extraReach * 0.5;
      if (dx <= maxDx && dy <= maxDy) {
        const dist = Math.hypot(dx, dy * 0.8);
        if (dist < bestScore) {
          bestScore = dist;
          best = p;
        }
      }
    }

    if (!best) {
      grabbedPrize = null;
      slipTargetY = null;
      return;
    }

    const maxHoriz = best.r + 16 + extraReach;
    const align = clamp(1 - Math.abs(best.x - grabX) / maxHoriz, 0, 1);
    const gripBonus = setup?.rule?.effect?.gripBonus || 0;
    const gripPower =
      BASE_GRIP +
      align * 0.42 +
      gripBonus +
      (superGripActive ? 0.65 : 0) +
      (wideClawActive ? 0.25 : 0) -
      (best.weight - 0.8) * 0.14;

    best.grabbed = true;
    best.vx = 0;
    best.vy = 0;
    best.angVel = 0;
    grabbedPrize = best;
    wobblePhase = 0;

    // Well-centered or boosted grabs hold firmly; off-center edge grabs may slip naturally
    if (gripPower >= 0.82 || superGripActive) {
      slipTargetY = null;
    } else {
      const holdChance = clamp((gripPower - 0.4) / 0.42, 0.28, 0.92);
      if (rng() < holdChance) {
        slipTargetY = null;
      } else {
        // Slip partway up during lift
        slipTargetY = CLAW_HOME_Y + 45 + rng() * Math.max(40, clawY - CLAW_HOME_Y - 60);
      }
    }
  }

  function collectChutePrize(prize) {
    const scoreMult = setup?.rule?.effect?.scoreMult || 1;
    let pts = Math.round(prize.score * scoreMult);
    const isRare = prize.typeId === 'plush_pink' || prize.typeId === 'plush_gold';

    if (prize.isMystery) {
      const reward = rollMysteryReward(rng);
      const bonusPts = Math.round(reward.bonusScore * scoreMult);
      pts += bonusPts;
      if (reward.extraPlays > 0) {
        playsLeft += reward.extraPlays;
      }
      addScore(pts);
      addBurst(CHUTE_CENTER_X, 372, '#FFD24C', 18, 175);
      addFloater(CHUTE_CENTER_X + 18, 336, `🎁 ${reward.label}`, '#D97706', 15);
      sound?.playMystery?.();
    } else {
      addScore(pts);
      addBurst(CHUTE_CENTER_X, 372, prize.color, isRare ? 18 : 12, 160);
      addFloater(CHUTE_CENTER_X + 12, 338, `GET! +${pts}`, isRare ? '#D97706' : '#F2707E', 15);
      sound?.playGet?.(isRare);
    }

    const record = {
      id: prize.id,
      typeId: prize.typeId,
      name: prize.name,
      emoji: prize.emoji,
      awardedScore: pts,
    };
    caughtPrizes.push(record);
    tetemaruWinkTimer = 1.15;

    onPrizeGet?.(record);
    emitState();
  }

  function collideDivider(p) {
    // Divider wall at x = DIVIDER_X (half-width 3), y in [DIVIDER_TOP, FLOOR_Y]
    const minX = DIVIDER_X - DIVIDER_HALF_W;
    const maxX = DIVIDER_X + DIVIDER_HALF_W;
    const closestX = clamp(p.x, minX, maxX);
    const closestY = clamp(p.y, DIVIDER_TOP, FLOOR_Y);
    const dx = p.x - closestX;
    const dy = p.y - closestY;
    const distSq = dx * dx + dy * dy;
    if (distSq >= p.r * p.r) return;

    if (distSq > 0.0001) {
      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = p.r - dist;
      p.x += nx * overlap;
      p.y += ny * overlap;
      const dot = p.vx * nx + p.vy * ny;
      if (dot < 0) {
        p.vx -= 1.3 * dot * nx;
        p.vy -= 1.3 * dot * ny;
      }
    } else {
      p.y = DIVIDER_TOP - p.r;
      if (p.vy > 0) p.vy = -p.vy * 0.3;
    }
  }

  function stepPhysics(dt, allowCollect = true) {
    // 1. Integrate non-grabbed prizes
    for (const p of prizes) {
      if (p.grabbed) continue;
      p.vy += GRAVITY * dt;
      p.vx *= 0.992;
      p.vy *= 0.996;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.angVel * dt;
      p.angVel *= 0.96;
    }

    // 2. Iterative constraint solver
    for (let iter = 0; iter < SOLVER_ITERS; iter++) {
      for (const p of prizes) {
        if (p.grabbed) continue;
        if (p.x - p.r < CHUTE_LEFT) {
          p.x = CHUTE_LEFT + p.r;
          if (p.vx < 0) p.vx = -p.vx * 0.28;
        } else if (p.x + p.r > PILE_RIGHT) {
          p.x = PILE_RIGHT - p.r;
          if (p.vx > 0) p.vx = -p.vx * 0.28;
        }
        if (p.y - p.r < RAIL_Y + 20) {
          p.y = RAIL_Y + 20 + p.r;
          if (p.vy < 0) p.vy = -p.vy * 0.25;
        }
        if (p.y + p.r > FLOOR_Y) {
          p.y = FLOOR_Y - p.r;
          if (p.vy > 0) p.vy = Math.abs(p.vy) > 40 ? -p.vy * 0.22 : 0;
          p.vx *= 0.93;
          p.angVel = p.vx / Math.max(12, p.r);
        }
        collideDivider(p);
      }

      const n = prizes.length;
      for (let i = 0; i < n; i++) {
        const a = prizes[i];
        if (a.grabbed) continue;
        for (let j = i + 1; j < n; j++) {
          const b = prizes[j];
          if (b.grabbed) continue;
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          const minDist = a.r + b.r;
          const distSq = dx * dx + dy * dy;
          if (distSq >= minDist * minDist) continue;

          let dist = Math.sqrt(distSq);
          if (dist < 0.0001) {
            dx = 0.01;
            dy = -0.01;
            dist = Math.hypot(dx, dy);
          }
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = minDist - dist;
          const invA = 1 / (a.r * a.r);
          const invB = 1 / (b.r * b.r);
          const invSum = invA + invB;

          const corr = (Math.max(0, overlap - 0.1) / invSum) * 0.85;
          a.x -= nx * corr * invA;
          a.y -= ny * corr * invA;
          b.x += nx * corr * invB;
          b.y += ny * corr * invB;

          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            const e = vn < -45 ? 0.22 : 0;
            const jImp = (-(1 + e) * vn) / invSum;
            a.vx -= jImp * nx * invA;
            a.vy -= jImp * ny * invA;
            b.vx += jImp * nx * invB;
            b.vy += jImp * ny * invB;

            const tx = -ny;
            const ty = nx;
            const vt = rvx * tx + rvy * ty;
            const jt = (-vt * 0.18) / invSum;
            a.vx -= jt * tx * invA;
            a.vy -= jt * ty * invA;
            b.vx += jt * tx * invB;
            b.vy += jt * ty * invB;
            a.angVel = clamp(a.angVel - vt * 0.004, -6, 6);
            b.angVel = clamp(b.angVel + vt * 0.004, -6, 6);
          }
        }
      }
    }

    // 3. Chute collection check
    if (allowCollect) {
      for (let i = prizes.length - 1; i >= 0; i--) {
        const p = prizes[i];
        if (p.grabbed) continue;
        if (p.x < CHUTE_RIGHT && p.y > CHUTE_TRIGGER_Y) {
          prizes.splice(i, 1);
          collectChutePrize(p);
        }
      }
    }
  }

  function updateCraneState(dt) {
    const speedMult = setup?.rule?.effect?.craneSpeedMult || 1;

    if (craneState === 'ready') {
      armOpen = Math.min(1, armOpen + dt * 4);
      clawY = CLAW_HOME_Y;
      if (moveDir !== 0) {
        craneX = clamp(craneX + moveDir * BASE_MOVE_SPEED * speedMult * dt, CRANE_MIN_X, CRANE_MAX_X);
        sound?.playMoveTick?.();
      }
      return;
    }

    if (craneState === 'dropping') {
      clawY += DROP_SPEED * dt;
      const tipY = clawY + 18;
      const reach = wideClawActive ? 16 : 8;
      let hit = tipY >= FLOOR_Y - 8;
      if (!hit) {
        for (const p of prizes) {
          if (Math.hypot(p.x - craneX, p.y - tipY) <= p.r + reach) {
            hit = true;
            break;
          }
        }
      }
      if (hit) {
        clawY = Math.min(clawY, FLOOR_Y - 26);
        craneState = 'closing';
        stateTimer = 0.34;
        sound?.playGrab?.();
        emitState();
      }
      return;
    }

    if (craneState === 'closing') {
      stateTimer -= dt;
      armOpen = clamp(stateTimer / 0.34, 0, 1);
      if (stateTimer <= 0) {
        armOpen = 0;
        evaluateGrab();
        craneState = 'lifting';
        emitState();
      }
      return;
    }

    if (craneState === 'lifting') {
      clawY -= LIFT_SPEED * dt;
      wobblePhase += dt * 16;

      if (grabbedPrize) {
        const wobbleX = slipTargetY !== null ? Math.sin(wobblePhase) * 3.5 : 0;
        grabbedPrize.x += (craneX + wobbleX - grabbedPrize.x) * Math.min(1, dt * 14);
        grabbedPrize.y = clawY + 16 + grabbedPrize.r * 0.45;
        grabbedPrize.angle *= 0.9;

        if (slipTargetY !== null && clawY <= slipTargetY) {
          grabbedPrize.grabbed = false;
          grabbedPrize.vx = (Math.random() - 0.5) * 45;
          grabbedPrize.vy = 25;
          grabbedPrize = null;
          slipTargetY = null;
          tetemaruBonkTimer = 0.7;
          addFloater(craneX, clawY + 12, 'あっ！', '#E04F62', 14);
          sound?.playSlip?.();
        }
      }

      if (clawY <= CLAW_HOME_Y) {
        clawY = CLAW_HOME_Y;
        craneState = 'returning';
        emitState();
      }
      return;
    }

    if (craneState === 'returning') {
      const dx = CHUTE_CENTER_X - craneX;
      const step = RETURN_SPEED * speedMult * dt;
      if (Math.abs(dx) <= step) {
        craneX = CHUTE_CENTER_X;
        craneState = 'releasing';
        stateTimer = 0.28;
        emitState();
      } else {
        craneX += Math.sign(dx) * step;
      }
      if (grabbedPrize) {
        grabbedPrize.x = craneX;
        grabbedPrize.y = clawY + 16 + grabbedPrize.r * 0.45;
      }
      return;
    }

    if (craneState === 'releasing') {
      stateTimer -= dt;
      armOpen = clamp(1 - stateTimer / 0.28, 0, 1);
      if (grabbedPrize) {
        grabbedPrize.grabbed = false;
        grabbedPrize.vy = 60;
        grabbedPrize = null;
        slipTargetY = null;
      }
      if (stateTimer <= 0) {
        armOpen = 1;
        superGripActive = false;
        wideClawActive = false;
        craneState = 'settling';
        stateTimer = 0.85;
        emitState();
      }
      return;
    }

    if (craneState === 'settling') {
      stateTimer -= dt;
      // Smoothly return empty claw back over the left side of the pile for next play
      if (stateTimer < 0.55) {
        const targetX = CLAW_START_X;
        const dx = targetX - craneX;
        const step = RETURN_SPEED * 1.15 * speedMult * dt;
        if (Math.abs(dx) <= step) craneX = targetX;
        else craneX += Math.sign(dx) * step;
      }
      if (stateTimer <= 0) {
        if (guideStep === 'watch_grab') {
          guideStep = 'done';
        }
        if (prizes.length === 0) {
          finishRun('all_clear');
          return;
        }
        if (playsLeft <= 0) {
          finishRun('complete');
          return;
        }
        craneState = 'ready';
        emitState();
      }
    }
  }

  function updateSimulation(dt) {
    if (tetemaruWinkTimer > 0) tetemaruWinkTimer = Math.max(0, tetemaruWinkTimer - dt);
    if (tetemaruBonkTimer > 0) tetemaruBonkTimer = Math.max(0, tetemaruBonkTimer - dt);

    const desiredLook = clamp(((craneX - 200) / 140) * 0.45, -0.5, 0.5);
    tetemaruLookYaw += (desiredLook - tetemaruLookYaw) * Math.min(1, dt * 10);

    for (let i = effects.length - 1; i >= 0; i--) {
      const fx = effects[i];
      fx.life -= dt;
      if (fx.kind === 'particle') {
        fx.x += fx.vx * dt;
        fx.y += fx.vy * dt;
        fx.vy += 260 * dt;
      } else if (fx.kind === 'text') {
        fx.y -= 34 * dt;
      }
      if (fx.life <= 0) effects.splice(i, 1);
    }

    if (phase !== 'playing') return;
    const prevSec = Math.ceil(timeRemainingSec);
    timeRemainingSec = Math.max(0, (deadline - Date.now()) / 1000);
    if (timeRemainingSec <= 0) {
      finishRun('timeup');
      return;
    }

    if (paused) {
      if (Math.ceil(timeRemainingSec) !== prevSec) emitState();
      return;
    }
    updateCraneState(dt);

    accumulator = Math.min(accumulator + dt, FIXED_DT * 6);
    while (accumulator >= FIXED_DT) {
      stepPhysics(FIXED_DT, true);
      accumulator -= FIXED_DT;
    }

    if (Math.ceil(timeRemainingSec) !== prevSec) {
      emitState();
    }
  }

  // ---------------- Smooth Vector Art Drawing ----------------

  function drawPrize(p) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);

    const r = p.r;
    const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.12, 0, 0, r);
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(0.28, p.color);
    grad.addColorStop(1, p.color);

    ctx.fillStyle = grad;
    ctx.strokeStyle = p.isMystery ? '#D99B16' : 'rgba(109, 99, 104, 0.28)';
    ctx.lineWidth = p.isMystery ? 2.2 : 1.7;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (p.typeId === 'candy') {
      ctx.fillStyle = p.accent;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.45, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.typeId === 'berry') {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, -r * 0.12, r * 0.56, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#F2707E';
      ctx.beginPath();
      ctx.arc(0, -r * 0.42, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.typeId === 'star_orb') {
      ctx.fillStyle = p.accent;
      drawStar(ctx, 0, 0, 5, r * 0.56, r * 0.27);
      ctx.fill();
    } else if (p.typeId === 'macaron') {
      ctx.fillStyle = p.accent;
      roundRectPath(ctx, -r * 0.88, -r * 0.18, r * 1.76, r * 0.36, r * 0.18);
      ctx.fill();
    } else if (p.typeId === 'mystery') {
      ctx.strokeStyle = '#FFF9D6';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-r * 0.88, 0);
      ctx.lineTo(r * 0.88, 0);
      ctx.stroke();
      ctx.fillStyle = '#FFF9D6';
      drawStar(ctx, 0, -r * 0.32, 5, r * 0.34, r * 0.16);
      ctx.fill();
    } else if (p.typeId === 'plush_pink' || p.typeId === 'plush_gold') {
      // Cute Tetemaru plush ears + face
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(-r * 0.56, -r * 0.62, r * 0.26, 0, Math.PI * 2);
      ctx.arc(r * 0.56, -r * 0.62, r * 0.26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = p.accent;
      ctx.beginPath();
      ctx.ellipse(0, r * 0.12, r * 0.6, r * 0.46, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2B2327';
      ctx.beginPath();
      ctx.arc(-r * 0.24, -r * 0.04, r * 0.09, 0, Math.PI * 2);
      ctx.arc(r * 0.24, -r * 0.04, r * 0.09, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(242, 112, 126, 0.5)';
      ctx.beginPath();
      ctx.arc(-r * 0.4, r * 0.14, r * 0.11, 0, Math.PI * 2);
      ctx.arc(r * 0.4, r * 0.14, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
      if (p.typeId === 'plush_gold') {
        ctx.fillStyle = '#FFB703';
        ctx.strokeStyle = '#B7791F';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-r * 0.35, -r * 0.48);
        ctx.lineTo(-r * 0.4, -r * 0.85);
        ctx.lineTo(0, -r * 0.68);
        ctx.lineTo(r * 0.4, -r * 0.85);
        ctx.lineTo(r * 0.35, -r * 0.48);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    // Gloss highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.32, -r * 0.34, r * 0.25, r * 0.13, -0.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawClaw() {
    const spreadBase = wideClawActive ? 1.4 : 1.0;
    const angleSpread = (0.28 + armOpen * 0.46) * spreadBase;

    // Cable
    ctx.save();
    ctx.strokeStyle = '#8F8287';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(craneX, RAIL_Y);
    ctx.lineTo(craneX, clawY);
    ctx.stroke();

    // Dotted aim guideline while ready
    if (phase === 'playing' && craneState === 'ready') {
      ctx.strokeStyle = wideClawActive ? 'rgba(92, 184, 228, 0.65)' : 'rgba(242, 112, 126, 0.55)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(craneX, clawY + 20);
      ctx.lineTo(craneX, FLOOR_Y - 6);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Gantry trolley carriage on rail
    ctx.fillStyle = superGripActive ? '#F2707E' : wideClawActive ? '#5CB8E4' : '#FF9EBB';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    roundRectPath(ctx, craneX - 18, RAIL_Y - 10, 36, 18, 9);
    ctx.fill();
    ctx.stroke();

    // Power aura around claw head
    if (superGripActive || wideClawActive) {
      const auraColor = superGripActive ? 'rgba(242, 112, 126, 0.28)' : 'rgba(92, 184, 228, 0.28)';
      ctx.fillStyle = auraColor;
      ctx.beginPath();
      ctx.arc(craneX, clawY + 12, wideClawActive ? 34 : 26, 0, Math.PI * 2);
      ctx.fill();
    }

    // Twin curved claw arms
    const armLen = wideClawActive ? 32 : 26;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(craneX + side * 6, clawY);
      ctx.rotate(side * -angleSpread);
      ctx.strokeStyle = '#6D6368';
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(side * 16, armLen * 0.45, side * 4, armLen);
      ctx.stroke();

      ctx.strokeStyle = superGripActive ? '#F2707E' : wideClawActive ? '#5CB8E4' : '#FFB7C5';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    }

    // Claw hub
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#F2707E';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(craneX, clawY, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  function render() {
    if (disposed) return;
    ctx.setTransform(layout.dpr, 0, 0, layout.dpr, 0, 0);
    ctx.clearRect(0, 0, layout.cssW, layout.cssH);

    ctx.save();
    ctx.translate(layout.offsetX, layout.offsetY);
    ctx.scale(layout.scale, layout.scale);

    // Outer arcade cabinet frame
    ctx.save();
    ctx.shadowColor = 'rgba(109, 99, 104, 0.14)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#FFE8ED';
    roundRectPath(ctx, 4, 4, CAB_W - 8, CAB_H - 8, 22);
    ctx.fill();
    ctx.restore();

    // Inner glass cabinet window
    const bgGrad = ctx.createLinearGradient(0, 34, 0, FLOOR_Y);
    bgGrad.addColorStop(0, '#FFFDFB');
    bgGrad.addColorStop(1, '#FFF1F4');
    ctx.fillStyle = bgGrad;
    roundRectPath(ctx, CHUTE_LEFT, 36, PILE_RIGHT - CHUTE_LEFT, FLOOR_Y - 36, 14);
    ctx.fill();

    // Marquee header & gantry rail
    ctx.fillStyle = '#F2707E';
    roundRectPath(ctx, 10, 8, CAB_W - 20, 32, 12);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 12px "Hiragino Maru Gothic ProN", "Nunito", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✨ TETEMARU UFO CATCHER ✨', CAB_W * 0.5, 24);

    // Gantry rail bar
    ctx.fillStyle = '#E7DCDD';
    ctx.fillRect(CHUTE_LEFT, RAIL_Y - 3, PILE_RIGHT - CHUTE_LEFT, 6);

    // Viewing balcony above chute for 3D Tetemaru
    ctx.save();
    ctx.fillStyle = '#FFF7F3';
    ctx.strokeStyle = '#E7DCDD';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 18, 142, 80, 14, 7);
    ctx.fill();
    ctx.stroke();

    let teteMode = 'idle';
    if (phase === 'ended' && (endReason === 'all_clear' || caughtPrizes.length > 0)) teteMode = 'celebrate';
    else if (tetemaruBonkTimer > 0) teteMode = 'bonk';
    else if (tetemaruWinkTimer > 0) teteMode = 'celebrate';
    else if (craneState === 'lifting' || craneState === 'returning') teteMode = 'alert';

    tetemaruSprite.drawTo(ctx, CHUTE_CENTER_X, 148, 66, {
      mode: teteMode,
      time: animTime,
      winkTimer: tetemaruWinkTimer,
      lookYaw: tetemaruLookYaw,
      reducedMotion,
    });
    ctx.restore();

    // Left Prize Chute glowing GET! slot
    ctx.save();
    ctx.fillStyle = 'rgba(242, 112, 126, 0.12)';
    roundRectPath(ctx, CHUTE_LEFT, CHUTE_TRIGGER_Y, CHUTE_RIGHT - CHUTE_LEFT, FLOOR_Y - CHUTE_TRIGGER_Y, 10);
    ctx.fill();
    ctx.fillStyle = '#F2707E';
    ctx.font = '800 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('GET!', CHUTE_CENTER_X, 382);
    ctx.restore();

    // Prize floor & divider wall
    ctx.fillStyle = '#FCE6EA';
    ctx.fillRect(PILE_LEFT - 4, FLOOR_Y, PILE_RIGHT - PILE_LEFT + 4, 16);
    ctx.fillStyle = 'rgba(231, 220, 221, 0.9)';
    ctx.strokeStyle = '#D5C3C5';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, DIVIDER_X - DIVIDER_HALF_W, DIVIDER_TOP, DIVIDER_HALF_W * 2, FLOOR_Y - DIVIDER_TOP, 3);
    ctx.fill();
    ctx.stroke();

    // Draw prizes (non-grabbed first, grabbed on top with claw)
    for (const p of prizes) {
      if (!p.grabbed) drawPrize(p);
    }
    if (grabbedPrize) drawPrize(grabbedPrize);

    drawClaw();

    // Onboarding prompt on canvas
    if (phase === 'playing' && craneState === 'ready' && guideStep === 'move_claw') {
      const sway = reducedMotion ? 0 : Math.sin(animTime * 4) * 18;
      const bx = clamp(craneX + sway, 130, 270);
      ctx.save();
      const guideGlass = ctx.createLinearGradient(0, clawY + 34, 0, clawY + 58);
      guideGlass.addColorStop(0, 'rgba(255, 255, 255, 0.94)');
      guideGlass.addColorStop(1, 'rgba(251, 233, 231, 0.78)');
      ctx.fillStyle = guideGlass;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, bx - 68, clawY + 34, 136, 24, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#6D6368';
      ctx.font = '700 11px "Hiragino Maru Gothic ProN", "Nunito", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('◀ ▶ か なぞって移動！', bx, clawY + 46);
      ctx.restore();
    }

    // Effects (particles & floating popups)
    for (const fx of effects) {
      const t = clamp(fx.life / fx.maxLife, 0, 1);
      if (fx.kind === 'particle') {
        ctx.save();
        ctx.globalAlpha = t;
        ctx.fillStyle = fx.color;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, fx.r * (0.4 + 0.6 * t), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (fx.kind === 'text') {
        ctx.save();
        ctx.globalAlpha = clamp(t * 1.4, 0, 1);
        ctx.font = `700 ${fx.size}px "Hiragino Maru Gothic ProN", "Nunito", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = '#FFFFFF';
        ctx.strokeText(fx.text, fx.x, fx.y);
        ctx.fillStyle = fx.color;
        ctx.fillText(fx.text, fx.x, fx.y);
        ctx.restore();
      }
    }

    // Outer glass border
    ctx.strokeStyle = '#E7DCDD';
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, CHUTE_LEFT, 36, PILE_RIGHT - CHUTE_LEFT, FLOOR_Y - 36, 14);
    ctx.stroke();

    ctx.restore();
  }

  // ---------------- Pointer Drag Aiming on Canvas ----------------

  function clientToCabX(clientX) {
    const rect = canvas.getBoundingClientRect();
    return (clientX - rect.left - layout.offsetX) / layout.scale;
  }

  function handlePointerDown(ev) {
    if (disposed || phase !== 'playing' || paused || craneState !== 'ready') return;
    if (ev.button !== undefined && ev.button !== 0) return;
    sound?.unlock?.();
    activePointerId = ev.pointerId ?? null;
    isDraggingCanvas = true;
    const targetX = clamp(clientToCabX(ev.clientX), CRANE_MIN_X, CRANE_MAX_X);
    if (Math.abs(targetX - craneX) > 2) {
      craneX = targetX;
      sound?.playMoveTick?.();
      if (guideStep === 'move_claw') {
        guideStep = 'drop_claw';
        emitState();
      }
    }
    try {
      canvas.setPointerCapture?.(ev.pointerId);
    } catch {
      // Ignore synthetic events without active pointerId.
    }
  }

  function handlePointerMove(ev) {
    if (disposed || !isDraggingCanvas || phase !== 'playing' || paused || craneState !== 'ready') return;
    if (activePointerId !== null && ev.pointerId !== undefined && ev.pointerId !== activePointerId) {
      return;
    }
    const targetX = clamp(clientToCabX(ev.clientX), CRANE_MIN_X, CRANE_MAX_X);
    if (Math.abs(targetX - craneX) > 1.5) {
      craneX = targetX;
      sound?.playMoveTick?.();
      if (guideStep === 'move_claw') {
        guideStep = 'drop_claw';
        emitState();
      }
    }
  }

  function handlePointerUp(ev) {
    if (!isDraggingCanvas) return;
    if (activePointerId !== null && ev.pointerId !== undefined && ev.pointerId !== activePointerId) {
      return;
    }
    isDraggingCanvas = false;
    activePointerId = null;
  }

  // ---------------- Resize & Loop ----------------

  function updateLayout() {
    if (disposed) return;
    const host = canvas.parentElement || canvas;
    const rect = host.getBoundingClientRect();
    const cssW = Math.max(220, Math.floor(rect.width || canvas.clientWidth || CAB_W));
    const cssH = Math.max(260, Math.floor(rect.height || canvas.clientHeight || CAB_H));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const scale = Math.min(cssW / CAB_W, cssH / CAB_H);
    const offsetX = (cssW - CAB_W * scale) * 0.5;
    const offsetY = (cssH - CAB_H * scale) * 0.5;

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
  canvas.addEventListener('pointercancel', handlePointerUp);

  function frame(ts) {
    if (disposed) return;
    if (!lastTs) lastTs = ts;
    const rawDt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;

    if (!paused) {
      animTime += rawDt;
    }
    updateSimulation(rawDt);
    render();
    rafId = requestAnimationFrame(frame);
  }

  loadSetup(initialSetup || rollCraneSetup());
  updateLayout();
  rafId = requestAnimationFrame(frame);

  return {
    start,
    loadSetup,
    setMoveDir,
    dropClaw,
    usePower,
    setPaused,
    dismissGuide,
    getSnapshot,
    destroy() {
      if (disposed) return;
      disposed = true;
      clearTimeout(timeoutId);
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', onWindowResize);
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('pointercancel', handlePointerUp);
      tetemaruSprite.dispose();
    },
  };
}
