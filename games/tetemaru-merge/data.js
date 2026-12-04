export const MAX_RUN_SEC = 180;

export const TIERS = [
  { tier: 0, name: 'こんぺいとう', r: 15, score: 2, color: '#8DE0C4', accent: '#FFF6A6', emoji: '🍬' },
  { tier: 1, name: 'いちご', r: 20, score: 6, color: '#FF7B89', accent: '#62C46F', emoji: '🍓' },
  { tier: 2, name: 'マカロン', r: 26, score: 12, color: '#C5A3FF', accent: '#FFF0FA', emoji: '🟣' },
  { tier: 3, name: 'プリン', r: 32, score: 20, color: '#FFD460', accent: '#9B5E3A', emoji: '🍮' },
  { tier: 4, name: 'ドーナツ', r: 39, score: 32, color: '#FF9EBB', accent: '#F2C083', emoji: '🍩' },
  { tier: 5, name: 'カップケーキ', r: 46, score: 48, color: '#FFE0B5', accent: '#F2707E', emoji: '🧁' },
  { tier: 6, name: 'ほしケーキ', r: 54, score: 70, color: '#8ED3FF', accent: '#FFC531', emoji: '🎂' },
  { tier: 7, name: 'ててまる玉', r: 63, score: 100, color: '#F79AA8', accent: '#FFF7F3', emoji: '🩷' },
  { tier: 8, name: 'きんててまる', r: 74, score: 250, color: '#FFD24C', accent: '#FFF9D6', emoji: '👑' },
];

export const LUCKY_ITEMS = [
  {
    id: 'rainbow',
    name: 'にじいろボール',
    icon: '🌈',
    desc: 'つぎの玉がどの玉ともくっつく虹玉にへんしん！',
    uses: 2,
  },
  {
    id: 'shake',
    name: 'ふわふわシェイク',
    icon: '✨',
    desc: 'ビンをやさしくゆらして玉のすきまをうめるよ！',
    uses: 2,
  },
  {
    id: 'clear_tiny',
    name: 'ちび玉おそうじ',
    icon: '🪄',
    desc: 'こんぺいとう・いちごをぜんぶ消してスコアGET！',
    uses: 2,
  },
];

export const STAGE_MOODS = [
  {
    id: 'combo_up',
    name: 'いちごフィーバー',
    icon: '🍓',
    desc: 'レンサ時のスコアが 1.4倍になる！',
    effect: { comboMult: 1.4 },
  },
  {
    id: 'extra_item',
    name: 'ラッキー増量',
    icon: '🍀',
    desc: 'おたすけアイテムの使用回数が +1！',
    effect: { extraUses: 1 },
  },
  {
    id: 'soft_gravity',
    name: 'ふわふわ重力',
    icon: '☁️',
    desc: '玉がふんわり落ちて跳ねやすくなる！',
    effect: { gravityMult: 0.78, restitutionBonus: 0.08 },
  },
  {
    id: 'big_start',
    name: 'おおきめドロップ',
    icon: '🎀',
    desc: 'プリンまでの少し大きめ玉も落ちてくる！',
    effect: { maxDropTier: 3 },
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

function createRng(seed) {
  let state = hashSeed(seed);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Roll a randomized run setup (mood + lucky item + seed) for Tetemaru Gyutto Merge.
 */
export function rollRunSetup(seed) {
  const normalizedSeed =
    seed === undefined || seed === null || seed === '' ? generateSeedString() : seed;
  const rng = createRng(normalizedSeed);
  const mood = STAGE_MOODS[Math.floor(rng() * STAGE_MOODS.length)];
  const item = LUCKY_ITEMS[Math.floor(rng() * LUCKY_ITEMS.length)];
  const itemUses = item.uses + (mood.effect.extraUses || 0);

  return {
    seed: normalizedSeed,
    mood,
    item,
    itemUses,
  };
}
