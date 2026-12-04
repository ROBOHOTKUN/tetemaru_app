import {subjectRuby} from './curriculum.js';
const upperGrade = () => document.documentElement.dataset.upperGrade === 'true';
// The interactive controls and heart gauge use the ZIP child screen's behavior.
// 勉強した じかんを「25ふん」「1じかん20ふん」の かたちに する
export function studyTimeText(milliseconds){
 const minutes=Math.floor(Math.max(0,milliseconds||0)/60000);
 if(minutes<60)return minutes+(upperGrade()?'分':'ふん');
 const h=Math.floor(minutes/60),m=minutes%60;
 return h+(upperGrade()?'時間':'じかん')+(m?m+(upperGrade()?'分':'ふん'):'');
}
const SUBJECT_INFO={'算数':['さんすう','var(--coral)'],'国語':['こくご','var(--coral)'],'英語':['えいご','#D9785F'],'理科':['りか','#3F97B0'],'社会':['しゃかい','#C98E14'],'そのほか':['そのほか','#8C6BC0']};
let todaySessions=[];
// がんばりの まる: きょうの 合計を 出し、おすと くわしい シートを ひらく
export function showStudyHours(milliseconds,sessions=[]){
 todaySessions=sessions;
 const tile=document.querySelector('.sat-tr'),value=tile.querySelector('.sat-value');
 const text=studyTimeText(milliseconds);
 const minutes=Math.floor(Math.max(0,milliseconds||0)/60000);
 if(minutes>=60){
  const h=Math.floor(minutes/60),m=minutes%60;
  value.innerHTML='<span class="sat-hm">'+h+(upperGrade()?'時間':'じかん')+(m?'<br>'+m+(upperGrade()?'分':'ふん'):'')+'</span>';
 }else value.textContent=text;
 tile.setAttribute('aria-label','がんばり '+text+'、くわしく みる');
 const sheet=document.getElementById('effortSheet');
 if(sheet?.open)renderEffort(milliseconds);
 tile.dataset.total=String(milliseconds||0);
}
function renderEffort(total){
 document.getElementById('effortTotal').textContent=studyTimeText(total);
 const count=todaySessions.length;
 document.getElementById('effortCount').textContent=upperGrade()?(count?count+'回勉強したよ':'まだ勉強していないよ'):(count?count+'かい べんきょう したよ':'まだ べんきょう していないよ');
 const bySubject=new Map();
 for(const s of todaySessions){const k=s.subject||'そのほか';const e=bySubject.get(k)||{ms:0,n:0};e.ms+=Number(s.ms)||0;e.n++;bySubject.set(k,e)}
 const max=Math.max(1,...[...bySubject.values()].map(e=>e.ms));
 const list=document.getElementById('effortList');
 list.replaceChildren(...[...bySubject].sort((a,b)=>b[1].ms-a[1].ms).map(([k,e])=>{
  const [,color]=SUBJECT_INFO[k]||[k,'#8C6BC0'];
  const li=document.createElement('li');
  li.style.setProperty('--c',color);
  li.innerHTML='<span class="effort-name"></span><span class="effort-bar"><i style="width:'+Math.max(6,e.ms/max*100)+'%"></i></span><span class="effort-min"></span>';
  li.querySelector('.effort-name').replaceChildren(subjectRuby(k));
  li.querySelector('.effort-min').textContent=studyTimeText(e.ms)+'・'+e.n+(upperGrade()?'回':'かい');
  return li;
 }));
 list.hidden=!bySubject.size;
}
// なかよし度・がんばり の シートは、外(うしろの くらい ところ)を おしても とじる
for(const id of ['affinitySheet','effortSheet']){
 const sheet=document.getElementById(id);
 sheet?.addEventListener('click',e=>{if(e.target===sheet)sheet.close()});
}
// The hug keeps its spring response. Sheet buttons use their native pressed state.
document.addEventListener('pointerdown',e=>{
 const sat=e.target.closest('#hugBtn');
 if(!sat||!e.isPrimary)return;
 sat.classList.remove('sat-tap');void sat.offsetWidth;sat.classList.add('sat-tap');
 clearTimeout(sat._tapTimer);sat._tapTimer=setTimeout(()=>sat.classList.remove('sat-tap'),700);
},{passive:true});
document.addEventListener('click',e=>{
 const tile=e.target.closest('#effortBtn');if(!tile)return;
 renderEffort(Number(tile.dataset.total)||0);
 document.getElementById('effortSheet').showModal();
});

export function mountChildUI(prefs,savePref){
let greeting="きょうも いっしょに がんばろう!";
function setPref(key,value){prefs[key]=value;savePref(key,value)}
// ---- ててまる(3D)とセリフ ----
const tetemaru = document.getElementById("mainPal");
const speechEl = document.getElementById("speech");
let speechTimer = null;
function setSpeech(text, { voice = true, keep = false } = {}) {
  speechEl.textContent = text;
  speechEl.classList.remove("pop");
  void speechEl.offsetWidth;
  speechEl.classList.add("pop");
  if (voice) sayIfOn(text);
  clearTimeout(speechTimer);
  if (!keep) speechTimer = setTimeout(() => { speechEl.textContent = greeting; }, 4000);
}

// タップの反応(viewer.js が選ぶ)ごとのセリフ
const TAP_LINES = {
  wave: ["やあ!", "おーい!"],
  happy: ["わーい!", "くるっと まわったよ!"],
  bounce: ["ぴょん ぴょん!", "いっしょに あそぼ!"],
  hug: ["ぎゅーっ!", "えへへ、うれしいな!"],
  sway: ["くすぐったいよ〜", "てれちゃうな〜"],
};
tetemaru.addEventListener("pal-tap", (e) => {
  const lines = TAP_LINES[e.detail?.kind] || TAP_LINES.wave;
  setSpeech(lines[Math.floor(Math.random() * lines.length)]);
});

// ---- あたたかさ(下から出るシート) ----
const heat = document.getElementById("heat");
const heatLabel = document.getElementById("heatLabel");
const heatSatValue = document.getElementById("heatSatValue");
const heatSheet = document.getElementById("heatSheet");
const heatSat = document.getElementById("heatSat");
// ててまるの体を温めるヒーター。ぎゅっとしたときに服ごしに温かく感じる範囲で、
// 低温やけどを避けるため 40ど を上限にする(ひとの肌は 33〜34ど、体温は 36〜37ど くらい)。
const heatZone = document.getElementById("heatZone");
const heatNote = document.getElementById("heatNote");
const heatOff = document.getElementById("heatOff");
const HEAT_MIN = 34, HEAT_MAX = 40, HEAT_DEFAULT = 37;
const HEAT_ZONES = [
  [35, "ほんのり", "ぎゅっと すると、ほんのり あったかい。"],
  [37, "ひとはだ", "ぎゅっと すると、ひとはだ くらいの ぬくもり。"],
  [39, "ぽかぽか", "ぎゅっと すると、ぽかぽか あったかい。"],
  [40, "しっかり", "さむい ひに ぴったりの あたたかさ。"],
];
const savedHeat = Number(prefs.heat);
let heatOn = prefs.heatOn !== false && prefs.heatOn !== "off" && prefs.heatOn !== "false";
let manualHeat = savedHeat >= HEAT_MIN && savedHeat <= HEAT_MAX ? savedHeat : HEAT_DEFAULT;
let heatMode = prefs.heatMode === "auto" ? "auto" : "manual";
const modeButtons = heatSheet.querySelectorAll("[data-heat-mode]");
const manualControls = heatSheet.querySelectorAll(".temp-row, .heat-ticks, .heat-zone, .heat-safety, .heat-note");
let roomTemperature = null;
// The device bridge can publish fresh Celsius readings, or null on disconnect.
window.addEventListener("tetemaru-room-temperature", ({detail}) => {
  roomTemperature = Number.isFinite(detail) && detail >= -30 && detail <= 60 ? detail : null;
  if (heatMode === "auto") renderHeat();
});
function renderHeat() {
  const automatic = heatMode === "auto";
  const hasReading = automatic && roomTemperature !== null;
  heat.value = hasReading
    ? Math.max(HEAT_MIN, Math.min(HEAT_MAX, HEAT_DEFAULT + Math.round((22 - roomTemperature) / 3)))
    : manualHeat;
  for (const control of manualControls) control.hidden = automatic;
  heat.disabled = automatic;
  for (const button of modeButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.heatMode === heatMode));
  }
  selectionMotion.indicator(heatSheet.querySelector(".heat-modes"));
  const [, zone, note] = HEAT_ZONES.find(([max]) => Number(heat.value) <= max);
  heatLabel.textContent = !heatOn ? "オフ" : automatic && !hasReading ? "自動" : heat.value + "ど";
  heatSatValue.textContent = heatLabel.textContent;
  heatZone.textContent = heatOn ? zone : "おやすみ";
  heatNote.textContent = heatOn ? note : "いまは あたためて いないよ。";
  heat.setAttribute("aria-valuetext", heat.value + "ど " + zone);
  heatOff.setAttribute("aria-pressed", String(!heatOn));
  heatOff.textContent = heatOn ? "あたためを とめる" : "あたためる";
  heatSheet.classList.toggle("is-off", !heatOn);
}
for (const button of modeButtons) {
  button.addEventListener("click", () => {
    if (heatMode === button.dataset.heatMode) return;
    selectionMotion.change([heatSheet.querySelector(".heat-settings")], () => {
      heatMode = button.dataset.heatMode;
      setPref("heatMode", heatMode);
      renderHeat();
    });
  });
}
heat.addEventListener("input", () => {
  selectionMotion.settle(heat);
  manualHeat = Number(heat.value);
  if (!heatOn) { heatOn = true; setPref("heatOn", true); }
  setPref("heat", heat.value);
  renderHeat();
});
heatOff.addEventListener("click", () => {
  selectionMotion.change([heatSheet.querySelector(".heat-settings")], () => {
    heatOn = !heatOn;
    setPref("heatOn", heatOn);
    renderHeat();
  });
});
renderHeat();
function openHeatSheet() {
  heatSheet.hidden = false;
  heatSheet.classList.add("open");
  renderHeat();
  heatSheet.querySelector('[data-heat-mode][aria-pressed="true"]').focus({preventScroll:true});
}
let heatCloseTimer;
function closeHeatSheet() {
  heatSheet.classList.remove("open");
  clearTimeout(heatCloseTimer);
  if(matchMedia('(prefers-reduced-motion: reduce)').matches) heatSheet.hidden=true;
  else heatCloseTimer=setTimeout(() => { if(!heatSheet.classList.contains("open")) heatSheet.hidden = true; }, 220);
  heatSat.focus({preventScroll:true});
  if (heatOn && heatMode === "auto" && roomTemperature === null) return;
  const t = Number(heat.value);
  setSpeech(!heatOn ? "あたためは おやすみ するね。" : t >= 38 ? "ぽかぽか あったかいよ!" : t <= 35 ? "ほんのり あったかいよ。" : "ひとはだ くらいの あったかさ!");
}
heatSat.addEventListener("click", openHeatSheet);
heatSheet.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeHeatSheet));
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !heatSheet.hidden) closeHeatSheet(); });

// ---- ぎゅっとする:タップ反応 ----
const hugBtn = document.getElementById("hugBtn");
hugBtn.addEventListener("click", () => {
  tetemaru.playMotion?.("hug");
  setSpeech(heatOn ? "ぎゅーっ! あったかいね、ありがとう!" : "ぎゅーっ! ありがとう!");
});

// ---- 声: いつも OFF に 固定(ボタンは「こえ オフ」の 表示のまま、押しても オンに ならない) ----
const voiceToggle = document.getElementById("voiceToggle");
const voiceOn = false;
voiceToggle.setAttribute("aria-pressed", "false");
voiceToggle.setAttribute("aria-disabled", "true");
voiceToggle.setAttribute("aria-label", "ててまるの声は オフ です");

// voice.js の speak() を、声OFFの時は呼ばないようにラップする
function sayIfOn(text) {
  const hour = new Date().getHours();
  if (voiceOn && !(prefs.sleep!=="off" && (hour>=21 || hour<7))) speak(text);
}

const meter = document.getElementById("affinityMeter");
const water = document.getElementById("affinityWaveGroup");
const affinityPctEl = document.getElementById("affinityPct");
const affinityToastEl = document.getElementById("affinityToast");
let displayed = null;
const affinitySheet = document.getElementById('affinitySheet');
const affinityStatus = document.getElementById('affinityStatus');
// なかよし度の シート: いまの レベル・つぎの レベルまで・レベルの だんかい
const AFFINITY_LEVELS = [[0,'はじめまして'],[30,'なかよし'],[60,'だいしんゆう'],[90,'ずっといっしょ']];
function renderAffinitySheet(score){
  affinityStatus.textContent = affinityLevelName(score);
  document.getElementById('affinityScore').textContent = score;
  document.getElementById('affinityBarFill').style.width = score + '%';
  const next = AFFINITY_LEVELS.find(([min]) => min > score);
  document.getElementById('affinityNext').textContent = next
    ? 'あと ' + (next[0] - score) + '% で「' + next[1] + '」に なるよ'
    : 'さいこうの なかよし！ これからも いっしょだよ';
  for (const li of document.querySelectorAll('#affinitySteps li')) {
    const min = Number(li.dataset.min);
    const current = affinityLevelName(score) === li.querySelector('b').textContent;
    li.classList.toggle('reached', score >= min);
    li.classList.toggle('current', current);
    if (current) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
  }
}
meter.addEventListener('click', () => {
  const score = displayed ?? Number.parseInt(affinityPctEl.textContent, 10);
  renderAffinitySheet(score);
  affinitySheet.showModal();
});

function renderAffinity(pct, animate = true) {
  const score = Math.max(0,Math.min(100,Math.round(pct)));
  if (!Number.isFinite(score) || score===displayed) return;
  const ratio = score/100;
  // Leave room for both crests at the narrow tip when the heart is nearly empty.
  const waterY = score===0 ? 24 : 20 - 17*(.62*Math.sqrt(ratio)+.38*ratio);
  water.classList.toggle('settle',animate && displayed!==null);
  water.style.transform = `translateY(${waterY}px)`;
  affinityPctEl.textContent = score + "%";
  meter.setAttribute('aria-label','なかよし度 '+score+'%、くわしく みる');
  if (affinitySheet.open) renderAffinitySheet(score);
  displayed=score;
}

let affinityToastTimer = null;
function celebrateStudy() {
  affinityToastEl.textContent = 'いっしょに勉強して、なかよし度アップ！';
  affinityToastEl.classList.add("show");
  clearTimeout(affinityToastTimer);
  affinityToastTimer = setTimeout(() => affinityToastEl.classList.remove("show"), 1600);
}

function affinityLevelName(n){return n>=90?"ずっといっしょ":n>=60?"だいしんゆう":n>=30?"なかよし":"はじめまして"}
function reveal(){
 document.querySelector("#childPhone").classList.remove("is-intro");
 document.querySelector("#stage").classList.remove("is-collapsed");
}
tetemaru.addEventListener('pal-reveal',reveal,{once:true});
if(tetemaru.querySelector(".ready"))reveal();else setTimeout(reveal,3500);
return {setSpeech,renderAffinity,celebrateStudy,setGreeting(text){greeting=text;setSpeech(text,{voice:false,keep:true})}};
}
