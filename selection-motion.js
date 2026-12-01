// Shared by the module-based screens and the standalone sample pages.
import('./glass-controls.js');
const selectionMotion = (() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const duration = 200;
  const ease = 'cubic-bezier(.2,.7,.25,1)';
  const runs = new Map();
  const disclosures = new Map();
  const lastChoice = new WeakMap();
  const rimTimers = new WeakMap();
  const picked = '.level-btn.active, [data-heat-mode][aria-pressed="true"], .goal-chip[aria-checked="true"], .bar-labels > .selected';

  function lightRim(group) {
    if (reduced.matches) return;
    clearTimeout(rimTimers.get(group));
    group.classList.add('rim-lit');
    rimTimers.set(group, setTimeout(() => group.classList.remove('rim-lit'), 95));
  }

  function position(group) {
    const item = group.querySelector(picked);
    if (!item || !item.offsetWidth) return;
    const index = Array.prototype.indexOf.call(group.children, item);
    if (lastChoice.has(group) && lastChoice.get(group) !== index) lightRim(group);
    lastChoice.set(group, index);
    group.style.setProperty('--pick-x', item.offsetLeft + 'px');
    group.style.setProperty('--pick-y', item.offsetTop + 'px');
    group.style.setProperty('--pick-w', item.offsetWidth + 'px');
    group.style.setProperty('--pick-h', item.offsetHeight + 'px');
    if (group.classList.contains('level-picker')) {
      const widest = Math.max(...Array.from(group.querySelectorAll('button'), b => b.offsetWidth));
      group.style.setProperty('--pick-max', widest + 'px');
      group.style.setProperty('--pick-scale', item.offsetWidth / widest);
    }
    if (item.classList.contains('goal-chip')) group.style.setProperty('--pick-color', getComputedStyle(item).getPropertyValue('--c'));
    group.classList.add('pick-ready');
  }
  const resize = new ResizeObserver(entries => entries.forEach(({target}) => position(target)));
  const observed = new WeakSet();
  function indicator(group) {
    if (!group) return;
    if (!observed.has(group)) {
      if (group.matches('.heat-modes,.level-picker,.goal-chips')) {
        const lens = document.createElement('tete-glass');
        lens.className = 'choice-lens';
        lens.setAttribute('aria-hidden', 'true');
        group.append(lens);
      }
      resize.observe(group);
      observed.add(group);
      group.addEventListener('pointerdown', e => {
        if (e.isPrimary && e.button === 0 && e.target.closest('button:enabled')) lightRim(group);
      }, {passive:true});
    }
    position(group);
  }
  function settle(node, keepExact = false) {
    function related(target) {
      return (!keepExact || target !== node) && (node.contains(target) || target.contains(node));
    }
    for (const [target, run] of runs) if (related(target)) run.finish();
    for (const [target, finish] of disclosures) if (related(target)) finish();
  }

  // Freeze a purely visual copy. Input, focus and accessibility always belong to
  // the real, synchronously updated controls. Only one text layer paints at a time.
  function capture(node) {
    let frame = node.parentElement;
    if (!frame.classList.contains('selection-frame')) {
      frame = document.createElement('div');
      frame.className = 'selection-frame';
      node.before(frame);
      if (frame.moveBefore) frame.moveBefore(node, null);
      else {
        const focus = node.contains(document.activeElement) ? document.activeElement : null;
        frame.append(node);
        focus?.focus({preventScroll:true});
      }
    }
    const height = frame.getBoundingClientRect().height;
    settle(node, true);
    const prior = runs.get(node);
    const outgoing = prior && getComputedStyle(prior.copy).visibility !== 'hidden' ? prior.copy : node;
    const opacity = Number(getComputedStyle(outgoing).opacity);
    const copy = outgoing.cloneNode(true);
    prior?.finish();
    copy.inert = true;
    copy.setAttribute('aria-hidden', 'true');
    for (const el of [copy, ...copy.querySelectorAll('[id],[name],[autofocus]')]) {
      el.removeAttribute('id'); el.removeAttribute('name'); el.removeAttribute('autofocus');
    }
    copy.classList.add('selection-copy');
    return () => {
      const end = frame.getBoundingClientRect().height;
      frame.append(copy);
      frame.classList.add('selection-running');
      const size = frame.animate([{height: height+'px'}, {height:end+'px'}], {duration,easing:ease});
      const fadeOut = copy.animate([
        {opacity, visibility:'visible'}, {opacity:.58,visibility:'visible',offset:.4},
        {opacity:0,visibility:'hidden',offset:.4}, {opacity:0,visibility:'hidden'}
      ], {duration,fill:'both'});
      const fadeIn = node.animate([
        {opacity:0}, {opacity:0,offset:.4}, {opacity:.58,offset:.4}, {opacity:1}
      ], {duration,fill:'both'});
      function finish() {
        clearTimeout(cleanup);
        size.onfinish = null;
        for (const animation of [size,fadeOut,fadeIn]) animation.cancel();
        copy.remove(); frame.classList.remove('selection-running'); runs.delete(node);
      }
      runs.set(node,{copy,finish});
      const cleanup = setTimeout(finish, duration + 100);
      size.onfinish = finish;
    };
  }
  function change(nodes, update) {
    const start = reduced.matches ? [] : nodes.filter(n => n?.getClientRects().length).map(capture);
    update();
    start.forEach(play => play());
  }
  function disclose(panel, open, animate = true) {
    const height = panel.getBoundingClientRect().height;
    settle(panel, true);
    const opacity = height ? Number(getComputedStyle(panel).opacity) : 0;
    disclosures.get(panel)?.();
    panel.inert = !open;
    panel.hidden = !open;
    panel.style.maxHeight = 'none';
    if (!animate || reduced.matches) return;
    panel.hidden = false;
    const end = open ? panel.scrollHeight : 0;
    const animation = panel.animate([{height:height+'px',opacity},{height:end+'px',opacity:open?1:0}], {duration,easing:ease});
    panel.style.overflow = 'clip';
    function finish() {
      clearTimeout(cleanup);
      animation.onfinish = null;
      animation.cancel();
      panel.hidden = !open;
      panel.style.removeProperty('overflow');
      disclosures.delete(panel);
    }
    disclosures.set(panel,finish);
    const cleanup = setTimeout(finish, duration + 100);
    animation.onfinish = finish;
  }
  reduced.addEventListener('change', () => {
    if (!reduced.matches) return;
    for (const run of runs.values()) run.finish();
    for (const finish of disclosures.values()) finish();
  });
  return {indicator,change,disclose,settle};
})();
