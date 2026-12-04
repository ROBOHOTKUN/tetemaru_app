import { createDashEngine } from './game-engine.js';
import { createSoundEngine } from './sound.js';

const DASH_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 4.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM7.5 19l2-5.5-2-1.5 1.8-4.2c.5-1.1 1.7-1.8 2.9-1.8h1.5c1.1 0 2.1.7 2.5 1.8l1.1 3.2H20v2h-3.6l-.8-2.2-1.5 3.7 2.4 4.5h-2.3l-2.1-3.8-1.9 3.8H7.5Z"/></svg>';

/**
 * Drop-in game definition compatible with minigame.js GAMES array (start(field, level, api)).
 */
export const dashGame = {
  id: 'dash',
  name: 'ててまるダッシュ',
  icon: DASH_ICON,
  rule: {
    easy: 'しょうがいぶつを ジャンプで よけよう！ほしは +2てん！',
    normal: 'ながおしで おおきく ジャンプ！ほしは +2てん！',
    hard: 'くるまや はこを よけよう！ぶつかると −1てん！',
  },
  seconds: { easy: 25, normal: 25, hard: 25 },
  goals: { easy: [6, 12, 18], normal: [8, 15, 22], hard: [10, 18, 26] },

  start(field, level, api) {
    const wrap = document.createElement('div');
    wrap.className = 'dash-mini-wrap';

    const stage = document.createElement('div');
    stage.className = 'dash-mini-stage';

    const canvas = document.createElement('canvas');
    canvas.className = 'dash-mini-canvas';
    canvas.setAttribute('aria-label', 'ててまるダッシュのゲーム画面');

    const kmhBadge = document.createElement('span');
    kmhBadge.className = 'dash-mini-speed';
    kmhBadge.textContent = '30 km/h';

    stage.append(canvas, kmhBadge);

    const jumpBtn = document.createElement('button');
    jumpBtn.type = 'button';
    jumpBtn.className = 'dash-mini-jump';
    jumpBtn.innerHTML =
      '<span class="jump-charge" aria-hidden="true"></span><span class="jump-label">ジャンプ！</span><small>ポンッと小ジャンプ ／ ぎゅっと長押しで大ジャンプ</small>';
    const chargeBar = jumpBtn.querySelector('.jump-charge');

    wrap.append(stage, jumpBtn);
    field.append(wrap);

    const sound = createSoundEngine();
    const reducedQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const engine = createDashEngine({
      canvas,
      sound,
      mode: 'timed',
      level,
      assetBaseUrl: new URL('../../', import.meta.url).href,
      onStats(stats) {
        kmhBadge.textContent = `${stats.kmh} km/h`;
        chargeBar.style.transform = `scaleX(${stats.charge || 0})`;
      },
      onScore(delta) {
        api.add(delta);
      },
    });

    engine.startRun();

    let pointerHeld = false;
    let keyHeld = false;

    const press = e => {
      if (e) e.preventDefault();
      sound.unlock();
      if (!pointerHeld) {
        pointerHeld = true;
        jumpBtn.classList.add('is-pressed');
        if (!sound.isMuted() && !reducedQuery?.matches) navigator.vibrate?.(10);
        engine.pressJump();
      }
    };

    const release = () => {
      if (pointerHeld) {
        pointerHeld = false;
        jumpBtn.classList.remove('is-pressed');
        chargeBar.style.transform = 'scaleX(0)';
        engine.releaseJump();
      }
    };

    const preventContext = e => e.preventDefault();

    const onKeyDown = e => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        if (!keyHeld) {
          keyHeld = true;
          sound.unlock();
          jumpBtn.classList.add('is-pressed');
          engine.pressJump();
        }
      }
    };

    const onKeyUp = e => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        keyHeld = false;
        jumpBtn.classList.remove('is-pressed');
        engine.releaseJump();
      }
    };

    jumpBtn.addEventListener('contextmenu', preventContext);
    canvas.addEventListener('contextmenu', preventContext);
    jumpBtn.addEventListener('pointerdown', press);
    canvas.addEventListener('pointerdown', press);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
      jumpBtn.removeEventListener('contextmenu', preventContext);
      canvas.removeEventListener('contextmenu', preventContext);
      jumpBtn.removeEventListener('pointerdown', press);
      canvas.removeEventListener('pointerdown', press);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      engine.destroy();
      sound.dispose();
    };
  },
};
