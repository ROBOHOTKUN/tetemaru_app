import {finishGame, focusGameResult} from '../finish.js';
import { TOWERS } from './data.js';
import { generateStage } from './map-gen.js';
import { createSoundEngine } from './sound.js';
import { createTDEngine } from './td-engine.js';

const SHORT_TOWER_NAMES = {
  bottle: 'ハート砲',
  snow: 'こおり星',
  sun: 'ひまわり',
  fan: 'かざぐるま',
  rocket: 'ロケット',
};

const MEDAL_LABELS = {
  gold: 'GOLD',
  silver: 'SILVER',
  bronze: 'BRONZE',
};

const GUIDE_MESSAGES = {
  select_tile: '① 光るマスをタップして タワーをおく場所をえらぼう！',
  build_tower: '② 下からタワーをえらんで配置！（まずは 💗 ハート砲がおすすめ）',
  prop_tip: '③ OK！自動で攻撃するよ。キノコやお菓子もタップで壊せるよ！',
};

const els = {
  hudWave: document.getElementById('hudWave'),
  hudCoins: document.getElementById('hudCoins'),
  hudHp: document.getElementById('hudHp'),
  speedBtn: document.getElementById('speedBtn'),
  pauseBtn: document.getElementById('pauseBtn'),
  soundBtn: document.getElementById('soundBtn'),
  helpBtn: document.getElementById('helpBtn'),

  stripTheme: document.getElementById('stripTheme'),
  stripSeed: document.getElementById('stripSeed'),
  stripModifier: document.getElementById('stripModifier'),
  stripTimer: document.getElementById('stripTimer'),

  canvas: document.getElementById('tdCanvas'),

  guideBanner: document.getElementById('guideBanner'),
  guideText: document.getElementById('guideText'),
  dismissGuideBtn: document.getElementById('dismissGuideBtn'),

  titleOverlay: document.getElementById('titleOverlay'),
  previewTheme: document.getElementById('previewTheme'),
  previewSeed: document.getElementById('previewSeed'),
  previewModifier: document.getElementById('previewModifier'),
  previewModDesc: document.getElementById('previewModDesc'),
  rerollMapBtn: document.getElementById('rerollMapBtn'),
  startGameBtn: document.getElementById('startGameBtn'),

  perkOverlay: document.getElementById('perkOverlay'),
  perkEyebrow: document.getElementById('perkEyebrow'),
  perkChoices: document.getElementById('perkChoices'),

  pauseOverlay: document.getElementById('pauseOverlay'),
  pauseMeta: document.getElementById('pauseMeta'),
  resumeBtn: document.getElementById('resumeBtn'),
  restartNewMapBtn: document.getElementById('restartNewMapBtn'),

  resultOverlay: document.getElementById('resultOverlay'),
  resultMedal: document.getElementById('resultMedal'),
  resultMedalLabel: document.getElementById('resultMedalLabel'),
  resultTitle: document.getElementById('resultTitle'),
  resultSub: document.getElementById('resultSub'),
  statWave: document.getElementById('statWave'),
  statHp: document.getElementById('statHp'),
  statProps: document.getElementById('statProps'),
  finishGameBtn: document.getElementById('finishGameBtn'),

  helpOverlay: document.getElementById('helpOverlay'),
  closeHelpBtn: document.getElementById('closeHelpBtn'),

  dockBuild: document.getElementById('dockBuild'),
  towerButtons: document.getElementById('towerButtons'),
  dockTower: document.getElementById('dockTower'),
  selTowerIcon: document.getElementById('selTowerIcon'),
  selTowerName: document.getElementById('selTowerName'),
  selTowerLv: document.getElementById('selTowerLv'),
  upgradeBtn: document.getElementById('upgradeBtn'),
  upgradeCostLabel: document.getElementById('upgradeCostLabel'),
  sellBtn: document.getElementById('sellBtn'),
  sellValueLabel: document.getElementById('sellValueLabel'),
  closeTowerDockBtn: document.getElementById('closeTowerDockBtn'),

  dockIdle: document.getElementById('dockIdle'),
  dockStatusChip: document.getElementById('dockStatusChip'),
  dockStatusText: document.getElementById('dockStatusText'),
  dockHelperBtn: document.getElementById('dockHelperBtn'),
};

const sound = createSoundEngine();
let currentStage = generateStage();
let latestSnapshot = null;
let lastTargetLabel = '';
let towerButtonNodes = [];
let helpOpen = false;
let pausedByHelp = false;

function syncSoundButton() {
  const muted = sound.isMuted();
  els.soundBtn.textContent = muted ? '🔇' : '🔊';
  els.soundBtn.classList.toggle('is-muted', muted);
  els.soundBtn.setAttribute('aria-pressed', String(muted));
  els.soundBtn.setAttribute('aria-label', muted ? 'おとをオンにする' : 'おとをオフにする');
}

function buildTowerDockButtons() {
  els.towerButtons.innerHTML = '';
  towerButtonNodes = TOWERS.map(tower => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tower-btn';
    btn.dataset.towerId = tower.id;

    const recBadge = document.createElement('span');
    recBadge.className = 'tower-rec-badge';
    recBadge.textContent = 'おすすめ';
    recBadge.hidden = true;

    const icon = document.createElement('span');
    icon.className = 'tower-btn-icon';
    icon.textContent = tower.icon;

    const name = document.createElement('span');
    name.className = 'tower-btn-name';
    name.textContent = SHORT_TOWER_NAMES[tower.id] || tower.name;

    const cost = document.createElement('span');
    cost.className = 'tower-btn-cost';
    cost.textContent = `${tower.levels[0].cost}G`;

    btn.append(recBadge, icon, name, cost);
    btn.addEventListener('click', () => {
      sound.unlock();
      const snap = engine.getSnapshot();
      if (snap.selectedTile?.type === 'empty') {
        engine.buildTower(snap.selectedTile.col, snap.selectedTile.row, tower.id);
      }
    });

    els.towerButtons.appendChild(btn);
    return { btn, tower, recBadge };
  });
}

function renderStageMeta(snap) {
  const theme = snap.theme || currentStage.theme;
  const modifier = snap.modifier || currentStage.modifier;
  const seed = snap.seed || currentStage.seed;

  if (theme) {
    const themeLabel = `${theme.emoji} ${theme.name}`;
    els.stripTheme.textContent = themeLabel;
    els.previewTheme.textContent = themeLabel;
  }

  const seedText = `#${seed}`;
  els.stripSeed.textContent = seedText;
  els.previewSeed.textContent = seedText;

  if (modifier) {
    els.stripModifier.textContent = modifier.name;
    els.previewModifier.textContent = modifier.name;
    els.previewModDesc.textContent = modifier.desc;
  }
}

function renderDock(snap) {
  const sel = snap.selectedTile;
  const guideStep = snap.guide?.step || 'done';

  if (sel?.type === 'empty') {
    els.dockBuild.hidden = false;
    els.dockTower.hidden = true;
    els.dockIdle.hidden = true;

    const isGuidedBuild = snap.phase === 'playing' && guideStep === 'build_tower';
    els.dockBuild.classList.toggle('is-guided', isGuidedBuild);

    for (const item of towerButtonNodes) {
      const baseCost = item.tower.levels[0].cost;
      const disabled = snap.phase !== 'playing' || snap.coins < baseCost;
      const isRec = isGuidedBuild && item.tower.id === 'bottle' && !disabled;
      item.btn.disabled = disabled;
      item.btn.classList.toggle('is-recommended', isRec);
      item.recBadge.hidden = !isRec;
    }
    return;
  }

  els.dockBuild.classList.remove('is-guided');

  if (sel?.type === 'tower') {
    els.dockBuild.hidden = true;
    els.dockTower.hidden = false;
    els.dockIdle.hidden = true;

    els.selTowerIcon.textContent = sel.def.icon;
    els.selTowerName.textContent = sel.def.name;
    els.selTowerLv.textContent = `Lv.${sel.tower.level}`;

    const upgradeMain = els.upgradeBtn.querySelector('.btn-main');
    if (sel.nextCost !== null && sel.nextCost !== undefined) {
      upgradeMain.textContent = 'アップグレード';
      els.upgradeCostLabel.textContent = `(${sel.nextCost}G)`;
      els.upgradeBtn.disabled = snap.phase !== 'playing' || snap.coins < sel.nextCost;
    } else {
      upgradeMain.textContent = 'MAX';
      els.upgradeCostLabel.textContent = 'さいこうLv';
      els.upgradeBtn.disabled = true;
    }

    els.sellValueLabel.textContent = `(+${sel.sellValue}G)`;
    els.sellBtn.disabled = snap.phase !== 'playing';
    return;
  }

  els.dockBuild.hidden = true;
  els.dockTower.hidden = true;
  els.dockIdle.hidden = false;

  if (snap.focusTarget) {
    els.dockStatusChip.classList.add('is-targeting');
    els.dockStatusText.textContent = lastTargetLabel
      ? `🎯 集中攻撃中: ${lastTargetLabel}`
      : '🎯 集中攻撃中';
  } else {
    els.dockStatusChip.classList.remove('is-targeting');
    if (snap.phase === 'idle') {
      els.dockStatusText.textContent = 'マップをえらんで スタート！';
    } else if (guideStep === 'select_tile') {
      els.dockStatusText.textContent = '👆 光る空きマスをタップしよう！';
    } else {
      els.dockStatusText.textContent = '空きマスをタップで配置';
    }
  }

  if (snap.phase === 'idle') {
    els.dockHelperBtn.textContent = '🎲 引き直し';
    els.dockHelperBtn.className = 'dock-helper-btn is-secondary';
    els.dockHelperBtn.disabled = false;
  } else if (snap.canCallEarly) {
    els.dockHelperBtn.textContent =
      guideStep === 'select_tile' ? 'すぐ開始 (+15G)' : '次のウェーブ (+15G)';
    els.dockHelperBtn.className = 'dock-helper-btn';
    els.dockHelperBtn.disabled = false;
  } else {
    els.dockHelperBtn.textContent = `スピード ${snap.speed}x`;
    els.dockHelperBtn.className = 'dock-helper-btn is-secondary';
    els.dockHelperBtn.disabled = snap.phase !== 'playing';
  }
}

function formatClock(sec) {
  const clamped = Math.max(0, Math.ceil(sec));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function renderGuideBanner(snap) {
  const step = snap.guide?.step;
  const msg = GUIDE_MESSAGES[step];
  const shouldShow =
    snap.phase === 'playing' && !snap.paused && !helpOpen && Boolean(msg);

  els.guideBanner.hidden = !shouldShow;
  if (shouldShow) {
    els.guideText.textContent = msg;
  }
}

function renderFromSnapshot(snap) {
  latestSnapshot = snap;
  if (!snap.focusTarget) {
    lastTargetLabel = '';
  }

  els.hudWave.textContent = `Wave ${snap.wave}/${snap.totalWaves}`;
  els.hudCoins.textContent = `💰 ${snap.coins}`;
  els.hudHp.textContent = `♥ ${snap.hp}`;

  els.speedBtn.textContent = `${snap.speed}x`;
  els.speedBtn.classList.toggle('is-fast', snap.speed === 2);
  els.speedBtn.setAttribute('aria-pressed', String(snap.speed === 2));

  els.pauseBtn.disabled = snap.phase !== 'playing';
  els.pauseBtn.textContent = snap.paused ? '▶' : '⏸';
  els.pauseBtn.setAttribute('aria-label', snap.paused ? 'ゲームを再開する' : 'ポーズ');

  renderStageMeta(snap);

  const remaining = snap.timeRemainingSec ?? snap.maxMatchSec ?? 180;
  els.stripTimer.textContent = `⏱ ${formatClock(remaining)}`;
  els.stripTimer.classList.toggle('is-urgent', snap.phase === 'playing' && remaining <= 30);

  els.titleOverlay.hidden = snap.phase !== 'idle';
  els.perkOverlay.hidden = snap.phase !== 'wave_choice';
  els.pauseOverlay.hidden = helpOpen || !(snap.phase === 'playing' && snap.paused);
  els.resultOverlay.hidden = !(snap.phase === 'victory' || snap.phase === 'defeat');
  els.helpOverlay.hidden = !helpOpen;

  if (!els.pauseOverlay.hidden) {
    els.pauseMeta.textContent = `Wave ${snap.wave}/${snap.totalWaves} ・ ♥ ${snap.hp}`;
  }

  renderGuideBanner(snap);
  renderDock(snap);
}

function renderPerkChoices(choices, waveNum) {
  els.perkEyebrow.textContent = `WAVE ${waveNum} クリア！`;
  els.perkChoices.innerHTML = '';

  for (const card of choices) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'perk-option';

    const icon = document.createElement('span');
    icon.className = 'perk-icon';
    icon.textContent = card.icon;

    const body = document.createElement('span');
    body.className = 'perk-body';

    const name = document.createElement('span');
    name.className = 'perk-name';
    name.textContent = card.name;

    const desc = document.createElement('span');
    desc.className = 'perk-desc';
    desc.textContent = card.desc;

    body.append(name, desc);
    btn.append(icon, body);

    btn.addEventListener('click', () => {
      sound.unlock();
      engine.applyUpgradeCard(card.id);
    });

    els.perkChoices.appendChild(btn);
  }
}

function renderGameResult(result) {
  const isVictory = Boolean(result.victory);
  els.resultMedal.className = 'medal-badge';

  if (isVictory) {
    const medal = result.medal || 'bronze';
    els.resultMedal.classList.add(`is-${medal}`);
    els.resultMedalLabel.textContent = MEDAL_LABELS[medal] || 'CLEAR';
    els.resultTitle.textContent = 'ててまるを まもりきった！';
    els.resultSub.textContent =
      medal === 'gold'
        ? 'パーフェクト！ノーダメージの大勝利！'
        : 'おじゃま虫を ぜんぶ退治したよ！';
  } else if (result.timeUp) {
    els.resultMedal.classList.add('is-defeat');
    els.resultMedalLabel.textContent = 'TIME UP';
    els.resultTitle.textContent = 'タイムアップ！';
    els.resultSub.textContent = '3分で しゅうりょう！つぎは もっとはやめに タワーをおこう！';
  } else {
    els.resultMedal.classList.add('is-defeat');
    els.resultMedalLabel.textContent = 'RETRY';
    els.resultTitle.textContent = 'ててまるが びっくりしちゃった…';
    els.resultSub.textContent = 'よく がんばったね！';
  }

  els.statWave.textContent = `${result.wave}/${result.totalWaves}`;
  els.statHp.textContent = `${result.hp}/${result.maxHp}`;
  els.statProps.textContent = `${result.propsBroken}/${result.propsTotal}`;
}

function rerollStageLive() {
  sound.unlock();
  sound.playButton();
  helpOpen = false;
  pausedByHelp = false;
  lastTargetLabel = '';
  currentStage = generateStage();
  engine.loadStage(currentStage);
}

function restartWithNewMap() {
  sound.unlock();
  sound.playButton();
  helpOpen = false;
  pausedByHelp = false;
  lastTargetLabel = '';
  currentStage = generateStage();
  engine.loadStage(currentStage);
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

let engine = null;

engine = createTDEngine({
  canvas: els.canvas,
  sound,
  stage: currentStage,
  assetBaseUrl: new URL('../../', import.meta.url).href,
  onStateChange(snap) {
    renderFromSnapshot(snap);
  },
  onSelectTile(payload) {
    if (payload?.type === 'prop') {
      lastTargetLabel = payload.prop?.name || 'おじゃま物';
    } else if (payload?.type === 'enemy') {
      lastTargetLabel = payload.enemy?.def?.name || 'おじゃま虫';
    } else if (!payload) {
      if (!engine || !engine.getSnapshot().focusTarget) {
        lastTargetLabel = '';
      }
    }
    if (latestSnapshot && engine) {
      renderDock(engine.getSnapshot());
    }
  },
  onWaveChoice(choices) {
    const snap = engine.getSnapshot();
    renderPerkChoices(choices, snap.wave);
    renderFromSnapshot(snap);
  },
  onGameEnd(result) {
    helpOpen = false;
    pausedByHelp = false;
    if (window.parent !== window) {
      const stars = result.medal === 'gold' ? 3 : result.medal === 'silver' ? 2 : 1;
      window.parent.postMessage({type: 'tetemaru-game-result', stars, score: result.wave}, location.origin);
    }
    renderGameResult(result);
    renderFromSnapshot(engine.getSnapshot());
    focusGameResult(els.finishGameBtn);
  },
});

// Wire HUD & Overlay & Dock interactions
els.rerollMapBtn.addEventListener('click', rerollStageLive);

els.startGameBtn.addEventListener('click', () => {
  sound.unlock();
  sound.playButton();
  engine.start();
});

els.speedBtn.addEventListener('click', () => {
  sound.unlock();
  sound.playButton();
  const snap = engine.getSnapshot();
  engine.setSpeed(snap.speed === 2 ? 1 : 2);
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

els.restartNewMapBtn.addEventListener('click', restartWithNewMap);
els.finishGameBtn.addEventListener('click', finishGame);

els.upgradeBtn.addEventListener('click', () => {
  sound.unlock();
  const snap = engine.getSnapshot();
  if (snap.selectedTile?.type === 'tower') {
    engine.upgradeTower(snap.selectedTile.col, snap.selectedTile.row);
  }
});

els.sellBtn.addEventListener('click', () => {
  sound.unlock();
  const snap = engine.getSnapshot();
  if (snap.selectedTile?.type === 'tower') {
    engine.sellTower(snap.selectedTile.col, snap.selectedTile.row);
  }
});

els.closeTowerDockBtn.addEventListener('click', () => {
  sound.unlock();
  sound.playButton();
  engine.clearSelection();
  renderFromSnapshot(engine.getSnapshot());
});

els.dockHelperBtn.addEventListener('click', () => {
  sound.unlock();
  const snap = engine.getSnapshot();
  if (snap.phase === 'idle') {
    rerollStageLive();
  } else if (snap.canCallEarly) {
    sound.playButton();
    engine.callNextWaveEarly();
  } else if (snap.phase === 'playing') {
    sound.playButton();
    engine.setSpeed(snap.speed === 2 ? 1 : 2);
  }
});

// Initial render
buildTowerDockButtons();
syncSoundButton();
renderFromSnapshot(engine.getSnapshot());
