import {
  GRID_COLS,
  GRID_ROWS,
  THEMES,
  TOWERS,
  MODIFIERS,
  UPGRADE_CARDS,
  PROP_TYPES,
} from './data.js';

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

const DIRS = [
  { dc: 1, dr: 0 },
  { dc: -1, dr: 0 },
  { dc: 0, dr: 1 },
  { dc: 0, dr: -1 },
];

function inBounds(col, row) {
  return col >= 0 && col < GRID_COLS && row >= 0 && row < GRID_ROWS;
}

function keyOf(col, row) {
  return `${col},${row}`;
}

function countTurns(path) {
  let turns = 0;
  for (let i = 2; i < path.length; i++) {
    const dx1 = path[i - 1].col - path[i - 2].col;
    const dy1 = path[i - 1].row - path[i - 2].row;
    const dx2 = path[i].col - path[i - 1].col;
    const dy2 = path[i].row - path[i - 1].row;
    if (dx1 !== dx2 || dy1 !== dy2) turns++;
  }
  return turns;
}

function countAdjacentBuildable(path) {
  const pathSet = new Set(path.map(p => keyOf(p.col, p.row)));
  const adjSet = new Set();
  for (const p of path) {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dc === 0 && dr === 0) continue;
        const nc = p.col + dc;
        const nr = p.row + dr;
        if (inBounds(nc, nr)) {
          const k = keyOf(nc, nr);
          if (!pathSet.has(k)) adjSet.add(k);
        }
      }
    }
  }
  return adjSet.size;
}

function isPathValid(path) {
  if (path.length < 22 || path.length > 32) return false;
  const start = path[0];
  const end = path[path.length - 1];
  if (start.row > 1 || end.row < GRID_ROWS - 2) return false;
  if (countTurns(path) < 4) return false;

  let minC = GRID_COLS;
  let maxC = -1;
  for (const p of path) {
    if (p.col < minC) minC = p.col;
    if (p.col > maxC) maxC = p.col;
  }
  if (maxC - minC < 4) return false;
  if (countAdjacentBuildable(path) < 16) return false;
  return true;
}

function buildFallbackSCurvePath(rng) {
  const leftFirst = rng() < 0.5;
  const rows = [1, 3, 5, 7];
  const leftCol = rng.int(0, 1);
  const rightCol = rng.int(GRID_COLS - 2, GRID_COLS - 1);
  const path = [];

  const startCol = leftFirst ? leftCol : rightCol;
  if (rng() < 0.6) {
    path.push({ col: startCol, row: 0 });
  }
  path.push({ col: startCol, row: rows[0] });

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const goingRight = (i % 2 === 0) === leftFirst;
    const targetCol = goingRight ? rightCol : leftCol;
    const cur = path[path.length - 1];
    const step = targetCol > cur.col ? 1 : -1;
    for (let c = cur.col + step; step > 0 ? c <= targetCol : c >= targetCol; c += step) {
      path.push({ col: c, row });
    }
    if (i < rows.length - 1) {
      const nextRow = rows[i + 1];
      for (let r = row + 1; r <= nextRow; r++) {
        path.push({ col: targetCol, row: r });
      }
    } else if (path.length < 28 && rng() < 0.6) {
      path.push({ col: targetCol, row: 8 });
    }
  }

  return path;
}

function generateWindingPath(rng) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const startRow = rng() < 0.72 ? 0 : 1;
    const startCol = rng.int(0, GRID_COLS - 1);
    const targetLen = rng.int(23, 30);
    const path = [{ col: startCol, row: startRow }];
    const visited = new Set([keyOf(startCol, startRow)]);
    let expansions = 0;
    let found = null;

    function canStep(col, row, prevCol, prevRow) {
      if (!inBounds(col, row)) return false;
      if (visited.has(keyOf(col, row))) return false;
      // Ensure 1-tile wide non-touching corridor (only touches previous tip)
      for (const d of DIRS) {
        const nc = col + d.dc;
        const nr = row + d.dr;
        if (nc === prevCol && nr === prevRow) continue;
        if (visited.has(keyOf(nc, nr))) return false;
      }
      return true;
    }

    function dfs(prevDir) {
      if (found || expansions > 700) return;
      expansions++;

      const cur = path[path.length - 1];
      if (cur.row >= GRID_ROWS - 2 && path.length >= 22 && path.length <= 32) {
        if (isPathValid(path)) {
          found = path.map(p => ({ col: p.col, row: p.row }));
          return;
        }
      }
      if (path.length >= 32) return;

      const candidates = [];
      for (const d of DIRS) {
        const nc = cur.col + d.dc;
        const nr = cur.row + d.dr;
        if (!canStep(nc, nr, cur.col, cur.row)) continue;

        let score = rng() * 1.6;
        // Encourage horizontal S-sweeps and steady downward progress
        if (d.dc !== 0) score += 0.9;
        if (d.dr > 0) score += path.length > targetLen * 0.55 ? 1.1 : 0.45;
        if (d.dr < 0) score -= 0.7;
        if (prevDir && d.dc === prevDir.dc && d.dr === prevDir.dr) score += 0.55;
        if (nr >= GRID_ROWS - 2 && path.length < 21) score -= 1.2;

        candidates.push({ col: nc, row: nr, dir: d, score });
      }

      candidates.sort((a, b) => b.score - a.score);

      for (const cand of candidates) {
        const k = keyOf(cand.col, cand.row);
        visited.add(k);
        path.push({ col: cand.col, row: cand.row });
        dfs(cand.dir);
        if (found) return;
        path.pop();
        visited.delete(k);
      }
    }

    dfs(null);
    if (found) return found;
  }

  return buildFallbackSCurvePath(rng);
}

function minDistToPath(col, row, path) {
  let best = Infinity;
  for (const p of path) {
    const dist = Math.hypot(p.col - col, p.row - row);
    if (dist < best) best = dist;
  }
  return best;
}

function minPathIndexNear(col, row, path) {
  let bestDist = Infinity;
  let bestIdx = 0;
  for (let i = 0; i < path.length; i++) {
    const dist = Math.hypot(path[i].col - col, path[i].row - row);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return { dist: bestDist, idx: bestIdx };
}

function generateProps(rng, grid, path) {
  const candidates = [];
  for (let row = 0; row < GRID_ROWS; row++) {
    for (let col = 0; col < GRID_COLS; col++) {
      if (grid[row][col] !== 'empty') continue;
      const { dist, idx } = minPathIndexNear(col, row, path);
      candidates.push({ col, row, dist, pathIdx: idx });
    }
  }

  // Reserve enough open buildable tiles near the path (especially early path)
  const nearPath = rng.shuffle(candidates.filter(c => c.dist <= 1.5));
  const earlyOpen = nearPath.filter(c => c.pathIdx < Math.floor(path.length * 0.5)).slice(0, 4);
  const reservedKeys = new Set(earlyOpen.map(c => keyOf(c.col, c.row)));

  let extraReserved = 0;
  for (const c of nearPath) {
    if (reservedKeys.size >= 9) break;
    const k = keyOf(c.col, c.row);
    if (!reservedKeys.has(k)) {
      reservedKeys.add(k);
      extraReserved++;
      if (extraReserved >= 6 && reservedKeys.size >= 8) break;
    }
  }

  const available = rng.shuffle(candidates.filter(c => !reservedKeys.has(keyOf(c.col, c.row))));
  const targetPropCount = Math.min(available.length, rng.int(10, 15));
  const chosenCells = available.slice(0, targetPropCount);

  // Pick secret tower spots near the path so hidden towers are impactful
  const towerEligible = chosenCells
    .map((cell, index) => ({ cell, index }))
    .filter(item => item.cell.dist <= 2.4);
  const secretTowerCount = Math.min(towerEligible.length, rng.int(1, 2));
  const towerSecretIndices = new Set(
    rng
      .shuffle(towerEligible)
      .slice(0, secretTowerCount)
      .map(item => item.index)
  );

  // Pick 2..3 secret chest spots from remaining props
  const chestEligible = chosenCells
    .map((cell, index) => ({ cell, index }))
    .filter(item => !towerSecretIndices.has(item.index));
  const secretChestCount = Math.min(chestEligible.length, rng.int(2, 3));
  const chestSecretIndices = new Set(
    rng
      .shuffle(chestEligible)
      .slice(0, secretChestCount)
      .map(item => item.index)
  );

  const props = [];
  for (let i = 0; i < chosenCells.length; i++) {
    const cell = chosenCells[i];
    const type = rng.pick(PROP_TYPES);
    let secret = null;

    if (towerSecretIndices.has(i)) {
      const tower = rng.pick(TOWERS);
      secret = { kind: 'tower', towerId: tower.id };
    } else if (chestSecretIndices.has(i)) {
      const amount = rng.int(9, 17) * 5; // 45..85G
      secret = { kind: 'chest', amount };
    }

    grid[cell.row][cell.col] = 'prop';
    props.push({
      id: `prop_${i + 1}`,
      col: cell.col,
      row: cell.row,
      typeId: type.id,
      name: type.name,
      kind: type.kind,
      hp: type.hp,
      maxHp: type.hp,
      reward: type.reward,
      secret,
    });
  }

  return props;
}

function generateWaves(rng) {
  const speedyWave2 = rng() < 0.5;
  return [
    {
      waveNum: 1,
      isBoss: false,
      groups: [{ enemyId: 'puff', count: 6, interval: 0.75, delay: 0.2 }],
    },
    {
      waveNum: 2,
      isBoss: false,
      groups: speedyWave2
        ? [
            { enemyId: 'puff', count: 5, interval: 0.7, delay: 0.2 },
            { enemyId: 'speedy', count: 4, interval: 0.65, delay: 2.5 },
          ]
        : [
            { enemyId: 'puff', count: 6, interval: 0.65, delay: 0.2 },
            { enemyId: 'speedy', count: 3, interval: 0.7, delay: 2.8 },
          ],
    },
    {
      waveNum: 3,
      isBoss: true,
      groups: [
        { enemyId: 'puff', count: 4, interval: 0.65, delay: 0.2 },
        { enemyId: 'tank', count: 2, interval: 1.3, delay: 2.0 },
        { enemyId: 'boss', count: 1, interval: 1.0, delay: 4.2 },
      ],
    },
    {
      waveNum: 4,
      isBoss: false,
      groups: [
        { enemyId: 'split', count: 4, interval: 0.9, delay: 0.2 },
        { enemyId: 'shield', count: 3, interval: 1.1, delay: 2.6 },
      ],
    },
    {
      waveNum: 5,
      isBoss: false,
      groups: [
        { enemyId: 'speedy', count: 7, interval: 0.5, delay: 0.2 },
        { enemyId: 'split', count: 4, interval: 0.85, delay: 2.4 },
        { enemyId: 'tank', count: 3, interval: 1.1, delay: 4.2 },
      ],
    },
    {
      waveNum: 6,
      isBoss: true,
      groups: [
        { enemyId: 'shield', count: 3, interval: 1.0, delay: 0.2 },
        { enemyId: 'split', count: 4, interval: 0.85, delay: 2.0 },
        { enemyId: 'boss', count: 2, interval: 4.2, delay: 3.6 },
        { enemyId: 'speedy', count: 5, interval: 0.55, delay: 6.2 },
      ],
    },
  ];
}

/**
 * Generate a complete randomized procedural stage with path, props, secrets, theme, modifier, and waves.
 */
export function generateStage(seed) {
  const rng = createRng(seed);
  const theme = rng.pick(THEMES);
  const modifier = rng.pick(MODIFIERS);
  const path = generateWindingPath(rng);

  const grid = Array.from({ length: GRID_ROWS }, () =>
    Array.from({ length: GRID_COLS }, () => 'empty')
  );

  for (let i = 0; i < path.length; i++) {
    const p = path[i];
    if (i === 0) grid[p.row][p.col] = 'spawn';
    else if (i === path.length - 1) grid[p.row][p.col] = 'goal';
    else grid[p.row][p.col] = 'path';
  }

  const spawn = { col: path[0].col, row: path[0].row };
  const goal = { col: path[path.length - 1].col, row: path[path.length - 1].row };
  const props = generateProps(rng, grid, path);
  const waves = generateWaves(rng);

  return {
    seed: rng.seed,
    cols: GRID_COLS,
    rows: GRID_ROWS,
    theme,
    modifier,
    startGold: 240,
    grid,
    path,
    spawn,
    goal,
    props,
    waves,
  };
}

/**
 * Roll `count` roguelike upgrade perk choices excluding `pickedIds`.
 */
export function rollUpgradeChoices(seedOrRng, pickedIds = [], count = 3) {
  const rng = typeof seedOrRng === 'function' ? seedOrRng : createRng(seedOrRng);
  const pickedSet = pickedIds instanceof Set ? pickedIds : new Set(pickedIds || []);
  const available = UPGRADE_CARDS.filter(card => !pickedSet.has(card.id));
  const pool = available.length >= count ? available : UPGRADE_CARDS.slice();
  return rng.shuffle(pool).slice(0, count);
}
