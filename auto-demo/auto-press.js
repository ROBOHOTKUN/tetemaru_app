// じどうで すすむとき、ボタンを「おした」ように しずませ、ゆびで タップしたような ひかりの わを だしてから おす。
// まえの ちゅうもんが あれば とりけす。かえりちの かんすうで とりけせる。
const PRESS_MS = 620;

// ボタンの まんなかに タップの わ を だす(ひらいている dialog の なかなら その なかに)
function tapRipple(button) {
  const rect = button.getBoundingClientRect();
  const host = button.closest('dialog[open]');
  const dot = document.createElement('span');
  dot.className = 'auto-tap';
  dot.setAttribute('aria-hidden', 'true');
  let x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
  if (host) {
    const box = host.getBoundingClientRect();
    x += host.scrollLeft - box.left; y += host.scrollTop - box.top;
    dot.style.position = 'absolute';
  }
  dot.style.left = x + 'px'; dot.style.top = y + 'px';
  (host ?? document.body).append(dot);
  setTimeout(() => dot.remove(), 900);
}

export function autoPress(button, {delay = 0, ok = () => true} = {}) {
  let timer = 0, done = false;
  const cancel = () => { done = true; clearTimeout(timer); button?.classList.remove('is-auto-press'); };
  timer = setTimeout(() => {
    if (done || !button || !button.isConnected || button.disabled || !ok()) return cancel();
    button.classList.remove('is-auto-press');
    void button.offsetWidth;
    button.classList.add('is-auto-press');
    tapRipple(button);
    timer = setTimeout(() => {
      button.classList.remove('is-auto-press');
      if (done || !button.isConnected || button.disabled || !ok()) return;
      done = true;
      button.click();
    }, PRESS_MS);
  }, delay);
  return cancel;
}
