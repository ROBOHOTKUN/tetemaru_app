// ごほうびの ミニゲーム(勉強が おわった ほめる画面から あそぶ)
// ・ゲームは 6しゅるい(ランダムで きまる): ほしキャッチ / ペアさがし / たしざんダッシュ / ひょっこりタッチ / かぞえてタッチ / なかまはずれ
// ・むずかしさは かんたん / ふつう / むずかしい
// ・できばえ(★0〜3) × むずかしさ(1〜3ばい) の「ごほうびの ほし」を もらえる。
//   もらえるのは 1かいの べんきょうで 1かい だけ(ほめる画面を ひらくたびに 1かい)。
//   ほしは onReward(かず) で child-study.js が childPrefs.gameStars に たして、はいけいの アンロックに つかう。
const STAR_PATH = 'm12 2 3 6.6 7.2.8-5.4 4.9 1.5 7.1L12 17.8 5.7 21.4l1.5-7.1L1.8 9.4 9 8.6z';
const HEART_PATH = 'M12 21C12 21 2.5 14.6 2.5 8.6 2.5 5.2 5.1 3 8.1 3 10.1 3 11.4 4.2 12 5.4 12.6 4.2 13.9 3 15.9 3 18.9 3 21.5 5.2 21.5 8.6 21.5 14.6 12 21 12 21Z';
const svg = (d, cls = '') => `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true"><path d="${d}"/></svg>`;
const BEST_KEY = 'tetemaru.minigame.best2';
const readBest = () => { try { return JSON.parse(localStorage.getItem(BEST_KEY)) || {}; } catch { return {}; } };
const writeBest = v => { try { localStorage.setItem(BEST_KEY, JSON.stringify(v)); } catch {} };
const rand = n => Math.floor(Math.random() * n);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export const LEVELS = [
  {id: 'easy',   name: 'かんたん',   bonus: 1},
  {id: 'normal', name: 'ふつう',     bonus: 2},
  {id: 'hard',   name: 'むずかしい', bonus: 3},
];

// ---- ゲーム1: ほしキャッチ(むずかしいは くろい くもが まざる。さわると −2) ----
const catchGame = {
  id: 'catch', name: 'ほしキャッチ', icon: svg(STAR_PATH),
  rule: {easy: 'ほしを タッチ！ハートは 3てん。', normal: 'ほしを タッチ！ハートは 3てん。', hard: 'くろい くもは さわると −2てん！'},
  seconds: {easy: 20, normal: 15, hard: 15},
  goals: {easy: [6, 12, 18], normal: [8, 16, 24], hard: [8, 16, 26]},
  setting: {easy: {life: [2.6, 1.8], gap: [820, 520]}, normal: {life: [2.0, 1.2], gap: [680, 340]}, hard: {life: [1.5, 0.9], gap: [520, 260], cloud: 0.22}},
  start(field, level, api) {
    const set = this.setting[level], total = this.seconds[level] * 1000, t0 = Date.now();
    let timer = 0;
    const spawn = () => {
      const k = Math.min(1, (Date.now() - t0) / total);
      const r = Math.random(), kind = set.cloud && r < set.cloud ? 'cloud' : r > 0.85 ? 'heart' : 'star';
      const el = document.createElement('button');
      el.type = 'button'; el.className = 'game-item is-' + kind;
      el.setAttribute('aria-label', {star: 'ほし', heart: 'ハート', cloud: 'くろい くも'}[kind]);
      el.innerHTML = kind === 'cloud'
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 19h10.5a4.5 4.5 0 0 0 .7-8.95A6 6 0 0 0 6.6 8.6 5.2 5.2 0 0 0 7 19Z"/></svg>'
        : svg(kind === 'heart' ? HEART_PATH : STAR_PATH);
      const size = kind === 'heart' ? 58 : kind === 'cloud' ? 64 : 50 + Math.random() * 14;
      el.style.cssText = `left:${Math.random() * (field.clientWidth - size)}px;top:${Math.random() * (field.clientHeight - size)}px;width:${size}px;height:${size}px;--life:${set.life[0] + (set.life[1] - set.life[0]) * k}s`;
      el.addEventListener('pointerdown', e => {
        e.preventDefault();
        if (el.classList.contains('caught')) return;
        const pts = kind === 'heart' ? 3 : kind === 'cloud' ? -2 : 1;
        api.add(pts); el.classList.add('caught'); el.dataset.pts = (pts > 0 ? '+' : '') + pts;
        setTimeout(() => el.remove(), 380);
      });
      el.addEventListener('animationend', e => { if (e.animationName === 'gameItemLife') el.remove(); });
      field.append(el);
      timer = setTimeout(spawn, set.gap[0] + (set.gap[1] - set.gap[0]) * k);
    };
    spawn();
    return () => clearTimeout(timer);
  },
};

// ---- ゲーム2: ペアさがし(おなじ えの カードを 2まい めくる) ----
const PAIR_ICONS = [
  ['var(--coral)', HEART_PATH], ['#FFC531', STAR_PATH],
  ['#5BB8F5', 'M12 2.5C12 2.5 5 10.4 5 15a7 7 0 0 0 14 0c0-4.6-7-12.5-7-12.5Z'],
  ['#62C46F', 'M12 3 21 20H3Z'], ['#A07BE0', 'M12 2 22 12 12 22 2 12Z'],
  ['#FF9F45', 'M12 4a8 8 0 1 0 0 16 8 8 0 1 0 0-16Z'], ['#4CC9B0', 'M5 5h14v14H5Z'],
  ['#8C88D8', 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z'],
];
const pairsGame = {
  id: 'pairs', name: 'ペアさがし', icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5" width="9" height="13" rx="2"/><rect x="12.5" y="5" width="9" height="13" rx="2"/></svg>',
  rule: {easy: 'おなじ えの カードを 2まい めくろう！', normal: 'おなじ えの カードを 2まい めくろう！', hard: 'カードが ふえるよ。よく おぼえてね！'},
  seconds: {easy: 40, normal: 60, hard: 75},
  setting: {easy: {pairs: 3, cols: 3}, normal: {pairs: 6, cols: 4}, hard: {pairs: 8, cols: 4}},
  // できばえ: ぜんぶ そろえたら ★2、はやければ ★3、はんぶん そろえたら ★1
  rate(score, level, timeLeft) {
    const all = this.setting[level].pairs;
    return score >= all ? (timeLeft >= 0.35 ? 3 : 2) : score >= Math.ceil(all / 2) ? 1 : 0;
  },
  start(field, level, api) {
    const set = this.setting[level];
    const icons = shuffle(PAIR_ICONS.slice()).slice(0, set.pairs);
    const cards = shuffle([...icons, ...icons]);
    const grid = document.createElement('div');
    grid.className = 'pair-grid'; grid.style.setProperty('--cols', set.cols);
    let open = [], lock = false, found = 0, timer = 0;
    cards.forEach(([color, d], i) => {
      const c = document.createElement('button');
      c.type = 'button'; c.className = 'pair-card'; c.dataset.key = d; c.setAttribute('aria-label', (i + 1) + 'まいめの カード');
      c.innerHTML = `<span class="pair-back">${svg(STAR_PATH)}</span><span class="pair-face" style="color:${color}">${svg(d)}</span>`;
      c.addEventListener('click', () => {
        if (lock || c.classList.contains('open')) return;
        c.classList.add('open'); open.push(c);
        if (open.length < 2) return;
        const [a, b] = open; open = [];
        if (a.dataset.key === b.dataset.key) {
          a.classList.add('done'); b.classList.add('done'); found++; api.add(1);
          if (found === set.pairs) timer = setTimeout(api.finish, 450);
        } else {
          lock = true;
          timer = setTimeout(() => { a.classList.remove('open'); b.classList.remove('open'); lock = false; }, 700);
        }
      });
      grid.append(c);
    });
    field.append(grid);
    return () => clearTimeout(timer);
  },
};

// ---- ゲーム3: たしざんダッシュ(こたえを えらぶ。むずかしいは ひきざんも) ----
const mathGame = {
  id: 'math', name: 'たしざんダッシュ', icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6Z"/></svg>',
  rule: {easy: '10までの たしざん。こたえを えらぼう！', normal: '20までの たしざん。こたえを えらぼう！', hard: 'たしざんと ひきざん。よく みてね！'},
  seconds: {easy: 30, normal: 30, hard: 30},
  goals: {easy: [5, 9, 13], normal: [5, 9, 13], hard: [4, 8, 12]},
  start(field, level, api) {
    const box = document.createElement('div');
    box.className = 'math-box';
    let timer = 0;
    const next = () => {
      let a, b, op = '+';
      if (level === 'easy') { a = 1 + rand(5); b = 1 + rand(5); }
      else if (level === 'normal') { a = 1 + rand(10); b = 1 + rand(10); }
      else if (Math.random() < 0.5) { a = 2 + rand(14); b = 1 + rand(Math.min(9, 20 - a)); }
      else { op = '−'; a = 5 + rand(16); b = 1 + rand(Math.min(9, a)); }
      const ans = op === '+' ? a + b : a - b;
      const choices = new Set([ans]);
      const n = level === 'hard' ? 4 : 3;
      while (choices.size < n) { const v = ans + (rand(7) - 3); if (v >= 0 && v !== ans) choices.add(v); }
      box.innerHTML = `<p class="math-q">${a} ${op} ${b} = <span>?</span></p><div class="math-choices" style="--n:${n}"></div>`;
      const wrap = box.querySelector('.math-choices');
      for (const v of shuffle([...choices])) {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'math-choice'; btn.textContent = v;
        btn.addEventListener('click', () => {
          if (box.dataset.lock) return;
          box.dataset.lock = '1';
          if (v === ans) { btn.classList.add('right'); api.add(1); box.querySelector('.math-q span').textContent = ans; timer = setTimeout(() => { delete box.dataset.lock; next(); }, 380); }
          else { btn.classList.add('wrong'); timer = setTimeout(() => { btn.classList.remove('wrong'); delete box.dataset.lock; }, 520); }
        });
        wrap.append(btn);
      }
    };
    field.append(box); next();
    return () => clearTimeout(timer);
  },
};

// ---- ゲーム4: ひょっこりタッチ(あなから かおを だす ててまるを タッチ。きんいろは 3てん、むずかしいは くろい くもに ちゅうい) ----
const peekGame = {
  id: 'peek', name: 'ひょっこりタッチ',
  rule: {easy: 'かおを だした ててまるを タッチ！', normal: 'きんいろの ててまるは 3てん！', hard: 'くろい くもは さわると −2てん！'},
  seconds: {easy: 20, normal: 20, hard: 20},
  goals: {easy: [5, 10, 15], normal: [8, 14, 20], hard: [8, 15, 22]},
  setting: {easy: {up: 1400, gap: 900, holes: 6}, normal: {up: 1000, gap: 650, holes: 9}, hard: {up: 750, gap: 480, holes: 9, cloud: 0.25}},
  start(field, level, api) {
    const set = this.setting[level];
    const grid = document.createElement('div');
    grid.className = 'peek-grid'; grid.style.setProperty('--cols', 3);
    const holes = Array.from({length: set.holes}, () => {
      const h = document.createElement('button');
      h.type = 'button'; h.className = 'peek-hole'; h.setAttribute('aria-label', 'あな');
      h.innerHTML = '<span class="peek-pop"></span>';
      h.addEventListener('pointerdown', e => {
        e.preventDefault();
        if (!h.dataset.kind || h.classList.contains('hit')) return;
        const pts = h.dataset.kind === 'gold' ? 3 : h.dataset.kind === 'cloud' ? -2 : 1;
        api.add(pts); h.dataset.pts = (pts > 0 ? '+' : '') + pts;
        h.classList.add('hit'); setTimeout(() => hide(h), 260);
      });
      grid.append(h); return h;
    });
    const timers = new Set();
    const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };
    function hide(h) { h.classList.remove('up', 'hit'); delete h.dataset.kind; }
    function pop() {
      const free = holes.filter(h => !h.dataset.kind);
      if (free.length) {
        const h = free[rand(free.length)], r = Math.random();
        const kind = set.cloud && r < set.cloud ? 'cloud' : r > 0.86 && level !== 'easy' ? 'gold' : 'pal';
        h.dataset.kind = kind;
        h.querySelector('.peek-pop').innerHTML = kind === 'cloud'
          ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 19h10.5a4.5 4.5 0 0 0 .7-8.95A6 6 0 0 0 6.6 8.6 5.2 5.2 0 0 0 7 19Z"/></svg>'
          : '<img src="./friend-front.png" alt="" draggable="false">';
        h.setAttribute('aria-label', kind === 'cloud' ? 'くろい くも' : 'ててまる');
        h.classList.add('up');
        later(() => { if (!h.classList.contains('hit')) hide(h); }, set.up);
      }
      later(pop, set.gap);
    }
    field.append(grid); pop();
    return () => timers.forEach(clearTimeout);
  },
};

// ---- ゲーム5: かぞえてタッチ(ほしは いくつ？ むずかしいは ハートが まざる) ----
const countGame = {
  id: 'count', name: 'かぞえてタッチ',
  rule: {easy: 'ほしは いくつ あるかな？', normal: 'ほしは いくつ あるかな？', hard: 'ハートは かぞえないよ。ほしだけ かぞえてね！'},
  seconds: {easy: 30, normal: 30, hard: 30},
  goals: {easy: [4, 7, 10], normal: [4, 7, 10], hard: [3, 6, 9]},
  setting: {easy: {lo: 1, hi: 5, n: 3}, normal: {lo: 3, hi: 9, n: 3}, hard: {lo: 4, hi: 11, n: 4, decoy: true}},
  start(field, level, api) {
    const set = this.setting[level];
    const box = document.createElement('div');
    box.className = 'count-box';
    let timer = 0;
    const next = () => {
      const ans = set.lo + rand(set.hi - set.lo + 1);
      const decoys = set.decoy ? 1 + rand(4) : 0;
      const marks = shuffle([...Array(ans).fill('star'), ...Array(decoys).fill('heart')]);
      // かさならない よう 4×4 の ますに ちらす
      const cells = shuffle([...Array(16).keys()]).slice(0, marks.length);
      const choices = new Set([ans]);
      while (choices.size < set.n) { const v = ans + rand(5) - 2; if (v > 0 && v !== ans) choices.add(v); }
      box.innerHTML = `<div class="count-sky">${marks.map((m, i) => {
        const c = cells[i], x = (c % 4) * 25 + 4 + rand(10), y = Math.floor(c / 4) * 25 + 4 + rand(10);
        return `<span class="count-mark is-${m}" style="left:${x}%;top:${y}%">${svg(m === 'heart' ? HEART_PATH : STAR_PATH)}</span>`;
      }).join('')}</div><div class="math-choices" style="--n:${set.n}"></div>`;
      const wrap = box.querySelector('.math-choices');
      for (const v of shuffle([...choices])) {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'math-choice'; btn.textContent = v;
        btn.addEventListener('click', () => {
          if (box.dataset.lock) return;
          box.dataset.lock = '1';
          if (v === ans) { btn.classList.add('right'); api.add(1); timer = setTimeout(() => { delete box.dataset.lock; next(); }, 380); }
          else { btn.classList.add('wrong'); timer = setTimeout(() => { btn.classList.remove('wrong'); delete box.dataset.lock; }, 520); }
        });
        wrap.append(btn);
      }
    };
    field.append(box); next();
    return () => clearTimeout(timer);
  },
};

// ---- ゲーム6: なかまはずれ(ひとつだけ ちがう ものを さがす) ----
const ODD_SHAPES = PAIR_ICONS.map(([, d]) => d);
const oddGame = {
  id: 'odd', name: 'なかまはずれ',
  rule: {easy: 'いろが ちがう ものを ひとつ さがそう！', normal: 'かたちが ちがう ものを ひとつ さがそう！', hard: 'すこしだけ いろが ちがうよ。よく みてね！'},
  seconds: {easy: 30, normal: 30, hard: 30},
  goals: {easy: [5, 9, 13], normal: [5, 9, 13], hard: [4, 8, 12]},
  setting: {easy: {cols: 3}, normal: {cols: 4}, hard: {cols: 5}},
  start(field, level, api) {
    const cols = this.setting[level].cols;
    const box = document.createElement('div');
    box.className = 'odd-grid'; box.style.setProperty('--cols', cols);
    let timer = 0;
    const next = () => {
      const hue = rand(360), shape = ODD_SHAPES[rand(ODD_SHAPES.length)];
      let oddShape = shape, oddColor = `hsl(${hue} 70% 60%)`;
      if (level === 'easy') oddColor = `hsl(${(hue + 150) % 360} 70% 60%)`;
      else if (level === 'normal') oddShape = ODD_SHAPES.filter(d => d !== shape)[rand(ODD_SHAPES.length - 1)];
      else oddColor = `hsl(${(hue + 28) % 360} 70% 54%)`;
      const total = cols * cols, odd = rand(total);
      box.replaceChildren(...Array.from({length: total}, (_, i) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'odd-cell'; b.setAttribute('aria-label', (i + 1) + 'ばんめ');
        b.style.color = i === odd ? oddColor : `hsl(${hue} 70% 60%)`;
        b.innerHTML = svg(i === odd ? oddShape : shape);
        b.addEventListener('click', () => {
          if (box.dataset.lock) return;
          if (i === odd) { box.dataset.lock = '1'; b.classList.add('right'); api.add(1); timer = setTimeout(() => { delete box.dataset.lock; next(); }, 350); }
          else { b.classList.add('wrong'); setTimeout(() => b.classList.remove('wrong'), 400); }
        });
        return b;
      }));
    };
    field.append(box); next();
    return () => clearTimeout(timer);
  },
};

export const GAMES = [catchGame, pairsGame, mathGame, peekGame, countGame, oddGame];

// ゲームは えらばず ランダム(まえと おなじ ゲームが つづかない)。むずかしさだけ えらぶ。
export function mountMiniGame({onReward, onClose} = {}) {
  const root = document.getElementById('miniGame');
  let game = GAMES[0], level = 'normal', score = 0, t0 = 0, total = 0, raf = 0, cleanup = null, rewarded = false, spin = 0;

  root.innerHTML = `
    <div class="game-head">
      <span class="game-score">${svg(STAR_PATH)}<b data-g="score">0</b></span>
      <h2 data-g="title">ミニゲーム</h2>
      <span class="game-best">さいこう <b data-g="best">0</b></span>
    </div>
    <div class="game-bar" aria-hidden="true"><i data-g="bar"></i></div>
    <div class="game-field" data-g="field"></div>
    <div class="game-panel" data-g="panel"></div>`;
  const q = name => root.querySelector(`[data-g="${name}"]`);
  const field = q('field'), panel = q('panel');
  const bestOf = () => readBest()[game.id + '.' + level] || 0;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  function showStats(on) { for (const n of ['score', 'best']) q(n).parentElement.style.visibility = on ? '' : 'hidden'; }
  function head(title) { q('title').textContent = title; q('score').textContent = score; q('best').textContent = bestOf(); }
  function rewardNote() {
    return rewarded ? '<p class="game-reward-note">ごほうびの ほしは もう もらったよ。あとは たのしもう！</p>'
                    : '<p class="game-reward-note is-open">こんかいの ゲームで ごほうびの ほしが もらえるよ！</p>';
  }
  function pickGame() {
    const others = GAMES.filter(g => g !== game);
    game = others[rand(others.length)];
  }

  // ルーレットで ゲームを きめてから、むずかしさを えらんで はじめる
  function menu() {
    stop(); score = 0; field.replaceChildren(); q('bar').style.transform = 'scaleX(1)';
    pickGame();
    head('ミニゲーム'); showStats(false);
    panel.className = 'game-panel game-menu';
    panel.innerHTML = `
      <p class="game-panel-title">きょうの ゲームは…</p>
      <div class="game-roulette" data-g="roulette" aria-live="polite"><span class="game-pick-icon"></span><b></b></div>
      <p class="game-level-label">むずかしさ</p>
      <div class="game-levels">${LEVELS.map(l => `<button type="button" class="game-level" data-level="${l.id}" aria-pressed="${l.id === level}">${l.name}<small>ほし ×${l.bonus}</small></button>`).join('')}</div>
      <p class="game-panel-sub" data-g="rule"></p>
      ${rewardNote()}
      <button type="button" class="start-btn game-start" data-act="start" disabled>はじめる</button>
      <button type="button" class="game-quit" data-act="quit">もどる</button>`;
    const wheel = q('roulette');
    const showGame = g => { wheel.querySelector('.game-pick-icon').innerHTML = g.icon || ICON[g.id] || ''; wheel.querySelector('b').textContent = g.name; };
    const sync = () => {
      panel.querySelectorAll('.game-level').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.level === level)));
      q('rule').textContent = `${game.rule[level]}（${game.seconds[level]}びょう）`;
    };
    const land = () => {
      showGame(game); wheel.classList.add('landed'); sync();
      const btn = panel.querySelector('[data-act="start"]'); btn.disabled = false; btn.focus({preventScroll: true});
    };
    // くるくる まわって きまる
    clearTimeout(spin);
    if (reduced()) land();
    else {
      let i = rand(GAMES.length), step = 0;
      q('rule').textContent = '';
      const turn = () => {
        showGame(GAMES[i++ % GAMES.length]);
        step++;
        if (step < 12) spin = setTimeout(turn, 50 + step * 12);
        else land();
      };
      turn();
    }
    panel.onclick = e => {
      const l = e.target.closest('[data-level]'), act = e.target.closest('[data-act]')?.dataset.act;
      if (l) { level = l.dataset.level; if (wheel.classList.contains('landed')) sync(); else panel.querySelectorAll('.game-level').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.level === level))); }
      if (act === 'start' && wheel.classList.contains('landed')) return start();
      if (act === 'quit') return close();
    };
    panel.hidden = false;
  }

  function start() {
    stop(); score = 0; field.replaceChildren(); panel.hidden = true;
    showStats(true); head(game.name);
    field.dataset.game = game.id;
    total = game.seconds[level] * 1000; t0 = Date.now();
    cleanup = game.start(field, level, {add: n => { score = Math.max(0, score + n); q('score').textContent = score; }, finish: end});
    const tick = () => {
      const rest = Math.max(0, total - (Date.now() - t0));
      q('bar').style.transform = 'scaleX(' + rest / total + ')';
      if (rest <= 0) return end();
      raf = requestAnimationFrame(tick);
    };
    tick();
  }
  function stop() { cancelAnimationFrame(raf); clearTimeout(spin); cleanup?.(); cleanup = null; }

  function end() {
    const timeLeft = Math.max(0, total - (Date.now() - t0)) / total;
    stop(); field.replaceChildren();
    const rating = game.rate ? game.rate(score, level, timeLeft) : game.goals[level].filter(g => score >= g).length;
    const bests = readBest(), key = game.id + '.' + level, isBest = score > (bests[key] || 0);
    if (isBest) { bests[key] = score; writeBest(bests); }
    q('best').textContent = bestOf();
    const bonus = LEVELS.find(l => l.id === level).bonus;
    let reward = '';
    if (!rewarded) {
      const got = rating * bonus;
      rewarded = true;
      if (got > 0) onReward?.(got);
      reward = got > 0
        ? `<p class="game-reward">ごほうびの ほし <b>+${got}</b> ゲット！</p>`
        : '<p class="game-reward is-zero">こんどは ★1つ めざして みよう！</p>';
    }
    const words = ['おしい！ もういちど やってみよう！', 'やったね！', 'じょうず！ すごいね！', 'かんぺき！ ほしの めいじんだね！'][rating];
    panel.className = 'game-panel game-result';
    panel.innerHTML = `
      <p class="game-panel-title">${score}てん${isBest && score > 0 ? '<span class="game-new">さいこう きろく！</span>' : ''}</p>
      <div class="game-rating" aria-label="★${rating}つ">${[0, 1, 2].map(i => svg(STAR_PATH, i < rating ? 'on' : '')).join('')}</div>
      <p class="game-panel-sub">${words}</p>
      ${reward || rewardNote()}
      <button type="button" class="start-btn game-start" data-act="again">もういちど</button>
      <div class="game-result-row">
        <button type="button" class="game-quit" data-act="menu">べつの ゲーム</button>
        <button type="button" class="game-quit" data-act="quit">おわる</button>
      </div>`;
    panel.onclick = e => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'again') start(); else if (act === 'menu') menu(); else if (act === 'quit') close();
    };
    panel.hidden = false;
    panel.querySelector('[data-act="again"]').focus({preventScroll: true});
  }

  // 「やったー！」を おしたのに まだ あそんで いないとき: ゲームに さそう ポップアップ
  let offerBox = null;
  function offer(skip) {
    if (rewarded || !root.hidden) return false;
    offerBox?.remove();
    offerBox = document.createElement('div');
    offerBox.className = 'game-offer';
    offerBox.setAttribute('role', 'dialog'); offerBox.setAttribute('aria-modal', 'true'); offerBox.setAttribute('aria-labelledby', 'gameOfferTitle');
    offerBox.innerHTML = `<div class="game-offer-card">
      <img src="./friend-front.png" width="72" height="72" alt="">
      <p class="game-panel-title" id="gameOfferTitle">ごほうびの ゲーム しない？</p>
      <p class="game-panel-sub">ゲームで ほしを あつめると、あたらしい はいけいが ひらくよ！</p>
      <button type="button" class="start-btn game-start" data-act="play">${svg(STAR_PATH)} あそぶ！</button>
      <button type="button" class="game-quit" data-act="skip">また こんど</button></div>`;
    offerBox.onclick = e => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'play') { offerBox.remove(); offerBox = null; open(); }
      else if (act === 'skip' || e.target === offerBox) { offerBox.remove(); offerBox = null; skip(); }
    };
    root.parentElement.append(offerBox);
    offerBox.querySelector('[data-act="play"]').focus({preventScroll: true});
    return true;
  }

  function open() { root.hidden = false; menu(); }
  function close() { stop(); root.hidden = true; onClose?.(); }
  document.getElementById('gameOpen').onclick = open;
  // ほめる画面を ひらくたびに よぶ(ごほうびを また 1かい もらえるように する)
  return {close() { offerBox?.remove(); offerBox = null; close(); }, offer, reset() { rewarded = false; }};
}
const ICON = {
  peek: '<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="19" rx="9" ry="3"/><circle cx="12" cy="11" r="6"/></svg>',
  count: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h3v14H4zM10.5 5h3v14h-3zM17 5h3v14h-3z"/></svg>',
  odd: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="6" r="3.5"/><circle cx="18" cy="6" r="3.5"/><circle cx="6" cy="18" r="3.5"/><path d="M14.5 14.5h7v7h-7z"/></svg>',
};
