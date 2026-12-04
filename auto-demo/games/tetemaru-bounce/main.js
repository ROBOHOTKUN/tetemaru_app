import {finishGame, focusGameResult} from '../finish.js';
import { rollBounceSetup } from './data.js';
import { createSoundEngine } from './sound.js';
import { createBounceEngine } from './bounce-engine.js';

const GUIDE_MESSAGES = {
  aim_shoot: '① 画面をなぞってねらいを定め、指を離すと発射！',
  watch_bounce: '② ブロックの星やボムに当ててコンボをねらおう！',
};

const els = {
  hudTurn: document.getElementById('hudTurn'),
  hudScore: document.getElementById('hudScore'),
  hudTimer: document.getElementById('hudTimer'),
  pauseBtn: document.getElementById('pauseBtn'),
  soundBtn: document.getElementById('soundBtn'),
  helpBtn: document.getElementById('helpBtn'),

  stripRule: document.getElementById('stripRule'),
  stripDesc: document.getElementById('stripDesc'),
  stripBest: document.getElementById('stripBest'),

  canvas: document.getElementById('bounceCanvas'),

  guideBanner: document.getElementById('guideBanner'),
  guideText: document.getElementById('guideText'),
  dismissGuideBtn: document.getElementById('dismissGuideBtn'),

  titleOverlay: document.getElementById('titleOverlay'),
  previewRule: document.getElementById('previewRule'),
  previewSkill: document.getElementById('previewSkill'),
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
  statBroken: document.getElementById('statBroken'),
  statMaxHits: document.getElementById('statMaxHits'),
  finishGameBtn: document.getElementById('finishGameBtn'),

  dockAiming: document.getElementById('dockAiming'),
  skillBtn: document.getElementById('skillBtn'),
  skillBtnIcon: document.getElementById('skillBtnIcon'),
  skillBtnName: document.getElementById('skillBtnName'),
  skillBtnUses: document.getElementById('skillBtnUses'),
  ballBadge: document.getElementById('ballBadge'),

  dockFiring: document.getElementById('dockFiring'),
  fastBtn: document.getElementById('fastBtn'),
  recallBtn: document.getElementById('recallBtn'),
};

const sound = createSoundEngine();
let currentSetup = rollBounceSetup();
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

function renderSetupMeta(setup, bestScore = 0) {
  const s = setup || currentSetup;
  if (!s) return;
  els.stripRule.textContent = `${s.rule.icon} ${s.rule.name}`;
  els.stripDesc.textContent = s.rule.desc;
  els.stripBest.textContent = `ベスト ${bestScore}`;
  els.previewRule.textContent = `${s.rule.icon} ${s.rule.name}`;
  els.previewSkill.textContent = `${s.skill.icon} ${s.skill.name}（${s.skillUses}回）`;
}

function renderDock(snap, setup) {
  const isFiring = snap.phase === 'playing' && snap.turnState === 'firing';
  if (isFiring) {
    els.dockAiming.hidden = true;
    els.dockFiring.hidden = false;

    const fastActive = Boolean(snap.fastForward);
    els.fastBtn.classList.toggle('is-active', fastActive);
    els.fastBtn.setAttribute('aria-pressed', String(fastActive));
    els.fastBtn.disabled = snap.paused;

    els.recallBtn.disabled = snap.paused || !snap.canRecall;
    return;
  }

  els.dockAiming.hidden = false;
  els.dockFiring.hidden = true;

  els.skillBtnIcon.textContent = setup.skill.icon;
  els.skillBtnName.textContent = setup.skill.name;
  els.skillBtnUses.textContent = `(のこり${snap.skillUsesLeft})`;

  const doubleActive = setup.skill.id === 'double_dmg' && Boolean(snap.doubleDmgActive);
  els.skillBtn.disabled =
    snap.phase !== 'playing' || snap.paused || snap.skillUsesLeft <= 0 || doubleActive;

  els.ballBadge.textContent =
    (snap.nextBallBonus ?? 0) > 0
      ? `⭐ ×${snap.ballCount} (+${snap.nextBallBonus})`
      : `⭐ ×${snap.ballCount}`;
}

function renderFromSnapshot(snap) {
  const setup = snap.setup || currentSetup;
  const rem = snap.timeRemainingSec ?? snap.maxRunSec ?? 180;
  const turnDisplay = Math.max(1, snap.turn || 1);
  const maxTurns = snap.maxTurns || 10;

  els.hudTurn.textContent = `Turn ${turnDisplay}/${maxTurns}`;
  els.hudScore.textContent = `スコア ${snap.score}`;
  els.hudTimer.textContent = `⏱ ${formatClock(rem)}`;
  els.hudTimer.classList.toggle('is-urgent', snap.phase === 'playing' && rem <= 20);

  els.pauseBtn.disabled = snap.phase !== 'playing';
  els.pauseBtn.textContent = snap.paused ? '▶' : '⏸';
  els.pauseBtn.setAttribute('aria-label', snap.paused ? 'ゲームを再開する' : 'ポーズ');

  renderSetupMeta(setup, snap.bestScore ?? 0);

  els.titleOverlay.hidden = snap.phase !== 'idle';
  els.pauseOverlay.hidden = helpOpen || !(snap.phase === 'playing' && snap.paused);
  els.resultOverlay.hidden = snap.phase !== 'ended';
  els.helpOverlay.hidden = !helpOpen;

  if (!els.pauseOverlay.hidden) {
    els.pauseMeta.textContent = `Turn ${turnDisplay}/${maxTurns} ・ ⏱ ${formatClock(rem)}`;
  }

  const guideMsg = GUIDE_MESSAGES[snap.guideStep];
  const showGuide =
    snap.phase === 'playing' && !snap.paused && !helpOpen && Boolean(guideMsg);
  els.guideBanner.hidden = !showGuide;
  if (showGuide) {
    els.guideText.textContent = guideMsg;
  }

  renderDock(snap, setup);
}

function renderGameResult(result) {
  const score = result.score ?? 0;
  const best = result.bestScore ?? score;
  const isClear = result.reason === 'clear';

  const stars = isClear || score >= 1200 ? 3 : score >= 500 ? 2 : 1;
  els.resultStars.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  if (window.parent !== window) {
    window.parent.postMessage({type: 'tetemaru-game-result', stars, score}, location.origin);
  }

  if (isClear) {
    els.resultTitle.textContent = '10ターン クリア！🎉';
    els.resultSub.textContent = 'ぜんぶのターンを 乗りきったよ！すごい！';
  } else if (result.reason === 'timeup') {
    els.resultTitle.textContent = '3分間 フィニッシュ！';
    els.resultSub.textContent = '時間いっぱい よくがんばったね！';
  } else {
    els.resultTitle.textContent = 'せまってきたよ！';
    els.resultSub.textContent = 'つぎは ボムやスキルで 早めにくずそう！';
  }

  els.statScore.textContent = String(score);
  els.statBest.textContent = String(best);
  els.statBroken.textContent = String(result.blocksBroken ?? 0);
  els.statMaxHits.textContent = String(result.maxCombo ?? result.maxHits ?? 0);
}

let engine = null;

engine = createBounceEngine({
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
  currentSetup = rollBounceSetup();
  engine.loadSetup(currentSetup);
}

function restartWithNewSetup() {
  sound.unlock();
  sound.playButton();
  helpOpen = false;
  pausedByHelp = false;
  currentSetup = rollBounceSetup();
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

els.skillBtn.addEventListener('click', () => {
  sound.unlock();
  engine.useSkill();
});

els.fastBtn.addEventListener('click', () => {
  sound.unlock();
  sound.playButton();
  engine.toggleFastForward();
});

els.recallBtn.addEventListener('click', () => {
  sound.unlock();
  sound.playButton();
  engine.recallBalls();
});

syncSoundButton();
renderFromSnapshot(engine.getSnapshot());
