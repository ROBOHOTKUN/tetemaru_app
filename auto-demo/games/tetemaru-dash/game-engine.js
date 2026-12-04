import { createTetemaruSprite } from './tetemaru-3d.js';

export const RANKS = [
  { name: '見習いランナー', min: 0, color: '#6D6368', bg: '#F3ECEE' },
  { name: 'おさんぽマスター', min: 350, color: '#2F8F78', bg: '#E6F7F2' },
  { name: 'まちのゆうしゃ', min: 800, color: '#3B7DD8', bg: '#E8F2FF' },
  { name: 'ほしぞらランナー', min: 1400, color: '#D97228', bg: '#FFF0E2' },
  { name: '伝説のててまる', min: 2200, color: '#E04F62', bg: '#FBE9E7' },
];

export function getRankFor(distance) {
  let current = RANKS[0];
  for (const r of RANKS) {
    if (distance >= r.min) current = r;
  }
  return current;
}

export function getNextRank(distance) {
  for (const r of RANKS) {
    if (distance < r.min) return r;
  }
  return null;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixHex(a, b, t) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  const k = clamp(t, 0, 1);
  return `rgb(${Math.round(lerp(ca[0], cb[0], k))}, ${Math.round(lerp(ca[1], cb[1], k))}, ${Math.round(lerp(ca[2], cb[2], k))})`;
}

const GRAVITY = 1950;
const JUMP_INIT_VY = -515;
const HOLD_GRAVITY_FACTOR = 0.36;
const MAX_HOLD_SEC = 0.21;
const COYOTE_SEC = 0.085;
const BUFFER_SEC = 0.115;
const MAX_RUN_SEC = 180;

const BUILDING_PRESETS = [
  { kind: 'bakery', w: 92, h: 118, body: '#FFEBD9', roof: '#F2707E', accent: '#FFF7F3' },
  { kind: 'mart', w: 108, h: 104, body: '#F7F9FC', roof: '#4DB6AC', accent: '#FFB74D' },
  { kind: 'house', w: 82, h: 132, body: '#FFF3E4', roof: '#8D84D6', accent: '#FFE082' },
  { kind: 'flower', w: 88, h: 112, body: '#FBE9E7', roof: '#FF8A80', accent: '#81C784' },
  { kind: 'tower', w: 96, h: 156, body: '#EAEFF8', roof: '#6495ED', accent: '#FFD54F' },
];

const LEVEL_TUNING = {
  easy: { baseSpeed: 245, maxSpeed: 330, accel: 3.2, minGap: 320, maxGap: 470, allowCarFrom: 120, allowStackFrom: 9999, hitPenalty: 0 },
  normal: { baseSpeed: 275, maxSpeed: 405, accel: 5.5, minGap: 265, maxGap: 410, allowCarFrom: 65, allowStackFrom: 150, hitPenalty: 0 },
  hard: { baseSpeed: 305, maxSpeed: 465, accel: 7.5, minGap: 230, maxGap: 365, allowCarFrom: 0, allowStackFrom: 80, hitPenalty: -1 },
};

/**
 * Create the smooth non-pixel-art runner engine.
 * Supports both 'endless' (Delivery Dash style) and 'timed' (minigame.js reward mode).
 */
export function createDashEngine({
  canvas,
  sound = null,
  mode = 'endless',
  level = 'normal',
  assetBaseUrl = new URL('../../', import.meta.url).href,
  onStats = null,
  onGameOver = null,
  onScore = null,
  onRankUp = null,
  autoPilot = false,
} = {}) {
  const ctx = canvas.getContext('2d');
  const sprite = createTetemaruSprite(assetBaseUrl);
  const reducedQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let reducedMotion = Boolean(reducedQuery?.matches);

  const onReducedChange = e => {
    reducedMotion = e.matches;
  };
  reducedQuery?.addEventListener('change', onReducedChange);

  const tuning = LEVEL_TUNING[level] || LEVEL_TUNING.normal;

  let logicalWidth = 430;
  let logicalHeight = 520;
  let groundY = 450;
  let dpr = 1;
  let rafId = 0;
  let lastTs = 0;
  let destroyed = false;

  let state = 'idle'; // 'idle' | 'playing' | 'bonk' | 'gameover'
  let completedRun = false;
  let worldTime = 0;
  let runElapsed = 0;
  let runStartedAt = 0;
  let distance = 0;
  let dodges = 0;
  let stars = 0;
  let speedPx = tuning.baseSpeed;
  let maxKmh = 30;
  let currentRankName = RANKS[0].name;

  // Player state
  const player = {
    x: 92,
    y: groundY,
    vy: 0,
    grounded: true,
    holding: false,
    holdTimer: 0,
    coyoteTimer: 0,
    bufferTimer: 0,
    jumpWasBig: false,
    squash: 0,
    winkTimer: 0,
    invulnTimer: 0,
    bonkTimer: 0,
  };

  // World entities
  let obstacles = [];
  let collectibles = [];
  let particles = [];
  let floaters = [];
  let clouds = [];
  let buildings = [];
  let trees = [];
  let nextObstacleIn = 260;
  let autoHold = 0;
  let autoHits = 0;
  let roadScroll = 0;
  let hillScroll = 0;
  let shakeTimer = 0;

  function initScenery() {
    clouds = [
      { x: 55, yOffset: 0.19, scale: 0.92, speed: 14 },
      { x: 185, yOffset: 0.14, scale: 0.72, speed: 10 },
      { x: 315, yOffset: 0.24, scale: 1.05, speed: 16 },
      { x: 430, yOffset: 0.17, scale: 0.8, speed: 12 },
    ];
    buildings = [];
    let bx = -20;
    let idx = 0;
    while (bx < 860) {
      const preset = BUILDING_PRESETS[idx % BUILDING_PRESETS.length];
      buildings.push({ x: bx, ...preset });
      bx += preset.w + 18;
      idx++;
    }
    trees = [];
    for (let tx = 30; tx < 820; tx += 155) {
      trees.push({ x: tx, kind: tx % 2 === 0 ? 'tree' : 'lamp' });
    }
  }

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(240, rect.width || canvas.clientWidth || 380);
    const h = Math.max(200, rect.height || canvas.clientHeight || 460);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const prevGroundY = groundY;
    if (w / h <= 430 / 340) {
      logicalWidth = 430;
      logicalHeight = Math.max(320, Math.round(430 * (h / w)));
    } else {
      logicalHeight = 360;
      logicalWidth = clamp(Math.round(360 * (w / h)), 430, 640);
    }
    groundY = logicalHeight - 70;
    const dy = groundY - prevGroundY;
    if (dy !== 0) {
      player.y += dy;
      for (const obs of obstacles) obs.y += dy;
      for (const st of collectibles) st.y += dy;
      for (const p of particles) p.y += dy;
      for (const f of floaters) f.y += dy;
    }
    player.x = clamp(Math.round(logicalWidth * 0.2), 76, 118);
  }

  const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resizeCanvas) : null;
  resizeObserver?.observe(canvas);
  resizeCanvas();
  initScenery();

  function speedToKmh(px) {
    return Math.round(30 + ((px - tuning.baseSpeed) / Math.max(1, tuning.maxSpeed - tuning.baseSpeed)) * 35);
  }

  function emitStats() {
    if (!onStats) return;
    const kmh = speedToKmh(speedPx);
    if (kmh > maxKmh) maxKmh = kmh;
    const charge = player.holding && !player.grounded ? clamp(player.holdTimer / MAX_HOLD_SEC, 0, 1) : 0;
    onStats({
      state,
      distance: Math.floor(distance),
      elapsedSec: runElapsed,
      timeRemainingSec: Math.max(0, MAX_RUN_SEC - runElapsed),
      maxRunSec: MAX_RUN_SEC,
      dodges,
      stars,
      kmh,
      maxKmh,
      charge,
      rank: getRankFor(distance),
      nextRank: getNextRank(distance),
    });
  }

  function spawnDust(x, y, count = 6) {
    if (reducedMotion) return;
    for (let i = 0; i < count; i++) {
      particles.push({
        x: x + (Math.random() - 0.5) * 26,
        y: y - 4 - Math.random() * 6,
        vx: -40 - Math.random() * 90,
        vy: -25 - Math.random() * 55,
        r: 4 + Math.random() * 5,
        life: 0.36 + Math.random() * 0.2,
        maxLife: 0.5,
        color: 'rgba(255, 247, 243, 0.85)',
      });
    }
  }

  function spawnSparkles(x, y, color = '#FFC531', count = 10) {
    if (reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 65 + Math.random() * 105;
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        r: 3.5 + Math.random() * 3,
        life: 0.45 + Math.random() * 0.2,
        maxLife: 0.65,
        color,
      });
    }
  }

  function addFloater(x, y, text, color = '#F2707E') {
    floaters.push({ x, y, text, color, life: 0.85, maxLife: 0.85 });
  }

  function startJump() {
    if (state !== 'playing') return;
    player.bufferTimer = BUFFER_SEC;
    player.holding = true;
    tryExecuteJump();
  }

  function endJump() {
    player.holding = false;
  }

  function tryExecuteJump() {
    if (player.bufferTimer <= 0) return;
    if (player.grounded || player.coyoteTimer > 0) {
      player.grounded = false;
      player.coyoteTimer = 0;
      player.bufferTimer = 0;
      player.vy = JUMP_INIT_VY;
      player.holdTimer = 0;
      player.jumpWasBig = false;
      player.squash = -0.5;
      spawnDust(player.x, groundY, 5);
      sound?.playJump(false);
    }
  }

  function resetRun() {
    completedRun = false;
    runElapsed = 0;
    distance = 0;
    dodges = 0;
    stars = 0;
    speedPx = tuning.baseSpeed;
    maxKmh = 30;
    currentRankName = RANKS[0].name;
    obstacles = [];
    collectibles = [];
    particles = [];
    floaters = [];
    nextObstacleIn = 220;
    shakeTimer = 0;

    player.y = groundY;
    player.vy = 0;
    player.grounded = true;
    player.holding = false;
    player.holdTimer = 0;
    player.coyoteTimer = 0;
    player.bufferTimer = 0;
    player.squash = 0;
    player.winkTimer = 0;
    player.invulnTimer = 0;
    player.bonkTimer = 0;
  }

  function spawnObstacle() {
    const pool = ['cone', 'box', 'puddle'];
    if (distance >= tuning.allowCarFrom) {
      pool.push('car');
      if (distance > 300) pool.push('car');
    }
    if (distance >= tuning.allowStackFrom) {
      pool.push('stack');
    }
    const kind = pool[Math.floor(Math.random() * pool.length)];

    let spec;
    if (kind === 'cone') {
      spec = { kind, w: 34, h: 42, padX: 7, padY: 7 };
    } else if (kind === 'box') {
      spec = { kind, w: 46, h: 42, padX: 8, padY: 7 };
    } else if (kind === 'puddle') {
      spec = { kind, w: 68, h: 18, padX: 12, padY: 4 };
    } else if (kind === 'stack') {
      spec = { kind, w: 48, h: 66, padX: 9, padY: 8 };
    } else {
      spec = {
        kind: 'car',
        w: 94,
        h: 54,
        padX: 14,
        padY: 10,
        carColor: Math.random() < 0.5 ? '#FF7585' : '#5EB5F7',
      };
    }

    const obsX = logicalWidth + 40;
    obstacles.push({
      ...spec,
      x: obsX,
      y: groundY,
      cleared: false,
    });

    // Spawn a floating bonus star over some obstacles on safe jump arcs
    if (Math.random() < 0.48) {
      const arcHeight = kind === 'car' || kind === 'stack' ? 128 : 96;
      collectibles.push({
        x: obsX + spec.w * 0.5,
        y: groundY - arcHeight,
        r: 14,
        taken: false,
        phase: Math.random() * Math.PI * 2,
      });
    }

    const speedRatio = clamp((speedPx - tuning.baseSpeed) / Math.max(1, tuning.maxSpeed - tuning.baseSpeed), 0, 1);
    const gapMin = lerp(tuning.minGap, tuning.minGap + 55, speedRatio);
    const gapMax = lerp(tuning.maxGap, tuning.maxGap + 70, speedRatio);
    nextObstacleIn = gapMin + Math.random() * (gapMax - gapMin);
  }

  function playerHitbox() {
    // Forgiving hitbox centered at Tetemaru's plush body
    return {
      left: player.x - 21,
      right: player.x + 21,
      top: player.y - 60,
      bottom: player.y - 6,
    };
  }

  function obstacleHitbox(obs) {
    return {
      left: obs.x + obs.padX,
      right: obs.x + obs.w - obs.padX,
      top: obs.y - obs.h + obs.padY,
      bottom: obs.y - 2,
    };
  }

  function overlaps(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }

  function updatePlaying(dt) {
    runElapsed = Math.min(MAX_RUN_SEC, (performance.now() - runStartedAt) / 1000);
    if (mode === 'endless' && runElapsed >= MAX_RUN_SEC) {
      runElapsed = MAX_RUN_SEC;
      completedRun = true;
      state = 'gameover';
      player.holding = false;
      sound?.playRankUp();
      emitStats();
      onGameOver?.({
        distance: Math.floor(distance),
        elapsedSec: runElapsed,
        dodges,
        stars,
        maxKmh,
        rank: getRankFor(distance),
        nextRank: getNextRank(distance),
        completed: true,
        timeRemainingSec: 0,
      });
      return;
    }
    speedPx = Math.min(tuning.maxSpeed, speedPx + tuning.accel * dt);

    // Distance increases briskly so 5.9s ~ 420m at ~34 km/h, matching reference pacing
    const speedRatio = speedPx / 275;
    distance += 69 * speedRatio * dt;

    if (mode === 'endless') {
      const nextRank = getRankFor(distance);
      if (nextRank.name !== currentRankName) {
        currentRankName = nextRank.name;
        addFloater(player.x + 20, player.y - 96, `ランクUP! ${nextRank.name}`, '#F2707E');
        spawnSparkles(player.x, player.y - 60, '#FFC531', 14);
        sound?.playRankUp();
        onRankUp?.(nextRank);
      }
    }

    // Parallax scrolling
    roadScroll = (roadScroll + speedPx * dt) % 72;
    hillScroll = (hillScroll + speedPx * 0.16 * dt) % logicalWidth;

    for (const c of clouds) {
      c.x -= (c.speed + speedPx * 0.05) * dt;
      if (c.x < -100) c.x = logicalWidth + 80;
    }

    let rightmostB = 0;
    for (const b of buildings) {
      b.x -= speedPx * 0.34 * dt;
      rightmostB = Math.max(rightmostB, b.x + b.w);
    }
    for (const b of buildings) {
      if (b.x + b.w < -40) {
        b.x = rightmostB + 18;
        rightmostB = b.x + b.w;
      }
    }

    let rightmostT = 0;
    for (const t of trees) {
      t.x -= speedPx * 0.62 * dt;
      rightmostT = Math.max(rightmostT, t.x);
    }
    for (const t of trees) {
      if (t.x < -40) {
        t.x = rightmostT + 145;
        rightmostT = t.x;
      }
    }

    // Jump physics (variable height)
    if (player.bufferTimer > 0) player.bufferTimer -= dt;
    if (player.grounded) {
      player.coyoteTimer = COYOTE_SEC;
    } else {
      player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
    }
    tryExecuteJump();

    if (!player.grounded) {
      let g = GRAVITY;
      if (player.holding && player.vy < 0 && player.holdTimer < MAX_HOLD_SEC) {
        g *= HOLD_GRAVITY_FACTOR;
        player.holdTimer += dt;
        if (!player.jumpWasBig && player.holdTimer > 0.11) {
          player.jumpWasBig = true;
        }
      }
      player.vy += g * dt;
      player.y += player.vy * dt;
      if (player.y >= groundY) {
        player.y = groundY;
        player.vy = 0;
        player.grounded = true;
        player.squash = 0.85;
        spawnDust(player.x, groundY, 6);
      }
    }

    if (player.squash > 0) {
      player.squash = Math.max(0, player.squash - dt * 4.5);
    } else if (player.squash < 0) {
      player.squash = Math.min(0, player.squash + dt * 4.5);
    }
    if (player.winkTimer > 0) player.winkTimer = Math.max(0, player.winkTimer - dt);
    if (player.invulnTimer > 0) player.invulnTimer = Math.max(0, player.invulnTimer - dt);

    // おまかせプレイ: しょうがいぶつが ちかづいたら じどうで ジャンプする
    if (autoPilot) {
      if (player.grounded && autoHold <= 0) {
        const ahead = obstacles.find(o => !o.cleared && o.x + o.w > player.x - 21);
        // おおジャンプの いちばん たかい ところ(とんでから やく 0.4びょう)が しょうがいぶつの まんなかに くるように とぶ
        if (ahead && ahead.x + ahead.w / 2 - player.x <= speedPx * 0.4) {
          startJump();
          autoHold = MAX_HOLD_SEC + 0.05;
        }
      }
      if (autoHold > 0) {
        autoHold -= dt;
        if (autoHold <= 0) endJump();
      }
    }

    // Spawn & update obstacles
    nextObstacleIn -= speedPx * dt;
    if (nextObstacleIn <= 0) {
      spawnObstacle();
    }

    const pBox = playerHitbox();
    for (const obs of obstacles) {
      obs.x -= speedPx * dt;

      if (!obs.cleared && obs.x + obs.w < player.x - 18) {
        obs.cleared = true;
        dodges += 1;
        player.winkTimer = 0.25;
        if (mode === 'timed') {
          onScore?.(1);
          addFloater(player.x + 12, player.y - 88, '+1', '#2F8F78');
        } else {
          addFloater(player.x + 12, player.y - 86, 'ナイス！', '#F2707E');
        }
        sound?.playDodge();
      }

      if (autoPilot && !obs.touched && overlaps(pBox, obstacleHitbox(obs))) { obs.touched = true; autoHits += 1; }
      if (!autoPilot && player.invulnTimer <= 0 && overlaps(pBox, obstacleHitbox(obs))) {
        sound?.playBonk();
        shakeTimer = reducedMotion ? 0 : 0.28;
        spawnDust(player.x + 14, player.y - 16, 10);

        if (mode === 'timed') {
          player.invulnTimer = 1.25;
          player.vy = Math.min(player.vy, -240);
          player.grounded = false;
          if (tuning.hitPenalty < 0) {
            onScore?.(tuning.hitPenalty);
            addFloater(player.x, player.y - 92, '-1', '#D84356');
          } else {
            addFloater(player.x, player.y - 92, 'おっと！', '#D97228');
          }
        } else {
          state = 'bonk';
          player.bonkTimer = 0.55;
          player.holding = false;
          emitStats();
          return;
        }
      }
    }
    obstacles = obstacles.filter(o => o.x + o.w > -60);

    // Collectibles
    for (const st of collectibles) {
      st.x -= speedPx * dt;
      if (!st.taken) {
        const dx = st.x - player.x;
        const dy = st.y - (player.y - 36);
        if (dx * dx + dy * dy < 38 * 38) {
          st.taken = true;
          stars += 1;
          player.winkTimer = 0.4;
          spawnSparkles(st.x, st.y, '#FFC531', 12);
          sound?.playStar();
          if (mode === 'timed') {
            onScore?.(2);
            addFloater(st.x, st.y - 18, '+2 ★', '#E09000');
          } else {
            distance += 25;
            addFloater(st.x, st.y - 18, '+25m ★', '#E09000');
          }
        }
      }
    }
    collectibles = collectibles.filter(s => !s.taken && s.x > -40);

    emitStats();
  }

  function updateParticles(dt) {
    for (const p of particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 260 * dt;
      p.life -= dt;
    }
    particles = particles.filter(p => p.life > 0);

    for (const f of floaters) {
      f.y -= 42 * dt;
      f.life -= dt;
    }
    floaters = floaters.filter(f => f.life > 0);
  }

  function drawSkyAndSun() {
    const progress = clamp(distance / 1500, 0, 1);
    const topColor = progress < 0.5
      ? mixHex('#9FD8FF', '#7FC4FA', progress * 2)
      : mixHex('#7FC4FA', '#FF99A6', (progress - 0.5) * 2);
    const botColor = progress < 0.5
      ? mixHex('#FFF7F3', '#FFE8D6', progress * 2)
      : mixHex('#FFE8D6', '#FFE2BC', (progress - 0.5) * 2);

    const grad = ctx.createLinearGradient(0, 0, 0, groundY);
    grad.addColorStop(0, topColor);
    grad.addColorStop(1, botColor);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, logicalWidth, groundY);

    // Soft glowing sun positioned comfortably below the floating HUD
    const sunX = logicalWidth - 68;
    const sunY = Math.max(96, groundY * 0.25) + progress * 24;
    const glow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 46);
    glow.addColorStop(0, 'rgba(255, 224, 130, 0.95)');
    glow.addColorStop(0.55, 'rgba(255, 213, 107, 0.35)');
    glow.addColorStop(1, 'rgba(255, 213, 107, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 46, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFE082';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 20, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawClouds() {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
    for (const c of clouds) {
      const cy = Math.max(82, groundY * c.yOffset + 28);
      ctx.save();
      ctx.translate(c.x, cy);
      ctx.scale(c.scale, c.scale);
      ctx.beginPath();
      ctx.arc(-18, 4, 15, 0, Math.PI * 2);
      ctx.arc(0, -4, 21, 0, Math.PI * 2);
      ctx.arc(20, 3, 16, 0, Math.PI * 2);
      ctx.roundRect(-24, 2, 52, 16, 8);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawHills() {
    ctx.fillStyle = '#E5F2E6';
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    for (let x = -40; x <= logicalWidth + 40; x += 20) {
      const y = groundY - 68 - Math.sin((x + hillScroll) * 0.012) * 20 - Math.cos((x + hillScroll) * 0.022) * 10;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(logicalWidth + 40, groundY);
    ctx.closePath();
    ctx.fill();
  }

  function drawBuildings() {
    for (const b of buildings) {
      if (b.x > logicalWidth + 20 || b.x + b.w < -20) continue;
      const top = groundY - 12 - b.h;

      // Building body
      ctx.fillStyle = b.body;
      ctx.beginPath();
      ctx.roundRect(b.x, top, b.w, b.h, [10, 10, 0, 0]);
      ctx.fill();

      // Roof / top band
      ctx.fillStyle = b.roof;
      ctx.beginPath();
      ctx.roundRect(b.x - 3, top, b.w + 6, 14, 7);
      ctx.fill();

      // Windows
      ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
      const cols = b.w > 95 ? 3 : 2;
      const winW = 16;
      const gap = (b.w - cols * winW) / (cols + 1);
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < cols; col++) {
          const wx = b.x + gap + col * (winW + gap);
          const wy = top + 24 + row * 26;
          if (wy + 16 < groundY - 38) {
            ctx.beginPath();
            ctx.roundRect(wx, wy, winW, 16, 4);
            ctx.fill();
          }
        }
      }

      // Cute shop awning on storefront
      if (b.kind === 'bakery' || b.kind === 'mart' || b.kind === 'flower') {
        const awY = groundY - 46;
        ctx.fillStyle = b.roof;
        ctx.beginPath();
        ctx.roundRect(b.x + 6, awY, b.w - 12, 12, 5);
        ctx.fill();
        ctx.fillStyle = b.accent;
        for (let sx = b.x + 12; sx < b.x + b.w - 16; sx += 16) {
          ctx.fillRect(sx, awY, 7, 12);
        }
        // Glass door
        ctx.fillStyle = 'rgba(130, 195, 236, 0.45)';
        ctx.beginPath();
        ctx.roundRect(b.x + b.w * 0.5 - 12, groundY - 34, 24, 22, [4, 4, 0, 0]);
        ctx.fill();
      }
    }
  }

  function drawTreesAndLamps() {
    for (const t of trees) {
      if (t.x < -30 || t.x > logicalWidth + 30) continue;
      if (t.kind === 'tree') {
        ctx.fillStyle = '#A67C65';
        ctx.beginPath();
        ctx.roundRect(t.x - 4, groundY - 36, 8, 26, 3);
        ctx.fill();

        ctx.fillStyle = '#7ED198';
        ctx.beginPath();
        ctx.arc(t.x, groundY - 48, 19, 0, Math.PI * 2);
        ctx.arc(t.x - 10, groundY - 40, 13, 0, Math.PI * 2);
        ctx.arc(t.x + 10, groundY - 40, 13, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#8C8489';
        ctx.fillRect(t.x - 2, groundY - 62, 4, 52);
        ctx.fillStyle = '#FFE699';
        ctx.beginPath();
        ctx.arc(t.x, groundY - 64, 7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawRoad() {
    // Sidewalk curb
    ctx.fillStyle = '#F3DFDD';
    ctx.fillRect(0, groundY - 12, logicalWidth, 12);
    ctx.fillStyle = '#DFC8C6';
    ctx.fillRect(0, groundY - 2, logicalWidth, 3);

    // Smooth dark slate road
    ctx.fillStyle = '#4B4654';
    ctx.fillRect(0, groundY, logicalWidth, logicalHeight - groundY);

    // Top road highlight line
    ctx.fillStyle = '#625C6C';
    ctx.fillRect(0, groundY + 2, logicalWidth, 3);

    // Dashed lane markings
    ctx.fillStyle = '#FFF7F3';
    for (let x = -roadScroll; x < logicalWidth + 72; x += 72) {
      ctx.beginPath();
      ctx.roundRect(x, groundY + 28, 36, 6, 3);
      ctx.fill();
    }

    // Grassy bottom verge
    ctx.fillStyle = '#6BBF82';
    ctx.fillRect(0, logicalHeight - 12, logicalWidth, 12);
  }

  function drawObstacle(obs) {
    ctx.save();
    if (obs.kind === 'cone') {
      const cx = obs.x + obs.w * 0.5;
      // Base
      ctx.fillStyle = '#E0573E';
      ctx.beginPath();
      ctx.roundRect(obs.x, obs.y - 7, obs.w, 7, 3);
      ctx.fill();
      // Cone body
      ctx.fillStyle = '#FF784F';
      ctx.beginPath();
      ctx.moveTo(cx - 5, obs.y - obs.h);
      ctx.lineTo(cx + 5, obs.y - obs.h);
      ctx.lineTo(obs.x + obs.w - 4, obs.y - 6);
      ctx.lineTo(obs.x + 4, obs.y - 6);
      ctx.closePath();
      ctx.fill();
      // White reflective band
      ctx.fillStyle = '#FFF7F3';
      ctx.beginPath();
      ctx.moveTo(cx - 8, obs.y - obs.h * 0.56);
      ctx.lineTo(cx + 8, obs.y - obs.h * 0.56);
      ctx.lineTo(cx + 11, obs.y - obs.h * 0.34);
      ctx.lineTo(cx - 11, obs.y - obs.h * 0.34);
      ctx.closePath();
      ctx.fill();
    } else if (obs.kind === 'box' || obs.kind === 'stack') {
      const drawParcel = (x, y, w, h) => {
        ctx.fillStyle = '#E6B17A';
        ctx.beginPath();
        ctx.roundRect(x, y - h, w, h, 7);
        ctx.fill();
        ctx.strokeStyle = '#C98F56';
        ctx.lineWidth = 2;
        ctx.stroke();
        // Tape
        ctx.fillStyle = '#FFF3E0';
        ctx.fillRect(x + w * 0.5 - 5, y - h + 1, 10, 12);
        // Cute coral heart sticker
        ctx.fillStyle = '#F2707E';
        ctx.beginPath();
        ctx.arc(x + w * 0.5 - 3, y - h * 0.42, 4, 0, Math.PI * 2);
        ctx.arc(x + w * 0.5 + 3, y - h * 0.42, 4, 0, Math.PI * 2);
        ctx.moveTo(x + w * 0.5 - 7, y - h * 0.4);
        ctx.lineTo(x + w * 0.5 + 7, y - h * 0.4);
        ctx.lineTo(x + w * 0.5, y - h * 0.4 + 8);
        ctx.closePath();
        ctx.fill();
      };
      if (obs.kind === 'box') {
        drawParcel(obs.x, obs.y, obs.w, obs.h);
      } else {
        drawParcel(obs.x, obs.y, obs.w, 36);
        drawParcel(obs.x + 5, obs.y - 34, obs.w - 10, 32);
      }
    } else if (obs.kind === 'puddle') {
      const cx = obs.x + obs.w * 0.5;
      const cy = obs.y - 4;
      ctx.fillStyle = '#6CC8F5';
      ctx.beginPath();
      ctx.ellipse(cx, cy, obs.w * 0.5, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.beginPath();
      ctx.ellipse(cx - 10, cy - 2, 14, 3, -0.1, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.kind === 'car') {
      const x = obs.x;
      const y = obs.y;
      const w = obs.w;
      // Car body
      ctx.fillStyle = obs.carColor;
      ctx.beginPath();
      ctx.roundRect(x, y - 34, w, 24, 10);
      ctx.fill();
      // Cabin
      ctx.beginPath();
      ctx.roundRect(x + 18, y - 54, w - 34, 24, [12, 12, 4, 4]);
      ctx.fill();
      // Windows
      ctx.fillStyle = '#DFF4FF';
      ctx.beginPath();
      ctx.roundRect(x + 24, y - 49, 20, 14, 5);
      ctx.roundRect(x + 48, y - 49, 20, 14, 5);
      ctx.fill();
      // Headlight (facing left toward Tetemaru)
      ctx.fillStyle = '#FFE680';
      ctx.beginPath();
      ctx.arc(x + 5, y - 22, 4.5, 0, Math.PI * 2);
      ctx.fill();
      // Wheels
      const drawWheel = wx => {
        ctx.fillStyle = '#2B2830';
        ctx.beginPath();
        ctx.arc(wx, y - 8, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#F5EEF0';
        ctx.beginPath();
        ctx.arc(wx, y - 8, 4.5, 0, Math.PI * 2);
        ctx.fill();
      };
      drawWheel(x + 22);
      drawWheel(x + w - 22);
    }
    ctx.restore();
  }

  function drawStar(st) {
    const bob = reducedMotion ? 0 : Math.sin(worldTime * 5 + st.phase) * 4;
    const cx = st.x;
    const cy = st.y + bob;
    ctx.save();
    ctx.translate(cx, cy);
    // Soft glow
    ctx.fillStyle = 'rgba(255, 209, 64, 0.28)';
    ctx.beginPath();
    ctx.arc(0, 0, 19, 0, Math.PI * 2);
    ctx.fill();

    // Rounded 5-point star
    ctx.fillStyle = '#FFC531';
    ctx.strokeStyle = '#FFFDF5';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 12 : 5.5;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawSpeedLines() {
    if (reducedMotion || state !== 'playing' || speedPx < tuning.baseSpeed + 55) return;
    const alpha = clamp((speedPx - (tuning.baseSpeed + 55)) / 120, 0, 0.35);
    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    const topY = Math.max(96, groundY - 210);
    for (let i = 0; i < 5; i++) {
      const y = topY + i * 40;
      const x = ((logicalWidth - ((worldTime * 680 + i * 170) % (logicalWidth + 140))) + 40);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 48, y);
      ctx.stroke();
    }
  }

  function drawPlayer() {
    const heightAboveGround = Math.max(0, groundY - player.y);
    const shadowScale = clamp(1 - heightAboveGround / 210, 0.36, 1);

    // Soft ground shadow
    ctx.fillStyle = `rgba(28, 26, 30, ${0.22 * shadowScale})`;
    ctx.beginPath();
    ctx.ellipse(player.x, groundY + 3, 28 * shadowScale, 7 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Blink gently during post-hit invulnerability in timed mode
    if (player.invulnTimer > 0 && Math.floor(player.invulnTimer * 14) % 2 === 0) {
      ctx.save();
      ctx.globalAlpha = 0.48;
    }

    let spriteMode = 'idle';
    if (state === 'gameover' && completedRun) {
      spriteMode = 'celebrate';
    } else if (state === 'bonk' || state === 'gameover') {
      spriteMode = 'bonk';
    } else if (state === 'playing') {
      if (!player.grounded) {
        spriteMode = player.vy < 0 ? 'jump' : 'fall';
      } else {
        spriteMode = 'run';
      }
    }

    sprite.drawTo(ctx, player.x, player.y + 4, 102, {
      mode: spriteMode,
      time: worldTime,
      vy: player.vy,
      squash: player.squash,
      winkTimer: player.winkTimer,
      reducedMotion,
    });

    if (player.invulnTimer > 0 && Math.floor(player.invulnTimer * 14) % 2 === 0) {
      ctx.restore();
    }
  }

  function drawParticlesAndFloaters() {
    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.font = '700 15px "Hiragino Maru Gothic ProN", "Yu Gothic", system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const f of floaters) {
      const alpha = clamp(f.life / f.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#FFFFFF';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    }
  }

  function render() {
    ctx.save();
    const scale = canvas.width / logicalWidth;
    ctx.scale(scale, scale);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (shakeTimer > 0 && !reducedMotion) {
      const mag = shakeTimer * 22;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    drawSkyAndSun();
    drawClouds();
    drawHills();
    drawBuildings();
    drawTreesAndLamps();
    drawRoad();
    drawSpeedLines();

    for (const obs of obstacles) drawObstacle(obs);
    for (const st of collectibles) drawStar(st);
    drawPlayer();
    drawParticlesAndFloaters();

    ctx.restore();
  }

  function frame(ts) {
    if (destroyed) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    worldTime += dt;

    if (shakeTimer > 0) shakeTimer = Math.max(0, shakeTimer - dt);

    if (state === 'playing') {
      updatePlaying(dt);
    } else if (state === 'bonk') {
      player.bonkTimer -= dt;
      if (performance.now() - runStartedAt >= MAX_RUN_SEC * 1000) player.bonkTimer = 0;
      if (player.bonkTimer <= 0) {
        state = 'gameover';
        onGameOver?.({
          distance: Math.floor(distance),
          elapsedSec: runElapsed,
          dodges,
          stars,
          maxKmh,
          rank: getRankFor(distance),
          nextRank: getNextRank(distance),
        });
      }
    }

    updateParticles(dt);
    render();
    rafId = requestAnimationFrame(frame);
  }

  rafId = requestAnimationFrame(frame);

  return {
    startRun() {
      resetRun();
      runStartedAt = performance.now();
      state = 'playing';
      emitStats();
    },
    setIdle() {
      resetRun();
      state = 'idle';
      emitStats();
    },
    pressJump: startJump,
    releaseJump: endJump,
    getState() {
      return state;
    },
    getStats() {
      return {
        state,
        distance: Math.floor(distance),
        elapsedSec: runElapsed,
        timeRemainingSec: Math.max(0, MAX_RUN_SEC - runElapsed),
        maxRunSec: MAX_RUN_SEC,
        dodges,
        autoHits,
        stars,
        kmh: speedToKmh(speedPx),
        maxKmh,
        rank: getRankFor(distance),
        nextRank: getNextRank(distance),
      };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      reducedQuery?.removeEventListener('change', onReducedChange);
      sprite.dispose();
    },
  };
}
