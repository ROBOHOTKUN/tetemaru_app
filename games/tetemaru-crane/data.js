export const MAX_RUN_SEC = 180;
export const BASE_PLAYS = 5;

export const PRIZE_TYPES = [
  { id: 'candy', name: 'キャンディ', r: 17, weight: 0.7, score: 40, color: '#8DE0C4', accent: '#FFF6A6', emoji: '🍬' },
  { id: 'berry', name: 'いちごケーキ', r: 20, weight: 0.85, score: 60, color: '#FF8A98', accent: '#FFF7F3', emoji: '🍰' },
  { id: 'star_orb', name: 'ほし玉', r: 21, weight: 0.9, score: 80, color: '#8ED3FF', accent: '#FFC531', emoji: '⭐' },
  { id: 'macaron', name: 'マカロン', r: 19, weight: 0.8, score: 70, color: '#C5A3FF', accent: '#FFF0FA', emoji: '🟣' },
  { id: 'mystery', name: '金カプセル', r: 22, weight: 1.0, score: 120, color: '#FFD24C', accent: '#FFF9D6', emoji: '🥚', isMystery: true },
  { id: 'plush_pink', name: 'ミニててまる', r: 25, weight: 1.15, score: 180, color: '#F79AA8', accent: '#FFF7F3', emoji: '🩷' },
  { id: 'plush_gold', name: '王冠ててまる', r: 27, weight: 1.25, score: 260, color: '#FFCA4B', accent: '#FFF6CC', emoji: '👑' },
];

export const PRIZE_TYPE_BY_ID = Object.fromEntries(PRIZE_TYPES.map(item => [item.id, item]));

export const MACHINE_RULES = [
  {
    id: 'strong_arm',
    name: 'アームつよめ',
    icon: '💪',
    desc: 'アームのつかむ力がしっかりアップ！',
    effect: { gripBonus: 0.22 },
  },
  {
    id: 'gold_rush',
    name: '金カプセル増量',
    icon: '🥚',
    desc: '金カプセルが +2個 多く入ってる！',
    effect: { extraMystery: 2 },
  },
  {
    id: 'bonus_score',
    name: 'ごほうび1.5倍',
    icon: '🎁',
    desc: 'ゲットした景品のスコアが 1.5倍！',
    effect: { scoreMult: 1.5 },
  },
  {
    id: 'speed_arm',
    name: 'ラッキー6回',
    icon: '⚡',
    desc: 'プレイ回数 +1回＆クレーン移動が速い！',
    effect: { extraPlays: 1, craneSpeedMult: 1.25 },
  },
];

export const CRANE_POWERS = [
  {
    id: 'super_grip',
    name: 'ぎゅっと強化',
    icon: '💪',
    desc: 'つぎの1回、アームがガッチリ離さない！',
    uses: 2,
  },
  {
    id: 'wide_claw',
    name: 'マグネット拡張',
    icon: '🧲',
    desc: 'つぎの1回、つめが大きく開いて吸いよせる！',
    uses: 2,
  },
  {
    id: 'pile_bounce',
    name: '景品シャッフル',
    icon: '🔀',
    desc: '景品の山をポンッと跳ねて取りやすくする！',
    uses: 2,
  },
];

const SEED_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function generateSeedString() {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += SEED_CHARS[Math.floor(Math.random() * SEED_CHARS.length)];
  }
  return out;
}

function hashSeed(seed) {
  const str = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0 || 0x9e3779b9;
}

/**
 * Create a deterministic seeded PRNG with helper methods.
 */
export function createRng(seed) {
  const normalizedSeed =
    seed === undefined || seed === null || seed === '' ? generateSeedString() : seed;
  let state = hashSeed(normalizedSeed);

  function rng() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  rng.seed = normalizedSeed;
  rng.int = (min, max) => Math.floor(rng() * (max - min + 1)) + min;
  rng.float = (min, max) => min + rng() * (max - min);
  rng.pick = arr => arr[Math.floor(rng() * arr.length)];
  rng.shuffle = arr => {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  return rng;
}

/**
 * Roll a randomized crane machine setup (rule + power + seed).
 */
export function rollCraneSetup(seed) {
  const rng = createRng(seed);
  const rule = rng.pick(MACHINE_RULES);
  const power = rng.pick(CRANE_POWERS);
  const powerUses = power.uses;
  const totalPlays = BASE_PLAYS + (rule.effect.extraPlays || 0);

  return {
    seed: rng.seed,
    rule,
    power,
    powerUses,
    totalPlays,
  };
}

/**
 * Generate 13..16 non-overlapping prize objects inside the prize zone (x: 132..330, y: 210..385).
 */
export function generatePrizePile(rng, rule = null) {
  const rand = typeof rng === 'function' ? rng : createRng(rng);
  const randFloat = (min, max) => min + rand() * (max - min);
  const randInt = (min, max) => Math.floor(rand() * (max - min + 1)) + min;
  const shuffle = arr => {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const extraMystery = rule?.effect?.extraMystery || 0;
  const mysteryCount = 2 + extraMystery;
  const totalCount = Math.max(13, Math.min(16, randInt(13, 14) + (extraMystery > 0 ? 2 : 0)));

  const typeIds = ['plush_pink', 'plush_gold'];
  for (let i = 0; i < mysteryCount; i++) {
    typeIds.push('mystery');
  }

  const fillerPool = ['candy', 'berry', 'star_orb', 'macaron', 'candy', 'berry', 'star_orb', 'macaron', 'plush_pink'];
  while (typeIds.length < totalCount) {
    typeIds.push(fillerPool[Math.floor(rand() * fillerPool.length)]);
  }

  const orderedTypes = shuffle(typeIds);
  const prizes = [];

  const MIN_X = 132;
  const MAX_X = 330;
  const MIN_Y = 210;
  const MAX_Y = 385;

  for (let i = 0; i < orderedTypes.length; i++) {
    const def = PRIZE_TYPE_BY_ID[orderedTypes[i]];
    let bestX = randFloat(MIN_X, MAX_X);
    let bestY = randFloat(MIN_Y + 35, MAX_Y);
    let bestOverlap = Infinity;

    for (let attempt = 0; attempt < 28; attempt++) {
      const cx = randFloat(MIN_X, MAX_X);
      // Bias heavier/larger prizes slightly lower, lighter ones higher
      const cy = randFloat(MIN_Y + (i < 5 ? 40 : 0), MAX_Y);
      let overlap = 0;
      for (const other of prizes) {
        const dist = Math.hypot(cx - other.x, cy - other.y);
        const minDist = def.r + other.r + 1.5;
        if (dist < minDist) {
          overlap += minDist - dist;
        }
      }
      if (overlap < bestOverlap) {
        bestOverlap = overlap;
        bestX = cx;
        bestY = cy;
        if (overlap <= 0.5) break;
      }
    }

    prizes.push({
      id: `prize_${i + 1}`,
      typeId: def.id,
      name: def.name,
      emoji: def.emoji,
      r: def.r,
      weight: def.weight,
      score: def.score,
      color: def.color,
      accent: def.accent,
      isMystery: Boolean(def.isMystery),
      x: bestX,
      y: bestY,
    });
  }

  // Gentle relaxation pass to eliminate any remaining initial overlap
  for (let iter = 0; iter < 36; iter++) {
    for (let i = 0; i < prizes.length; i++) {
      for (let j = i + 1; j < prizes.length; j++) {
        const a = prizes[i];
        const b = prizes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        const minDist = a.r + b.r + 1;
        if (dist < minDist) {
          if (dist < 0.001) {
            dx = 1;
            dy = 0;
            dist = 1;
          }
          const push = (minDist - dist) * 0.5;
          const nx = dx / dist;
          const ny = dy / dist;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
        }
      }
    }
    for (const p of prizes) {
      p.x = Math.max(MIN_X, Math.min(MAX_X, p.x));
      p.y = Math.max(MIN_Y, Math.min(MAX_Y, p.y));
    }
  }

  return prizes;
}

/**
 * Roll a surprise reward when opening a mystery gold capsule.
 */
export function rollMysteryReward(rng) {
  const rand = typeof rng === 'function' ? rng : createRng(rng);
  const roll = rand();
  if (roll < 0.32) {
    return {
      kind: 'extra_play',
      label: '+1 プレイ券！',
      bonusScore: 80,
      extraPlays: 1,
    };
  }
  const bonusScore = roll < 0.72 ? 150 : 220;
  return {
    kind: 'coins',
    label: `ボーナス +${bonusScore}点！`,
    bonusScore,
    extraPlays: 0,
  };
}
