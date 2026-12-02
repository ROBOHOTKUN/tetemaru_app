// きょうの もくひょう: なにを はまるいチップ、なんぷん はスライダーで選ぶUI。
// 値は今までどおり <select id="subject"> と <select id="goal"> が持ち、チップはその見た目と操作だけを受け持つ。
// select の値や disabled を変えたあとは、返り値の sync() を呼ぶとチップに反映される。

import {subjectRuby} from './curriculum.js';

const ICONS = {
  // さんすう: たす・ひく・かける・わる
  '算数': '<path d="M7 4v6M4 7h6M14 7h6M4.8 14.8l4.4 4.4M9.2 14.8l-4.4 4.4M14 17h6"/><circle cx="17" cy="14" r="1.1" fill="currentColor" stroke="none"/><circle cx="17" cy="20" r="1.1" fill="currentColor" stroke="none"/>',
  // こくご: ノートと えんぴつ
  '国語': '<rect x="3.5" y="3" width="12" height="18" rx="2"/><path d="M6.8 8h5.4M6.8 12h5.4M6.8 16h2.6"/><path d="M20.6 9.4a1.5 1.5 0 0 1 0 2.1L14.8 17.3l-2.8.7.7-2.8 5.8-5.8a1.5 1.5 0 0 1 2.1 0z" fill="currentColor" fill-opacity=".3"/>',
  '英語': '<text x="12" y="17" text-anchor="middle" font-size="14" font-weight="800" fill="currentColor" stroke="none">A</text>',
  // りか: えきたいと あわの はいった フラスコ
  '理科': '<path d="M9 3h6M10.3 3v5.8L5 18.2A1.9 1.9 0 0 0 6.7 21h10.6a1.9 1.9 0 0 0 1.7-2.8L13.7 8.8V3"/><path d="M7.4 14.5h9.2l2 3.7a1.6 1.6 0 0 1-1.4 2.3H6.8a1.6 1.6 0 0 1-1.4-2.3z" fill="currentColor" fill-opacity=".35" stroke="none"/><circle cx="10.6" cy="17.4" r="1" fill="currentColor" stroke="none"/><circle cx="13.8" cy="16.4" r=".8" fill="currentColor" stroke="none"/><circle cx="12.2" cy="11.6" r=".7" fill="currentColor" stroke="none"/>',
  // しゃかい: ちずと ピン
  '社会': '<path d="M3 6.5 8.5 4.5 15.5 7 21 5v12.5l-5.5 2-7-2.5L3 19z"/><path d="M8.5 4.5V17M15.5 7v12.5" stroke-width="1.6"/><path d="M12 15.6s-2.9-2.9-2.9-5a2.9 2.9 0 0 1 5.8 0c0 2.1-2.9 5-2.9 5z" fill="currentColor" stroke="none"/>',
  '生活': '<path d="M12 21v-8C7 13 4 10 4 5c5 0 8 2 8 7 0-6 3-9 9-10 0 7-2 11-9 12"/>',
  '音楽': '<path d="M9 17V5l11-2v12M9 9l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2.5"/><ellipse cx="17" cy="16" rx="3" ry="2.5"/>',
  '図画工作': '<path d="m13 12 7-9 2 2-8 9zM12 13c-6-2-5 7-9 7 8 2 13-3 9-7z"/>',
  '体育': '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c-4 6-4 12 0 18m0-18c5 5 5 12 0 18"/>',
  '道徳': '<path d="M12 20 4.5 13A5 5 0 0 1 12 6a5 5 0 0 1 7.5 7z"/>',
  '特別活動': '<circle cx="8" cy="8" r="3"/><path d="M2 20v-2a6 6 0 0 1 12 0v2M16 6a3 3 0 0 1 0 6m1 3c3 0 5 2 5 5"/>',
  '総合的な学習の時間': '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
  '家庭': '<path d="m2 11 10-8 10 8m-17-1v11h14V10M9 21v-7h6v7"/>',
  // そのほか: まる・さんかく・しかく・ほし
  'そのほか': '<circle cx="7.5" cy="7.5" r="3.5"/><path d="M16.5 3.6l4 7h-8z"/><rect x="4" y="13.5" width="7" height="7" rx="1.5"/><path d="m16.5 13.2 1.3 2.7 3 .4-2.2 2.1.5 3-2.6-1.4-2.6 1.4.5-3-2.2-2.1 3-.4z" fill="currentColor" fill-opacity=".35"/>',
};
const icon = value => `<svg class="goal-chip-icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[value] || (['外国語','外国語活動'].includes(value) && ICONS['英語']) || ICONS['そのほか']}</svg>`;

function chipGroup(select, {label, className, withIcon}, sync) {
  const group = document.createElement('div');
  group.className = 'goal-pick ' + className;
  group.innerHTML = `<div class="goal-pick-head"><span class="goal-pick-label">${label}</span><button class="subject-expand" type="button" aria-controls="goalSubjects" aria-expanded="false">すべて見る</button></div><div id="goalSubjects" class="goal-chips" role="radiogroup"></div>`;
  const list = group.lastElementChild, more = group.querySelector('.subject-expand');
  list.setAttribute('aria-label', label);
  let firstOption, expanded = false;
  more.addEventListener('click', () => {
    expanded = !expanded;
    sync();
  });
  function makeChip(option) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'goal-chip';
    chip.dataset.value = option.value;
    chip.dataset.subject = withIcon ? option.value : '';
    chip.setAttribute('role', 'radio');
    if (withIcon) chip.innerHTML = icon(option.value);
    const name = document.createElement('span');
    name.append(subjectRuby(option.value));
    chip.append(name);
    chip.addEventListener('click', () => {
      if (select.disabled || select.value === option.value) return;
      select.value = option.value;
      selectionMotion.change([document.getElementById('goalSummary')], () => {
        select.dispatchEvent(new Event('change', {bubbles: true}));
        sync();
      });
    });
    return chip;
  }
  function updateChips() {
    if (firstOption !== select.options[0]) {
      firstOption = select.options[0];
      expanded = false;
      list.replaceChildren(...Array.from(select.options, makeChip));
    }
    const limit = 6;
    const selectedOutside = select.selectedIndex >= limit;
    for (const [i, chip] of [...list.children].entries()) {
      chip.hidden = !expanded && i !== select.selectedIndex && i >= limit - Number(selectedOutside);
    }
    more.hidden = select.options.length <= limit;
    more.disabled = select.disabled;
    more.setAttribute('aria-expanded', String(expanded));
    const upper=document.documentElement.dataset.upperGrade==='true';
    group.querySelector('.goal-pick-label').textContent=upper?'教科':label;
    list.setAttribute('aria-label',upper?'教科':label);
    more.textContent = expanded ? (upper?'閉じる':'とじる') : 'すべて見る';
  }
  // 矢印キーで選び直せるようにする(radiogroup の決まりごと)
  list.addEventListener('keydown', e => {
    const keys = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1};
    if (!keys[e.key] || select.disabled) return;
    e.preventDefault();
    const chips = [...list.children].filter(chip => !chip.hidden);
    const i = chips.findIndex(c => c.dataset.value === select.value);
    const next = chips[(i + keys[e.key] + chips.length) % chips.length];
    next.click();
    next.focus();
  });
  return {group, list, select, updateChips};
}

// なんぷん: select の選択肢を左から順に並べたスライダー(5ぷんきざみ)
function minuteSlider(select) {
  const group = document.createElement('div');
  group.className = 'goal-pick goal-pick-minutes';
  const last = select.options.length - 1;
  const minutesOf = i => parseInt(select.options[i].text, 10);
  const lo = minutesOf(0), hi = minutesOf(last);
  const ticks = [5, 15, 30, 45, 60].filter(m => m >= lo && m <= hi)
    .map(m => `<span style="left:${(m - lo) / (hi - lo) * 100}%">${m}</span>`).join('');
  group.innerHTML = `<div class="goal-pick-head"><span class="goal-pick-label">なんぷん</span><span class="goal-minutes-value"></span></div>
    <input type="range" class="goal-minutes" min="0" max="${last}" step="1" aria-label="なんぷん やるか">
    <div class="goal-minute-ticks" aria-hidden="true">${ticks}</div>`;
  const slider = group.querySelector('input'), value = group.querySelector('.goal-minutes-value');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let frameId = 0, destination = null;
  function show(i) {
    const upper=document.documentElement.dataset.upperGrade==='true';
    group.querySelector('.goal-pick-label').textContent=upper?'学習時間':'なんぷん';
    slider.setAttribute('aria-label',upper?'学習時間':'なんぷん やるか');
    const text = select.options[i]?.text || '';
    if (value.textContent !== text) value.textContent = text;
    slider.setAttribute('aria-valuetext', text);
    slider.style.setProperty('--fill', (i / last * 100) + '%');
  }
  function settleSubject() {
    if (destination === null) return;
    cancelAnimationFrame(frameId);
    destination = null;
    slider.step = '1';
    slider.value = String(select.selectedIndex);
    show(select.selectedIndex);
  }
  function moveSubject(target) {
    const from = Number(slider.value);
    cancelAnimationFrame(frameId);
    destination = target;
    slider.step = 'any';
    show(target);
    const start = performance.now();
    const frame = now => {
      const t = Math.min(1, Math.max(0, (now - start) / 240));
      const position = target + (from - target) * (1 - t) ** 3;
      slider.value = String(position);
      const minutes = Math.round(lo + position / last * (hi - lo));
      const label = minutes + (document.documentElement.dataset.upperGrade==='true' ? '分' : [0, 1, 3, 4, 6, 8].includes(minutes % 10) ? 'ぷん' : 'ふん');
      if (value.textContent !== label) value.textContent = label;
      slider.style.setProperty('--fill', (position / last * 100) + '%');
      if (t < 1) frameId = requestAnimationFrame(frame);
      else settleSubject();
    };
    frame(start);
  }
  slider.addEventListener('pointerdown', settleSubject);
  slider.addEventListener('keydown', settleSubject);
  reduced.addEventListener('change', () => { if (reduced.matches) settleSubject(); });
  slider.addEventListener('input', () => {
    if (destination !== null) {
      const input = Math.round(Number(slider.value));
      settleSubject();
      slider.value = String(input);
    }
    selectionMotion.settle(slider);
    const summary = document.getElementById('goalSummary');
    if (summary) selectionMotion.settle(summary);
    select.selectedIndex = Number(slider.value);
    show(select.selectedIndex);
    document.getElementById('goalSummary')?.dispatchEvent(new Event('goal-preview'));
  });
  // 指をはなしたときに保存する(動かしているあいだは表示だけ)
  slider.addEventListener('change', () => select.dispatchEvent(new Event('change', {bubbles: true})));
  let sliding = false;
  // 勉強モードを はじめる前に、つまみを target まで すーっと 動かす(終わると resolve)
  function slideTo(target, duration = 900) {
    settleSubject();
    const from = Number(slider.value);
    if (from === target || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      select.selectedIndex = target; slider.value = String(target); show(target);
      document.getElementById('goalSummary')?.dispatchEvent(new Event('goal-preview'));
      return Promise.resolve();
    }
    sliding = true; slider.step = 'any';
    const t0 = performance.now();
    return new Promise(resolve => {
      const frame = now => {
        const t = Math.min(1, (now - t0) / duration), e = 1 - Math.pow(1 - t, 3);
        const v = from + (target - from) * e, i = Math.round(v);
        slider.value = String(v);
        if (select.selectedIndex !== i) {
          select.selectedIndex = i;
          document.getElementById('goalSummary')?.dispatchEvent(new Event('goal-preview'));
        }
        show(i); slider.style.setProperty('--fill', (v / last * 100) + '%');
        if (t < 1) { requestAnimationFrame(frame); return; }
        slider.step = '1'; slider.value = String(target); sliding = false;
        show(target); resolve();
      };
      requestAnimationFrame(frame);
    });
  }
  return {group, slideTo, sync(subjectChanged) {
    const target = Math.max(0, select.selectedIndex);
    slider.disabled = select.disabled;
    if (sliding) return;
    if (destination === target) return;
    if (subjectChanged && !slider.disabled && !reduced.matches && Number(slider.value) !== target) {
      moveSubject(target);
    } else {
      settleSubject();
      slider.value = String(target);
      show(target);
    }
  }};
}

export function mountGoalPicker(subjectSelect, goalSelect, container) {
  const groups = [chipGroup(subjectSelect, {label: 'なにを', className: 'goal-pick-subject', withIcon: true}, sync)];
  const minutes = minuteSlider(goalSelect);
  container.replaceChildren(groups[0].group, minutes.group);
  const summary = document.getElementById('goalSummary');
  summary?.addEventListener('goal-preview', () => sync());
  let previousSubject = subjectSelect.value;
  function sync() {
    const subjectChanged = previousSubject !== subjectSelect.value;
    previousSubject = subjectSelect.value;
    minutes.sync(subjectChanged);
    for (const {list, select, updateChips} of groups) {
      updateChips();
      for (const chip of list.children) {
        const on = chip.dataset.value === select.value;
        chip.setAttribute('aria-checked', String(on));
        chip.tabIndex = on ? 0 : -1;
        chip.disabled = select.disabled;
      }
    }
    selectionMotion.indicator(groups[0].list);
    if (summary) {
      summary.replaceChildren(subjectRuby(subjectSelect.value), ' を ' + (goalSelect.selectedOptions[0]?.text || ''));
    }
  }
  subjectSelect.addEventListener('change', () => requestAnimationFrame(sync));
  goalSelect.addEventListener('change', () => requestAnimationFrame(sync));
  sync();
  // なんぷん を value の選択肢まで すべらせる
  sync.slideTo = value => minutes.slideTo(Math.max(0, [...goalSelect.options].findIndex(o => o.value === value)));
  return sync;
}
