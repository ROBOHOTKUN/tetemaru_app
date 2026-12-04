import {finishGame, focusGameResult} from '../finish.js';
import { TIERS, rollRunSetup } from './data.js';
import { createSoundEngine } from './sound.js';
import { createMergeEngine } from './merge-engine.js';

const GUIDE_MESSAGES = {
  aim_drop: '① 画面を左右になぞって離すと落ちるよ！',
  first_merge: '② 同じお菓子どうしをくっつけて進化させよう！',
};

const els = {
  hudScore: document.getElementById('hudScore'),
  hudBest: document.getElementById('hudBest'),
  hudTimer: document.getElementById('hudTimer'),
  pauseBtn: document.getElementById('pauseBtn'),
  soundBtn: document.getElementById('soundBtn'),
  helpBtn: document.getElementById('helpBtn'),

  stripMood: document.getElementById('stripMood'),
  stripDesc: document.getElementById('stripDesc'),

  canvas: document.getElementById('mergeCanvas'),

  guideBanner: document.getElementById('guideBanner'),
  guideText: document.getElementById('guideText'),
  dismissGuideBtn: document.getElementById('dismissGuideBtn'),

  titleOverlay: document.getElementById('titleOverlay'),
  previewMood: document.getElementById('previewMood'),
  previewItem: document.getElementById('previewItem'),
  rerollBtn: document.getElementById('rerollBtn'),
  startBtn: document.getElementById('startBtn'),

  helpOverlay: document.getElementById('helpOverlay'),
  closeHelpBtn: document.getElementById('closeHelpBtn'),

  pauseOverlay: document.getElementById('pauseOverlay'),
  pauseMeta: document.getElementById('pauseMeta'),
  resumeBtn: document.getElementById('resumeBtn'),
  restartPauseBtn: document.getElementById('restartPauseBtn'),

  resultOverlay: document.getElementById('resultOverlay'),
  resultStars: document.getElementById('resultStars'),
  resultTitle: document.getElementById('resultTitle'),
  resultSub: document.getElementById('resultSub'),
  statScore: document.getElementById('statScore'),
  statBest: document.getElementById('statBest'),
  statMaxTier: document.getElementById('statMaxTier'),
  statMaxChain: document.getElementById('statMaxChain'),
  finishGameBtn: document.getElementById('finishGameBtn'),

  evoStrip: document.getElementById('evoStrip'),
  evoLabel: document.getElementById('evoLabel'),
  itemBtn: document.getElementById('itemBtn'),
  itemBtnIcon: document.getElementById('itemBtnIcon'),
  itemBtnName: document.getElementById('itemBtnName'),
  itemBtnUses: document.getElementById('itemBtnUses'),
  quickResetBtn: document.getElementById('quickResetBtn'),
};

const sound = createSoundEngine();
let currentSetup = rollRunSetup();
let evoPipNodes = [];
let helpOpen = false;
let pausedByHelp = false;

function formatClock(sec) {
  const clamped = Math.max(0, Math.ceil(sec));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function syncSoundButton() {
  const muted = sound.isMuted();
  els.soundBtn.textContent = muted ? '🔇' : '🔊';
  els.soundBtn.classList.toggle('is-muted', muted);
  els.soundBtn.setAttribute('aria-pressed', String(muted));
  els.soundBtn.setAttribute('aria-label', muted ? 'おとをオンにする' : 'おとをオフにする');
}

function buildEvoStrip() {
  els.evoStrip.innerHTML = '';
  evoPipNodes = TIERS.map(tier => {
    const pip = document.createElement('span');
    pip.className = 'evo-pip';
    pip.textContent = tier.emoji;
    pip.title = tier.name;
    els.evoStrip.appendChild(pip);
    return { pip, tier };
  });
}

function renderSetupMeta(setup) {
  const s = setup || currentSetup;
  if (!s) return;
  els.stripMood.textContent = `${s.mood.icon} ${s.mood.name}`;
  els.stripDesc.textContent = s.mood.desc;
  els.previewMood.textContent = `${s.mood.icon} ${s.mood.name}`;
  els.previewItem.textContent = `${s.item.icon} ${s.item.name}（${s.itemUses}回）`;
}

function renderFromSnapshot(snap) {
  const setup = snap.setup || currentSetup;
  const rem = snap.timeRemainingSec ?? snap.maxRunSec ?? 180;

  els.hudScore.textContent = `スコア ${snap.score}`;
  els.hudBest.textContent = `ベスト ${snap.bestScore}`;
  els.hudTimer.textContent = `⏱ ${formatClock(rem)}`;
  els.hudTimer.classList.toggle('is-urgent', snap.phase === 'playing' && rem <= 20);

  els.pauseBtn.disabled = snap.phase !== 'playing';
  els.pauseBtn.textContent = snap.paused ? '▶' : '⏸';
  els.pauseBtn.setAttribute('aria-label', snap.paused ? 'ゲームを再開する' : 'ポーズ');

  renderSetupMeta(setup);

  els.titleOverlay.hidden = snap.phase !== 'idle';
  els.pauseOverlay.hidden = helpOpen || !(snap.phase === 'playing' && snap.paused);
  els.resultOverlay.hidden = snap.phase !== 'ended';
  els.helpOverlay.hidden = !helpOpen;

  if (!els.pauseOverlay.hidden) {
    els.pauseMeta.textContent = `スコア ${snap.score} ・ ⏱ ${formatClock(rem)}`;
  }

  const guideMsg = GUIDE_MESSAGES[snap.guideStep];
  const showGuide =
    snap.phase === 'playing' && !snap.paused && !helpOpen && Boolean(guideMsg);
  els.guideBanner.hidden = !showGuide;
  if (showGuide) {
    els.guideText.textContent = guideMsg;
  }

  const maxReached = snap.maxTierReached ?? 0;
  for (const node of evoPipNodes) {
    node.pip.classList.toggle('is-unlocked', node.tier.tier <= maxReached);
    node.pip.classList.toggle('is-current', node.tier.tier === maxReached);
  }
  els.evoLabel.textContent = TIERS[maxReached]?.name || 'こんぺいとう';

  els.itemBtnIcon.textContent = setup.item.icon;
  els.itemBtnName.textContent = setup.item.name;
  els.itemBtnUses.textContent = `(のこり${snap.itemUsesLeft})`;
  const rainbowLocked = setup.item.id === 'rainbow' && Boolean(snap.currentIsRainbow);
  els.itemBtn.disabled =
    snap.phase !== 'playing' || snap.paused || snap.itemUsesLeft <= 0 || rainbowLocked;

  els.quickResetBtn.disabled = snap.phase === 'idle';
}

function renderGameResult(result) {
  const score = result.score ?? 0;
  const best = result.bestScore ?? score;
  const maxTierIdx = result.maxTierReached ?? 0;
  const maxTierDef = TIERS[maxTierIdx] || TIERS[0];

  const stars = score >= 1200 ? 3 : score >= 500 ? 2 : 1;
  els.resultStars.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  if (window.parent !== window) {
    window.parent.postMessage({type: 'tetemaru-game-result', stars, score}, location.origin);
  }

  if (result.reason === 'timeup') {
    els.resultTitle.textContent = '3分間 フィニッシュ！🎉';
    els.resultSub.textContent =
      (result.goldenCount ?? 0) > 0
        ? '👑 きんててまるも 誕生！だいせいこう！'
        : 'さいごまで ギュッとマージできたね！';
  } else {
    els.resultTitle.textContent = 'いっぱいになったよ！';
    els.resultSub.textContent = 'つぎは おたすけアイテムで すきまを作ろう！';
  }

  els.statScore.textContent = String(score);
  els.statBest.textContent = String(best);
  els.statMaxTier.textContent = `${maxTierDef.emoji} ${maxTierDef.name}`;
  els.statMaxChain.textContent = String(result.maxChain ?? 0);
}

let engine = null;

engine = createMergeEngine({
  canvas: els.canvas,
  sound,
  setup: currentSetup,
  assetBaseUrl: new URL('../../', import.meta.url).href,
  onStateChange(snap) {
    renderFromSnapshot(snap);
  },
  onGameEnd(result) {
    helpOpen = false;
    pausedByHelp = false;
    renderGameResult(result);
    if (engine) {
      renderFromSnapshot(engine.getSnapshot());
    }
    focusGameResult(els.finishGameBtn);
  },
});

function rerollSetupIdle() {
  sound.unlock();
  sound.playButton();
  helpOpen = false;
  pausedByHelp = false;
  currentSetup = rollRunSetup();
  engine.loadSetup(currentSetup);
}

function restartWithNewSetup() {
  sound.unlock();
  sound.playButton();
  helpOpen = false;
  pausedByHelp = false;
  currentSetup = rollRunSetup();
  engine.loadSetup(currentSetup);
  engine.start();
}

function openHelpModal() {
  sound.unlock();
  sound.playButton();
  if (helpOpen) {
    closeHelpModal();
    return;
  }
  helpOpen = true;
  const snap = engine.getSnapshot();
  if (snap.phase === 'playing' && !snap.paused) {
    pausedByHelp = true;
    engine.setPaused(true);
  } else {
    pausedByHelp = false;
  }
  renderFromSnapshot(engine.getSnapshot());
}

function closeHelpModal() {
  sound.unlock();
  sound.playButton();
  helpOpen = false;
  if (pausedByHelp) {
    pausedByHelp = false;
    engine.setPaused(false);
  }
  renderFromSnapshot(engine.getSnapshot());
}

els.rerollBtn.addEventListener('click', rerollSetupIdle);

els.startBtn.addEventListener('click', () => {
  sound.unlock();
  sound.playButton();
  engine.start();
});

els.pauseBtn.addEventListener('click', () => {
  sound.unlock();
  sound.playButton();
  const snap = engine.getSnapshot();
  if (snap.phase === 'playing') {
    engine.setPaused(!snap.paused);
  }
});

els.soundBtn.addEventListener('click', () => {
  const nextMuted = !sound.isMuted();
  sound.setMuted(nextMuted);
  if (!nextMuted) {
    sound.unlock();
    sound.playButton();
  }
  syncSoundButton();
});

els.helpBtn.addEventListener('click', openHelpModal);
els.closeHelpBtn.addEventListener('click', closeHelpModal);

els.dismissGuideBtn.addEventListener('click', () => {
  sound.unlock();
  sound.playButton();
  engine.dismissGuide?.();
});

els.resumeBtn.addEventListener('click', () => {
  sound.unlock();
  sound.playButton();
  engine.setPaused(false);
});

els.restartPauseBtn.addEventListener('click', restartWithNewSetup);
els.finishGameBtn.addEventListener('click', finishGame);
els.quickResetBtn.addEventListener('click', restartWithNewSetup);

els.itemBtn.addEventListener('click', () => {
  sound.unlock();
  engine.useLuckyItem();
});

buildEvoStrip();
syncSoundButton();
renderFromSnapshot(engine.getSnapshot());
