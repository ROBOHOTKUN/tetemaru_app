export const MAX_RUN_SEC = 180;
export const MAX_TURNS = 10;
export const BOARD_COLS = 7;
export const BOARD_ROWS = 8;

export const BLOCK_PALETTE = ['#FF7B89', '#FFB74D', '#8ED3FF', '#B89BFF', '#70CE95'];

export const STAGE_RULES = [
  {
    id: 'extra_balls',
    name: 'スター増量',
    icon: '⭐',
    desc: 'はじめのボール数 +2 でスタート！',
    effect: { startBallBonus: 2 },
  },
  {
    id: 'bomb_party',
    name: 'ボムまつり',
    icon: '💥',
    desc: 'ボムが増えやすく爆発ダメージ 1.5倍！',
    effect: { bombRateMult: 2.2, bombDmgMult: 1.5 },
  },
  {
    id: 'laser_party',
    name: 'レーザー日和',
    icon: '⚡',
    desc: 'たて・よこレーザーがたっぷり登場！',
    effect: { laserRateMult: 2.2 },
  },
  {
    id: 'combo_fever',
    name: 'コンボフィーバー',
    icon: '🎯',
    desc: 'たくさん当てた時のコンボ点 1.4倍！',
    effect: { comboBonusMult: 1.4 },
  },
];

export const SKILLS = [
  {
    id: 'double_dmg',
    name: 'レインボー強化',
    icon: '🌈',
    desc: 'このターンの攻撃力が 2倍になる！',
    uses: 2,
  },
  {
    id: 'bottom_blast',
    name: 'した段ぜんぶ砲',
    icon: '💥',
    desc: 'いちばん下の段のブロックを一撃で壊す！',
    uses: 2,
  },
  {
    id: 'add_balls',
    name: 'ボール +3',
    icon: '➕',
    desc: 'このターンから発射ボールが +3個！',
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
 * Roll a randomized run setup (rule + skill + seed) for Tetemaru Hoshi Bounce.
 */
export function rollBounceSetup(seed) {
  const rng = createRng(seed);
  const rule = rng.pick(STAGE_RULES);
  const skill = rng.pick(SKILLS);
  const skillUses = skill.uses;
  const rewardLevel = new URLSearchParams(location.search).get('level');
  const baseBalls = rewardLevel === 'easy' ? 8 : rewardLevel === 'hard' ? 4 : 6;
  const startBalls = baseBalls + (rule.effect.startBallBonus || 0);

  return {
    seed: rng.seed,
    rule,
    skill,
    skillUses,
    startBalls,
  };
}

/**
 * Generate one row of blocks, bombs, lasers, and +1 ball pickups for `turnNum`.
 */
export function generateRow(rng, turnNum = 1, rule = null) {
  const rand = typeof rng === 'function' ? rng : createRng(rng);
  const randInt = (min, max) => Math.floor(rand() * (max - min + 1)) + min;
  const shuffle = arr => {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const turn = Math.max(1, Math.min(MAX_TURNS, Number(turnNum) || 1));
  const effect = rule?.effect || {};
  const cols = shuffle(Array.from({ length: BOARD_COLS }, (_, i) => i));
  const items = [];

  const blockCount = randInt(2, 5);
  const minHp = Math.max(2, Math.round(turn * 1.35 + 1));
  const maxHp = Math.max(minHp + 2, Math.round(turn * 2.15 + 3));

  for (let i = 0; i < blockCount; i++) {
    const col = cols.pop();
    const hp = randInt(minHp, maxHp);
    const color = BLOCK_PALETTE[(col + turn + i) % BLOCK_PALETTE.length];
    items.push({
      col,
      kind: 'block',
      hp,
      maxHp: hp,
      color,
    });
  }

  // Guaranteed +1 ball pickup on Turns 1..8
  if (turn <= 8 && cols.length > 0) {
    const col = cols.pop();
    items.push({
      col,
      kind: 'plus_ball',
      hp: 1,
      maxHp: 1,
      color: '#FFD24C',
    });
  }

  // Periodic bomb & laser specials scaled by stage rule
  const bombChance = Math.min(0.68, 0.24 * (effect.bombRateMult || 1));
  const laserChance = Math.min(0.68, 0.28 * (effect.laserRateMult || 1));

  if (cols.length > 0 && rand() < bombChance) {
    const col = cols.pop();
    const bombHp = Math.max(2, Math.round(minHp * 0.7));
    items.push({
      col,
      kind: 'bomb',
      hp: bombHp,
      maxHp: bombHp,
      color: '#FF7066',
    });
  }

  if (cols.length > 0 && rand() < laserChance) {
    const col = cols.pop();
    const laserKind = rand() < 0.5 ? 'laser_h' : 'laser_v';
    items.push({
      col,
      kind: laserKind,
      hp: 1,
      maxHp: 1,
      color: laserKind === 'laser_h' ? '#6CC8FF' : '#B89BFF',
    });
  }

  items.sort((a, b) => a.col - b.col);
  return items;
}
