import {
  GRID_COLS,
  GRID_ROWS,
  TOWER_BY_ID,
  ENEMY_BY_ID,
  UPGRADE_CARD_BY_ID,
  createDefaultPerks,
} from './data.js';
import { createRng, generateStage, rollUpgradeChoices } from './map-gen.js';
import { createTetemaruSprite } from './tetemaru-3d.js';

const rewardLevel = new URLSearchParams(location.search).get('level');
const ENEMY_PACE = rewardLevel === 'easy' ? 0.85 : rewardLevel === 'hard' ? 1.15 : 1;
const MAX_GOAL_HP = 10;
const EARLY_CALL_BONUS = 15;
const INITIAL_PREP_SEC = 2.2;
const BETWEEN_WAVE_SEC = 3.5;
const MAX_MATCH_SEC = 180;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawHeart(ctx, x, y, size) {
  ctx.beginPath();
  ctx.moveTo(x, y + size * 0.35);
  ctx.bezierCurveTo(x - size * 0.9, y - size * 0.25, x - size * 0.5, y - size * 0.95, x, y - size * 0.42);
  ctx.bezierCurveTo(x + size * 0.5, y - size * 0.95, x + size * 0.9, y - size * 0.25, x, y + size * 0.35);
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

export function createTDEngine({
  canvas,
  sound,
  stage: initialStage,
  assetBaseUrl,
  onStateChange,
  onSelectTile,
  onWaveChoice,
  onGameEnd,
} = {}) {
  if (!canvas) throw new Error('canvas is required');
  const ctx = canvas.getContext('2d');
  const tetemaruSprite = createTetemaruSprite(
    assetBaseUrl || new URL('../../', import.meta.url).href
  );

  let disposed = false;
  let rafId = 0;
  let lastTimeMs = 0;
  let animTime = 0;

  // Responsive layout metrics in CSS pixels
  const layout = {
    cssW: 390,
    cssH: 500,
    dpr: 1,
    tileSize: 48,
    boardX: 0,
    boardY: 0,
    boardW: 48 * GRID_COLS,
    boardH: 48 * GRID_ROWS,
  };

  // Game state
  let stage = null;
  let grid = [];
  let phase = 'idle'; // 'idle' | 'playing' | 'wave_choice' | 'victory' | 'defeat'
  let waveState = 'idle'; // 'idle' | 'resting' | 'spawning' | 'fighting' | 'choice' | 'ended'
  let wave = 0;
  let nextWave = 1;
  let restTimer = 0;
  let matchTimeLeft = MAX_MATCH_SEC;
  let deadlineMs = 0;
  let waveElapsed = 0;
  let coins = 220;
  let hp = MAX_GOAL_HP;
  let speed = 1;
  let paused = false;
  let perks = createDefaultPerks();
  let pickedCards = [];
  let choiceRng = createRng('CHOICE');

  let props = [];
  let propsBroken = 0;
  let propsTotal = 0;
  let enemies = [];
  let enemiesDefeated = 0;
  let spawnQueue = [];
  let towers = [];
  let projectiles = [];
  let effects = []; // Expanding rings, particles, floating texts
  let nextEntityId = 1;

  let selectedTile = null; // { type: 'empty' | 'tower', col, row }
  let focusTarget = null; // { kind: 'prop' | 'enemy', id }
  let waveBanner = null; // { text, isBoss, timer, maxTimer }

  // Interactive onboarding guide state
  let guideStep = 'select_tile'; // 'select_tile' | 'build_tower' | 'prop_tip' | 'done'
  let recommendedTile = null;
  let recommendedProp = null;
  let guidePropTimer = 0;

  // Tetemaru animation timers
  let tetemaruBonkTimer = 0;
  let tetemaruWinkTimer = 0;

  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function emitState() {
    if (disposed || !onStateChange) return;
    onStateChange(getSnapshot());
  }

  function getTowerAt(col, row) {
    return towers.find(t => t.col === col && t.row === row) || null;
  }

  function getPropAt(col, row) {
    return props.find(p => p.col === col && p.row === row) || null;
  }

  function buildTowerSelectPayload(tower) {
    const def = TOWER_BY_ID[tower.towerId];
    const nextLvl = def.levels[tower.level];
    return {
      type: 'tower',
      col: tower.col,
      row: tower.row,
      tower: { ...tower },
      def,
      nextCost: nextLvl ? nextLvl.cost : null,
      sellValue: Math.round(tower.totalInvested * perks.sellRate),
    };
  }

  function emitSelection(payload) {
    if (disposed || !onSelectTile) return;
    onSelectTile(payload);
  }

  function computeRecommendedTile() {
    if (!stage || !stage.path?.length) return null;
    const pathLen = stage.path.length;
    const pathSet = new Set(stage.path.map(p => `${p.col},${p.row}`));
    let best = null;
    let bestScore = -Infinity;

    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        if (grid[r]?.[c] !== 'empty') continue;

        let orthoNeighbors = 0;
        let diagNeighbors = 0;
        let coveredPath = 0;
        let nearestIdx = pathLen - 1;
        let nearestDist = Infinity;

        for (let i = 0; i < pathLen; i++) {
          const p = stage.path[i];
          const d = Math.hypot(p.col - c, p.row - r);
          if (d <= 2.4) coveredPath += 1;
          if (d < nearestDist) {
            nearestDist = d;
            nearestIdx = i;
          }
        }
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (pathSet.has(`${c + dc},${r + dr}`)) orthoNeighbors += 1;
        }
        for (const [dc, dr] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
          if (pathSet.has(`${c + dc},${r + dr}`)) diagNeighbors += 1;
        }
        if (orthoNeighbors === 0 && diagNeighbors === 0 && nearestDist > 1.8) continue;

        let score = orthoNeighbors * 4 + diagNeighbors * 1.5 + coveredPath * 0.9;
        // Prefer early/middle path coverage
        const ratio = nearestIdx / Math.max(1, pathLen - 1);
        if (ratio >= 0.08 && ratio <= 0.62) score += 3.5;
        else if (ratio > 0.75) score -= 2.0;

        // Prefer rows 1..6 so top guide banner & bottom edge stay clear
        if (r >= 1 && r <= 6) score += 12;
        if (r >= 2 && r <= 5) score += 2;
        if (c >= 1 && c <= GRID_COLS - 2) score += 1.5;

        if (score > bestScore) {
          bestScore = score;
          best = { col: c, row: r };
        }
      }
    }
    return best;
  }

  function findRecommendedProp(tower) {
    if (!props.length) return null;
    const tx = tower ? tower.col + 0.5 : stage.spawn.col + 0.5;
    const ty = tower ? tower.row + 0.5 : stage.spawn.row + 0.5;
    const range = tower ? getTowerStats(tower).range : 2.5;

    let bestInRange = null;
    let bestInRangeDist = Infinity;
    let bestAny = null;
    let bestAnyDist = Infinity;

    for (const pr of props) {
      if (pr.hp <= 0) continue;
      const d = Math.hypot(pr.col + 0.5 - tx, pr.row + 0.5 - ty);
      if (d <= range + 0.2 && d < bestInRangeDist) {
        bestInRangeDist = d;
        bestInRange = pr;
      }
      if (d < bestAnyDist) {
        bestAnyDist = d;
        bestAny = pr;
      }
    }
    const chosen = bestInRange || bestAny;
    return chosen ? { id: chosen.id, col: chosen.col, row: chosen.row, name: chosen.name } : null;
  }

  function dismissGuide() {
    if (guideStep === 'done') return;
    guideStep = 'done';
    guidePropTimer = 0;
    emitState();
  }

  function getSnapshot() {
    const totalWaves = stage ? stage.waves.length : 10;
    let selectedPayload = null;
    if (selectedTile) {
      if (selectedTile.type === 'empty') {
        selectedPayload = { type: 'empty', col: selectedTile.col, row: selectedTile.row };
      } else if (selectedTile.type === 'tower') {
        const t = getTowerAt(selectedTile.col, selectedTile.row);
        if (t) selectedPayload = buildTowerSelectPayload(t);
      }
    }
    return {
      phase,
      wave,
      nextWave: nextWave <= totalWaves ? nextWave : null,
      totalWaves,
      waveState,
      restTimer: Math.max(0, restTimer),
      timeRemainingSec: Math.max(0, matchTimeLeft),
      maxMatchSec: MAX_MATCH_SEC,
      canCallEarly: phase === 'playing' && waveState === 'resting' && nextWave <= totalWaves,
      coins,
      hp,
      maxHp: MAX_GOAL_HP,
      speed,
      paused,
      perks: { ...perks },
      pickedCards: pickedCards.slice(),
      propsBroken,
      propsTotal,
      enemiesDefeated,
      towersCount: towers.length,
      selectedTile: selectedPayload,
      focusTarget: focusTarget ? { ...focusTarget } : null,
      guide: {
        step: guideStep,
        recommendedTile: recommendedTile ? { ...recommendedTile } : null,
        recommendedProp: recommendedProp ? { ...recommendedProp } : null,
      },
      seed: stage?.seed ?? '',
      theme: stage?.theme ?? null,
      modifier: stage?.modifier ?? null,
    };
  }

  function getModifierEffect() {
    return stage?.modifier?.effect || {};
  }

  function getTowerStats(tower) {
    const def = TOWER_BY_ID[tower.towerId];
    const base = def.levels[tower.level - 1];
    const mod = getModifierEffect();
    const isModTarget = mod.towerId === tower.towerId;

    const damage = base.damage * perks.damageMult * (isModTarget && mod.damageMult ? mod.damageMult : 1);
    const propDamage = damage * perks.propDamageMult;
    const range = base.range + perks.rangeBonus;
    const rate = base.rate * perks.rateMult;
    const slow = base.slow
      ? clamp(
          (base.slow + perks.slowBonus) * (isModTarget && mod.slowMult ? mod.slowMult : 1),
          0.1,
          0.78
        )
      : 0;
    const slowDur = base.slowDur
      ? base.slowDur * perks.slowDurMult * (isModTarget && mod.slowDurMult ? mod.slowDurMult : 1)
      : 0;
    const splash = base.splash
      ? base.splash + (tower.towerId === 'sun' ? perks.rangeBonus : 0)
      : 0;

    return {
      def,
      damage,
      propDamage,
      range,
      rate,
      slow,
      slowDur,
      splash,
      pierce: base.pierce || 1,
      projSpeed: base.projSpeed || 8,
    };
  }

  function getPathWorldPos(progress) {
    const p = stage.path;
    if (!p.length) return { x: 0.5, y: 0.5 };
    const clamped = clamp(progress, 0, p.length - 1);
    const idx = Math.floor(clamped);
    const frac = clamped - idx;
    const a = p[idx];
    const b = p[Math.min(idx + 1, p.length - 1)];
    return {
      x: a.col + 0.5 + (b.col - a.col) * frac,
      y: a.row + 0.5 + (b.row - a.row) * frac,
    };
  }

  function addFloatingText(wx, wy, text, color = '#1C1A1E', size = 13) {
    effects.push({
      kind: 'text',
      x: wx,
      y: wy,
      vy: -0.95,
      text,
      color,
      size,
      life: 0.95,
      maxLife: 0.95,
    });
  }

  function addBurstParticles(wx, wy, color, count = 8, speedScale = 1.8) {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = (0.6 + Math.random() * 0.9) * speedScale;
      effects.push({
        kind: 'particle',
        x: wx,
        y: wy,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 0.3,
        r: 2.5 + Math.random() * 2.5,
        color,
        life: 0.45 + Math.random() * 0.25,
        maxLife: 0.7,
      });
    }
  }

  function loadStage(nextStage) {
    stage = nextStage || generateStage();
    grid = stage.grid.map(row => row.slice());
    phase = 'idle';
    waveState = 'idle';
    wave = 0;
    nextWave = 1;
    restTimer = 0;
    matchTimeLeft = MAX_MATCH_SEC;
    waveElapsed = 0;
    paused = false;

    const mod = getModifierEffect();
    coins = (stage.startGold || 220) + (mod.startGoldBonus || 0);
    hp = MAX_GOAL_HP;
    perks = createDefaultPerks();
    pickedCards = [];
    choiceRng = createRng(`${stage.seed}-CHOICE`);

    props = (stage.props || []).map(p => ({ ...p, hitFlash: 0 }));
    propsBroken = 0;
    propsTotal = props.length;
    enemies = [];
    enemiesDefeated = 0;
    spawnQueue = [];
    towers = [];
    projectiles = [];
    effects = [];
    selectedTile = null;
    focusTarget = null;
    waveBanner = null;
    tetemaruBonkTimer = 0;
    tetemaruWinkTimer = 0;
    guideStep = 'select_tile';
    recommendedTile = computeRecommendedTile();
    recommendedProp = null;
    guidePropTimer = 0;

    emitSelection(null);
    emitState();
  }

  function start() {
    if (!stage) loadStage(generateStage());
    if (phase !== 'idle') return;
    sound?.unlock?.();
    phase = 'playing';
    deadlineMs = performance.now() + MAX_MATCH_SEC * 1000;
    waveState = 'resting';
    wave = 0;
    nextWave = 1;
    restTimer = INITIAL_PREP_SEC;
    matchTimeLeft = MAX_MATCH_SEC;
    paused = false;
    guideStep = 'select_tile';
    recommendedTile = computeRecommendedTile();
    recommendedProp = null;
    guidePropTimer = 0;
    emitState();
  }

  function beginWave(waveNum) {
    const waveDef = stage.waves[waveNum - 1];
    if (!waveDef) return;
    wave = waveNum;
    nextWave = waveNum + 1;
    waveState = 'spawning';
    waveElapsed = 0;
    restTimer = 0;

    const queue = [];
    for (const grp of waveDef.groups) {
      for (let i = 0; i < grp.count; i++) {
        queue.push({
          enemyId: grp.enemyId,
          spawnAt: grp.delay + i * grp.interval,
        });
      }
    }
    queue.sort((a, b) => a.spawnAt - b.spawnAt);
    spawnQueue = queue;

    waveBanner = {
      text: waveDef.isBoss ? `👑 BOSS Wave ${waveNum}` : `Wave ${waveNum} / ${stage.waves.length}`,
      isBoss: Boolean(waveDef.isBoss),
      timer: 2.1,
      maxTimer: 2.1,
    };

    sound?.playWaveStart?.();
    emitState();
  }

  function callNextWaveEarly() {
    if (phase !== 'playing' || waveState !== 'resting') return false;
    if (nextWave > stage.waves.length) return false;
    sound?.unlock?.();
    coins += EARLY_CALL_BONUS;
    const sp = stage.spawn;
    addFloatingText(sp.col + 0.5, sp.row + 0.35, `+${EARLY_CALL_BONUS}G ボーナス!`, '#E67E22', 13);
    beginWave(nextWave);
    return true;
  }

  function applyUpgradeCard(cardId) {
    const card = UPGRADE_CARD_BY_ID[cardId];
    if (!card || phase !== 'wave_choice') return false;

    const prevHeal = perks.healAmount;
    card.apply(perks);
    pickedCards.push(cardId);

    const healed = perks.healAmount - prevHeal;
    if (healed > 0) {
      hp = Math.min(MAX_GOAL_HP, hp + healed);
      tetemaruWinkTimer = 1.1;
      const g = stage.goal;
      addBurstParticles(g.col + 0.5, g.row + 0.3, '#F2707E', 12, 2.2);
      addFloatingText(g.col + 0.5, g.row + 0.1, `+${healed} ♥`, '#F2707E', 15);
    }

    sound?.playUpgrade?.();
    phase = 'playing';
    waveState = 'resting';
    restTimer = BETWEEN_WAVE_SEC;
    emitState();
    return true;
  }

  function buildTower(col, row, towerId) {
    if (phase !== 'playing') return false;
    if (row < 0 || row >= GRID_ROWS || col < 0 || col >= GRID_COLS) return false;
    if (grid[row][col] !== 'empty') return false;
    const def = TOWER_BY_ID[towerId];
    if (!def) return false;
    const cost = def.levels[0].cost;
    if (coins < cost) return false;

    sound?.unlock?.();
    coins -= cost;
    grid[row][col] = 'tower';
    const tower = {
      id: nextEntityId++,
      col,
      row,
      towerId,
      level: 1,
      totalInvested: cost,
      cooldown: 0.15,
      angle: -Math.PI / 2,
      recoil: 0,
      pulse: 1,
      spin: 0,
    };
    towers.push(tower);

    if (towers.length === 1) {
      if (wave === 0 && waveState === 'resting') {
        restTimer = Math.min(restTimer, 1.8);
      }
      if (guideStep !== 'done') {
        recommendedProp = findRecommendedProp(tower);
        if (recommendedProp) {
          guideStep = 'prop_tip';
          guidePropTimer = 7.0;
        } else {
          guideStep = 'done';
          guidePropTimer = 0;
        }
      }
    }

    addBurstParticles(col + 0.5, row + 0.5, def.color, 10, 1.9);
    addFloatingText(col + 0.5, row + 0.25, `-${cost}G`, '#6D6368', 12);
    sound?.playBuild?.();

    clearSelection();
    emitState();
    return true;
  }

  function upgradeTower(col, row) {
    if (phase !== 'playing') return false;
    const tower = getTowerAt(col, row);
    if (!tower) return false;
    const def = TOWER_BY_ID[tower.towerId];
    if (tower.level >= def.levels.length) return false;
    const nextLvl = def.levels[tower.level];
    if (coins < nextLvl.cost) return false;

    sound?.unlock?.();
    coins -= nextLvl.cost;
    tower.level += 1;
    tower.totalInvested += nextLvl.cost;
    tower.pulse = 1;

    addBurstParticles(col + 0.5, row + 0.5, '#FFD166', 12, 2.1);
    addFloatingText(col + 0.5, row + 0.2, `Lv.${tower.level}!`, '#F5A623', 14);
    sound?.playUpgrade?.();

    if (selectedTile?.type === 'tower' && selectedTile.col === col && selectedTile.row === row) {
      emitSelection(buildTowerSelectPayload(tower));
    }
    emitState();
    return true;
  }

  function sellTower(col, row) {
    if (phase !== 'playing') return false;
    const idx = towers.findIndex(t => t.col === col && t.row === row);
    if (idx === -1) return false;

    sound?.unlock?.();
    const tower = towers[idx];
    const refund = Math.round(tower.totalInvested * perks.sellRate);
    coins += refund;
    towers.splice(idx, 1);
    grid[row][col] = 'empty';

    addBurstParticles(col + 0.5, row + 0.5, '#FFD166', 10, 1.8);
    addFloatingText(col + 0.5, row + 0.25, `+${refund}G`, '#E67E22', 14);
    sound?.playSell?.();

    if (selectedTile?.type === 'tower' && selectedTile.col === col && selectedTile.row === row) {
      selectedTile = null;
      emitSelection(null);
    }
    emitState();
    return true;
  }

  function setSpeed(mult) {
    speed = mult === 2 ? 2 : 1;
    emitState();
  }

  function setPaused(bool) {
    paused = Boolean(bool);
    emitState();
  }

  function clearSelection() {
    selectedTile = null;
    const prevGuide = guideStep;
    if (guideStep === 'build_tower' && towers.length === 0) {
      guideStep = 'select_tile';
    }
    emitSelection(null);
    if (prevGuide !== guideStep) emitState();
  }

  function spawnEnemy(enemyId, startProgress = 0) {
    const def = ENEMY_BY_ID[enemyId];
    if (!def) return null;
    const mod = getModifierEffect();
    const pos = getPathWorldPos(startProgress);
    const enemy = {
      id: nextEntityId++,
      enemyId,
      def,
      hp: def.hp,
      maxHp: def.hp,
      speed: def.speed * (mod.enemySpeedMult || 1) * ENEMY_PACE,
      reward: Math.round(def.reward * (mod.enemyRewardMult || 1)),
      progress: startProgress,
      x: pos.x,
      y: pos.y,
      slowFactor: 1,
      slowTimer: 0,
      hitFlash: 0,
      bobPhase: Math.random() * Math.PI * 2,
    };
    enemies.push(enemy);
    return enemy;
  }

  function damageEnemy(enemy, amount, slowAmount = 0, slowDur = 0) {
    if (!enemy || enemy.hp <= 0) return;
    enemy.hp -= amount;
    enemy.hitFlash = 0.14;
    if (slowAmount > 0 && slowDur > 0) {
      const targetFactor = clamp(1 - slowAmount, 0.22, 1);
      if (targetFactor < enemy.slowFactor || enemy.slowTimer <= 0) {
        enemy.slowFactor = targetFactor;
      }
      enemy.slowTimer = Math.max(enemy.slowTimer, slowDur);
    }
    sound?.playHit?.();

    if (enemy.hp <= 0) {
      const reward = Math.max(1, Math.round(enemy.reward * perks.goldBonusMult));
      coins += reward;
      enemiesDefeated += 1;

      if (focusTarget?.kind === 'enemy' && focusTarget.id === enemy.id) {
        focusTarget = null;
        if (!selectedTile) emitSelection(null);
      }

      addBurstParticles(enemy.x, enemy.y, enemy.def.color, 9, 2.0);
      addFloatingText(enemy.x, enemy.y - 0.25, `+${reward}G`, '#E67E22', 12);

      if (enemy.def.splitsInto) {
        const { enemyId, count } = enemy.def.splitsInto;
        for (let i = 0; i < count; i++) {
          const offset = (i - (count - 1) * 0.5) * 0.35;
          const childProg = clamp(enemy.progress + offset, 0, Math.max(0, stage.path.length - 1.2));
          spawnEnemy(enemyId, childProg);
        }
      }
      emitState();
    }
  }

  function damageProp(prop, amount) {
    if (!prop || prop.hp <= 0) return;
    prop.hp -= amount;
    prop.hitFlash = 0.14;
    sound?.playHit?.();

    if (prop.hp <= 0) {
      const mod = getModifierEffect();
      const propMult = mod.propRewardMult || 1;
      const baseReward = Math.round(prop.reward * propMult * perks.goldBonusMult);
      coins += baseReward;
      propsBroken += 1;
      grid[prop.row][prop.col] = 'empty';

      const wx = prop.col + 0.5;
      const wy = prop.row + 0.5;
      addBurstParticles(wx, wy, '#FFD166', 12, 2.2);
      addFloatingText(wx, wy - 0.2, `+${baseReward}G`, '#E67E22', 13);

      if (focusTarget?.kind === 'prop' && focusTarget.id === prop.id) {
        focusTarget = null;
        if (!selectedTile) emitSelection(null);
      }

      if (prop.secret?.kind === 'chest') {
        const bonus = Math.round(prop.secret.amount * propMult * perks.goldBonusMult);
        coins += bonus;
        addBurstParticles(wx, wy, '#FFB703', 16, 2.6);
        addFloatingText(wx, wy - 0.55, `🎁 +${bonus}G!`, '#D97706', 15);
        sound?.playTreasure?.();
      } else if (prop.secret?.kind === 'tower') {
        const def = TOWER_BY_ID[prop.secret.towerId];
        if (def) {
          grid[prop.row][prop.col] = 'tower';
          towers.push({
            id: nextEntityId++,
            col: prop.col,
            row: prop.row,
            towerId: def.id,
            level: 1,
            totalInvested: def.levels[0].cost,
            cooldown: 0.2,
            angle: -Math.PI / 2,
            recoil: 0,
            pulse: 1.2,
            spin: 0,
          });
          addBurstParticles(wx, wy, def.color, 18, 2.8);
          addFloatingText(wx, wy - 0.55, `✨ ${def.name}!`, def.color, 14);
          sound?.playTreasure?.();
        } else {
          sound?.playPropBreak?.();
        }
      } else {
        sound?.playPropBreak?.();
      }

      emitState();
    }
  }

  function findFocusEntityInRange(tower, range) {
    if (!focusTarget) return null;
    const tx = tower.col + 0.5;
    const ty = tower.row + 0.5;
    if (focusTarget.kind === 'enemy') {
      const e = enemies.find(item => item.id === focusTarget.id && item.hp > 0);
      if (e && Math.hypot(e.x - tx, e.y - ty) <= range) {
        return { kind: 'enemy', entity: e, x: e.x, y: e.y };
      }
    } else if (focusTarget.kind === 'prop') {
      const p = props.find(item => item.id === focusTarget.id && item.hp > 0);
      if (p) {
        const px = p.col + 0.5;
        const py = p.row + 0.5;
        if (Math.hypot(px - tx, py - ty) <= range) {
          return { kind: 'prop', entity: p, x: px, y: py };
        }
      }
    }
    return null;
  }

  function findTargetForTower(tower, range) {
    const focused = findFocusEntityInRange(tower, range);
    if (focused) return focused;

    const tx = tower.col + 0.5;
    const ty = tower.row + 0.5;
    let best = null;
    let bestProgress = -1;
    for (const e of enemies) {
      if (e.hp <= 0) continue;
      if (Math.hypot(e.x - tx, e.y - ty) <= range && e.progress > bestProgress) {
        bestProgress = e.progress;
        best = e;
      }
    }
    if (best) return { kind: 'enemy', entity: best, x: best.x, y: best.y };
    return null;
  }

  function fireTower(tower, stats, target) {
    const tx = tower.col + 0.5;
    const ty = tower.row + 0.5;
    const dx = target.x - tx;
    const dy = target.y - ty;
    tower.angle = Math.atan2(dy, dx);
    tower.recoil = 1;
    sound?.playShot?.(tower.towerId);

    if (tower.towerId === 'sun') {
      effects.push({
        kind: 'sun_ring',
        x: tx,
        y: ty,
        maxR: stats.range,
        life: 0.36,
        maxLife: 0.36,
        color: stats.def.color,
      });
      for (const e of enemies) {
        if (e.hp > 0 && Math.hypot(e.x - tx, e.y - ty) <= stats.range + 0.15) {
          damageEnemy(e, stats.damage);
        }
      }
      for (const p of props) {
        if (p.hp > 0 && Math.hypot(p.col + 0.5 - tx, p.row + 0.5 - ty) <= stats.range + 0.2) {
          damageProp(p, stats.propDamage);
        }
      }
      return;
    }

    if (tower.towerId === 'fan') {
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      projectiles.push({
        id: nextEntityId++,
        towerId: 'fan',
        x: tx + ux * 0.25,
        y: ty + uy * 0.25,
        vx: ux * stats.projSpeed,
        vy: uy * stats.projSpeed,
        traveled: 0,
        maxDist: stats.range + 0.65,
        damage: stats.damage,
        propDamage: stats.propDamage,
        pierceLeft: stats.pierce,
        hitIds: new Set(),
        spin: 0,
        color: stats.def.color,
      });
      return;
    }

    // Homing projectiles: bottle, snow, rocket
    projectiles.push({
      id: nextEntityId++,
      towerId: tower.towerId,
      x: tx + Math.cos(tower.angle) * 0.24,
      y: ty + Math.sin(tower.angle) * 0.24,
      targetKind: target.kind,
      targetId: target.entity.id,
      lastX: target.x,
      lastY: target.y,
      speed: stats.projSpeed,
      damage: stats.damage,
      propDamage: stats.propDamage,
      slow: stats.slow,
      slowDur: stats.slowDur,
      splash: stats.splash,
      color: stats.def.color,
      accent: stats.def.accent,
      spin: 0,
    });
  }

  function updateCombat(dt) {
    // Update towers
    for (const tower of towers) {
      const stats = getTowerStats(tower);
      tower.recoil = Math.max(0, tower.recoil - dt * 5);
      tower.pulse = Math.max(0, tower.pulse - dt * 2.8);
      if (tower.towerId === 'fan') {
        tower.spin += dt * (2.5 + tower.level * 1.1);
      }
      tower.cooldown = Math.max(0, tower.cooldown - dt);
      if (tower.cooldown <= 0) {
        const target = findTargetForTower(tower, stats.range);
        if (target) {
          fireTower(tower, stats, target);
          tower.cooldown = 1 / stats.rate;
        }
      }
    }

    // Update projectiles
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.spin += dt * 11;

      if (p.towerId === 'fan') {
        const stepX = p.vx * dt;
        const stepY = p.vy * dt;
        p.x += stepX;
        p.y += stepY;
        p.traveled += Math.hypot(stepX, stepY);

        for (const e of enemies) {
          if (e.hp <= 0 || p.hitIds.has(`e:${e.id}`)) continue;
          if (Math.hypot(e.x - p.x, e.y - p.y) <= e.def.radius + 0.28) {
            p.hitIds.add(`e:${e.id}`);
            damageEnemy(e, p.damage);
            addBurstParticles(e.x, e.y, p.color, 4, 1.2);
            p.pierceLeft -= 1;
            if (p.pierceLeft <= 0) break;
          }
        }
        if (p.pierceLeft > 0) {
          for (const pr of props) {
            if (pr.hp <= 0 || p.hitIds.has(`p:${pr.id}`)) continue;
            if (Math.hypot(pr.col + 0.5 - p.x, pr.row + 0.5 - p.y) <= 0.44) {
              p.hitIds.add(`p:${pr.id}`);
              damageProp(pr, p.propDamage);
              addBurstParticles(pr.col + 0.5, pr.row + 0.5, p.color, 4, 1.1);
              p.pierceLeft -= 1;
              if (p.pierceLeft <= 0) break;
            }
          }
        }

        if (
          p.pierceLeft <= 0 ||
          p.traveled >= p.maxDist ||
          p.x < -0.5 ||
          p.x > GRID_COLS + 0.5 ||
          p.y < -0.5 ||
          p.y > GRID_ROWS + 0.5
        ) {
          projectiles.splice(i, 1);
        }
        continue;
      }

      // Homing projectile
      let tx = p.lastX;
      let ty = p.lastY;
      let liveTarget = null;
      if (p.targetKind === 'enemy') {
        liveTarget = enemies.find(e => e.id === p.targetId && e.hp > 0) || null;
        if (liveTarget) {
          tx = liveTarget.x;
          ty = liveTarget.y;
          p.lastX = tx;
          p.lastY = ty;
        }
      } else if (p.targetKind === 'prop') {
        liveTarget = props.find(pr => pr.id === p.targetId && pr.hp > 0) || null;
        if (liveTarget) {
          tx = liveTarget.col + 0.5;
          ty = liveTarget.row + 0.5;
          p.lastX = tx;
          p.lastY = ty;
        }
      }

      const dx = tx - p.x;
      const dy = ty - p.y;
      const dist = Math.hypot(dx, dy);
      const step = p.speed * dt;

      if (dist <= step + 0.14) {
        if (p.towerId === 'rocket') {
          effects.push({
            kind: 'explosion',
            x: tx,
            y: ty,
            maxR: p.splash,
            life: 0.34,
            maxLife: 0.34,
            color: p.color,
          });
          addBurstParticles(tx, ty, p.color, 10, 2.1);
          for (const e of enemies) {
            if (e.hp > 0 && Math.hypot(e.x - tx, e.y - ty) <= p.splash + e.def.radius * 0.5) {
              damageEnemy(e, p.damage);
            }
          }
          for (const pr of props) {
            if (pr.hp > 0 && Math.hypot(pr.col + 0.5 - tx, pr.row + 0.5 - ty) <= p.splash + 0.25) {
              damageProp(pr, p.propDamage);
            }
          }
        } else {
          if (liveTarget) {
            if (p.targetKind === 'enemy') {
              damageEnemy(liveTarget, p.damage, p.slow, p.slowDur);
            } else {
              damageProp(liveTarget, p.propDamage);
            }
          }
          addBurstParticles(tx, ty, p.color, 5, 1.3);
        }
        projectiles.splice(i, 1);
      } else {
        p.x += (dx / dist) * step;
        p.y += (dy / dist) * step;
      }
    }

    // Prune dead enemies & broken props
    enemies = enemies.filter(e => e.hp > 0);
    props = props.filter(p => p.hp > 0);
  }

  function updateClock() {
    if (phase !== 'playing' && phase !== 'wave_choice') return;
    // Hard 3-minute match countdown (real time, unscaled by 2x speed)
    const prevMatchSec = Math.ceil(matchTimeLeft);
    matchTimeLeft = Math.max(0, (deadlineMs - performance.now()) / 1000);
    if (matchTimeLeft <= 0) {
      phase = 'defeat';
      paused = false;
      waveState = 'ended';
      sound?.playDefeat?.();
      emitState();
      onGameEnd?.({
        victory: false,
        timeUp: true,
        medal: null,
        wave,
        totalWaves: stage.waves.length,
        hp,
        maxHp: MAX_GOAL_HP,
        propsBroken,
        propsTotal,
        enemiesDefeated,
        seed: stage.seed,
      });
      return;
    }
    if (Math.ceil(matchTimeLeft) !== prevMatchSec) emitState();
  }

  function updateSimulation(dt, rawDt = dt) {
    if (tetemaruBonkTimer > 0) tetemaruBonkTimer = Math.max(0, tetemaruBonkTimer - dt);
    if (tetemaruWinkTimer > 0) tetemaruWinkTimer = Math.max(0, tetemaruWinkTimer - dt);

    // Update effects & flashes even while resting
    for (let i = effects.length - 1; i >= 0; i--) {
      const fx = effects[i];
      fx.life -= dt;
      if (fx.kind === 'particle') {
        fx.x += fx.vx * dt;
        fx.y += fx.vy * dt;
        fx.vy += 2.2 * dt;
      } else if (fx.kind === 'text') {
        fx.y += fx.vy * dt;
      }
      if (fx.life <= 0) effects.splice(i, 1);
    }

    for (const pr of props) {
      if (pr.hitFlash > 0) pr.hitFlash = Math.max(0, pr.hitFlash - dt);
    }

    if (waveBanner) {
      waveBanner.timer -= dt;
      if (waveBanner.timer <= 0) waveBanner = null;
    }

    if (phase !== 'playing') return;

    // Guide prop tip timer (runs in real time while unpaused)
    if (guideStep === 'prop_tip') {
      const propAlive =
        recommendedProp && props.some(p => p.id === recommendedProp.id && p.hp > 0);
      if (!propAlive) {
        guideStep = 'done';
        guidePropTimer = 0;
        emitState();
      } else {
        guidePropTimer -= rawDt;
        if (guidePropTimer <= 0) {
          guideStep = 'done';
          guidePropTimer = 0;
          emitState();
        }
      }
    }

    // Rest timer between waves (hold before Wave 1 until 1st tower is built or early call)
    if (waveState === 'resting') {
      if (!(wave === 0 && towers.length === 0)) {
        const prevSec = Math.ceil(restTimer);
        restTimer -= dt;
        if (restTimer <= 0 && nextWave <= stage.waves.length) {
          beginWave(nextWave);
          return;
        } else if (Math.ceil(restTimer) !== prevSec) {
          emitState();
          return;
        }
      }
    }

    // Spawning enemies for active wave
    if (waveState === 'spawning') {
      waveElapsed += dt;
      while (spawnQueue.length > 0 && spawnQueue[0].spawnAt <= waveElapsed) {
        const nextSpawn = spawnQueue.shift();
        spawnEnemy(nextSpawn.enemyId, 0);
      }
      if (spawnQueue.length === 0) {
        waveState = 'fighting';
      }
    }

    // Move enemies along path
    const goalProg = stage.path.length - 1;
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.slowTimer > 0) {
        e.slowTimer -= dt;
        if (e.slowTimer <= 0) e.slowFactor = 1;
      }
      e.progress += e.speed * e.slowFactor * dt;
      if (e.progress >= goalProg) {
        enemies.splice(i, 1);
        if (focusTarget?.kind === 'enemy' && focusTarget.id === e.id) {
          focusTarget = null;
          if (!selectedTile) emitSelection(null);
        }
        hp = Math.max(0, hp - e.def.damageToGoal);
        tetemaruBonkTimer = 0.85;
        const g = stage.goal;
        addBurstParticles(g.col + 0.5, g.row + 0.45, '#F2707E', 10, 2.0);
        addFloatingText(g.col + 0.5, g.row + 0.1, `-${e.def.damageToGoal} ♥`, '#E63946', 15);
        sound?.playTetemaruHurt?.();

        if (hp <= 0) {
          phase = 'defeat';
          waveState = 'ended';
          sound?.playDefeat?.();
          emitState();
          onGameEnd?.({
            victory: false,
            medal: null,
            wave,
            totalWaves: stage.waves.length,
            hp: 0,
            maxHp: MAX_GOAL_HP,
            propsBroken,
            propsTotal,
            enemiesDefeated,
            seed: stage.seed,
          });
          return;
        }
        emitState();
      } else {
        const pos = getPathWorldPos(e.progress);
        e.x = pos.x;
        e.y = pos.y;
      }
    }

    // Combat
    updateCombat(dt);

    // Check wave completion
    if (waveState === 'fighting' && enemies.length === 0 && spawnQueue.length === 0 && hp > 0) {
      if (wave >= stage.waves.length) {
        phase = 'victory';
        waveState = 'ended';
        const medal = hp >= 10 ? 'gold' : hp >= 6 ? 'silver' : 'bronze';
        sound?.playVictory?.();
        emitState();
        onGameEnd?.({
          victory: true,
          medal,
          wave,
          totalWaves: stage.waves.length,
          hp,
          maxHp: MAX_GOAL_HP,
          propsBroken,
          propsTotal,
          enemiesDefeated,
          seed: stage.seed,
        });
        return;
      } else if (wave === 2 || wave === 4) {
        phase = 'wave_choice';
        waveState = 'choice';
        restTimer = 0;
        const choices = rollUpgradeChoices(choiceRng, pickedCards, 3);
        emitState();
        onWaveChoice?.(choices);
        return;
      } else {
        waveState = 'resting';
        restTimer = BETWEEN_WAVE_SEC;
        emitState();
        return;
      }
    }


  }

  // ---------------- Drawing Helpers ----------------

  function gridToPx(col, row) {
    return {
      x: layout.boardX + col * layout.tileSize,
      y: layout.boardY + row * layout.tileSize,
    };
  }

  function worldToPx(wx, wy) {
    return {
      x: layout.boardX + wx * layout.tileSize,
      y: layout.boardY + wy * layout.tileSize,
    };
  }

  function drawBoardBackground() {
    const { boardX, boardY, boardW, boardH, tileSize } = layout;
    const theme = stage.theme;

    // Soft outer frame shadow
    ctx.save();
    ctx.shadowColor = 'rgba(109, 99, 104, 0.14)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = theme.tileA;
    roundRectPath(ctx, boardX - 4, boardY - 4, boardW + 8, boardH + 8, 16);
    ctx.fill();
    ctx.restore();

    // Checkered pastel tiles
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const x = boardX + c * tileSize;
        const y = boardY + r * tileSize;
        ctx.fillStyle = (r + c) % 2 === 0 ? theme.tileA : theme.tileB;
        ctx.fillRect(x, y, tileSize, tileSize);

        // Subtle empty build slot dot
        if (grid[r]?.[c] === 'empty') {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
          ctx.beginPath();
          ctx.arc(x + tileSize * 0.5, y + tileSize * 0.5, tileSize * 0.08, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Winding smooth rounded road
    if (stage.path.length > 1) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const tracePath = () => {
        ctx.beginPath();
        stage.path.forEach((pt, idx) => {
          const p = worldToPx(pt.col + 0.5, pt.row + 0.5);
          if (idx === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
      };

      // Outer border
      tracePath();
      ctx.strokeStyle = theme.pathBorder;
      ctx.lineWidth = tileSize * 0.78;
      ctx.stroke();

      // Inner road fill
      tracePath();
      ctx.strokeStyle = theme.pathColor;
      ctx.lineWidth = tileSize * 0.66;
      ctx.stroke();

      // Soft dashed trail
      tracePath();
      ctx.strokeStyle = theme.pathDash;
      ctx.lineWidth = Math.max(2, tileSize * 0.07);
      ctx.setLineDash([tileSize * 0.18, tileSize * 0.22]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Start Portal
    {
      const sp = worldToPx(stage.spawn.col + 0.5, stage.spawn.row + 0.5);
      const r = tileSize * 0.34;
      const pulse = reducedMotion ? 1 : 1 + 0.06 * Math.sin(animTime * 4);
      ctx.save();
      ctx.fillStyle = 'rgba(242, 112, 126, 0.18)';
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r * 1.2 * pulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r * 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Swirling portal arrow
      ctx.fillStyle = theme.accent;
      ctx.font = `bold ${Math.round(tileSize * 0.22)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('IN', sp.x, sp.y + 0.5);
      ctx.restore();
    }

    // Goal Pedestal
    {
      const gp = worldToPx(stage.goal.col + 0.5, stage.goal.row + 0.5);
      const r = tileSize * 0.4;
      ctx.save();
      ctx.fillStyle = 'rgba(242, 112, 126, 0.2)';
      ctx.beginPath();
      ctx.ellipse(gp.x, gp.y + tileSize * 0.22, r * 1.1, r * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFF9FA';
      ctx.strokeStyle = '#F2707E';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(gp.x, gp.y + tileSize * 0.2, r * 0.86, r * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawProp(prop) {
    const { tileSize } = layout;
    const center = worldToPx(prop.col + 0.5, prop.row + 0.5);
    const sway = reducedMotion ? 0 : Math.sin(animTime * 2.2 + prop.col * 0.9 + prop.row) * 0.03;
    const s = tileSize * 0.36;

    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.rotate(sway);

    // Shadow
    ctx.fillStyle = 'rgba(70, 50, 55, 0.13)';
    ctx.beginPath();
    ctx.ellipse(0, s * 0.78, s * 0.85, s * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();

    if (prop.hitFlash > 0) {
      ctx.scale(1.08, 0.92);
    }

    switch (prop.typeId) {
      case 'bush': {
        ctx.fillStyle = '#8CD790';
        ctx.strokeStyle = '#5CA864';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(-s * 0.38, s * 0.12, s * 0.48, 0, Math.PI * 2);
        ctx.arc(s * 0.38, s * 0.12, s * 0.48, 0, Math.PI * 2);
        ctx.arc(0, -s * 0.18, s * 0.62, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Cute berries/flowers
        ctx.fillStyle = '#FFB3C1';
        ctx.beginPath();
        ctx.arc(-s * 0.25, -s * 0.15, s * 0.14, 0, Math.PI * 2);
        ctx.arc(s * 0.28, s * 0.05, s * 0.13, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'cake': {
        // Cream base
        ctx.fillStyle = '#FFE5EC';
        ctx.strokeStyle = '#E08E9D';
        ctx.lineWidth = 2;
        roundRectPath(ctx, -s * 0.72, -s * 0.2, s * 1.44, s * 0.88, s * 0.22);
        ctx.fill();
        ctx.stroke();
        // Frosting top
        ctx.fillStyle = '#FFFFFF';
        roundRectPath(ctx, -s * 0.76, -s * 0.35, s * 1.52, s * 0.42, s * 0.2);
        ctx.fill();
        ctx.stroke();
        // Strawberry
        ctx.fillStyle = '#F2707E';
        ctx.beginPath();
        ctx.arc(0, -s * 0.48, s * 0.26, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#7EC87E';
        ctx.fillRect(-s * 0.1, -s * 0.78, s * 0.2, s * 0.12);
        break;
      }
      case 'gift': {
        ctx.fillStyle = '#FFD6E0';
        ctx.strokeStyle = '#E07A8E';
        ctx.lineWidth = 2;
        roundRectPath(ctx, -s * 0.66, -s * 0.46, s * 1.32, s * 1.1, s * 0.2);
        ctx.fill();
        ctx.stroke();
        // Ribbon
        ctx.fillStyle = '#F2707E';
        ctx.fillRect(-s * 0.14, -s * 0.46, s * 0.28, s * 1.1);
        ctx.fillRect(-s * 0.66, -s * 0.05, s * 1.32, s * 0.24);
        // Bow
        ctx.beginPath();
        ctx.ellipse(-s * 0.22, -s * 0.56, s * 0.22, s * 0.13, -0.3, 0, Math.PI * 2);
        ctx.ellipse(s * 0.22, -s * 0.56, s * 0.22, s * 0.13, 0.3, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'star_rock': {
        ctx.fillStyle = '#FFE89E';
        ctx.strokeStyle = '#D9A74A';
        ctx.lineWidth = 2;
        drawStar(ctx, 0, 0.05 * s, 5, s * 0.85, s * 0.44);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FFF9DB';
        ctx.beginPath();
        ctx.arc(-s * 0.15, -s * 0.15, s * 0.16, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'mushroom': {
        // Stem
        ctx.fillStyle = '#FFF7EB';
        ctx.strokeStyle = '#D8BFA8';
        ctx.lineWidth = 2;
        roundRectPath(ctx, -s * 0.34, 0, s * 0.68, s * 0.65, s * 0.18);
        ctx.fill();
        ctx.stroke();
        // Cap
        ctx.fillStyle = '#FF9E9E';
        ctx.strokeStyle = '#E06D6D';
        ctx.beginPath();
        ctx.arc(0, s * 0.05, s * 0.72, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Dots
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(-s * 0.28, -s * 0.22, s * 0.13, 0, Math.PI * 2);
        ctx.arc(s * 0.24, -s * 0.28, s * 0.11, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'teacup': {
        // Handle
        ctx.strokeStyle = '#90C2E7';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(s * 0.62, s * 0.05, s * 0.24, -Math.PI * 0.5, Math.PI * 0.5);
        ctx.stroke();
        // Cup
        ctx.fillStyle = '#D8F0FF';
        ctx.strokeStyle = '#7FB5DC';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-s * 0.64, -s * 0.28);
        ctx.lineTo(s * 0.64, -s * 0.28);
        ctx.quadraticCurveTo(s * 0.55, s * 0.6, 0, s * 0.62);
        ctx.quadraticCurveTo(-s * 0.55, s * 0.6, -s * 0.64, -s * 0.28);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Rim heart
        ctx.fillStyle = '#F2707E';
        drawHeart(ctx, 0, s * 0.15, s * 0.24);
        ctx.fill();
        break;
      }
      default: {
        ctx.fillStyle = stage.theme.propTint;
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.65, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();

    // Subtle HP bar when damaged
    if (prop.hp < prop.maxHp) {
      const bw = tileSize * 0.64;
      const bh = 4.5;
      const bx = center.x - bw * 0.5;
      const by = center.y - tileSize * 0.44;
      const ratio = clamp(prop.hp / prop.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(28, 26, 30, 0.35)';
      roundRectPath(ctx, bx, by, bw, bh, 2.5);
      ctx.fill();
      ctx.fillStyle = '#FFB703';
      roundRectPath(ctx, bx, by, bw * ratio, bh, 2.5);
      ctx.fill();
    }
  }

  function drawTower(tower) {
    const { tileSize } = layout;
    const def = TOWER_BY_ID[tower.towerId];
    const center = worldToPx(tower.col + 0.5, tower.row + 0.5);
    const s = tileSize * 0.38;
    const popScale = 1 + tower.pulse * 0.14;
    const recoilOffset = -tower.recoil * tileSize * 0.06;

    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.scale(popScale, popScale);

    // Pedestal shadow + base
    ctx.fillStyle = 'rgba(70, 50, 55, 0.14)';
    ctx.beginPath();
    ctx.ellipse(0, s * 0.72, s * 0.82, s * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 2.2;
    roundRectPath(ctx, -s * 0.82, -s * 0.55, s * 1.64, s * 1.32, s * 0.42);
    ctx.fill();
    ctx.stroke();

    // Inner soft pad
    ctx.fillStyle = def.accent;
    ctx.beginPath();
    ctx.arc(0, s * 0.05, s * 0.62, 0, Math.PI * 2);
    ctx.fill();

    // Turret body
    ctx.save();
    if (tower.towerId === 'bottle' || tower.towerId === 'rocket') {
      ctx.rotate(tower.angle);
      ctx.translate(recoilOffset, 0);
    }

    if (tower.towerId === 'bottle') {
      ctx.fillStyle = def.color;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.6;
      roundRectPath(ctx, -s * 0.25, -s * 0.24, s * 0.92, s * 0.48, s * 0.22);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      drawHeart(ctx, -s * 0.02, 0.04 * s, s * 0.26);
      ctx.fill();
    } else if (tower.towerId === 'snow') {
      const rot = reducedMotion ? 0 : animTime * 0.8;
      ctx.rotate(rot);
      ctx.fillStyle = def.color;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.6;
      drawStar(ctx, 0, 0, 6, s * 0.62, s * 0.3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.18, 0, Math.PI * 2);
      ctx.fill();
    } else if (tower.towerId === 'sun') {
      const pulseR = s * (0.58 + (reducedMotion ? 0 : 0.04 * Math.sin(animTime * 4)));
      ctx.fillStyle = '#F5A623';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      drawStar(ctx, 0, 0, 10, pulseR * 1.12, pulseR * 0.72, animTime * 0.6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFF4B8';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.34, 0, Math.PI * 2);
      ctx.fill();
    } else if (tower.towerId === 'fan') {
      ctx.rotate(tower.spin);
      ctx.fillStyle = def.color;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.4;
      for (let b = 0; b < 4; b++) {
        ctx.save();
        ctx.rotate((b * Math.PI) / 2);
        ctx.beginPath();
        ctx.ellipse(s * 0.34, 0, s * 0.34, s * 0.17, 0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.16, 0, Math.PI * 2);
      ctx.fill();
    } else if (tower.towerId === 'rocket') {
      ctx.fillStyle = def.color;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(s * 0.78, 0);
      ctx.lineTo(-s * 0.38, -s * 0.38);
      ctx.lineTo(-s * 0.22, 0);
      ctx.lineTo(-s * 0.38, s * 0.38);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFD166';
      ctx.beginPath();
      ctx.arc(s * 0.15, 0, s * 0.14, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Level badge stars at bottom of pedestal
    for (let lv = 0; lv < tower.level; lv++) {
      const ox = (lv - (tower.level - 1) * 0.5) * s * 0.38;
      ctx.fillStyle = '#FFD166';
      ctx.strokeStyle = '#B7791F';
      ctx.lineWidth = 1;
      drawStar(ctx, ox, s * 0.66, 5, s * 0.16, s * 0.08);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawEnemy(enemy) {
    const { tileSize } = layout;
    const p = worldToPx(enemy.x, enemy.y);
    const r = enemy.def.radius * tileSize;
    const hop = reducedMotion ? 0 : Math.abs(Math.sin(animTime * 7 + enemy.bobPhase)) * r * 0.16;

    ctx.save();
    ctx.translate(p.x, p.y - hop);

    // Shadow
    ctx.fillStyle = 'rgba(70, 50, 55, 0.16)';
    ctx.beginPath();
    ctx.ellipse(0, hop + r * 0.88, r * 0.85, r * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();

    // Slow frost aura
    if (enemy.slowTimer > 0) {
      ctx.fillStyle = 'rgba(92, 184, 228, 0.28)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.24, 0, Math.PI * 2);
      ctx.fill();
    }

    // Body
    ctx.fillStyle = enemy.hitFlash > 0 ? '#FFFFFF' : enemy.def.color;
    ctx.strokeStyle = enemy.def.accent;
    ctx.lineWidth = 2;

    if (enemy.enemyId === 'speedy') {
      // Cute bunny ears
      ctx.beginPath();
      ctx.ellipse(-r * 0.35, -r * 0.9, r * 0.22, r * 0.48, -0.18, 0, Math.PI * 2);
      ctx.ellipse(r * 0.35, -r * 0.9, r * 0.22, r * 0.48, 0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (enemy.enemyId === 'boss') {
      // Little royal crown
      ctx.fillStyle = '#FFD166';
      ctx.strokeStyle = '#C68B17';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-r * 0.48, -r * 0.72);
      ctx.lineTo(-r * 0.56, -r * 1.22);
      ctx.lineTo(-r * 0.18, -r * 0.95);
      ctx.lineTo(0, -r * 1.32);
      ctx.lineTo(r * 0.18, -r * 0.95);
      ctx.lineTo(r * 0.56, -r * 1.22);
      ctx.lineTo(r * 0.48, -r * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (enemy.enemyId === 'shield') {
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.65, -Math.PI * 0.85, -Math.PI * 0.15);
      ctx.stroke();
    }

    // Cute eyes
    ctx.fillStyle = '#2B2327';
    ctx.beginPath();
    ctx.arc(-r * 0.3, -r * 0.08, Math.max(1.8, r * 0.12), 0, Math.PI * 2);
    ctx.arc(r * 0.3, -r * 0.08, Math.max(1.8, r * 0.12), 0, Math.PI * 2);
    ctx.fill();

    // Rosy cheeks
    ctx.fillStyle = 'rgba(242, 112, 126, 0.45)';
    ctx.beginPath();
    ctx.arc(-r * 0.48, r * 0.14, r * 0.14, 0, Math.PI * 2);
    ctx.arc(r * 0.48, r * 0.14, r * 0.14, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // HP bar if damaged or boss
    if (enemy.hp < enemy.maxHp || enemy.enemyId === 'boss') {
      const bw = Math.max(tileSize * 0.54, r * 2.0);
      const bh = enemy.enemyId === 'boss' ? 5.5 : 4;
      const bx = p.x - bw * 0.5;
      const by = p.y - hop - r * (enemy.enemyId === 'boss' ? 1.55 : 1.35);
      const ratio = clamp(enemy.hp / enemy.maxHp, 0, 1);

      ctx.fillStyle = 'rgba(28, 26, 30, 0.35)';
      roundRectPath(ctx, bx, by, bw, bh, 2.5);
      ctx.fill();

      ctx.fillStyle = enemy.slowTimer > 0 ? '#5CB8E4' : '#F2707E';
      roundRectPath(ctx, bx, by, bw * ratio, bh, 2.5);
      ctx.fill();
    }
  }

  function drawProjectile(p) {
    const { tileSize } = layout;
    const pos = worldToPx(p.x, p.y);
    ctx.save();
    ctx.translate(pos.x, pos.y);

    if (p.towerId === 'bottle') {
      ctx.fillStyle = p.color;
      drawHeart(ctx, 0, 0, tileSize * 0.14);
      ctx.fill();
    } else if (p.towerId === 'snow') {
      ctx.rotate(p.spin);
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 1.8;
      drawStar(ctx, 0, 0, 6, tileSize * 0.15, tileSize * 0.07);
      ctx.fill();
      ctx.stroke();
    } else if (p.towerId === 'fan') {
      ctx.rotate(p.spin * 1.4);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.2;
      drawStar(ctx, 0, 0, 4, tileSize * 0.22, tileSize * 0.07);
      ctx.fill();
      ctx.stroke();
    } else if (p.towerId === 'rocket') {
      ctx.rotate(p.spin * 0.4);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      drawStar(ctx, 0, 0, 5, tileSize * 0.18, tileSize * 0.09);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawEffects() {
    const { tileSize } = layout;
    for (const fx of effects) {
      const t = clamp(fx.life / fx.maxLife, 0, 1);
      const pos = worldToPx(fx.x, fx.y);

      if (fx.kind === 'sun_ring' || fx.kind === 'explosion') {
        const progress = 1 - t;
        const rPx = fx.maxR * tileSize * (0.2 + 0.8 * progress);
        ctx.save();
        ctx.globalAlpha = t * 0.72;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = fx.kind === 'sun_ring' ? 3.5 : 4.5;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, rPx, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = t * 0.16;
        ctx.fillStyle = fx.color;
        ctx.fill();
        ctx.restore();
      } else if (fx.kind === 'particle') {
        ctx.save();
        ctx.globalAlpha = t;
        ctx.fillStyle = fx.color;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, fx.r * (0.5 + 0.5 * t), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (fx.kind === 'text') {
        ctx.save();
        ctx.globalAlpha = Math.min(1, t * 1.4);
        ctx.font = `700 ${fx.size}px "Hiragino Maru Gothic ProN", "Nunito", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#FFFFFF';
        ctx.strokeText(fx.text, pos.x, pos.y);
        ctx.fillStyle = fx.color;
        ctx.fillText(fx.text, pos.x, pos.y);
        ctx.restore();
      }
    }
  }

  function drawSelectionAndFocus() {
    const { tileSize } = layout;

    if (selectedTile) {
      const tl = gridToPx(selectedTile.col, selectedTile.row);
      const cx = tl.x + tileSize * 0.5;
      const cy = tl.y + tileSize * 0.5;

      if (selectedTile.type === 'tower') {
        const tower = getTowerAt(selectedTile.col, selectedTile.row);
        if (tower) {
          const stats = getTowerStats(tower);
          const rangePx = stats.range * tileSize;
          ctx.save();
          ctx.fillStyle = 'rgba(242, 112, 126, 0.12)';
          ctx.strokeStyle = 'rgba(242, 112, 126, 0.72)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx, cy, rangePx, 0, Math.PI * 2);
          ctx.fill();
          ctx.setLineDash([6, 5]);
          ctx.stroke();
          ctx.restore();
        }
      }

      ctx.save();
      ctx.strokeStyle = '#F2707E';
      ctx.lineWidth = 2.5;
      ctx.fillStyle = 'rgba(242, 112, 126, 0.14)';
      roundRectPath(ctx, tl.x + 2, tl.y + 2, tileSize - 4, tileSize - 4, 8);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Focus Target Red Reticle
    if (focusTarget) {
      let fxPos = null;
      if (focusTarget.kind === 'prop') {
        const pr = props.find(p => p.id === focusTarget.id && p.hp > 0);
        if (pr) fxPos = worldToPx(pr.col + 0.5, pr.row + 0.5);
      } else if (focusTarget.kind === 'enemy') {
        const en = enemies.find(e => e.id === focusTarget.id && e.hp > 0);
        if (en) fxPos = worldToPx(en.x, en.y);
      }

      if (fxPos) {
        const pulse = reducedMotion ? 1 : 1 + 0.12 * Math.sin(animTime * 7);
        const r = tileSize * 0.36 * pulse;
        ctx.save();
        ctx.translate(fxPos.x, fxPos.y);
        ctx.rotate(reducedMotion ? 0 : animTime * 1.4);
        ctx.strokeStyle = '#FF3B5C';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();

        for (let a = 0; a < 4; a++) {
          ctx.save();
          ctx.rotate((a * Math.PI) / 2);
          ctx.beginPath();
          ctx.moveTo(r * 0.65, 0);
          ctx.lineTo(r * 1.28, 0);
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      } else {
        focusTarget = null;
      }
    }
  }

  function drawTetemaruGoal() {
    const { tileSize } = layout;
    const g = stage.goal;
    const center = worldToPx(g.col + 0.5, g.row + 0.5);

    // Determine Tetemaru reaction mode
    let mode = 'idle';
    const goalProg = stage.path.length - 1;
    const nearThreat = enemies.some(e => goalProg - e.progress <= 3.6);
    if (phase === 'victory') mode = 'celebrate';
    else if (tetemaruBonkTimer > 0) mode = 'bonk';
    else if (tetemaruWinkTimer > 0) mode = 'celebrate';
    else if (nearThreat || hp <= 4) mode = 'alert';

    const sizePx = tileSize * 1.32;
    const footY = center.y + tileSize * 0.28;
    tetemaruSprite.drawTo(ctx, center.x, footY, sizePx, {
      mode,
      time: animTime,
      winkTimer: tetemaruWinkTimer,
      reducedMotion,
    });

    // Subtle HP heart pill above Tetemaru during gameplay
    if (phase === 'playing') {
      const pillW = tileSize * 0.78;
      const pillH = 16;
      const px = center.x - pillW * 0.5;
      const py = center.y - tileSize * 0.72;
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.strokeStyle = hp <= 3 ? '#E63946' : '#F2707E';
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, px, py, pillW, pillH, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = hp <= 3 ? '#E63946' : '#F2707E';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`♥ ${hp}`, center.x, py + pillH * 0.5 + 0.5);
      ctx.restore();
    }
  }

  function drawWaveBanner() {
    if (!waveBanner) return;
    const alpha = Math.min(1, waveBanner.timer * 1.6, (waveBanner.maxTimer - waveBanner.timer) * 4 + 0.2);
    const cx = layout.boardX + layout.boardW * 0.5;
    const cy = layout.boardY + layout.boardH * 0.14;
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    const w = 180;
    const h = 34;
    ctx.fillStyle = waveBanner.isBoss ? '#FFE3E8' : '#FFFFFF';
    ctx.strokeStyle = waveBanner.isBoss ? '#E63946' : '#F2707E';
    ctx.lineWidth = 2;
    roundRectPath(ctx, cx - w * 0.5, cy - h * 0.5, w, h, 17);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = waveBanner.isBoss ? '#C92A37' : '#1C1A1E';
    ctx.font = 'bold 14px "Hiragino Maru Gothic ProN", "Nunito", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(waveBanner.text, cx, cy + 0.5);
    ctx.restore();
  }

  function drawGuidance() {
    if (phase !== 'playing' || guideStep === 'done') return;
    const { tileSize, boardX, boardW } = layout;

    if (guideStep === 'select_tile' && recommendedTile) {
      const { col, row } = recommendedTile;
      const tl = gridToPx(col, row);
      const pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(animTime * 4.5);

      // Pulsing coral highlight + dashed border
      ctx.save();
      ctx.fillStyle = `rgba(242, 112, 126, ${(0.14 + pulse * 0.14).toFixed(3)})`;
      ctx.strokeStyle = '#F2707E';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([6, 4]);
      roundRectPath(ctx, tl.x + 2, tl.y + 2, tileSize - 4, tileSize - 4, 10);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);

      // Floating bouncing pill "👆 ここをタップ！"
      const bob = reducedMotion ? 0 : Math.sin(animTime * 5) * 3.5;
      const pillW = Math.min(124, boardW - 12);
      const pillH = 26;
      const centerX = clamp(
        tl.x + tileSize * 0.5,
        boardX + pillW * 0.5 + 6,
        boardX + boardW - pillW * 0.5 - 6
      );
      const above = row > 1;
      const pillY = above
        ? tl.y - pillH - 6 + bob
        : tl.y + tileSize + 6 - bob;

      ctx.shadowColor = 'rgba(242, 112, 126, 0.28)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#F2707E';
      ctx.lineWidth = 2;
      roundRectPath(ctx, centerX - pillW * 0.5, pillY, pillW, pillH, 13);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.stroke();

      ctx.fillStyle = '#F2707E';
      ctx.font = 'bold 11px "Hiragino Maru Gothic ProN", "Nunito", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('👆 ここをタップ！', centerX, pillY + pillH * 0.5 + 0.5);
      ctx.restore();
    } else if (guideStep === 'build_tower' && selectedTile?.type === 'empty') {
      const cx = layout.boardX + (selectedTile.col + 0.5) * tileSize;
      const cy = layout.boardY + (selectedTile.row + 0.5) * tileSize;
      const previewRange = 2.4 * tileSize;
      ctx.save();
      ctx.fillStyle = 'rgba(242, 112, 126, 0.09)';
      ctx.strokeStyle = 'rgba(242, 112, 126, 0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, previewRange, 0, Math.PI * 2);
      ctx.fill();
      ctx.setLineDash([6, 5]);
      ctx.stroke();
      ctx.restore();
    } else if (guideStep === 'prop_tip' && recommendedProp) {
      const pr = props.find(p => p.id === recommendedProp.id && p.hp > 0);
      if (pr) {
        const center = worldToPx(pr.col + 0.5, pr.row + 0.5);
        const pulse = reducedMotion ? 1 : 1 + 0.1 * Math.sin(animTime * 5);
        const r = tileSize * 0.48 * pulse;
        ctx.save();
        ctx.strokeStyle = '#FFB703';
        ctx.lineWidth = 2.8;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(center.x, center.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(242, 112, 126, 0.75)';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(center.x, center.y, r * 1.15, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  function render() {
    if (disposed || !stage) return;
    ctx.setTransform(layout.dpr, 0, 0, layout.dpr, 0, 0);
    ctx.clearRect(0, 0, layout.cssW, layout.cssH);

    drawBoardBackground();

    // Sort props, towers, enemies for clean vertical layering
    for (const pr of props) drawProp(pr);
    for (const tw of towers) drawTower(tw);
    const sortedEnemies = enemies.slice().sort((a, b) => a.y - b.y);
    for (const en of sortedEnemies) drawEnemy(en);

    drawTetemaruGoal();
    for (const pj of projectiles) drawProjectile(pj);
    drawEffects();
    drawSelectionAndFocus();
    drawGuidance();
    drawWaveBanner();
  }

  // ---------------- Pointer Input ----------------

  function handlePointerDown(ev) {
    if (disposed || !stage) return;
    if (ev.button !== undefined && ev.button !== 0) return;
    if (phase !== 'playing') return;

    sound?.unlock?.();
    const rect = canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    const wx = (x - layout.boardX) / layout.tileSize;
    const wy = (y - layout.boardY) / layout.tileSize;

    // 1. Check enemy tap first (focus target toggle)
    let tappedEnemy = null;
    let bestEnemyDist = Infinity;
    for (const e of enemies) {
      if (e.hp <= 0) continue;
      const dist = Math.hypot(e.x - wx, e.y - wy);
      if (dist <= Math.max(0.38, e.def.radius + 0.14) && dist < bestEnemyDist) {
        bestEnemyDist = dist;
        tappedEnemy = e;
      }
    }
    if (tappedEnemy) {
      selectedTile = null;
      if (focusTarget?.kind === 'enemy' && focusTarget.id === tappedEnemy.id) {
        focusTarget = null;
        emitSelection(null);
      } else {
        focusTarget = { kind: 'enemy', id: tappedEnemy.id };
        emitSelection({ type: 'enemy', enemy: { ...tappedEnemy }, focused: true });
      }
      sound?.playButton?.();
      emitState();
      return;
    }

    // 2. Grid cell lookup
    const col = Math.floor(wx);
    const row = Math.floor(wy);
    if (col < 0 || col >= GRID_COLS || row < 0 || row >= GRID_ROWS) {
      clearSelection();
      emitState();
      return;
    }

    const cell = grid[row][col];
    if (cell === 'goal') {
      tetemaruWinkTimer = 1.1;
      addBurstParticles(col + 0.5, row + 0.35, '#F2707E', 8, 1.6);
      sound?.playButton?.();
      clearSelection();
      emitState();
      return;
    }

    if (cell === 'tower') {
      const tower = getTowerAt(col, row);
      if (tower) {
        if (guideStep === 'prop_tip') {
          guideStep = 'done';
          guidePropTimer = 0;
        }
        selectedTile = { type: 'tower', col, row };
        emitSelection(buildTowerSelectPayload(tower));
        sound?.playButton?.();
        emitState();
      }
      return;
    }

    if (cell === 'prop') {
      const prop = getPropAt(col, row);
      if (prop) {
        if (guideStep === 'prop_tip') {
          guideStep = 'done';
          guidePropTimer = 0;
        }
        selectedTile = null;
        if (focusTarget?.kind === 'prop' && focusTarget.id === prop.id) {
          focusTarget = null;
          emitSelection(null);
        } else {
          focusTarget = { kind: 'prop', id: prop.id };
          emitSelection({ type: 'prop', col, row, prop: { ...prop }, focused: true });
        }
        sound?.playButton?.();
        emitState();
      }
      return;
    }

    if (cell === 'empty') {
      selectedTile = { type: 'empty', col, row };
      if (guideStep === 'select_tile' && towers.length === 0) {
        guideStep = 'build_tower';
      }
      emitSelection({ type: 'empty', col, row });
      sound?.playButton?.();
      emitState();
      return;
    }

    clearSelection();
    emitState();
  }

  // ---------------- Resize & Loop ----------------

  function updateLayout() {
    if (disposed) return;
    const host = canvas.parentElement || canvas;
    const rect = host.getBoundingClientRect();
    const cssW = Math.max(200, Math.floor(rect.width || canvas.clientWidth || 390));
    const cssH = Math.max(240, Math.floor(rect.height || canvas.clientHeight || 500));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const padX = 8;
    const padY = 10;
    const tileSize = Math.max(
      24,
      Math.floor(Math.min((cssW - padX * 2) / GRID_COLS, (cssH - padY * 2) / GRID_ROWS))
    );
    const boardW = tileSize * GRID_COLS;
    const boardH = tileSize * GRID_ROWS;
    const boardX = Math.floor((cssW - boardW) * 0.5);
    const boardY = Math.floor((cssH - boardH) * 0.5);

    layout.cssW = cssW;
    layout.cssH = cssH;
    layout.dpr = dpr;
    layout.tileSize = tileSize;
    layout.boardW = boardW;
    layout.boardH = boardH;
    layout.boardX = boardX;
    layout.boardY = boardY;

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

  function tick(nowMs) {
    if (disposed) return;
    if (!lastTimeMs) lastTimeMs = nowMs;
    const rawDt = Math.min(0.05, Math.max(0, (nowMs - lastTimeMs) / 1000));
    lastTimeMs = nowMs;
    updateClock();

    if (!paused) {
      const simDt = rawDt * (phase === 'playing' ? speed : 1);
      animTime += rawDt;
      updateSimulation(simDt, rawDt);
    }

    render();
    rafId = requestAnimationFrame(tick);
  }

  loadStage(initialStage || generateStage());
  updateLayout();
  rafId = requestAnimationFrame(tick);

  return {
    start,
    loadStage,
    buildTower,
    upgradeTower,
    sellTower,
    callNextWaveEarly,
    applyUpgradeCard,
    setSpeed,
    setPaused,
    clearSelection,
    dismissGuide,
    getSnapshot,
    destroy() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', onWindowResize);
      canvas.removeEventListener('pointerdown', handlePointerDown);
      tetemaruSprite.dispose();
    },
  };
}
