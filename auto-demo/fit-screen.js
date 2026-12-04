// 一画面レイアウト: ててまると まわりの まる(.stage-fit、基準の高さ 342px)を、
// ステージに のこった 高さ・はばに あわせて まとめて ちぢめる(fit-screen.css と セット)。
const DESIGN_HEIGHT = 342, DESIGN_WIDTH = 364;

function fit(stage) {
  const scale = Math.min(stage.clientHeight / DESIGN_HEIGHT, stage.clientWidth / DESIGN_WIDTH);
  stage.style.setProperty('--stage-scale', scale.toFixed(3));
  // Use the spare horizontal room on short screens to keep the buttons clear of the arms.
  const badgeOffset = Math.min(190, stage.clientWidth / (2 * scale) - 58);
  if (scale > 0) stage.style.setProperty('--badge-offset', badgeOffset.toFixed(1) + 'px');
  stage.dataset.fit = 'ready';
}

export function fitHomeStage() {
  const stage = document.getElementById('stage');
  fit(stage);
  new ResizeObserver(() => fit(stage)).observe(stage);
}
