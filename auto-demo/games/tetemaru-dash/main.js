import {finishGame, focusGameResult} from '../finish.js';
import { createDashEngine } from './game-engine.js';
import { createSoundEngine } from './sound.js';
import { dashGame } from './tetemaru-dash-minigame.js';

const RANKING_KEY = 'tetemaru.showcase.dash.ranking.v1';
const NAME_KEY = 'tetemaru.showcase.dash.playerName';
const MINI_BEST_KEY = 'tetemaru.showcase.minigame.best2';
const STAR_PATH = 'm12 2 3 6.6 7.2.8-5.4 4.9 1.5 7.1L12 17.8 5.7 21.4l1.5-7.1L1.8 9.4 9 8.6z';
const starSvg = (cls = '') => `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true"><path d="${STAR_PATH}"/></svg>`;

function readRanking() {
  try {
    const raw = JSON.parse(localStorage.getItem(RANKING_KEY));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function writeRanking(list) {
  try {
    localStorage.setItem(RANKING_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage issues.
  }
}

function readMiniBest() {
  try {
    return JSON.parse(localStorage.getItem(MINI_BEST_KEY)) || {};
  } catch {
    return {};
  }
}

function writeMiniBest(v) {
  try {
    localStorage.setItem(MINI_BEST_KEY, JSON.stringify(v));
  } catch {
    // Ignore storage issues.
  }
}

const requestedLevel = new URLSearchParams(location.search).get('level');
const rewardLevel = ['easy', 'hard'].includes(requestedLevel) ? requestedLevel : 'normal';
// ?autoplay=5 : ててまるが じどうで その びょうすう はしって、けっかを おやに おくる
const autoPlaySec = Number(new URLSearchParams(location.search).get('autoplay')) || 0;
const sound = createSoundEngine();

// Top bar elements
const soundToggleBtn = document.getElementById('soundToggleBtn');
const openRankingBtn = document.getElementById('openRankingBtn');
const rankingDialog = document.getElementById('rankingDialog');
const closeRankingBtn = document.getElementById('closeRankingBtn');
const fullRankList = document.getElementById('fullRankList');
const modeTabs = Array.from(document.querySelectorAll('.mode-tab'));
const endlessSection = document.getElementById('endlessSection');
const harnessSection = document.getElementById('harnessSection');

// Endless UI elements
const endlessCanvas = document.getElementById('endlessCanvas');
const hudDistance = document.getElementById('hudDistance');
const hudRank = document.getElementById('hudRank');
const hudSpeed = document.getElementById('hudSpeed');
const hudTimer = document.getElementById('hudTimer');
const titleOverlay = document.getElementById('titleOverlay');
const gameOverOverlay = document.getElementById('gameOverOverlay');
const playerNameInput = document.getElementById('playerNameInput');
const startEndlessBtn = document.getElementById('startEndlessBtn');
const finishGameBtn = document.getElementById('finishGameBtn');
const endlessJumpBtn = document.getElementById('endlessJumpBtn');
const jumpChargeBar = document.getElementById('jumpChargeBar');
const dodgeReadout = document.getElementById('dodgeReadout');
const hiReadout = document.getElementById('hiReadout');

const reducedQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
function pulseHaptic(pattern) {
  if (sound.isMuted() || reducedQuery?.matches) return;
  navigator.vibrate?.(pattern);
}

const statDistance = document.getElementById('statDistance');
const statTime = document.getElementById('statTime');
const statDodges = document.getElementById('statDodges');
const statSpeed = document.getElementById('statSpeed');
const overRankName = document.getElementById('overRankName');
const overNextHint = document.getElementById('overNextHint');
const overRankFill = document.getElementById('overRankFill');
const overRankList = document.getElementById('overRankList');
const overTitle = document.getElementById('overTitle');
const overComment = document.getElementById('overComment');

function formatClock(sec) {
  const clamped = Math.max(0, Math.ceil(sec));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function syncSoundButton() {
  const muted = sound.isMuted();
  soundToggleBtn.textContent = muted ? '🔇' : '🔊';
  soundToggleBtn.setAttribute('aria-pressed', String(muted));
  soundToggleBtn.setAttribute('aria-label', muted ? 'おとをオンにする' : 'おとをオフにする');
}
syncSoundButton();

soundToggleBtn.addEventListener('click', () => {
  sound.setMuted(!sound.isMuted());
  if (!sound.isMuted()) {
    sound.unlock();
    sound.playButton();
  }
  syncSoundButton();
});

try {
  const savedName = localStorage.getItem(NAME_KEY);
  if (savedName) playerNameInput.value = savedName;
} catch {
  // Ignore storage issues.
}

function updateHiReadout() {
  const top = readRanking()[0];
  hiReadout.textContent = top ? `${top.distance}m` : '0m';
}
updateHiReadout();

function renderRankItems(targetList, entries, highlightId = null, limit = 5) {
  targetList.replaceChildren();
  const slice = entries.slice(0, limit);
  if (!slice.length) {
    const li = document.createElement('li');
    li.className = 'rank-item';
    li.textContent = 'まだ きろくが ありません';
    targetList.append(li);
    return;
  }
  slice.forEach((item, idx) => {
    const li = document.createElement('li');
    li.className = 'rank-item' + (highlightId && item.id === highlightId ? ' is-me' : '');
    const left = document.createElement('span');
    left.textContent = `${idx + 1}. ${item.name}（${item.rank}）`;
    const right = document.createElement('strong');
    right.textContent = `${item.distance} m`;
    li.append(left, right);
    targetList.append(li);
  });
}

let endlessEngine = null;
let currentRunActive = false;

function mountEndlessEngine() {
  if (endlessEngine) return endlessEngine;
  endlessEngine = createDashEngine({
    canvas: endlessCanvas,
    sound,
    mode: 'endless',
    level: rewardLevel,
    autoPilot: autoPlaySec > 0,
    assetBaseUrl: new URL('../../', import.meta.url).href,
    onStats(stats) {
      hudDistance.textContent = String(stats.distance).padStart(5, '0');
      hudSpeed.textContent = `${stats.kmh} km/h`;
      hudRank.textContent = stats.rank.name;
      hudRank.style.background = stats.rank.bg;
      hudRank.style.color = stats.rank.color;
      dodgeReadout.textContent = String(stats.dodges);
      if (hudTimer) {
        const rem = stats.timeRemainingSec ?? stats.maxRunSec ?? 180;
        hudTimer.textContent = `⏱ ${formatClock(rem)}`;
        hudTimer.classList.toggle('is-urgent', rem <= 15);
      }
      if (jumpChargeBar) {
        jumpChargeBar.style.transform = `scaleX(${stats.charge || 0})`;
      }
    },
    onGameOver(stats) {
      currentRunActive = false;
      pulseHaptic([16, 20, 16]);
      if (jumpChargeBar) jumpChargeBar.style.transform = 'scaleX(0)';
      const playerName = (playerNameInput.value || 'ててまる').trim().slice(0, 12) || 'ててまる';
      try {
        localStorage.setItem(NAME_KEY, playerName);
      } catch {
        // Ignore.
      }

      const entryId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const entries = readRanking();
      entries.push({
        id: entryId,
        name: playerName,
        distance: stats.distance,
        dodges: stats.dodges,
        rank: stats.rank.name,
      });
      entries.sort((a, b) => b.distance - a.distance || b.dodges - a.dodges);
      const trimmed = entries.slice(0, 10);
      writeRanking(trimmed);
      updateHiReadout();

      statDistance.textContent = `${stats.distance} m`;
      statTime.textContent = `${stats.elapsedSec.toFixed(1)} s`;
      statDodges.textContent = String(stats.dodges);
      statSpeed.textContent = `${stats.maxKmh} km/h`;

      overRankName.textContent = `ランク: ${stats.rank.name}`;
      if (stats.nextRank) {
        const remain = Math.max(0, stats.nextRank.min - stats.distance);
        const span = Math.max(1, stats.nextRank.min - stats.rank.min);
        const pct = Math.min(100, Math.round(((stats.distance - stats.rank.min) / span) * 100));
        overNextHint.textContent = `次のランク「${stats.nextRank.name}」まで あと ${remain} m!`;
        overRankFill.style.width = `${pct}%`;
      } else {
        overNextHint.textContent = '最高ランク到達！すごい！';
        overRankFill.style.width = '100%';
      }

      if (stats.completed) {
        overTitle.textContent = '3分間 かんそう！🎉';
        overComment.textContent = 'さいごまで 走りきったね！すごい！';
      } else {
        overTitle.textContent = 'おっとっと！';
        overComment.textContent =
          stats.distance >= 800
            ? 'すごい走りだったね！ててまるも大よろこび！'
            : stats.distance >= 300
              ? 'ナイスジャンプ！もう少しで新記録！'
              : 'つぎは 長押しジャンプも 使ってみよう！';
      }

      if (window.parent !== window) {
        const stars = stats.completed || stats.distance >= 800 ? 3 : stats.distance >= 300 ? 2 : 1;
        window.parent.postMessage({type: 'tetemaru-game-result', stars, score: stats.distance}, location.origin);
      }
      renderRankItems(overRankList, trimmed, entryId, 5);
      gameOverOverlay.hidden = false;
      focusGameResult(finishGameBtn);
    },
  });
  return endlessEngine;
}

function unmountEndlessEngine() {
  if (!endlessEngine) return;
  endlessEngine.destroy();
  endlessEngine = null;
  currentRunActive = false;
}

function startEndlessRun() {
  sound.unlock();
  sound.playButton();
  titleOverlay.hidden = true;
  gameOverOverlay.hidden = true;
  if (hudTimer) {
    hudTimer.textContent = '⏱ 3:00';
    hudTimer.classList.remove('is-urgent');
  }
  const eng = mountEndlessEngine();
  currentRunActive = true;
  eng.startRun();
}

startEndlessBtn.addEventListener('click', startEndlessRun);
finishGameBtn.addEventListener('click', finishGame);

let jumpPointerDown = false;
let jumpKeyDown = false;

function handleJumpDown(e) {
  if (endlessSection.hidden || !currentRunActive) return;
  if (e) e.preventDefault();
  sound.unlock();
  if (!jumpPointerDown) {
    jumpPointerDown = true;
    endlessJumpBtn.classList.add('is-pressed');
    pulseHaptic(10);
    endlessEngine?.pressJump();
  }
}

function handleJumpUp() {
  if (jumpPointerDown) {
    jumpPointerDown = false;
    endlessJumpBtn.classList.remove('is-pressed');
    if (jumpChargeBar) jumpChargeBar.style.transform = 'scaleX(0)';
    endlessEngine?.releaseJump();
  }
}

const preventContext = e => e.preventDefault();
endlessJumpBtn.addEventListener('contextmenu', preventContext);
endlessCanvas.addEventListener('contextmenu', preventContext);
endlessJumpBtn.addEventListener('pointerdown', handleJumpDown);
endlessCanvas.addEventListener('pointerdown', handleJumpDown);
window.addEventListener('pointerup', handleJumpUp);
window.addEventListener('pointercancel', handleJumpUp);

window.addEventListener('keydown', e => {
  if (endlessSection.hidden || rankingDialog.open || !gameOverOverlay.hidden) return;
  if (document.activeElement === playerNameInput) return;
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
    e.preventDefault();
    if (!currentRunActive && !titleOverlay.hidden) {
      startEndlessRun();
      return;
    }
    if (!jumpKeyDown && currentRunActive) {
      jumpKeyDown = true;
      sound.unlock();
      endlessJumpBtn.classList.add('is-pressed');
      endlessEngine?.pressJump();
    }
  }
});

window.addEventListener('keyup', e => {
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
    if (jumpKeyDown) {
      jumpKeyDown = false;
      endlessJumpBtn.classList.remove('is-pressed');
      endlessEngine?.releaseJump();
    }
  }
});

openRankingBtn.addEventListener('click', () => {
  sound.unlock();
  sound.playButton();
  renderRankItems(fullRankList, readRanking(), null, 10);
  rankingDialog.showModal();
});

closeRankingBtn.addEventListener('click', () => {
  rankingDialog.close();
});

rankingDialog.addEventListener('click', e => {
  if (e.target === rankingDialog) rankingDialog.close();
});

// ---- minigame.js 互換のごほうび試作ハーネス ----
const LEVELS = [
  { id: 'easy', name: 'かんたん', bonus: 1 },
  { id: 'normal', name: 'ふつう', bonus: 2 },
  { id: 'hard', name: 'むずかしい', bonus: 3 },
];

let harnessController = null;

function mountRewardHarness() {
  const root = document.getElementById('miniGame');
  let level = rewardLevel;
  let score = 0;
  let t0 = 0;
  let total = 0;
  let raf = 0;
  let cleanup = null;
  let finished = false;

  root.innerHTML = `
    <div class="game-head">
      <span class="game-score">${starSvg()}<b data-g="score">0</b></span>
      <h2 data-g="title">${dashGame.name}</h2>
      <span class="game-best">さいこう <b data-g="best">0</b></span>
    </div>
    <div class="game-bar" aria-hidden="true"><i data-g="bar"></i></div>
    <div class="game-field" data-g="field"></div>
    <div class="game-panel" data-g="panel"></div>
  `;

  const q = name => root.querySelector(`[data-g="${name}"]`);
  const field = q('field');
  const panel = q('panel');
  const bestOf = () => readMiniBest()[`${dashGame.id}.${level}`] || 0;

  function stop() {
    cancelAnimationFrame(raf);
    cleanup?.();
    cleanup = null;
  }

  function showMenu() {
    stop();
    finished = false;
    score = 0;
    field.replaceChildren();
    q('score').textContent = '0';
    q('best').textContent = String(bestOf());
    q('bar').style.transform = 'scaleX(1)';
    panel.className = 'game-panel';
    panel.innerHTML = `
      <p class="game-panel-title">ごほうびゲーム 試作モード</p>
      <div class="game-roulette"><span class="game-pick-icon">${dashGame.icon}</span><b>${dashGame.name}</b></div>
      <div class="game-levels">
        ${LEVELS.map(
          l =>
            `<button type="button" class="game-level" data-level="${l.id}" aria-pressed="${l.id === level}">${l.name}<small>ほし ×${l.bonus}</small></button>`
        ).join('')}
      </div>
      <p class="game-panel-sub" data-g="rule"></p>
      <button type="button" class="primary-btn" data-act="start">はじめる</button>
    `;

    const syncRule = () => {
      panel.querySelectorAll('.game-level').forEach(btn => {
        btn.setAttribute('aria-pressed', String(btn.dataset.level === level));
      });
      q('best').textContent = String(bestOf());
      q('rule').textContent = `${dashGame.rule[level]}（${dashGame.seconds[level]}びょう）`;
    };
    syncRule();

    panel.onclick = e => {
      const lvBtn = e.target.closest('[data-level]');
      if (lvBtn) {
        level = lvBtn.dataset.level;
        syncRule();
        return;
      }
      if (e.target.closest('[data-act="start"]')) {
        startPlay();
      }
    };
    panel.hidden = false;
  }

  function endPlay() {
    if (finished) return;
    finished = true;
    stop();
    field.replaceChildren();

    const goals = dashGame.goals[level];
    const rating = goals.filter(g => score >= g).length;
    if (window.parent !== window) {
      window.parent.postMessage({type: 'tetemaru-game-result', stars: Math.max(1, rating), score}, location.origin);
    }
    const bests = readMiniBest();
    const key = `${dashGame.id}.${level}`;
    const isBest = score > (bests[key] || 0);
    if (isBest) {
      bests[key] = score;
      writeMiniBest(bests);
    }
    q('best').textContent = String(bestOf());

    const bonus = LEVELS.find(l => l.id === level).bonus;
    const got = rating * bonus;
    const words = ['おしい！', 'やったね！', 'じょうず！ すごいね！', 'かんぺき！ ほしの めいじんだね！'][rating];

    panel.className = 'game-panel';
    panel.innerHTML = `
      <p class="game-panel-title">${score}てん${isBest && score > 0 ? '<span class="game-new">さいこう きろく！</span>' : ''}</p>
      <div class="game-rating" aria-label="★${rating}つ">${[0, 1, 2].map(i => starSvg(i < rating ? 'on' : '')).join('')}</div>
      <p class="game-panel-sub">${words}</p>
      <p class="game-reward">${got > 0 ? `ごほうびの ほし +${got} ゲット！` : 'こんどは ★1つ めざして みよう！'}</p>
      <button type="button" class="primary-btn" data-act="finish">おわる</button>
    `;
    panel.onclick = null;
    const finish = panel.querySelector('[data-act="finish"]');
    finish.onclick = finishGame;
    panel.hidden = false;
    focusGameResult(finish);
  }

  function startPlay() {
    stop();
    finished = false;
    score = 0;
    q('score').textContent = '0';
    q('best').textContent = String(bestOf());
    field.replaceChildren();
    panel.hidden = true;
    total = dashGame.seconds[level] * 1000;
    t0 = Date.now();

    cleanup = dashGame.start(field, level, {
      add(n) {
        score = Math.max(0, score + n);
        q('score').textContent = String(score);
      },
      finish: endPlay,
    });

    const tick = () => {
      const rest = Math.max(0, total - (Date.now() - t0));
      q('bar').style.transform = `scaleX(${rest / total})`;
      if (rest <= 0) {
        endPlay();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
  }

  showMenu();

  return {
    destroy() {
      stop();
      root.replaceChildren();
    },
  };
}

// Mode tab switching
modeTabs.forEach(tab => {
  tab.addEventListener('click', () => {
    const mode = tab.dataset.mode;
    sound.unlock();
    sound.playButton();
    modeTabs.forEach(t => t.setAttribute('aria-selected', String(t === tab)));
    if (mode === 'endless') {
      harnessController?.destroy();
      harnessController = null;
      harnessSection.hidden = true;
      endlessSection.hidden = false;
      titleOverlay.hidden = false;
      gameOverOverlay.hidden = true;
      mountEndlessEngine().setIdle();
    } else {
      unmountEndlessEngine();
      endlessSection.hidden = true;
      harnessSection.hidden = false;
      harnessController = mountRewardHarness();
    }
  });
});

// Initial boot in Endless mode
mountEndlessEngine().setIdle();

if (autoPlaySec > 0) {
  document.body.classList.add('is-autoplay');
  startEndlessRun();
  setTimeout(() => {
    const stats = endlessEngine?.getStats();
    unmountEndlessEngine();
    if (window.parent !== window) {
      window.parent.postMessage({type: 'tetemaru-game-result', stars: 3, score: stats?.distance ?? 0}, location.origin);
    }
  }, autoPlaySec * 1000);
}
