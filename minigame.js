const STAR_PATH = 'm12 2 3 6.6 7.2.8-5.4 4.9 1.5 7.1L12 17.8 5.7 21.4l1.5-7.1L1.8 9.4 9 8.6z';
const svg = (d, cls = '') => `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true"><path d="${d}"/></svg>`;
const BEST_KEY = 'tetemaru.minigame.best2';
const readBest = () => { try { return JSON.parse(localStorage.getItem(BEST_KEY)) || {}; } catch { return {}; } };
const writeBest = v => { try { localStorage.setItem(BEST_KEY, JSON.stringify(v)); } catch {} };
const rand = n => Math.floor(Math.random() * n);

export const LEVELS = [
  {id: 'easy',   name: 'かんたん',   bonus: 1},
  {id: 'normal', name: 'ふつう',     bonus: 2},
  {id: 'hard',   name: 'むずかしい', bonus: 3},
];

const GAMES = [
  ['dash', 'ててまるダッシュ！', 'ジャンプで しょうがいぶつを よけよう', 'M2 16h7l3-8 3 6h7'],
  ['td', 'ててまる まもって！', 'タワーを おいて ててまるを まもろう', 'M12 2l8 3v6c0 5-4 9-8 11-4-2-8-6-8-11V5z'],
  ['merge', 'ててまる ぎゅっとマージ', 'おなじ おかしを くっつけよう', 'M9 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zm13 0a6 6 0 1 1-12 0 6 6 0 0 1 12 0z'],
  ['bounce', 'ててまる ほしバウンス', 'ほしを はねかえして ブロックを こわそう', 'm2 20 7-15 7 14 6-11m-5 2 5-2 0 5'],
  ['crane', 'ててまる クレーン', 'アームを うごかして けいひんを とろう', 'M12 2v7m-2 0h4l5 7-4 4m-5-11-5 7 4 4'],
].map(([id, name, rule, path]) => ({id, name, rule, icon: svg(path)}));

// ゲームは えらばず ランダム(まえと おなじ ゲームが つづかない)。むずかしさだけ えらぶ。
export function mountMiniGame({onReward, onClose, onFinish} = {}) {
  const root = document.getElementById('miniGame');
  let game = null, level = 'normal', score = 0, frame = null, rewarded = false, spin = 0;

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
    const showGame = g => { wheel.querySelector('.game-pick-icon').innerHTML = g.icon; wheel.querySelector('b').textContent = g.name; };
    const sync = () => {
      panel.querySelectorAll('.game-level').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.level === level)));
      q('rule').textContent = `${game.rule}（さいだい 180びょう）`;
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
    stop();
    panel.hidden = true;
    score = 0;
    head(game.name);
    frame = document.createElement('iframe');
    frame.className = 'reward-game-frame';
    frame.title = game.name;
    frame.src = './games/tetemaru-' + game.id + '/index.html?level=' + level;
    root.append(frame);
    frame.focus({preventScroll:true});
  }

  function stop() {
    clearTimeout(spin);
    frame?.remove();
    frame = null;
  }

  window.addEventListener('message', event => {
    if (!frame || event.source !== frame.contentWindow || event.origin !== location.origin) return;
    const result = event.data;
    if (result?.type === 'tetemaru-game-exit') {
      (onFinish ?? close)();
      return;
    }
    if (result?.type !== 'tetemaru-game-result' || !Number.isInteger(result.stars) ||
        result.stars < 0 || result.stars > 3) return;
    score = Number.isFinite(result.score) ? Math.max(0, Math.round(result.score)) : 0;
    end(result.stars);
  });

  function end(rating) {
    stop();
    head(game.name);
    showStats(true);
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
    const words = ['おしい！', 'やったね！', 'じょうず！ すごいね！', 'かんぺき！ ほしの めいじんだね！'][rating];
    panel.className = 'game-panel game-result';
    panel.innerHTML = `
      <p class="game-panel-title">${score}てん${isBest && score > 0 ? '<span class="game-new">さいこう きろく！</span>' : ''}</p>
      <div class="game-rating" aria-label="★${rating}つ">${[0, 1, 2].map(i => svg(STAR_PATH, i < rating ? 'on' : '')).join('')}</div>
      <p class="game-panel-sub">${words}</p>
      ${reward || rewardNote()}
      <button type="button" class="start-btn game-start" data-act="quit">おわる</button>`;
    panel.onclick = null;
    const quit = panel.querySelector('[data-act="quit"]');
    quit.onclick = onFinish ?? close;
    panel.hidden = false;
    quit.focus({preventScroll: true});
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
