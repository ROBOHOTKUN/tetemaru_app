// 一画面レイアウト: ててまると まわりの まる(.stage-fit、もとの大きさ 392px)を、
// ステージに のこった 高さ・はばに あわせて まとめて ちぢめる(fit-screen.css と セット)。
// 元に戻すときは child.html の fit-screen.css / fit-screen.js の 2行を 消す。
const DESIGN_HEIGHT = 392, DESIGN_WIDTH = 350, MIN_SCALE = 0.45;

function fit(stage) {
  const scale = Math.max(MIN_SCALE, Math.min(1, stage.clientHeight / DESIGN_HEIGHT, stage.clientWidth / DESIGN_WIDTH));
  stage.style.setProperty('--stage-scale', scale.toFixed(3));
  stage.dataset.fit = 'ready';
}

const stage = document.getElementById('stage');
if (stage) {
  fit(stage);
  new ResizeObserver(() => fit(stage)).observe(stage);
}
