import {
  MAX_RUN_SEC,
  MAX_TURNS,
  BOARD_COLS,
  BOARD_ROWS,
  createRng,
  rollBounceSetup,
  generateRow,
} from './data.js';
import { createTetemaruSprite } from './tetemaru-3d.js';

const BEST_SCORE_KEY = 'tetemaru.showcase.bounce.best.v1';

// Logical dimensions (1:1 uniform scaling)
const TILE = 50;
const GRID_W = BOARD_COLS * TILE; // 350
const GRID_H = BOARD_ROWS * TILE; // 400
const TERRACE_H = 48;
const BOARD_W = GRID_W; // 350
const BOARD_H = GRID_H + TERRACE_H; // 448
const PAD_X = 12;
const PAD_TOP = 10;
const PAD_BOT = 10;
const WORLD_W = BOARD_W + PAD_X * 2; // 374
const WORLD_H = BOARD_H + PAD_TOP + PAD_BOT; // 468

const BOARD_LEFT = PAD_X; // 12
const BOARD_TOP = PAD_TOP; // 10
const BOARD_RIGHT = BOARD_LEFT + GRID_W; // 362
const FLOOR_Y = BOARD_TOP + GRID_H; // 410
const DANGER_Y = BOARD_TOP + (BOARD_ROWS - 1) * TILE; // Row 7 top

const BALL_R = 8;
const BALL_SPEED = 560;
const LAUNCH_Y = FLOOR_Y - BALL_R - 1;
const LAUNCH_INTERVAL = 0.065;
const SUB_DT = 1 / 180;
const RECALL_UNLOCK_SEC = 1.0;
const MIN_ANGLE_DEG = 14;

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
    // Ignore storage errors in restricted environments.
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

export function createBounceEngine({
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
  let rng = createRng('BOUNCE');
  let phase = 'idle'; // 'idle' | 'playing' | 'ended'
  let endReason = null; // 'clear' | 'timeup' | 'overflow' | null
  let turnState = 'aiming'; // 'aiming' | 'firing'
  let paused = false;

  let turn = 1;
  let score = 0;
  let bestScore = readBestScore();
  let timeRemainingSec = MAX_RUN_SEC;
  let deadline = 0;

  let ballCount = 6;
  let nextBallBonus = 0;
  let turnHits = 0;
  let maxCombo = 0;
  let blocksBroken = 0;
  let skillUsesLeft = 2;
  let doubleDmgActive = false;
  let fastForward = false;

  let launchX = BOARD_LEFT + GRID_W * 0.5;
  let nextLaunchX = null;
  let ballsToLaunch = 0;
  let launchTimer = 0;
  let launchDirX = 0;
  let launchDirY = -1;
  let flightElapsed = 0;
  let recallActive = false;
  let allClearAwardedThisTurn = false;

  let isAimingDrag = false;
  let activePointerId = null;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragCurX = 0;
  let dragCurY = 0;
  let aimValid = false;
  let aimAngle = -Math.PI * 0.5;

  let guideStep = 'aim_shoot'; // 'aim_shoot' | 'watch_bounce' | 'done'
  let tetemaruWinkTimer = 0;
  let tetemaruBonkTimer = 0;
  let tetemaruLookYaw = 0;
  let tetemaruRenderX = launchX;

  let items = []; // { id, col, row, kind, hp, maxHp, color, hitFlash, triggeredThisTurn }
  let balls = []; // { id, x, y, vx, vy, active, laserCooldowns }
  let effects = []; // beams, shockwaves, particles, floaters
  let nextEntityId = 1;

  function getSnapshot() {
    return {
      phase,
      endReason,
      turnState,
      turn,
      maxTurns: MAX_TURNS,
      score,
      bestScore,
      timeRemainingSec: Math.max(0, timeRemainingSec),
      maxRunSec: MAX_RUN_SEC,
      ballCount,
      nextBallBonus,
      turnHits,
      maxCombo,
      blocksBroken,
      skillUsesLeft,
      doubleDmgActive,
      fastForward,
      canRecall: phase === 'playing' && turnState === 'firing' && flightElapsed >= RECALL_UNLOCK_SEC && !recallActive,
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
      life: 0.85,
      maxLife: 0.85,
    });
  }

  function addBurst(x, y, color, count = 8, speed = 135) {
    if (reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = (0.45 + Math.random() * 0.75) * speed;
      effects.push({
        kind: 'particle',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 30,
        r: 2.5 + Math.random() * 3,
        color,
        life: 0.4 + Math.random() * 0.22,
        maxLife: 0.62,
      });
    }
  }

  function spawnRowAt(rowIdx, turnNum) {
    const rowItems = generateRow(rng, turnNum, setup.rule);
    for (const raw of rowItems) {
      items.push({
        id: nextEntityId++,
        col: raw.col,
        row: rowIdx,
        kind: raw.kind,
        hp: raw.hp,
        maxHp: raw.maxHp,
        color: raw.color,
        hitFlash: 0,
        triggeredThisTurn: false,
      });
    }
  }

  function itemRect(it) {
    const pad = 4;
    return {
      x: BOARD_LEFT + it.col * TILE + pad,
      y: BOARD_TOP + it.row * TILE + pad,
      w: TILE - pad * 2,
      h: TILE - pad * 2,
      cx: BOARD_LEFT + (it.col + 0.5) * TILE,
      cy: BOARD_TOP + (it.row + 0.5) * TILE,
    };
  }

  function loadSetup(nextSetup) {
    setup = nextSetup || rollBounceSetup();
    rng = createRng(`${setup.seed}-ROWS`);
    phase = 'idle';
    endReason = null;
    turnState = 'aiming';
    paused = false;

    turn = 1;
    score = 0;
    timeRemainingSec = MAX_RUN_SEC;
    ballCount = setup.startBalls ?? 6;
    nextBallBonus = 0;
    turnHits = 0;
    maxCombo = 0;
    blocksBroken = 0;
    skillUsesLeft = setup.skillUses ?? setup.skill?.uses ?? 2;
    doubleDmgActive = false;
    fastForward = false;

    launchX = BOARD_LEFT + GRID_W * 0.5;
    nextLaunchX = null;
    ballsToLaunch = 0;
    launchTimer = 0;
    flightElapsed = 0;
    recallActive = false;
    allClearAwardedThisTurn = false;

    isAimingDrag = false;
    activePointerId = null;
    aimValid = false;
    aimAngle = -Math.PI * 0.5;

    guideStep = 'aim_shoot';
    tetemaruWinkTimer = 0;
    tetemaruBonkTimer = 0;
    tetemaruRenderX = launchX;

    items = [];
    balls = [];
    effects = [];
    accumulator = 0;

    // Preview Turn 1 rows on title backdrop
    spawnRowAt(2, 1);
    spawnRowAt(1, 1);

    emitState();
  }

  function start() {
    if (!setup) loadSetup(rollBounceSetup());
    if (phase === 'playing') return;
    if (phase === 'ended') {
      loadSetup(setup);
    }
    sound?.unlock?.();
    phase = 'playing';
    deadline = Date.now() + MAX_RUN_SEC * 1000;
    turnState = 'aiming';
    paused = false;
    timeRemainingSec = MAX_RUN_SEC;
    guideStep = 'aim_shoot';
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
    isAimingDrag = false;
    activePointerId = null;
    aimValid = false;
    emitState();
  }

  function toggleFastForward() {
    if (phase !== 'playing' || turnState !== 'firing') return false;
    fastForward = !fastForward;
    sound?.playButton?.();
    emitState();
    return fastForward;
  }

  function recallBalls() {
    if (phase !== 'playing' || turnState !== 'firing') return false;
    if (flightElapsed < RECALL_UNLOCK_SEC || recallActive) return false;
    recallActive = true;
    ballsToLaunch = 0;
    if (nextLaunchX === null) {
      nextLaunchX = launchX;
    }
    sound?.playButton?.();
    emitState();
    return true;
  }

  function finishRun(reason) {
    if (phase === 'ended') return;
    phase = 'ended';
    endReason = reason;
    isAimingDrag = false;
    activePointerId = null;
    aimValid = false;

    if (score > bestScore) {
      bestScore = score;
      writeBestScore(bestScore);
    }

    if (reason === 'clear' || reason === 'timeup') {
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
      turn,
      maxTurns: MAX_TURNS,
      blocksBroken,
      maxCombo,
      ballCount: ballCount + nextBallBonus,
      timeRemainingSec: Math.max(0, timeRemainingSec),
    });
  }

  function isSolidItem(it) {
    return it.hp > 0 && (it.kind === 'block' || it.kind === 'bomb');
  }

  function destroySolidItem(it, visitedIds) {
    if (it.hp > 0 || visitedIds.has(it.id)) return;
    visitedIds.add(it.id);
    const rect = itemRect(it);
    blocksBroken += 1;
    addScore(10);
    addBurst(rect.cx, rect.cy, it.color, 10, 150);
    addFloater(rect.cx, rect.cy - 6, '+10', '#F2707E', 13);

    if (it.kind === 'bomb') {
      sound?.playBomb?.();
      effects.push({
        kind: 'shockwave',
        x: rect.cx,
        y: rect.cy,
        maxR: TILE * 1.65,
        life: 0.34,
        maxLife: 0.34,
        color: '#FF7066',
      });
      const aoeDmg = Math.max(
        1,
        Math.ceil(it.maxHp * 0.85 * (setup?.rule?.effect?.bombDmgMult || 1))
      );
      for (const other of items) {
        if (other.id === it.id || !isSolidItem(other)) continue;
        if (Math.abs(other.col - it.col) <= 1 && Math.abs(other.row - it.row) <= 1) {
          other.hp -= aoeDmg;
          other.hitFlash = 0.14;
          if (other.hp <= 0) {
            destroySolidItem(other, visitedIds);
          }
        }
      }
    } else {
      sound?.playBreak?.();
    }
  }

  function damageSolidItem(it, dmg) {
    if (!isSolidItem(it)) return;
    it.hp -= dmg;
    it.hitFlash = 0.12;
    turnHits += 1;
    if (turnHits > maxCombo) maxCombo = turnHits;
    sound?.playBounce?.(turnHits);

    if (it.hp <= 0) {
      destroySolidItem(it, new Set());
      items = items.filter(x => x.kind === 'plus_ball' || x.kind === 'laser_h' || x.kind === 'laser_v' || x.hp > 0);
      checkAllClearMidTurn();
    }
  }

  function triggerLaser(laserItem, dmg) {
    laserItem.triggeredThisTurn = true;
    const rect = itemRect(laserItem);
    const isH = laserItem.kind === 'laser_h';
    sound?.playLaser?.();
    effects.push({
      kind: 'beam',
      isH,
      x: isH ? BOARD_LEFT : rect.cx,
      y: isH ? rect.cy : BOARD_TOP,
      len: isH ? GRID_W : GRID_H,
      life: 0.24,
      maxLife: 0.24,
      color: laserItem.color,
    });

    for (const target of items) {
      if (!isSolidItem(target)) continue;
      if ((isH && target.row === laserItem.row) || (!isH && target.col === laserItem.col)) {
        target.hp -= dmg;
        target.hitFlash = 0.14;
        turnHits += 1;
        if (turnHits > maxCombo) maxCombo = turnHits;
        if (target.hp <= 0) {
          destroySolidItem(target, new Set());
        }
      }
    }
    items = items.filter(x => x.kind === 'plus_ball' || x.kind === 'laser_h' || x.kind === 'laser_v' || x.hp > 0);
    checkAllClearMidTurn();
  }

  function checkAllClearMidTurn() {
    if (allClearAwardedThisTurn) return;
    const anySolids = items.some(isSolidItem);
    if (!anySolids) {
      allClearAwardedThisTurn = true;
      addScore(150);
      tetemaruWinkTimer = 1.2;
      addFloater(BOARD_LEFT + GRID_W * 0.5, BOARD_TOP + GRID_H * 0.42, '✨ 全消し +150!', '#D97706', 18);
      addBurst(BOARD_LEFT + GRID_W * 0.5, BOARD_TOP + GRID_H * 0.45, '#FFD24C', 20, 190);
      sound?.playTurnClear?.();
      emitState();
    }
  }

  function useSkill() {
    if (phase !== 'playing' || paused || turnState !== 'aiming' || skillUsesLeft <= 0) {
      return false;
    }
    const skillId = setup?.skill?.id;
    sound?.unlock?.();

    if (skillId === 'double_dmg') {
      if (doubleDmgActive) return false;
      doubleDmgActive = true;
      skillUsesLeft -= 1;
      tetemaruWinkTimer = 0.9;
      addBurst(launchX, LAUNCH_Y - 12, '#FF7EB6', 14, 150);
      addFloater(launchX, LAUNCH_Y - 26, '🌈 こうげき2倍!', '#E04F80', 14);
      sound?.playSkill?.();
      emitState();
      return true;
    }

    if (skillId === 'add_balls') {
      skillUsesLeft -= 1;
      ballCount += 3;
      tetemaruWinkTimer = 0.9;
      addBurst(launchX, LAUNCH_Y - 12, '#FFD24C', 14, 150);
      addFloater(launchX, LAUNCH_Y - 26, '➕ ボール +3!', '#D97706', 14);
      sound?.playSkill?.();
      emitState();
      return true;
    }

    if (skillId === 'bottom_blast') {
      let maxRow = -1;
      for (const it of items) {
        if (isSolidItem(it) && it.row > maxRow) maxRow = it.row;
      }
      if (maxRow < 0) return false;
      skillUsesLeft -= 1;
      const visited = new Set();
      for (const it of items) {
        if (isSolidItem(it) && it.row === maxRow) {
          it.hp = 0;
          destroySolidItem(it, visited);
        }
      }
      items = items.filter(x => x.kind === 'plus_ball' || x.kind === 'laser_h' || x.kind === 'laser_v' || x.hp > 0);
      tetemaruWinkTimer = 0.9;
      addFloater(BOARD_LEFT + GRID_W * 0.5, BOARD_TOP + (maxRow + 0.5) * TILE, '💥 した段ぜんぶ砲!', '#E63946', 15);
      sound?.playBomb?.();
      checkAllClearMidTurn();
      emitState();
      return true;
    }

    return false;
  }

  function fireVolley(angleRad) {
    if (phase !== 'playing' || paused || turnState !== 'aiming') return false;
    turnState = 'firing';
    turnHits = 0;
    nextLaunchX = null;
    ballsToLaunch = ballCount;
    launchTimer = 0;
    flightElapsed = 0;
    recallActive = false;
    fastForward = false;
    allClearAwardedThisTurn = !items.some(isSolidItem);
    launchDirX = Math.cos(angleRad);
    launchDirY = Math.sin(angleRad);

    if (guideStep === 'aim_shoot') {
      guideStep = 'watch_bounce';
    }

    sound?.playLaunch?.();
    emitState();
    return true;
  }

  function endTurn() {
    // Combo bonus for turnHits >= 15
    if (turnHits >= 15) {
      const bonus = Math.round((turnHits - 10) * 3 * (setup?.rule?.effect?.comboBonusMult || 1));
      addScore(bonus);
      addFloater(BOARD_LEFT + GRID_W * 0.5, BOARD_TOP + 120, `🎯 コンボ +${bonus}!`, '#D97706', 16);
    }

    // Remove triggered lasers
    items = items.filter(it => !(it.triggeredThisTurn && (it.kind === 'laser_h' || it.kind === 'laser_v')));
    doubleDmgActive = false;
    fastForward = false;
    recallActive = false;
    if (nextLaunchX !== null) {
      launchX = clamp(nextLaunchX, BOARD_LEFT + 26, BOARD_RIGHT - 26);
      nextLaunchX = null;
    }
    ballCount += nextBallBonus;
    nextBallBonus = 0;

    if (guideStep === 'watch_bounce') {
      guideStep = 'done';
    }

    if (turn >= MAX_TURNS) {
      finishRun('clear');
      return;
    }

    // Shift remaining items down 1 row
    let overflowed = false;
    const kept = [];
    for (const it of items) {
      it.row += 1;
      if (isSolidItem(it) && it.row >= BOARD_ROWS - 1) {
        overflowed = true;
      }
      if (it.row < BOARD_ROWS - 1 || isSolidItem(it)) {
        kept.push(it);
      }
    }
    items = kept;

    if (overflowed) {
      finishRun('overflow');
      return;
    }

    turn += 1;
    spawnRowAt(1, turn);
    turnState = 'aiming';
    sound?.playTurnClear?.();
    emitState();
  }

  function normalizeBallVelocity(b) {
    const len = Math.hypot(b.vx, b.vy) || 1;
    let vx = (b.vx / len) * BALL_SPEED;
    let vy = (b.vy / len) * BALL_SPEED;
    // Anti-horizontal-lock guard
    if (Math.abs(vy) < 0.16 * BALL_SPEED) {
      vy = (vy >= 0 ? 1 : -1) * 0.18 * BALL_SPEED;
      const nLen = Math.hypot(vx, vy);
      vx = (vx / nLen) * BALL_SPEED;
      vy = (vy / nLen) * BALL_SPEED;
    }
    b.vx = vx;
    b.vy = vy;
  }

  function stepPhysics(dt) {
    const dmg = doubleDmgActive ? 2 : 1;

    // Launch staggered volley balls
    if (ballsToLaunch > 0 && !recallActive) {
      launchTimer -= dt;
      while (ballsToLaunch > 0 && launchTimer <= 0) {
        balls.push({
          id: nextEntityId++,
          x: launchX,
          y: LAUNCH_Y,
          vx: launchDirX * BALL_SPEED,
          vy: launchDirY * BALL_SPEED,
          active: true,
          laserCooldowns: new Map(),
        });
        ballsToLaunch -= 1;
        launchTimer += LAUNCH_INTERVAL;
      }
    }

    for (const b of balls) {
      if (!b.active) continue;

      for (const [lid, cd] of b.laserCooldowns) {
        if (cd - dt <= 0) b.laserCooldowns.delete(lid);
        else b.laserCooldowns.set(lid, cd - dt);
      }

      if (recallActive) {
        const tx = nextLaunchX ?? launchX;
        const ty = LAUNCH_Y;
        const dx = tx - b.x;
        const dy = ty - b.y;
        const dist = Math.hypot(dx, dy);
        const step = 1500 * dt;
        if (dist <= step + 8) {
          b.active = false;
        } else {
          b.x += (dx / dist) * step;
          b.y += (dy / dist) * step;
        }
        continue;
      }

      b.x += b.vx * dt;
      b.y += b.vy * dt;

      // Wall & ceiling collisions
      if (b.x - BALL_R < BOARD_LEFT) {
        b.x = BOARD_LEFT + BALL_R;
        if (b.vx < 0) b.vx = -b.vx;
        normalizeBallVelocity(b);
      } else if (b.x + BALL_R > BOARD_RIGHT) {
        b.x = BOARD_RIGHT - BALL_R;
        if (b.vx > 0) b.vx = -b.vx;
        normalizeBallVelocity(b);
      }
      if (b.y - BALL_R < BOARD_TOP) {
        b.y = BOARD_TOP + BALL_R;
        if (b.vy < 0) b.vy = -b.vy;
        normalizeBallVelocity(b);
      }

      // Floor collection
      if (b.y + BALL_R >= FLOOR_Y && b.vy > 0) {
        b.active = false;
        if (nextLaunchX === null) {
          nextLaunchX = clamp(b.x, BOARD_LEFT + 26, BOARD_RIGHT - 26);
        }
        continue;
      }

      // Item collisions (iterate snapshot since items can break/remove)
      const currentItems = items.slice();
      for (let i = currentItems.length - 1; i >= 0; i--) {
        const it = currentItems[i];
        if (!it) continue;
        const rect = itemRect(it);

        if (it.kind === 'plus_ball') {
          if (it.hp > 0 && Math.hypot(b.x - rect.cx, b.y - rect.cy) <= BALL_R + 14) {
            it.hp = 0;
            items = items.filter(x => x.id !== it.id);
            nextBallBonus += 1;
            addBurst(rect.cx, rect.cy, '#FFD24C', 9, 125);
            addFloater(rect.cx, rect.cy - 8, '+1 ⭐', '#D97706', 13);
            sound?.playPickup?.();
            emitState();
          }
          continue;
        }

        if (it.kind === 'laser_h' || it.kind === 'laser_v') {
          if (!b.laserCooldowns.has(it.id) && Math.hypot(b.x - rect.cx, b.y - rect.cy) <= BALL_R + 15) {
            b.laserCooldowns.set(it.id, 0.24);
            triggerLaser(it, dmg);
          }
          continue;
        }

        if (!isSolidItem(it)) continue;

        // Circle vs AABB collision
        const closestX = clamp(b.x, rect.x, rect.x + rect.w);
        const closestY = clamp(b.y, rect.y, rect.y + rect.h);
        const dx = b.x - closestX;
        const dy = b.y - closestY;
        const distSq = dx * dx + dy * dy;
        if (distSq > BALL_R * BALL_R) continue;

        if (distSq > 0.0001) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = BALL_R - dist;
          b.x += nx * overlap;
          b.y += ny * overlap;
          const dot = b.vx * nx + b.vy * ny;
          if (dot < 0) {
            b.vx -= 2 * dot * nx;
            b.vy -= 2 * dot * ny;
          }
        } else {
          // Center inside AABB fallback: push out nearest axis
          const leftPen = Math.abs(b.x - rect.x);
          const rightPen = Math.abs(rect.x + rect.w - b.x);
          const topPen = Math.abs(b.y - rect.y);
          const botPen = Math.abs(rect.y + rect.h - b.y);
          const minPen = Math.min(leftPen, rightPen, topPen, botPen);
          if (minPen === leftPen) {
            b.x = rect.x - BALL_R;
            b.vx = -Math.abs(b.vx);
          } else if (minPen === rightPen) {
            b.x = rect.x + rect.w + BALL_R;
            b.vx = Math.abs(b.vx);
          } else if (minPen === topPen) {
            b.y = rect.y - BALL_R;
            b.vy = -Math.abs(b.vy);
          } else {
            b.y = rect.y + rect.h + BALL_R;
            b.vy = Math.abs(b.vy);
          }
        }
        normalizeBallVelocity(b);
        damageSolidItem(it, dmg);
        break; // 1 solid bounce per substep for crisp reflection
      }
    }

    balls = balls.filter(b => b.active);
  }

  function updateSimulation(rawDt) {
    if (tetemaruWinkTimer > 0) tetemaruWinkTimer = Math.max(0, tetemaruWinkTimer - rawDt);
    if (tetemaruBonkTimer > 0) tetemaruBonkTimer = Math.max(0, tetemaruBonkTimer - rawDt);

    const desiredLook =
      phase === 'playing' && turnState === 'aiming' && aimValid
        ? clamp(Math.cos(aimAngle) * 0.55, -0.5, 0.5)
        : 0;
    tetemaruLookYaw += (desiredLook - tetemaruLookYaw) * Math.min(1, rawDt * 12);

    const targetTeteX = nextLaunchX ?? launchX;
    tetemaruRenderX += (targetTeteX - tetemaruRenderX) * Math.min(1, rawDt * 10);

    for (const it of items) {
      if (it.hitFlash > 0) it.hitFlash = Math.max(0, it.hitFlash - rawDt);
    }

    for (let i = effects.length - 1; i >= 0; i--) {
      const fx = effects[i];
      fx.life -= rawDt;
      if (fx.kind === 'particle') {
        fx.x += fx.vx * rawDt;
        fx.y += fx.vy * rawDt;
        fx.vy += 260 * rawDt;
      } else if (fx.kind === 'text') {
        fx.y -= 34 * rawDt;
      }
      if (fx.life <= 0) effects.splice(i, 1);
    }

    if (phase !== 'playing') return;
    const prevSec = Math.ceil(timeRemainingSec);
    timeRemainingSec = Math.max(0, (deadline - Date.now()) / 1000);
    if (timeRemainingSec === 0) {
      finishRun('timeup');
      return;
    }
    if (paused) {
      if (Math.ceil(timeRemainingSec) !== prevSec) emitState();
      return;
    }

    if (turnState === 'firing') {
      const prevRecall = flightElapsed >= RECALL_UNLOCK_SEC;
      flightElapsed += rawDt;
      const simDt = rawDt * (fastForward ? 2.2 : 1);
      accumulator = Math.min(accumulator + simDt, SUB_DT * 10);
      while (accumulator >= SUB_DT) {
        stepPhysics(SUB_DT);
        accumulator -= SUB_DT;
      }

      if (ballsToLaunch === 0 && balls.length === 0) {
        endTurn();
        return;
      }
      if (!prevRecall && flightElapsed >= RECALL_UNLOCK_SEC) {
        emitState();
        return;
      }
    }

    if (Math.ceil(timeRemainingSec) !== prevSec) {
      emitState();
    }
  }

  // ---------------- Aim Trajectory Raycast Preview ----------------

  function computeAimPreview(angle) {
    const startX = launchX;
    const startY = LAUNCH_Y;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);

    function castSegment(ox, oy, vx, vy, maxLen) {
      let bestT = maxLen;
      let hitNormal = null;

      // Walls
      if (vx < -0.0001) {
        const t = (BOARD_LEFT + BALL_R - ox) / vx;
        if (t > 0.5 && t < bestT) {
          bestT = t;
          hitNormal = { nx: 1, ny: 0 };
        }
      } else if (vx > 0.0001) {
        const t = (BOARD_RIGHT - BALL_R - ox) / vx;
        if (t > 0.5 && t < bestT) {
          bestT = t;
          hitNormal = { nx: -1, ny: 0 };
        }
      }
      if (vy < -0.0001) {
        const t = (BOARD_TOP + BALL_R - oy) / vy;
        if (t > 0.5 && t < bestT) {
          bestT = t;
          hitNormal = { nx: 0, ny: 1 };
        }
      }

      // Solid blocks & bombs (expanded AABB raycast)
      for (const it of items) {
        if (!isSolidItem(it)) continue;
        const r = itemRect(it);
        const minX = r.x - BALL_R;
        const maxX = r.x + r.w + BALL_R;
        const minY = r.y - BALL_R;
        const maxY = r.y + r.h + BALL_R;

        let tmin = 0;
        let tmax = bestT;
        let enterNormal = null;

        if (Math.abs(vx) < 1e-6) {
          if (ox < minX || ox > maxX) continue;
        } else {
          let t1 = (minX - ox) / vx;
          let t2 = (maxX - ox) / vx;
          let n1 = { nx: -1, ny: 0 };
          if (t1 > t2) {
            [t1, t2] = [t2, t1];
            n1 = { nx: 1, ny: 0 };
          }
          if (t1 > tmin) {
            tmin = t1;
            enterNormal = n1;
          }
          tmax = Math.min(tmax, t2);
          if (tmin > tmax) continue;
        }

        if (Math.abs(vy) < 1e-6) {
          if (oy < minY || oy > maxY) continue;
        } else {
          let t1 = (minY - oy) / vy;
          let t2 = (maxY - oy) / vy;
          let n1 = { nx: 0, ny: -1 };
          if (t1 > t2) {
            [t1, t2] = [t2, t1];
            n1 = { nx: 0, ny: 1 };
          }
          if (t1 > tmin) {
            tmin = t1;
            enterNormal = n1;
          }
          tmax = Math.min(tmax, t2);
          if (tmin > tmax) continue;
        }

        if (tmin > 0.5 && tmin < bestT && enterNormal) {
          bestT = tmin;
          hitNormal = enterNormal;
        }
      }

      return {
        x: ox + vx * bestT,
        y: oy + vy * bestT,
        hitNormal,
      };
    }

    const hit1 = castSegment(startX, startY, dx, dy, 650);
    let bouncePt = null;
    if (hit1.hitNormal) {
      const dot = dx * hit1.hitNormal.nx + dy * hit1.hitNormal.ny;
      const rdx = dx - 2 * dot * hit1.hitNormal.nx;
      const rdy = dy - 2 * dot * hit1.hitNormal.ny;
      bouncePt = castSegment(hit1.x, hit1.y, rdx, rdy, 110);
    }

    return { startX, startY, hit1, bouncePt };
  }

  // ---------------- Drawing Helpers ----------------

  function drawItems() {
    for (const it of items) {
      const rect = itemRect(it);

      if (it.kind === 'plus_ball') {
        const pulse = reducedMotion ? 1 : 1 + 0.08 * Math.sin(animTime * 5 + it.col);
        ctx.save();
        ctx.translate(rect.cx, rect.cy);
        ctx.scale(pulse, pulse);
        ctx.fillStyle = '#FFF9D6';
        ctx.strokeStyle = '#FFD24C';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#E09000';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('+1', 0, 1);
        ctx.restore();
        continue;
      }

      if (it.kind === 'laser_h' || it.kind === 'laser_v') {
        const pulse = reducedMotion ? 1 : 1 + 0.06 * Math.sin(animTime * 6 + it.col);
        ctx.save();
        ctx.translate(rect.cx, rect.cy);
        ctx.scale(pulse, pulse);
        ctx.fillStyle = it.triggeredThisTurn ? 'rgba(255,255,255,0.95)' : '#FFFFFF';
        ctx.strokeStyle = it.color;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = it.color;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        if (it.kind === 'laser_h') {
          ctx.moveTo(-8, 0);
          ctx.lineTo(8, 0);
          ctx.moveTo(-5, -4);
          ctx.lineTo(-9, 0);
          ctx.lineTo(-5, 4);
          ctx.moveTo(5, -4);
          ctx.lineTo(9, 0);
          ctx.lineTo(5, 4);
        } else {
          ctx.moveTo(0, -8);
          ctx.lineTo(0, 8);
          ctx.moveTo(-4, -5);
          ctx.lineTo(0, -9);
          ctx.lineTo(4, -5);
          ctx.moveTo(-4, 5);
          ctx.lineTo(0, 9);
          ctx.lineTo(4, 5);
        }
        ctx.stroke();
        ctx.restore();
        continue;
      }

      // Block or Bomb
      ctx.save();
      if (it.hitFlash > 0) {
        ctx.translate(rect.cx, rect.cy);
        ctx.scale(1.06, 0.94);
        ctx.translate(-rect.cx, -rect.cy);
      }

      ctx.fillStyle = it.hitFlash > 0 ? '#FFFFFF' : it.color;
      ctx.strokeStyle = it.kind === 'bomb' ? '#C92A37' : 'rgba(255, 255, 255, 0.75)';
      ctx.lineWidth = it.kind === 'bomb' ? 2.6 : 2;
      roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, 11);
      ctx.fill();
      ctx.stroke();

      // Glossy top highlight
      ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
      roundRectPath(ctx, rect.x + 4, rect.y + 3, rect.w - 8, 9, 5);
      ctx.fill();

      // Label
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 15px "Hiragino Maru Gothic ProN", "Nunito", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (it.kind === 'bomb') {
        ctx.font = '800 12px "Hiragino Maru Gothic ProN", "Nunito", sans-serif';
        ctx.fillText(`💥${it.hp}`, rect.cx, rect.cy + 2);
      } else {
        ctx.fillText(String(it.hp), rect.cx, rect.cy + 2);
      }
      ctx.restore();
    }
  }

  function render() {
    if (disposed) return;
    ctx.setTransform(layout.dpr, 0, 0, layout.dpr, 0, 0);
    ctx.clearRect(0, 0, layout.cssW, layout.cssH);

    ctx.save();
    ctx.translate(layout.offsetX, layout.offsetY);
    ctx.scale(layout.scale, layout.scale);

    // Outer pastel board card
    ctx.save();
    ctx.shadowColor = 'rgba(109, 99, 104, 0.12)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#FFFFFF';
    roundRectPath(ctx, BOARD_LEFT - 2, BOARD_TOP - 2, BOARD_W + 4, BOARD_H + 4, 20);
    ctx.fill();
    ctx.restore();

    // Playfield sky/cream interior
    const bgGrad = ctx.createLinearGradient(0, BOARD_TOP, 0, FLOOR_Y);
    bgGrad.addColorStop(0, '#FFF7F3');
    bgGrad.addColorStop(1, '#FFF1F3');
    ctx.fillStyle = bgGrad;
    roundRectPath(ctx, BOARD_LEFT, BOARD_TOP, GRID_W, GRID_H, [18, 18, 0, 0]);
    ctx.fill();

    // Subtle column & row guides
    ctx.save();
    ctx.strokeStyle = 'rgba(231, 220, 221, 0.45)';
    ctx.lineWidth = 1;
    for (let c = 1; c < BOARD_COLS; c++) {
      const x = BOARD_LEFT + c * TILE;
      ctx.beginPath();
      ctx.moveTo(x, BOARD_TOP + 8);
      ctx.lineTo(x, FLOOR_Y);
      ctx.stroke();
    }
    ctx.restore();

    // Danger floor line at Row 7 top
    ctx.save();
    ctx.strokeStyle = 'rgba(242, 112, 126, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(BOARD_LEFT + 8, DANGER_Y);
    ctx.lineTo(BOARD_RIGHT - 8, DANGER_Y);
    ctx.stroke();
    ctx.restore();

    // Launcher terrace at bottom
    ctx.save();
    ctx.fillStyle = '#FBE9E7';
    roundRectPath(ctx, BOARD_LEFT, FLOOR_Y, GRID_W, TERRACE_H, [0, 0, 18, 18]);
    ctx.fill();
    ctx.strokeStyle = '#E7DCDD';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(BOARD_LEFT, FLOOR_Y);
    ctx.lineTo(BOARD_RIGHT, FLOOR_Y);
    ctx.stroke();
    ctx.restore();

    drawItems();

    // Aiming trajectory & reflection preview
    if (phase === 'playing' && turnState === 'aiming' && aimValid) {
      const preview = computeAimPreview(aimAngle);
      ctx.save();
      ctx.strokeStyle = doubleDmgActive ? '#F2707E' : 'rgba(242, 112, 126, 0.85)';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.setLineDash([6, 7]);
      ctx.beginPath();
      ctx.moveTo(preview.startX, preview.startY);
      ctx.lineTo(preview.hit1.x, preview.hit1.y);
      ctx.stroke();

      if (preview.bouncePt) {
        ctx.strokeStyle = 'rgba(242, 112, 126, 0.48)';
        ctx.beginPath();
        ctx.moveTo(preview.hit1.x, preview.hit1.y);
        ctx.lineTo(preview.bouncePt.x, preview.bouncePt.y);
        ctx.stroke();

        ctx.fillStyle = '#F2707E';
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(preview.hit1.x, preview.hit1.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Onboarding aim hint before 1st shot
    if (phase === 'playing' && turnState === 'aiming' && guideStep === 'aim_shoot' && !isAimingDrag) {
      const sway = reducedMotion ? 0 : Math.sin(animTime * 3.5) * 28;
      const hx = launchX + sway;
      const hy = LAUNCH_Y - 46;
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.strokeStyle = '#F2707E';
      ctx.lineWidth = 2;
      roundRectPath(ctx, hx - 74, hy - 14, 148, 26, 13);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#F2707E';
      ctx.font = 'bold 11px "Hiragino Maru Gothic ProN", "Nunito", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('👆 なぞってねらおう！', hx, hy - 1);
      ctx.restore();
    }

    // Launcher star preview when aiming
    if (phase === 'playing' && turnState === 'aiming') {
      ctx.save();
      ctx.fillStyle = doubleDmgActive ? '#FF7EB6' : '#FFD24C';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      drawStar(ctx, launchX, LAUNCH_Y, 5, BALL_R + 2, (BALL_R + 2) * 0.5, animTime * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Flying balls
    for (const b of balls) {
      if (!b.active) continue;
      ctx.save();
      ctx.fillStyle = doubleDmgActive ? '#FF7EB6' : '#FFD24C';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Effects (beams, shockwaves, particles, floating score)
    for (const fx of effects) {
      const t = clamp(fx.life / fx.maxLife, 0, 1);
      if (fx.kind === 'beam') {
        ctx.save();
        ctx.globalAlpha = t * 0.82;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 10 * t;
        ctx.lineCap = 'round';
        ctx.beginPath();
        if (fx.isH) {
          ctx.moveTo(fx.x, fx.y);
          ctx.lineTo(fx.x + fx.len, fx.y);
        } else {
          ctx.moveTo(fx.x, fx.y);
          ctx.lineTo(fx.x, fx.y + fx.len);
        }
        ctx.stroke();
        ctx.restore();
      } else if (fx.kind === 'shockwave') {
        const r = fx.maxR * (0.25 + 0.75 * (1 - t));
        ctx.save();
        ctx.globalAlpha = t * 0.75;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else if (fx.kind === 'particle') {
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
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#FFFFFF';
        ctx.strokeText(fx.text, fx.x, fx.y);
        ctx.fillStyle = fx.color;
        ctx.fillText(fx.text, fx.x, fx.y);
        ctx.restore();
      }
    }

    // 3D Tetemaru on launcher terrace
    {
      let mode = 'idle';
      if (phase === 'ended' && (endReason === 'clear' || endReason === 'timeup')) mode = 'celebrate';
      else if (phase === 'ended' && endReason === 'overflow') mode = 'bonk';
      else if (tetemaruBonkTimer > 0) mode = 'bonk';
      else if (tetemaruWinkTimer > 0) mode = 'celebrate';
      else if (items.some(it => isSolidItem(it) && it.row >= BOARD_ROWS - 2)) mode = 'alert';

      tetemaruSprite.drawTo(ctx, tetemaruRenderX, FLOOR_Y + TERRACE_H - 3, 56, {
        mode,
        time: animTime,
        winkTimer: tetemaruWinkTimer,
        lookYaw: tetemaruLookYaw,
        reducedMotion,
      });
    }

    // Outer board border
    ctx.strokeStyle = '#E7DCDD';
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, BOARD_LEFT, BOARD_TOP, BOARD_W, BOARD_H, 18);
    ctx.stroke();

    ctx.restore();
  }

  // ---------------- Pointer Aiming & Firing ----------------

  function clientToWorld(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - layout.offsetX) / layout.scale,
      y: (clientY - rect.top - layout.offsetY) / layout.scale,
    };
  }

  function updateAimFromPoint(wx, wy) {
    const dragDist = Math.hypot(wx - dragStartX, wy - dragStartY);
    if (dragDist < 12) {
      aimValid = false;
      return;
    }

    let dx;
    let dy;
    if (wy < LAUNCH_Y - 14) {
      // Direct aim toward finger above launcher
      dx = wx - launchX;
      dy = wy - LAUNCH_Y;
    } else {
      // Slingshot pull-down aim in opposite direction
      dx = dragStartX - wx;
      dy = dragStartY - wy;
      if (dy > -12) {
        dx = launchX - wx;
        dy = -Math.max(24, Math.abs(wy - LAUNCH_Y) + 18);
      }
    }

    const minRad = (MIN_ANGLE_DEG * Math.PI) / 180;
    const rawAng = Math.atan2(dy, dx);
    aimAngle = clamp(rawAng, -Math.PI + minRad, -minRad);
    aimValid = true;
  }

  function handlePointerDown(ev) {
    if (disposed || phase !== 'playing' || paused || turnState !== 'aiming') return;
    if (ev.button !== undefined && ev.button !== 0) return;
    sound?.unlock?.();

    const pt = clientToWorld(ev.clientX, ev.clientY);
    activePointerId = ev.pointerId ?? null;
    isAimingDrag = true;
    dragStartX = pt.x;
    dragStartY = pt.y;
    dragCurX = pt.x;
    dragCurY = pt.y;
    aimValid = false;
    try {
      canvas.setPointerCapture?.(ev.pointerId);
    } catch {
      // Ignore synthetic events without active pointerId.
    }
  }

  function handlePointerMove(ev) {
    if (disposed || !isAimingDrag) return;
    if (activePointerId !== null && ev.pointerId !== undefined && ev.pointerId !== activePointerId) {
      return;
    }
    const pt = clientToWorld(ev.clientX, ev.clientY);
    dragCurX = pt.x;
    dragCurY = pt.y;
    updateAimFromPoint(pt.x, pt.y);
  }

  function handlePointerUp(ev) {
    if (disposed || !isAimingDrag) return;
    if (activePointerId !== null && ev.pointerId !== undefined && ev.pointerId !== activePointerId) {
      return;
    }
    const pt = clientToWorld(ev.clientX, ev.clientY);
    updateAimFromPoint(pt.x, pt.y);

    const shouldFire = aimValid && phase === 'playing' && !paused && turnState === 'aiming';
    const fireAngle = aimAngle;
    isAimingDrag = false;
    activePointerId = null;
    aimValid = false;

    if (shouldFire) {
      fireVolley(fireAngle);
    }
  }

  function handlePointerCancel() {
    isAimingDrag = false;
    activePointerId = null;
    aimValid = false;
  }

  // ---------------- Resize & Loop ----------------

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
    const rawDt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;

    if (!paused) {
      animTime += rawDt;
    }
    updateSimulation(rawDt);
    render();
    rafId = requestAnimationFrame(frame);
  }

  loadSetup(initialSetup || rollBounceSetup());
  updateLayout();
  rafId = requestAnimationFrame(frame);

  return {
    start,
    loadSetup,
    useSkill,
    toggleFastForward,
    recallBalls,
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
