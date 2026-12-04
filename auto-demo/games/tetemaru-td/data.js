export const GRID_COLS = 7;
export const GRID_ROWS = 9;

export const THEMES = [
  {
    id: 'meadow',
    name: 'そうげんのおにわ',
    emoji: '🌿',
    tileA: '#EFF8E8',
    tileB: '#E2F2D6',
    pathColor: '#FBEBD6',
    pathBorder: '#E5CAA8',
    pathDash: '#F0D9BC',
    accent: '#7EC87E',
    propTint: '#A5D6A7',
  },
  {
    id: 'bakery',
    name: 'スイーツのまち',
    emoji: '🍰',
    tileA: '#FFF3F5',
    tileB: '#FCE6EB',
    pathColor: '#FFF0D9',
    pathBorder: '#E8C5A0',
    pathDash: '#F5D8B8',
    accent: '#F2707E',
    propTint: '#F8BBD0',
  },
  {
    id: 'sky',
    name: 'そらのくも',
    emoji: '☁️',
    tileA: '#EEF7FF',
    tileB: '#E0F0FE',
    pathColor: '#FFFFFF',
    pathBorder: '#BFDDF6',
    pathDash: '#D9ECFC',
    accent: '#64B5F6',
    propTint: '#B3E5FC',
  },
  {
    id: 'sunset',
    name: 'ゆうやけおか',
    emoji: '🌇',
    tileA: '#FFF4E8',
    tileB: '#FFE8D6',
    pathColor: '#FDE2E4',
    pathBorder: '#E8B4BC',
    pathDash: '#F4C9D0',
    accent: '#FF9E7D',
    propTint: '#FFCCBC',
  },
];

export const TOWERS = [
  {
    id: 'bottle',
    name: 'ハート砲',
    icon: '💗',
    shortDesc: 'はやうち単体ショット',
    color: '#F2707E',
    accent: '#FFD1DA',
    levels: [
      { cost: 100, damage: 18, range: 2.4, rate: 2.2, projSpeed: 9.5 },
      { cost: 140, damage: 34, range: 2.7, rate: 2.6, projSpeed: 10.5 },
      { cost: 200, damage: 62, range: 3.1, rate: 3.1, projSpeed: 11.5 },
    ],
  },
  {
    id: 'snow',
    name: 'こおりスター',
    icon: '❄️',
    shortDesc: 'あいてをスローにする',
    color: '#5CB8E4',
    accent: '#D6F3FF',
    levels: [
      { cost: 120, damage: 14, range: 2.3, rate: 1.3, slow: 0.35, slowDur: 2.0, projSpeed: 8.2 },
      { cost: 160, damage: 26, range: 2.6, rate: 1.5, slow: 0.45, slowDur: 2.4, projSpeed: 9.0 },
      { cost: 220, damage: 44, range: 2.9, rate: 1.75, slow: 0.55, slowDur: 2.8, projSpeed: 9.8 },
    ],
  },
  {
    id: 'sun',
    name: 'ひまわりリング',
    icon: '🌻',
    shortDesc: 'まわりの敵とおじゃま物を一斉攻撃',
    color: '#F5A623',
    accent: '#FFF2B2',
    levels: [
      { cost: 160, damage: 22, range: 2.1, rate: 0.95, splash: 2.1 },
      { cost: 210, damage: 40, range: 2.35, rate: 1.1, splash: 2.35 },
      { cost: 280, damage: 70, range: 2.65, rate: 1.25, splash: 2.65 },
    ],
  },
  {
    id: 'fan',
    name: 'ぐるぐる風車',
    icon: '🌀',
    shortDesc: 'まっすぐ貫通する風の刃',
    color: '#5CC9A7',
    accent: '#D4F8EC',
    levels: [
      { cost: 160, damage: 24, range: 2.7, rate: 1.15, pierce: 4, projSpeed: 7.2 },
      { cost: 210, damage: 44, range: 3.1, rate: 1.35, pierce: 6, projSpeed: 8.0 },
      { cost: 280, damage: 76, range: 3.5, rate: 1.55, pierce: 9, projSpeed: 9.0 },
    ],
  },
  {
    id: 'rocket',
    name: 'ほしロケット',
    icon: '🚀',
    shortDesc: 'とおくからドカンと範囲爆撃',
    color: '#9B72CF',
    accent: '#EDE0FF',
    levels: [
      { cost: 200, damage: 48, range: 3.2, rate: 0.72, splash: 1.15, projSpeed: 6.5 },
      { cost: 260, damage: 88, range: 3.5, rate: 0.85, splash: 1.35, projSpeed: 7.2 },
      { cost: 340, damage: 155, range: 3.8, rate: 1.0, splash: 1.6, projSpeed: 8.0 },
    ],
  },
];

export const ENEMIES = [
  {
    id: 'puff',
    name: 'もこもこ',
    hp: 55,
    speed: 1.35,
    reward: 12,
    radius: 0.26,
    color: '#FFD6E0',
    accent: '#F2707E',
    damageToGoal: 1,
  },
  {
    id: 'speedy',
    name: 'ぴょんぴょん',
    hp: 42,
    speed: 2.25,
    reward: 14,
    radius: 0.22,
    color: '#FFF0A8',
    accent: '#F4A261',
    damageToGoal: 1,
  },
  {
    id: 'tank',
    name: 'どっしり',
    hp: 185,
    speed: 0.88,
    reward: 22,
    radius: 0.34,
    color: '#C8B6FF',
    accent: '#7B61FF',
    damageToGoal: 2,
  },
  {
    id: 'split',
    name: 'ふたごちゃん',
    hp: 115,
    speed: 1.25,
    reward: 16,
    radius: 0.3,
    color: '#B8F2E6',
    accent: '#48BFE3',
    splitsInto: { enemyId: 'puff', count: 2 },
    damageToGoal: 1,
  },
  {
    id: 'shield',
    name: 'キャンディ甲羅',
    hp: 265,
    speed: 1.0,
    reward: 28,
    radius: 0.33,
    color: '#BDE0FE',
    accent: '#4A90E2',
    damageToGoal: 2,
  },
  {
    id: 'boss',
    name: 'おおきな王様',
    hp: 950,
    speed: 0.72,
    reward: 120,
    radius: 0.42,
    color: '#FFCAD4',
    accent: '#E63946',
    damageToGoal: 4,
  },
];

export const MODIFIERS = [
  {
    id: 'rich',
    name: '💰 おこづかい増量',
    desc: '初期コイン +80G でスタート！',
    effect: { startGoldBonus: 80 },
  },
  {
    id: 'treasure_boost',
    name: '✨ お宝1.6倍',
    desc: 'おじゃま物＆宝箱の報酬が 1.6倍！',
    effect: { propRewardMult: 1.6 },
  },
  {
    id: 'sun_boost',
    name: '🌻 ひまわり日和',
    desc: 'ひまわりリングの攻撃力 +25%！',
    effect: { towerId: 'sun', damageMult: 1.25 },
  },
  {
    id: 'chill_boost',
    name: '❄️ ひんやり風',
    desc: 'こおりスターの減速効果・時間 +30%！',
    effect: { towerId: 'snow', slowMult: 1.3, slowDurMult: 1.3 },
  },
  {
    id: 'fast_wave',
    name: '💨 かけあし行進',
    desc: '敵のスピード +12% / 撃破コイン +20%！',
    effect: { enemySpeedMult: 1.12, enemyRewardMult: 1.2 },
  },
];

export function createDefaultPerks() {
  return {
    damageMult: 1,
    rangeBonus: 0,
    rateMult: 1,
    propDamageMult: 1,
    slowBonus: 0,
    slowDurMult: 1,
    sellRate: 0.7,
    goldBonusMult: 1,
    healAmount: 0,
  };
}

export const UPGRADE_CARDS = [
  {
    id: 'atk_up',
    name: 'パワーアップ',
    icon: '⚔️',
    desc: '全タワーの攻撃力 +20%',
    apply(perks) {
      perks.damageMult *= 1.2;
    },
  },
  {
    id: 'range_up',
    name: 'とおくまで届く',
    icon: '🔭',
    desc: '全タワーの射程 +0.4マス',
    apply(perks) {
      perks.rangeBonus += 0.4;
    },
  },
  {
    id: 'prop_buster',
    name: 'おじゃま破壊王',
    icon: '🪓',
    desc: 'おじゃま物へのダメージ +60%',
    apply(perks) {
      perks.propDamageMult *= 1.6;
    },
  },
  {
    id: 'tetemaru_heal',
    name: 'ててまる回復',
    icon: '💖',
    desc: 'ててまるのハートを +3 回復（上限10）',
    apply(perks) {
      perks.healAmount += 3;
    },
  },
  {
    id: 'slow_master',
    name: 'ひんやり名人',
    icon: '❄️',
    desc: '減速の強さ +15% & 時間 +35%',
    apply(perks) {
      perks.slowBonus += 0.15;
      perks.slowDurMult *= 1.35;
    },
  },
  {
    id: 'sell_100',
    name: 'まるごと返金',
    icon: '💎',
    desc: 'タワー売却時の還元率が 100% に！',
    apply(perks) {
      perks.sellRate = 1.0;
    },
  },
  {
    id: 'rate_up',
    name: 'はやうち名手',
    icon: '⚡',
    desc: '全タワーの攻撃速度 +20%',
    apply(perks) {
      perks.rateMult *= 1.2;
    },
  },
  {
    id: 'gold_bonus',
    name: 'きんかザクザク',
    icon: '🪙',
    desc: '敵＆おじゃま物のコイン +25%',
    apply(perks) {
      perks.goldBonusMult *= 1.25;
    },
  },
];

export const PROP_TYPES = [
  { id: 'bush', name: 'ふわふわ茂み', hp: 90, reward: 22, kind: 'nature' },
  { id: 'cake', name: 'いちごケーキ', hp: 130, reward: 32, kind: 'sweet' },
  { id: 'gift', name: 'リボン箱', hp: 150, reward: 40, kind: 'treasure' },
  { id: 'star_rock', name: 'ほしのかけら', hp: 210, reward: 52, kind: 'mineral' },
  { id: 'mushroom', name: 'ドットきのこ', hp: 110, reward: 26, kind: 'nature' },
  { id: 'teacup', name: 'ティーカップ', hp: 170, reward: 45, kind: 'sweet' },
];

export const THEME_BY_ID = Object.fromEntries(THEMES.map(item => [item.id, item]));
export const TOWER_BY_ID = Object.fromEntries(TOWERS.map(item => [item.id, item]));
export const ENEMY_BY_ID = Object.fromEntries(ENEMIES.map(item => [item.id, item]));
export const MODIFIER_BY_ID = Object.fromEntries(MODIFIERS.map(item => [item.id, item]));
export const UPGRADE_CARD_BY_ID = Object.fromEntries(UPGRADE_CARDS.map(item => [item.id, item]));
export const PROP_TYPE_BY_ID = Object.fromEntries(PROP_TYPES.map(item => [item.id, item]));
