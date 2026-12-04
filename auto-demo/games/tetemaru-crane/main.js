import {finishGame, focusGameResult} from '../finish.js';
import { rollCraneSetup } from './data.js';
import { createSoundEngine } from './sound.js';
import { createCraneEngine } from './crane-engine.js';

const GUIDE_MESSAGES = {
  move_claw: '① ◀ ▶ ボタンか画面なぞりでクレーンをうごかそう！',
  drop_claw: '② 景品の真上で「⬇ つかむ！」をタップ！',
  watch_grab: '③ アームが景品をつかんで取り出し口へ運ぶよ！',
};

const els = {
  hudPlays: document.getElementById('hudPlays'),
  hudScore: document.getElementById('hudScore'),
  hudTimer: document.getElementById('hudTimer'),
  pauseBtn: document.getElementById('pauseBtn'),
  soundBtn: document.getElementById('soundBtn'),
  helpBtn: document.getElementById('helpBtn'),

  stripRule: document.getElementById('stripRule'),
  caughtTray: document.getElementById('caughtTray'),

  canvas: document.getElementById('craneCanvas'),

  guideBanner: document.getElementById('guideBanner'),
  guideText: document.getElementById('guideText'),
  dismissGuideBtn: document.getElementById('dismissGuideBtn'),

  titleOverlay: document.getElementById('titleOverlay'),
  previewRule: document.getElementById('previewRule'),
  previewPower: document.getElementById('previewPower'),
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
  statCount: document.getElementById('statCount'),
  resultPrizes: document.getElementById('resultPrizes'),
  finishGameBtn: document.getElementById('finishGameBtn'),

  powerBtn: document.getElementById('powerBtn'),
  powerBtnIcon: document.getElementById('powerBtnIcon'),
  powerBtnName: document.getElementById('powerBtnName'),
  powerBtnUses: document.getElementById('powerBtnUses'),
  hudBest: document.getElementById('hudBest'),
  moveLeftBtn: document.getElementById('moveLeftBtn'),
  dropBtn: document.getElementById('dropBtn'),
  moveRightBtn: document.getElementById('moveRightBtn'),
};

const sound = createSoundEngine();
let currentSetup = rollCraneSetup();
let helpOpen = false;
let pausedByHelp = false;
let activeMoveDir = 0;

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

function renderSetupMeta(setup) {
  const s = setup || currentSetup;
  if (!s) return;
  els.stripRule.textContent = `${s.rule.icon} ${s.rule.name}`;
  els.previewRule.textContent = `${s.rule.icon} ${s.rule.name}`;
  els.previewPower.textContent = `${s.power.icon} ${s.power.name}（${s.powerUses}回）`;
}

function renderCaughtTray(caughtPrizes) {
  const list = Array.isArray(caughtPrizes) ? caughtPrizes : [];
  if (list.length === 0) {
    els.caughtTray.textContent = '🎁 ゲット 0個';
    return;
  }
  const emojis = list
    .slice(-6)
    .map(p => p.emoji || '🎁')
    .join('');
  els.caughtTray.textContent = `🎁 ${emojis} (${list.length})`;
}

function clearMoveHold() {
  if (activeMoveDir !== 0) {
    activeMoveDir = 0;
    engine?.setMoveDir?.(0);
  }
  els.moveLeftBtn.classList.remove('is-pressed');
  els.moveRightBtn.classList.remove('is-pressed');
}

function renderFromSnapshot(snap) {
  const setup = snap.setup || currentSetup;
  const rem = snap.timeRemainingSec ?? snap.maxRunSec ?? 180;

  els.hudPlays.textContent = `のこり ${snap.playsLeft}回`;
  els.hudScore.textContent = `スコア ${snap.score}`;
  els.hudBest.textContent = `ベスト ${snap.bestScore}`;
  els.hudTimer.textContent = `⏱ ${formatClock(rem)}`;
  els.hudTimer.classList.toggle('is-urgent', snap.phase === 'playing' && rem <= 20);

  els.pauseBtn.disabled = snap.phase !== 'playing';
  els.pauseBtn.textContent = snap.paused ? '▶' : '⏸';
  els.pauseBtn.setAttribute('aria-label', snap.paused ? 'ゲームを再開する' : 'ポーズ');

  renderSetupMeta(setup);
  renderCaughtTray(snap.caughtPrizes);

  els.titleOverlay.hidden = snap.phase !== 'idle';
  els.pauseOverlay.hidden = helpOpen || !(snap.phase === 'playing' && snap.paused);
  els.resultOverlay.hidden = snap.phase !== 'ended';
  els.helpOverlay.hidden = !helpOpen;

  if (!els.pauseOverlay.hidden) {
    els.pauseMeta.textContent = `のこり ${snap.playsLeft}回 ・ ⏱ ${formatClock(rem)}`;
  }

  const guideMsg = GUIDE_MESSAGES[snap.guideStep];
  const showGuide =
    snap.phase === 'playing' && !snap.paused && !helpOpen && Boolean(guideMsg);
  els.guideBanner.hidden = !showGuide;
  if (showGuide) {
    els.guideText.textContent = guideMsg;
  }

  els.powerBtnIcon.textContent = setup.power.icon;
  els.powerBtnName.textContent = setup.power.name;
  els.powerBtnUses.textContent = `(のこり${snap.powerUsesLeft})`;

  const isGripOrWide = setup.power.id === 'super_grip' || setup.power.id === 'wide_claw';
  const powerActive =
    (setup.power.id === 'super_grip' && Boolean(snap.superGripActive)) ||
    (setup.power.id === 'wide_claw' && Boolean(snap.wideClawActive));

  els.powerBtn.disabled =
    snap.phase !== 'playing' ||
    snap.paused ||
    snap.powerUsesLeft <= 0 ||
    powerActive ||
    (isGripOrWide && snap.craneState !== 'ready');

  const isReady = snap.phase === 'playing' && !snap.paused && snap.craneState === 'ready';
  els.moveLeftBtn.disabled = !isReady;
  els.moveRightBtn.disabled = !isReady;
  els.dropBtn.disabled = !isReady;
  if (!isReady) {
    clearMoveHold();
  }
}

function renderGameResult(result) {
  const score = result.score ?? 0;
  const best = result.bestScore ?? score;
  const caught = Array.isArray(result.caughtPrizes) ? result.caughtPrizes : [];

  const stars = score >= 450 ? 3 : score >= 200 ? 2 : 1;
  els.resultStars.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  if (window.parent !== window) {
    window.parent.postMessage({type: 'tetemaru-game-result', stars, score}, location.origin);
  }

  if (result.reason === 'all_clear') {
    els.resultTitle.textContent = 'パーフェクト！';
    els.resultSub.textContent = 'ぜんぶの景品を ゲットしたよ！すごい！';
  } else if (result.reason === 'timeup') {
    els.resultTitle.textContent = '3分間 フィニッシュ！';
    els.resultSub.textContent = '時間いっぱい よくがんばったね！';
  } else {
    els.resultTitle.textContent = 'ぜんぶ おわったよ！🎉';
    els.resultSub.textContent =
      caught.length > 0
        ? 'かわいい景品を ゲットできたね！'
        : 'よく がんばったね！';
  }

  els.statScore.textContent = String(score);
  els.statBest.textContent = String(best);
  els.statCount.textContent = String(caught.length);

  if (caught.length === 0) {
    els.resultPrizes.textContent = 'こんどは ゲットしよう！';
  } else {
    els.resultPrizes.textContent = caught.map(p => p.emoji || '🎁').join(' ');
  }
}

let engine = null;

engine = createCraneEngine({
  canvas: els.canvas,
  sound,
  setup: currentSetup,
  assetBaseUrl: new URL('../../', import.meta.url).href,
  onStateChange(snap) {
    renderFromSnapshot(snap);
  },
  onPrizeGet() {
    if (engine) {
      renderFromSnapshot(engine.getSnapshot());
    }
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
  currentSetup = rollCraneSetup();
  engine.loadSetup(currentSetup);
}

function restartWithNewSetup() {
  sound.unlock();
  sound.playButton();
  helpOpen = false;
  pausedByHelp = false;
  currentSetup = rollCraneSetup();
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

function bindHoldMoveButton(btn, dir) {
  const startHold = ev => {
    if (btn.disabled) return;
    ev.preventDefault();
    sound.unlock();
    activeMoveDir = dir;
    btn.classList.add('is-pressed');
    try {
      btn.setPointerCapture(ev.pointerId);
    } catch {
      // Ignore synthetic events without pointer capture.
    }
    engine.setMoveDir(dir);
  };

  const endHold = () => {
    btn.classList.remove('is-pressed');
    if (activeMoveDir === dir) {
      activeMoveDir = 0;
      engine.setMoveDir(0);
    }
  };

  btn.addEventListener('contextmenu', e => e.preventDefault());
  btn.addEventListener('pointerdown', startHold);
  btn.addEventListener('pointerup', endHold);
  btn.addEventListener('pointercancel', endHold);
  btn.addEventListener('lostpointercapture', endHold);
}

els.canvas.addEventListener('contextmenu', e => e.preventDefault());
bindHoldMoveButton(els.moveLeftBtn, -1);
bindHoldMoveButton(els.moveRightBtn, 1);

els.dropBtn.addEventListener('click', () => {
  sound.unlock();
  clearMoveHold();
  engine.dropClaw();
});

els.powerBtn.addEventListener('click', () => {
  sound.unlock();
  engine.usePower();
});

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

syncSoundButton();
renderFromSnapshot(engine.getSnapshot());
