// 勉強終了後のゲーム選択と、学習1回につき1回の星の受け渡し。
const games = [
  ['dash', 'ててまるダッシュ！', 'ジャンプで しょうがいぶつを よけよう', 'M2 16h7l3-8 3 6h7'],
  ['td', 'ててまる まもって！', 'タワーを おいて ててまるを まもろう', 'M12 2l8 3v6c0 5-4 9-8 11-4-2-8-6-8-11V5z'],
  ['merge', 'ててまる ぎゅっとマージ', 'おなじ おかしを くっつけよう', 'M9 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zm13 0a6 6 0 1 1-12 0 6 6 0 0 1 12 0z'],
  ['bounce', 'ててまる ほしバウンス', 'ほしを はねかえして ブロックを こわそう', 'm2 20 7-15 7 14 6-11m-5 2 5-2 0 5'],
  ['crane', 'ててまる クレーン', 'アームを うごかして けいひんを とろう', 'M12 2v7m-2 0h4l5 7-4 4m-5-11-5 7 4 4'],
];
const STAR_PATH = 'm12 2 3 6.6 7.2.8-5.4 4.9 1.5 7.1L12 17.8 5.7 21.4l1.5-7.1L1.8 9.4 9 8.6z';
const svg = path => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;

export function mountMiniGame({onReward, onClose, onFinish} = {}) {
  const root = document.getElementById('miniGame');
  root.innerHTML = `
    <div class="arcade-head">
      <h2>ゲームを えらぶ</h2>
      <button type="button" class="pill-btn" data-back>とじる</button>
    </div>
    <div class="arcade-list">
      ${games.map(([id, title, rule, icon]) => `<button type="button" data-game="${id}">
        ${svg(icon)}<span><strong>${title}</strong><small>${rule}</small></span>
      </button>`).join('')}
    </div>
    <span class="arcade-reward" role="status"></span>`;
  const list = root.querySelector('.arcade-list');
  const title = root.querySelector('h2');
  const back = root.querySelector('[data-back]');
  const reward = root.querySelector('.arcade-reward');
  let frame = null;
  let lastButton = null;
  let rewarded = false;

  function menu() {
    frame?.remove();
    frame = null;
    list.hidden = false;
    title.textContent = 'ゲームを えらぶ';
    back.textContent = rewarded ? 'おわる' : 'とじる';
    (lastButton || list.firstElementChild).focus({preventScroll:true});
  }

  list.onclick = event => {
    const button = event.target.closest('[data-game]');
    if (!button) return;
    const [id, name] = games.find(([id]) => id === button.dataset.game);
    lastButton = button;
    list.hidden = true;
    title.textContent = name;
    back.textContent = 'えらびなおす';
    frame = document.createElement('iframe');
    frame.title = name;
    frame.src = './games/tetemaru-' + id + '/index.html';
    root.append(frame);
    back.focus({preventScroll:true});
  };

  window.addEventListener('message', event => {
    if (!frame || event.source !== frame.contentWindow || event.origin !== location.origin ||
        event.data?.type !== 'tetemaru-game-result' || rewarded) return;
    const stars = event.data.stars;
    if (!Number.isInteger(stars) || stars < 1 || stars > 3) return;
    rewarded = true;
    reward.textContent = 'ごほうびの ほし ＋' + stars;
    onReward?.(stars);
  });

  back.onclick = () => {
    if (frame) menu();
    else if (rewarded && onFinish) onFinish();
    else close();
  };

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
  function close() {
    offerBox?.remove();
    offerBox = null;
    frame?.remove();
    frame = null;
    root.hidden = true;
    onClose?.();
  }
  document.getElementById('gameOpen').onclick = open;
  return {close, offer, reset() {
    lastButton = null;
    rewarded = false;
    reward.textContent = '';
  }};
}
