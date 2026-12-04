// はいけいの きせかえ: ゲームの ごほうびの ほし(childPrefs.gameStars)を ためると あたらしい はいけいが ひらく。
// さいしょの 3つは はじめから えらべる。ほしは はじめ START_STARS こ もっている。
// えらんだ はいけいは childPrefs.background、みた かずは childPrefs.backgroundSeen に のこす。
const glow = 'radial-gradient(circle at 50% 120px, rgba(255,255,255,0.9) 0 110px, transparent 180px)';
export const BACKGROUNDS = [
  {id:'peach',  name:'いつもの',   stars:0, bg:`${glow}, linear-gradient(180deg, #FFF0EA 0%, #FFE3DA 100%)`},
  {id:'sky',    name:'あおぞら',   stars:0, bg:`radial-gradient(ellipse 70px 26px at 22% 18%, #fff 60%, transparent 62%), radial-gradient(ellipse 90px 30px at 80% 30%, #fff 60%, transparent 62%), ${glow}, linear-gradient(180deg, #CDEBFF 0%, #EAF6FF 100%)`},
  {id:'forest', name:'もり',       stars:0, bg:`${glow}, radial-gradient(circle at 10% 100%, #B8E3A8 0 120px, transparent 122px), radial-gradient(circle at 90% 100%, #A6D995 0 140px, transparent 142px), linear-gradient(180deg, #EFFAE6 0%, #D9F0CB 100%)`},
  {id:'sunset', name:'ゆうやけ',   stars:10, bg:`radial-gradient(circle at 80% 22%, #FFD27A 0 34px, rgba(255,210,122,0) 80px), ${glow}, linear-gradient(180deg, #FFC7A8 0%, #FFE0C2 55%, #F9D4E6 100%)`},
  {id:'sea',    name:'うみ',       stars:15, bg:`${glow}, radial-gradient(ellipse 120% 60px at 50% 100%, #8FD3E8 0 60%, transparent 61%), linear-gradient(180deg, #E4F7F7 0%, #BDE9EE 100%)`},
  {id:'flower', name:'おはなばたけ', stars:20, bg:`radial-gradient(circle, #FF9EB5 0 5px, transparent 6px) 6px 8px/38px 30px, radial-gradient(circle, #FFE07A 0 4px, transparent 5px) 24px 22px/44px 34px, ${glow}, linear-gradient(180deg, #FFF8E8 0%, #E9F7D9 45%, #C9EBB0 100%)`},
  {id:'candy',  name:'おかし',     stars:25, bg:`radial-gradient(circle, rgba(255,255,255,.75) 0 5px, transparent 6px) 0 0/34px 34px, ${glow}, linear-gradient(180deg, #FFD6EC 0%, #E7DAFF 100%)`},
  {id:'space',  name:'うちゅう',     stars:30, bg:`radial-gradient(circle at 82% 16%, #FFC98A 0 22px, transparent 23px), radial-gradient(ellipse 52px 10px at 82% 16%, transparent 0 70%, rgba(255,230,190,.9) 72% 90%, transparent 92%), radial-gradient(circle, #FFFFFF 0 1.4px, transparent 2.2px) 0 0/38px 38px, radial-gradient(circle at 50% 120px, rgba(255,255,255,0.45) 0 110px, transparent 180px), linear-gradient(180deg, #3E3A8C 0%, #6A5BC2 60%, #A68BE0 100%)`},
  {id:'star',   name:'ほしぞら',   stars:40, bg:`radial-gradient(circle, #FFF6C8 0 1.6px, transparent 2.4px) 0 0/46px 46px, radial-gradient(circle, #FFFFFF 0 1.2px, transparent 2px) 23px 17px/52px 52px, radial-gradient(circle at 50% 120px, rgba(255,255,255,0.5) 0 110px, transparent 180px), linear-gradient(180deg, #8C88D8 0%, #C3B8F0 70%, #E6DDFF 100%)`},
  {id:'aurora', name:'オーロラ',     stars:50, bg:`linear-gradient(160deg, transparent 20%, rgba(120,255,200,.45) 32%, transparent 44%), linear-gradient(200deg, transparent 30%, rgba(170,140,255,.45) 42%, transparent 55%), radial-gradient(circle, #FFFFFF 0 1.2px, transparent 2px) 0 0/44px 44px, radial-gradient(circle at 50% 120px, rgba(255,255,255,0.55) 0 110px, transparent 180px), linear-gradient(180deg, #2F5F8F 0%, #5B8FC0 55%, #BFE3F0 100%)`},
  {id:'rainbow',name:'にじ',       stars:60, bg:`radial-gradient(circle at 50% 108%, transparent 0 46%, #CDB4FF 46% 49%, #A8D8FF 49% 52%, #B6F0B0 52% 55%, #FFF0A0 55% 58%, #FFD0A0 58% 61%, #FFB3BE 61% 64%, transparent 64%), ${glow}, linear-gradient(180deg, #FFF8F0 0%, #F3EEFF 100%)`},
];
const byId = id => BACKGROUNDS.find(b => b.id === id) || BACKGROUNDS[0];
const $ = id => document.getElementById(id);
export const START_STARS = 10;
export const starsOf = prefs => Number.isFinite(Number(prefs?.gameStars)) && prefs?.gameStars != null ? Math.max(0, Number(prefs.gameStars)) : START_STARS;

const LOCK = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke-width="2.4"/></svg>';

export function mountBackgrounds(save) {
  const sheet = $('bgSheet'), grid = $('bgGrid'), btn = $('bgBtn'), phone = $('childPhone');
  let stars = START_STARS, current = 'peach', seen = 0;
  const isOpen = b => stars >= b.stars;
  const unlocked = () => BACKGROUNDS.filter(isOpen).length;
  function apply(id) { current = byId(id).id; phone.style.background = byId(id).bg; phone.dataset.bg = current; }
  function choice(b) {
    const open = isOpen(b), el = document.createElement('button');
    el.type = 'button'; el.className = 'bg-choice is-game'; el.dataset.id = b.id; el.disabled = !open;
    el.setAttribute('aria-pressed', String(b.id === current));
    el.innerHTML = `<span class="bg-swatch" style="background:${b.bg.split(glow + ', ').join('')}">${open ? '' : LOCK}</span><b>${b.name}</b><small>${open ? (b.id === current ? 'つかっているよ' : 'えらべるよ') : `ほし${b.stars}こで ひらく`}</small>`;
    return el;
  }
  function render() {
    const next = BACKGROUNDS.find(b => stars < b.stars);
    $('bgNext').textContent = next ? `あと ほし ${next.stars - stars}こで「${next.name}」が ひらくよ。べんきょうの あとの ゲームで あつめよう！` : 'ぜんぶの はいけいが ひらいたよ！すごい！';
    $('bgTotal').textContent = stars + 'こ';
    grid.replaceChildren(...BACKGROUNDS.map(choice));
  }
  grid.addEventListener('click', e => {
    const el = e.target.closest('.bg-choice');
    if (!el || el.disabled) return;
    apply(el.dataset.id); render(); save('background', current);
  });
  btn.addEventListener('click', () => {
    render(); sheet.showModal();
    if (unlocked() > seen) { seen = unlocked(); save('backgroundSeen', seen); btn.classList.remove('has-new'); }
  });
  sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
  // ゲームの ほしが かわるたびに よぶ(1つめの ひきすうは むかしの なごり)。あたらしく ひらいたら true を かえす
  function update(_totalMinutes, prefs) {
    const first = !btn.dataset.ready, before = unlocked();
    stars = starsOf(prefs);
    if (Number.isFinite(prefs?.backgroundSeen)) seen = Math.max(seen, prefs.backgroundSeen);
    else if (first) { seen = unlocked(); save('backgroundSeen', seen); }   // はじめて: いま ひらいている ぶんは あたらしい あつかいに しない
    btn.dataset.ready = '1';
    const want = prefs?.background || current;
    apply(isOpen(byId(want)) ? want : 'peach');
    btn.classList.toggle('has-new', unlocked() > seen);
    if (sheet.open) render();
    return !first && unlocked() > before;
  }
  // まだ みていない あたらしい はいけい(いちばん あとに ひらいたもの)の id。なければ null
  update.newest = () => unlocked() > seen ? BACKGROUNDS.filter(isOpen).at(-1).id : null;
  // デモを さいしょから: みた かずを もどす
  update.resetSeen = n => { seen = n; };
  return update;
}
