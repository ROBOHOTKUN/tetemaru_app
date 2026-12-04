// Individual games keep their result open until the player leaves the page.
export function focusGameResult(button) {
  const result = button.closest('.stage-overlay, .game-panel') ?? button;
  for (let active = result; active !== document.body; active = active.parentElement) {
    for (const sibling of active.parentElement.children) {
      if (sibling !== active) sibling.inert = true;
    }
  }
  button.focus({preventScroll: true});
}

export function finishGame() {
  if (window.parent !== window) {
    window.parent.postMessage({type: 'tetemaru-game-exit'}, location.origin);
    return;
  }
  const home = new URL('../child.html', import.meta.url);
  if (new URLSearchParams(location.search).get('mode') === 'demo') {
    home.searchParams.set('mode', 'demo');
  }
  location.replace(home.href);
}
