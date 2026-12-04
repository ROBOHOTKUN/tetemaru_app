import {family,dateAt,newId,verifyParentPin} from './store.js';
import {clearParentAccess,demoTimerKey} from './zip-records.js';
import {topics,demoLogKey,demoStateKey,readDemo,completedDemoSessions} from './demo-topics.js';
import {mountChildUI,showStudyHours} from './child-ui.js';
import {decorateSheet} from './vendor/interaction.js';
import {waveAffinity} from './affinity.js';
import {autoUnlock} from './autofill.js';
import {fitHomeStage} from './fit-screen.js';
import {getStudyGrade,normalizeSubject,subjectLabel,subjectRuby} from './curriculum.js';
import {mountGoalPicker} from './goal-picker.js';
import {mountBackgrounds,starsOf,START_STARS,BACKGROUNDS} from './backgrounds.js';
import {mountMiniGame} from './minigame.js';
import {autoPress} from './auto-press.js';

const $=id=>document.getElementById(id);
const demo=new URLSearchParams(location.search).get('mode')==='demo';
const demoPrefs='tetemaru.demo.child-prefs';
let studyGrade;
const upperGrade = () => studyGrade >= 4;
let previousCopyLevel;
function updateGradeCopy(){
 const upper=upperGrade();
 if(previousCopyLevel===upper)return;
 previousCopyLevel=upper;
 document.documentElement.dataset.upperGrade=String(upper);
 for(const node of document.querySelectorAll('[data-upper-copy]')){
  node.dataset.lowerCopy??=node.textContent;
  node.textContent=upper?node.dataset.upperCopy:node.dataset.lowerCopy;
 }
 for(const [i,option] of Array.from($('goal').options).entries()){
  option.text=upper?goals[i][2]+'分':goals[i][1];
 }
}
// 5〜60ぷん(5ぷんきざみ)。前から使っている値(5分だけ・10分だけ など)はそのまま残す
const goals=[['5分だけ','5ふん',5],['10分だけ','10ぷん',10],['15分','15ふん',15],['20分','20ぷん',20],['25分','25ふん',25],['30分','30ぷん',30],
 ['35分','35ふん',35],['40分','40ぷん',40],['45分','45ふん',45],['50分','50ぷん',50],['55分','55ふん',55],['60分','60ぷん',60]];
const goalMinutes=new Map(goals.map(([key,,minutes])=>[key,minutes]));
const text=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=name=>'<span data-icon="'+name+'" aria-hidden="true"></span>';
const closeButton='<button type="button" class="flow-secondary" data-close>もどる</button>';
const dialog=$('flow'),body=$('flowContent'),overlay=$('lockOverlay');
let profile,prefs,ui,channel,busy=false,pendingRefresh=false;
let lastAffinity=null;
let syncGoal=()=>{};
let syncBackground=()=>false;
let miniGame=null,bgNews=false,bgHold=false,gameFromHome=false,cancelAuto=()=>{},autoRunning=false;
// いちど じどうの デモを みたら、つぎからは「デモを試す」で はじめる
const AUTO_DEMO_KEY='tetemaru.autodemo.played';
const autoDemoPlayed=()=>{try{return localStorage.getItem(AUTO_DEMO_KEY)==='1'}catch{return false}};

async function ensureAffinityStart(){
 if(!profile.childPrefs?.affinityStartDay&&(demo||profile.paired)){
  await load(v=>{
   if(!demo&&!v.paired)return false;
   const child=v.childPrefs??={};
   child.affinityStartDay??=dateAt();
  });
 }
}

function updateAffinity(){
 const child=profile.childPrefs||{},today=dateAt();
 const seed=Number(child.affinity??15);
 const studyDays=profile.history.map(row=>row.affinityDay).filter(Boolean);
 const value=waveAffinity(Number.isFinite(seed)?seed:15,child.affinityStartDay||today,studyDays,today);
 if(lastAffinity===value)return;
 const gained=lastAffinity!==null&&value>lastAffinity;
 ui.renderAffinity(value,lastAffinity!==null);
 if(gained&&studyDays.includes(today))ui.celebrateStudy();
 lastAffinity=value;
}

function loadedDemo(){
 const active=readDemo(demoTimerKey),quiz=readDemo(demoStateKey);
 return {name:'ゆい',nick:'ゆい',paired:true,active:active.id?active:null,quiz:quiz.id?quiz:null,
  history:completedDemoSessions(),childPrefs:readDemo(demoPrefs),preferences:readDemo('tetemaru.demo.parent-prefs')};
}

// Serialize demo read/modify/write across tabs when browser locks are available.
// The family store already runs its changes inside an IndexedDB transaction.
async function load(change){
 if(!demo){profile=await family(change);if(change)channel?.postMessage('refresh');return}
 const update=()=>{
  const value=loadedDemo();
  if(change){
   // Commit completed records before removing a run. Retrying a partially
   // failed save uses the same run ID and cannot append the record twice.
   const fields={history:demoLogKey,active:demoTimerKey,quiz:demoStateKey,childPrefs:demoPrefs};
   const before=Object.fromEntries(Object.keys(fields).map(k=>[k,JSON.stringify(value[k])]));
   if(change(value)!==false){
    for(const [k,key] of Object.entries(fields)){
     const next=JSON.stringify(value[k]);
     if(next===before[k])continue;
     if(value[k]===null)localStorage.removeItem(key);else localStorage.setItem(key,next);
    }
   }
  }
  profile=value;
 };
 if(change&&navigator.locks)await navigator.locks.request('tetemaru.demo.study',update);else update();
}
function transact(fn){
 return async(...args)=>{
  if(busy)return;
  busy=true;
  try{await fn(...args)}catch{
   const msg='ほぞんできなかったよ。もういちど ためしてね。';
   if(dialog.open&&$('sheetError'))$('sheetError').textContent=msg;else ui?.setSpeech(msg,{voice:false,keep:true});
  }finally{busy=false;if(pendingRefresh)await refresh()}
 };
}
function openSheet(name,title,html){
 const opening=!dialog.open;
 const update = () => {
   body.dataset.sheet=name;
   body.innerHTML='<h2 id="sheetTitle" tabindex="-1">'+text(title)+'</h2>'+html+'<p id="sheetError" role="alert"></p>';
 };
 if (!opening && (name === "quiz" || name === "topics")) selectionMotion.change([body], update);
 else { selectionMotion.settle(body); update(); }
 if(opening)dialog.showModal();
 const focus=body.querySelector('input')||body.querySelector('[data-reply]')||$('sheetTitle');
 focus.focus({preventScroll:true});dialog.scrollTop=0;
 decorateSheet(body,name,opening);
}
function closeSheet(){if(dialog.open)dialog.close()}
function formSubmit(fn){
 body.querySelector('form').onsubmit=e=>{
  e.preventDefault();
  const form=e.currentTarget;
  transact(()=>fn(new FormData(form)))();
 };
}
function matchesLanguage(subject){return ['英語','外国語','外国語活動'].includes(subject)}
function schoolSubject(value){
 const normalized=normalizeSubject(value,studyGrade);
 return matchesLanguage(normalized)?'英語':normalized;
}
function preferredGoal(subject){
 const saved=prefs.goalsBySubject?.[subject]??(matchesLanguage(subject)?prefs.goalsBySubject?.[normalizeSubject('英語',studyGrade)]:null);
 return goalMinutes.has(saved)?saved:(matchesLanguage(subject)?'20分':'10分だけ');
}
function updateSubjects(){
 const select=$('subject'),active=profile.active?.subject;
 const options=['国語','算数',...(studyGrade<3?['生活']:['社会','理科']),'英語','そのほか'];
 if(studyGrade<3)options.push('体育');
 // A timer started before a grade change keeps its original subject until it ends.
 const key=JSON.stringify([studyGrade,active||'',...options]);
 if(select.dataset.choices===key)return;
 const prior=profile.history.filter(row=>row.kind!=='quiz').at(-1);
 const wanted=active||schoolSubject(profile.childPrefs?.subject||prior?.subject||'算数');
 select.replaceChildren(...options.map(name=>new Option(subjectLabel(name,studyGrade),name)));
 if(active&&!options.includes(active)){
  const running=new Option(subjectLabel(active,studyGrade),active);
  running.hidden=true;
  select.add(running);
 }
 select.value=active||(options.includes(wanted)?wanted:'算数');
 select.dataset.choices=key;
 $('goal').value=preferredGoal(select.value);
}
// 勉強モードは「なんぷん」を 5ふんに よせてから はじめ、5ふんを 7びょうで すすめて 自動で おわる(デモでも ふつうでも)
const FAST_GOAL='5分だけ',demoDurationMs=7000;
let fastFinishing=null;
// パスワードで おわる シートを ひらいているあいだは タイマーを 止める(hold.at の時点で 固定)
let hold=null;
function elapsed(run,now=Date.now()){
 if(hold&&hold.id===run.id)now=Math.min(now,hold.at);
 const targetMs=goalMinutes.get(run.goal)*60000;
 const accelerated=run.fast && targetMs>0;
 const rate=accelerated?targetMs/demoDurationMs:1;
 const ms=(run.ms||0)+(run.status==='active'&&Number.isFinite(run.since)?Math.max(0,now-run.since)*rate:0);
 return accelerated?Math.min(ms,targetMs):ms;
}
function progress(){
 const run=profile?.active;
 if(!run)return;
 const milliseconds=elapsed(run);
 const seconds=Math.floor(milliseconds/1000);
 const label=[Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
 if($('timer').textContent!==label)$('timer').textContent=label;
 const minutes=goalMinutes.get(run.goal);
 $('lockProgressFill').parentElement.hidden=!minutes;
 if(minutes)$('lockProgressFill').style.transform='scaleX('+Math.min(1,milliseconds/(minutes*60000))+')';
 if(run.fast&&minutes&&seconds>=minutes*60&&!fastFinishing)fastFinishing=transact(()=>finishFast(run.id))().finally(()=>{fastFinishing=null});
}
// 勉強が おわったら、画面いっぱいの ほめる がめんに きりかえる
const praiseLines=['ててまるも うれしいよ。','つぎも いっしょに がんばろうね。','すごい しゅうちゅう りょく だったね！','きょうの きみは キラキラ してるよ。'];
function showPraise(run){
 const over=$('praiseOverlay');
 const subject=run.subject;
 const sec=Math.round((run.ms||0)/1000);
 $('praiseSubject').replaceChildren(subjectRuby(subject));$('praiseSubject').hidden=!subject;
 const [num,unit]=sec>=60?[Math.floor(sec/60),upperGrade()?'分':'ふん']:[sec,upperGrade()?'秒':'びょう'];
 $('praiseMinutes').textContent=num;over.querySelector('.praise-time small').textContent=unit;
 $('praiseTitle').textContent=(profile.nick?profile.nick+'、':'')+'よく がんばったね！';
 $('praiseMsg').textContent=praiseLines[Math.floor(Math.random()*praiseLines.length)];
 miniGame?.reset();
 over.hidden=false;
 for(const selector of ['main','.tabbar','.child-topbar'])document.querySelector(selector).inert=true;
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches)$('praisePal').playMotion?.('happy');
 $('praiseClose').focus({preventScroll:true});
 ui.setSpeech($('praiseTitle').textContent+' '+$('praiseMsg').textContent);
 // すこし ほめてから じどうで「やったー！」
 cancelAuto();cancelAuto=autoPress($('praiseClose'),{delay:2600,ok:()=>!over.hidden&&$('miniGame').hidden});
}
// 「やったー！」: ほめる がめんを とじる(ゲームは ホームの「ゲームをはじめる」から)
const closePraise=()=>closePraiseNow();
function closePraiseNow(){
 cancelAuto();miniGame?.close();bgHold=false;
 $('praiseOverlay').hidden=true;
 if(!paint())ui.setSpeech(upperGrade()?'頑張った時間を記録したよ。':'がんばった じかんを きろく したよ。',{voice:false});
 // 勉強を おえたら じどうで「ゲームをはじめる」
 if(profile.childPrefs?.gameTicket&&!profile.active){
  $('gameOpen').scrollIntoView({block:'center',behavior:'smooth'});
  cancelAuto=autoPress($('gameOpen'),{delay:1100,ok:()=>$('praiseOverlay').hidden&&!profile.active});
 }else{
  const fresh=syncBackground.newest?.();
  if(fresh)autoBackground(fresh);else endAutoDemo();
 }
}
// ゲームの ほしで あたらしい はいけいが ひらいたら: じどうで きせかえを ひらき、その はいけいを えらんで とじる
function autoBackground(id){
 const sheet=$('bgSheet'),timers=[];let stopPress=()=>{};
 const later=(ms,fn)=>timers.push(setTimeout(fn,ms));
 cancelAuto=()=>{timers.forEach(clearTimeout);stopPress()};
 stopPress=autoPress($('bgBtn'),{delay:1300,ok:()=>$('praiseOverlay').hidden&&!profile.active&&!sheet.open&&!dialog.open});
 later(1300+620+250,()=>{
  if(!sheet.open)return endAutoDemo();
  const pick=sheet.querySelector(`.bg-choice[data-id="${id}"]`);if(!pick)return;
  pick.scrollIntoView({block:'nearest',behavior:'smooth'});
  stopPress=autoPress(pick,{delay:1100,ok:()=>sheet.open});
  later(1100+620+1600,()=>{if(sheet.open&&$('childPhone').dataset.bg===id)sheet.close();endAutoDemo()});
 });
}
async function finishFast(id){
 let done=null;
 await load(v=>{
  const run=v.active;if(run?.id!==id)return false;
  if(run.status!=='active'||elapsed(run)<goalMinutes.get(run.goal)*60000)return false;
  const now=Date.now();stopTime(run,now);
  run.status='completed';run.endedAt=now;
  if(run.ms>=60000)run.affinityDay=dateAt(new Date(now));
  if(!v.history.some(s=>s.id===id))v.history.push(run);
  v.active=null;done={...run};(v.childPrefs??={}).gameTicket=true;
 });
 if(done)bgHold=true;
 paint();if(done)showPraise(done);
}
// ごほうびの ゲーム: 勉強を おえると 1かい あそべる(childPrefs.gameTicket)
function updateGameBtn(){
 const open=Boolean(profile.childPrefs?.gameTicket),btn=$('gameOpen');
 btn.disabled=!open;btn.classList.toggle('is-locked',!open);
 $('gameLockNote').textContent=open?'ゲームで ほしを あつめよう！':'べんきょうを おえると あそべるよ';
}
function openGameFromHome(){
 if(!profile.childPrefs?.gameTicket||profile.active)return;
 gameFromHome=true;$('studyNudge').hidden=true;
 $('praiseOverlay').hidden=false;
 for(const selector of ['main','.tabbar','.child-topbar'])document.querySelector(selector).inert=true;
 miniGame.reset();miniGame.open();
}
// ひらいて 15びょう たったら、ててまるから「べんきょうを はじめよう」の おしらせ
function endAutoDemo(){autoRunning=false;$('demoTry').hidden=Boolean(profile.active)||!autoDemoPlayed()}
// 「デモを試す」: デモでは ほしと はいけいを はじめの じょうたいに もどして、もういちど ながれを みせる
async function tryDemo(){
 if(profile.active||autoRunning)return;
 autoRunning=true;$('demoTry').hidden=true;
 if(demo){
  const seenAtStart=BACKGROUNDS.filter(b=>b.stars<=START_STARS).length;
  await load(v=>{const child=v.childPrefs??={};child.gameStars=START_STARS;child.gameTicket=false;child.background='peach';
   child.backgroundSeen=seenAtStart});
  syncBackground.resetSeen?.(seenAtStart);
  paint();
 }
 setTimeout(showStudyNudge,900);
}
function showStudyNudge(){
 if(profile.active){autoRunning=false;return}
 autoRunning=true;try{localStorage.setItem(AUTO_DEMO_KEY,'1')}catch{}
 if(!$('praiseOverlay').hidden||dialog.open){setTimeout(showStudyNudge,3000);return}
 $('studyNudge').hidden=false;
 // とどいて すこし したら じどうで はじまる
 cancelAuto();cancelAuto=autoPress($('studyNudgeGo'),{delay:1800,ok:()=>!$('studyNudge').hidden&&!profile.active});
 ui.setSpeech(upperGrade()?'勉強を始めよう！':'べんきょうを はじめよう！',{voice:false});
}
let progressFrame = 0;
function animateProgress(){
 progressFrame = 0;
 if (document.hidden || profile?.active?.status !== 'active') return;
 progress();
 progressFrame = requestAnimationFrame(animateProgress);
}
function paint(){
 updateGradeCopy();
 updateSubjects();
 updateAffinity();
 const run=profile.active,locked=Boolean(run);
 overlay.classList.toggle('hidden',!locked);
 if(!locked){overlay.classList.remove('is-resting');$('lockPal').dataset.resting='false'}
 for(const selector of ['main','.tabbar','.child-topbar'])document.querySelector(selector).inert=locked;
 const ready=profile.paired&&profile.name&&profile.nick;
 $('subject').disabled=$('goal').disabled=!ready||locked;
 updateGameBtn();
 if(locked)$('studyNudge').hidden=true;
 $('demoTry').hidden=locked||autoRunning||!autoDemoPlayed();
 $('nameBadge').hidden=demo||!ready;
 if(ready){$('nameBadgeText').textContent=profile.nick;$('nameBadgeInitial').textContent=[...profile.nick][0]||'?'}
 const today=dateAt();
 const totalMs=profile.history.reduce((sum,s)=>sum+(s.date===today && Number.isFinite(s.ms)?s.ms:0),0);
 showStudyHours(totalMs,profile.history.filter(s=>s.date===today));
 const allMs=profile.history.reduce((sum,s)=>sum+(Number.isFinite(s.ms)?s.ms:0),0);
 const newBackground=syncBackground(allMs/60000,profile.childPrefs);
 if(locked){
  $('subject').value=run.subject;
  if(goalMinutes.has(run.goal))$('goal').value=run.goal;
  $('lockGoalLabel').replaceChildren(subjectRuby(run.subject), run.subject && run.goal ? ' ／ ' : '', run.goal || '');
  const paused=run.status==='paused';
  document.querySelector('.lock-title').textContent=paused?(upperGrade()?'休憩中':'きゅうけいちゅう'):'勉強モード';
  document.querySelector('.lock-sub').textContent=paused?(upperGrade()?'ててまるもひと休み。':'ててまるも すやすや ひとやすみ。'):(upperGrade()?'勉強した時間を計っています。':'べんきょうした じかんを はかっています。');
  $('pauseLabel').textContent=paused?(upperGrade()?'勉強に戻る':'べんきょうに もどる'):(upperGrade()?'休憩する':'きゅうけい する');
  overlay.classList.toggle('is-resting',paused);
  $('lockPal').dataset.resting=String(paused);
  progress();
 }
 if (locked && !progressFrame && run.status==='active' && !document.hidden) {
  progressFrame=requestAnimationFrame(animateProgress);
 }
 ui.setGreeting(profile.nick+(upperGrade()?'、今日は何をやってみる？':'、きょうは なにを やってみる？'));
 // あたらしい はいけいの おしらせは、ほめる画面を とじてから する
 if(newBackground)bgNews=true;
 const announce=bgNews&&!bgHold&&!locked;
 if(announce){bgNews=false;ui.setSpeech('あたらしい はいけいが ひらいたよ！うえの えの ボタンを おしてみて')}
 syncGoal();
 return announce;
}
// よびかたは専用のシート(child.html の #nameSheet)で変える
const suffixes=['ちゃん','くん','さん'];
const splitName=n=>{const s=suffixes.find(x=>n.endsWith(x)&&n.length>x.length);return s?[n.slice(0,-s.length),s]:[n,'']};
function nameSync(){
 const nick=$('nameInput').value.trim(),[,suffix]=splitName(nick);
 $('namePreview').textContent=nick||'……';
 for(const chip of document.querySelectorAll('.name-chip'))chip.setAttribute('aria-pressed',String(Boolean(nick)&&chip.dataset.suffix===suffix));
 $('nameError').textContent='';
}
function nickname(){
 const sheet=$('nameSheet');
 if(profile.active||!sheet.hidden)return;
 $('nameInput').value=profile.nick||'';nameSync();
 sheet.hidden=false;
 requestAnimationFrame(()=>{sheet.classList.add('open');$('nameInput').focus({preventScroll:true})});
}
function closeName(){
 const sheet=$('nameSheet');
 sheet.classList.remove('open');
 setTimeout(()=>{sheet.hidden=true},220);
 $('nameBadge').focus({preventScroll:true});
}
function setupName(){
 $('nameBadge').onclick=nickname;
 $('nameInput').oninput=nameSync;
 for(const chip of document.querySelectorAll('.name-chip'))chip.onclick=()=>{
  const [base]=splitName($('nameInput').value.trim());
  if(!base){$('nameError').textContent=upperGrade()?'先に名前を入れてね。':'さきに なまえを いれてね。';$('nameInput').focus();return}
  $('nameInput').value=base+chip.dataset.suffix;nameSync();
 };
 $('nameSheet').querySelectorAll('[data-close]').forEach(el=>el.onclick=closeName);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('nameSheet').hidden)closeName()});
 $('nameForm').onsubmit=transact(async e=>{
  e.preventDefault();
  const nick=$('nameInput').value.trim();
  if(!nick){$('nameError').textContent=upperGrade()?'名前を入れてね。':'なまえを いれてね。';$('nameInput').focus();return}
  await load(v=>{if(v.paired&&v.name)v.nick=nick});
  closeName();paint();
  ui?.setSpeech(nick+'、よろしくね！');
 });
}
function startRecord(kind,subject,goal,material=''){
 const now=Date.now();
 return {id:newId(),kind,grade:studyGrade,date:dateAt(),startedAt:now,since:now,subject,goal,material,status:'active',ms:0,
  breaks:[],questions:[],done:'',insight:'',next:''};
}
function stopTime(run,now){
 run.ms=elapsed(run,now);
 if(run.status==='paused'){
  const rest=run.breaks?.at(-1);if(rest&&!rest.endedAt)rest.endedAt=now;
 }
 run.since=null;
}
async function start(){
 await load();
 if(profile.active){paint();return}
 await syncGoal.slideTo?.(FAST_GOAL);
 const subject=$('subject').value,goal=FAST_GOAL;
 await load(v=>{
  if(v.active||!v.paired||!v.nick||(!demo&&!v.pin))return false;
  if(v.quiz?.started){
   suspendQuiz(v.quiz,Date.now());
  }
  v.active={...startRecord('timer',subject,goal),fast:true};
 });
 closeSheet();paint();
}
async function pauseTimer(){
 const id=profile.active?.id;
 await load(v=>{
  const run=v.active;if(!id||run?.id!==id)return false;
  const now=Date.now(),paused=run.status==='paused';
  stopTime(run,now);
  if(paused){run.status='active';run.since=now}
  else{run.status='paused';(run.breaks??=[]).push({startedAt:now,endedAt:null})}
 });
 paint();
}
async function unlock(){
 await load();const id=profile.active?.id;
 if(!id){closeSheet();paint();return}
 const field=demo?'':' inputmode="numeric" pattern="[0-9]{4}" maxlength="4"';
 const help=upperGrade()?'<p>おうちの人のパスワードが自動で入るよ。</p>':'<p>おうちのひとの パスワードが じどうで はいるよ。</p>';
 openSheet('unlock',upperGrade()?'タイマーを終わる':'タイマーを おわる',help+'<form><label>パスワード<input type="text" class="pin-field" name="code" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" required'+field+'></label><button type="submit" class="flow-primary">解除して記録する</button>'+closeButton+'</form>');
 if(!hold){
  hold={id,at:Date.now()};
  // 記録せずに とじたら、止めていた あいだの 分だけ はじまりを ずらして 続きから はかる
  dialog.addEventListener('close',async()=>{
   const held=hold;if(!held)return;
   const gap=Date.now()-held.at;
   try{await load(v=>{const run=v.active;if(run?.id!==held.id||run.status!=='active'||!Number.isFinite(run.since))return false;run.since+=gap})}
   finally{if(hold===held)hold=null}
  },{once:true});
 }
 formSubmit(async data=>{
  const code=String(data.get('code')??'');
  if(!code.length)return;
  await load();const pin=profile.pin;
  if(profile.active?.id!==id){closeSheet();paint();return}
  if(!demo&&(!pin||!await verifyParentPin(code,pin))){
   $('sheetError').textContent='パスワードを確認してください。';return;
  }
  let done=null;
  await load(v=>{
   const run=v.active;if(run?.id!==id||(!demo&&v.pin!==pin))return false;
   const now=Date.now();stopTime(run,now);run.status='completed';run.endedAt=now;
   if(run.ms>=60000)run.affinityDay=dateAt(new Date(now));
   if(!v.history.some(s=>s.id===id))v.history.push(run);
   v.active=null;done={...run};(v.childPrefs??={}).gameTicket=true;
  });
  if(profile.active?.id!==id)hold=null;
  if(profile.active?.id===id){$('sheetError').textContent='パスワードが変更されました。もう一度入力してください。';return}
  if(done)bgHold=true;
  closeSheet();paint();if(done)showPraise(done);
 });
 autoUnlock(body.querySelector('form'));
}
function quizElapsed(q,now=Date.now()){
 return (q.ms||0)+(q.started&&!q.paused?Math.max(0,now-q.since):0);
}
function suspendQuiz(q,now){
 if(!q.started || q.step==='done')return;
 q.ms=quizElapsed(q,now);
 q.started=false;
 q.paused=false;
 const breaks=q.breaks??=[];
 if(!breaks.length || breaks.at(-1).endedAt!=null)breaks.push({startedAt:now,endedAt:null});
}
function quizButton(key,label,primary=false,iconName=''){
 return '<button type="button" class="flow-'+(primary?'primary':'secondary')+'" data-demo="'+key+'">'+(iconName?icon(iconName):'')+text(label)+'</button>';
}
function replyBubble(message){
 return '<div class="chat-reply" data-reply tabindex="-1" role="status"><img src="./friend-front.png" alt="ててまる" width="40" height="40"><p>'+text(message)+'</p></div>';
}
async function pickTopic(){
 await load();if(profile.active){closeSheet();paint();return}
 if(!profile.paired||!profile.nick)return;
 const subject=$('subject').value;
 const existing=profile.quiz;
 const topic=topics.find(t=>t.id===existing?.topicId);
 const resume=existing&&existing.step!=='done'&&topic&&schoolSubject(topic.subject)===subject?quizButton('continue','「'+topic.title+'」のつづき',true):'';
 const choices=topics.filter(t=>schoolSubject(t.subject)===subject).map(t=>'<button type="button" class="flow-secondary" data-topic="'+text(t.id)+'">'+text(t.title)+'</button>').join('');
 openSheet('topics','どの もんだいに する？','<p>'+subjectRuby(subject).outerHTML+' ／ 問題モード</p>'+resume+(choices||'<p>この きょうかの もんだいは、まだ ないよ。</p>')+closeButton);
}
async function beginTopic(id){
 const topic=topics.find(t=>t.id===id&&schoolSubject(t.subject)===$('subject').value);
 if(!topic)return;
 await load(v=>{
  if(v.active||!v.paired||!v.nick)return false;
  v.quiz={...startRecord('quiz',$('subject').value,'まず1問',topic.title),topicId:id,step:'problem',seenHints:0,hint:0,started:true,paused:false};
 });
 if(profile.active){closeSheet();paint();return}
 if(profile.quiz?.topicId===id)showQuestion();
}
function showQuestion(){
 const q=profile.quiz,topic=topics.find(t=>t.id===q?.topicId);
 if(!topic){closeSheet();return}
 let title=topic.title,html='';
 if(q.paused){
  title='ちょっと ひとやすみ。';html=replyBubble(q.hugged?'ぎゅーっ。あったかいね！':'いっしょに のびを しよう。')+quizButton('hug','ててまるを ハグする')+quizButton('resume','もんだいに もどる',true,'play');
 }else if(q.step==='done'){
  title=profile.nick+'、できたね！';html=replyBubble(topic.explanation)+quizButton('choose','ほかの もんだいを えらぶ',true);
 }else{
  html='<p class="chat-problem">'+text(topic.prompt)+'</p><div class="chat-child"><span>'+text(profile.nick)+'</span><p>'+text(topic.question)+'</p></div>';
  if(q.step==='answer')html+=replyBubble(q.feedback||'こたえを えらんでみよう。')+'<div class="chat-choices">'+topic.options.map((o,i)=>quizButton('option-'+i,o)).join('')+'</div>'+quizButton('ask','ヒントをみる',false,'lightbulb');
  else if(q.step==='hint')html+=replyBubble(topic.hints[q.hint])+quizButton(q.hint?'ask':'hint',q.hint?'まえのヒント':'つぎのヒント',false,'lightbulb')+quizButton('answer','こたえてみる',true,'send');
  else html+=quizButton('ask','ててまるに きいてみる',true,'message-circle')+quizButton('answer','こたえてみる',false,'send');
  html+=quizButton('pause','ちょっと やすむ',false,'pause')+quizButton('choose','もんだいを えらびなおす');
 }
 html+='<div class="chat-footer"><a href="parent.html'+(demo?'?mode=demo':'')+'">保護者の記録を見る</a>'+closeButton+'</div>';
 openSheet('quiz',title,html);
}
async function quizAction(key){
 const id=profile.quiz?.id;
 if(!id)return;
 await load(v=>{
  const q=v.quiz,topic=topics.find(t=>t.id===q?.topicId);
  if(v.active||!topic||q.id!==id)return false;
  const now=Date.now();
  if(['choose','leave'].includes(key)){
   suspendQuiz(q,now);
  }else if(key==='continue'&&q.step!=='done'){
   if(!q.started||q.paused){q.since=now;q.started=true;q.paused=false;const br=q.breaks?.at(-1);if(br&&!br.endedAt)br.endedAt=now}
  }else if(!q.started)return false;
  else if(key==='pause'&&!q.paused){q.ms=quizElapsed(q);q.paused=true;q.hugged=false;q.breaks.push({startedAt:now,endedAt:null})}
  else if(key==='resume'&&q.paused){q.paused=false;q.since=now;const br=q.breaks.at(-1);if(br)br.endedAt=now}
  else if(key==='hug')q.hugged=true;
  else if(key==='hint'||key==='ask'){q.step='hint';q.hint=key==='hint'?1:0;q.seenHints=Math.max(q.seenHints||0,q.hint+1)}
  else if(key==='answer'){q.step='answer';q.feedback=''}
  else if(key.startsWith('option-')&&q.step==='answer'){
   if(Number(key.slice(7))!==topic.answer)q.feedback='おしい！ もういちど 考えてみよう。';
   else{
    q.ms=quizElapsed(q);q.started=false;q.step='done';
    if(!v.history.some(s=>s.id===q.id))v.history.push({id:q.id,kind:'quiz',date:dateAt(),affinityDay:dateAt(new Date(now)),startedAt:q.startedAt,endedAt:now,
     status:'completed',...(q.grade?{grade:q.grade}:{}),subject:q.subject||topic.subject,material:topic.title,goal:'まず1問',ms:q.ms,breaks:q.breaks,
     questions:[{text:topic.question,hints:topic.hints.slice(0,q.seenHints)}],done:topic.options[topic.answer],insight:topic.explanation,next:''});
   }
  }
 });
 if(profile.active||profile.quiz?.id!==id){closeSheet();paint();return}
 if(key==='choose'||key==='leave'){closeSheet();paint();return}
 if(key==='hug')$('mainPal').playMotion?.('hug');
 if(profile.quiz.step==='done')$('mainPal').playMotion?.('happy');
 showQuestion();paint();
}
async function refresh(){
 if(document.hidden)return;
 if(busy){pendingRefresh=true;return}
 pendingRefresh=false;
 const old=profile.active?.id,quizId=profile.quiz?.id;
 await load();
 studyGrade=await getStudyGrade(demo);
 await ensureAffinityStart();
 if(profile.active?.id!==old||quizId!==profile.quiz?.id)closeSheet();
 paint();
}
async function init(){
 if(demo){
  for(const link of document.querySelectorAll('.child-topbar a,.child-tab')){const url=new URL(link.href);url.searchParams.set('mode','demo');link.href=url.href}
  $('demoLabel').hidden=false;
 }else clearParentAccess();
 await load();
 studyGrade=await getStudyGrade(demo);
 await ensureAffinityStart();
 if(profile.active&&profile.active.status==='active'&&!Number.isFinite(profile.active.since)){
  // Older foreground-only timers already stored accrued milliseconds. Start the
  // wall clock at migration so time closed under the old app is not added.
  await load(v=>{if(v.active?.status==='active'&&!Number.isFinite(v.active.since))v.active.since=Date.now()});
 }
 prefs={...profile.childPrefs,sleep:profile.preferences?.sleep===false?'off':'on'};
 if(demo){
  $('childLogLink').href=document.querySelector('.effort-log').href='study-log.html?role=child&mode=demo';
  document.querySelector('.tabbar a[aria-current="page"]').href='child.html?mode=demo';
 }
 ui=mountChildUI(prefs,(key,value)=>{load(v=>{(v.childPrefs??={})[key]=value}).catch(()=>{})});
 syncBackground=mountBackgrounds((key,value)=>{load(v=>{(v.childPrefs??={})[key]=value}).catch(()=>{})});
 goals.forEach(([v,l])=>$('goal').add(new Option(l,v)));
 const prior=profile.history.filter(row=>row.kind!=='quiz').at(-1);
 const subject=prefs.subject||prior?.subject||'算数';
 if(!prefs.goalsBySubject){
  prefs.goalsBySubject={};
  const legacyGoal=prefs.goal||(prior?.subject===subject?prior.goal:null);
  if(goalMinutes.has(legacyGoal)&&!(subject==='英語'&&legacyGoal==='10分だけ'))prefs.goalsBySubject[subject]=legacyGoal;
 }
 updateSubjects();
 syncGoal=mountGoalPicker($('subject'),$('goal'),$('goalPicker'));
 async function saveChoice(explicitGoal){
  const selected=$('subject').value;
  if(!explicitGoal)$('goal').value=preferredGoal(selected);
  const goal=$('goal').value;
  if(explicitGoal)prefs.goalsBySubject[selected]=goal;
  await load(v=>{
   const child=v.childPrefs??={};child.subject=selected;child.goal=goal;
   child.goalsBySubject??={...prefs.goalsBySubject};
   if(explicitGoal)child.goalsBySubject[selected]=goal;
  });
 }
 $('subject').onchange=()=>saveChoice(false);$('goal').onchange=()=>saveChoice(true);
 setupName();
 // ゲームの ごほうびの ほしは childPrefs.gameStars に ためて、はいけいの アンロックに つかう
 miniGame=mountMiniGame({onFinish:()=>{gameFromHome=false;closePraiseNow();$('gameOpen').focus({preventScroll:true})},
  onClose:()=>{
   if(!gameFromHome){$('praiseClose').focus({preventScroll:true});return}
   gameFromHome=false;$('praiseOverlay').hidden=true;paint();$('gameOpen').focus({preventScroll:true});
  },
  // あそびおえたら ゲームの けんを つかい、もらった ほしを ためる
  onReward:n=>{load(v=>{const child=v.childPrefs??={};child.gameTicket=false;if(n>0)child.gameStars=starsOf(child)+n}).then(updateGameBtn,()=>{})}});
 $('gameOpen').onclick=openGameFromHome;
 $('studyNudgeGo').onclick=()=>{$('studyNudge').hidden=true;transact(start)()};
 $('studyNudgeClose').onclick=()=>{cancelAuto();$('studyNudge').hidden=true;endAutoDemo()};
 $('demoTry').onclick=()=>transact(tryDemo)();
 $('praiseClose').onclick=closePraise;$('pauseBtn').onclick=transact(pauseTimer);$('unlockBtn').onclick=transact(unlock);
 body.onclick=e=>{
  const choice=e.target.closest('[data-topic]'),action=e.target.closest('[data-demo]');
  if(choice)transact(()=>beginTopic(choice.dataset.topic))();
  else if(action)transact(()=>quizAction(action.dataset.demo))();
  else if(e.target.closest('[data-close]')){
   if(body.dataset.sheet==='quiz')transact(()=>quizAction('leave'))();else closeSheet();
  }
 };
 dialog.addEventListener('cancel',e=>{
  if(body.dataset.sheet==='quiz'){e.preventDefault();transact(()=>quizAction('leave'))()}
 });
 paint();
 if(!autoDemoPlayed())setTimeout(showStudyNudge,15000);
 if(!demo&&profile.paired&&profile.name&&!profile.active&&new URLSearchParams(location.search).get('panel')==='name')nickname();
 if(!profile.active&&profile.quiz?.kind==='quiz'&&profile.quiz.started)showQuestion();
 // 画面の描画が止まっている(うらに かくれている など)ときも、おわりの 判定は すすめる
 setInterval(progress,500);
 function refreshAtMidnight(){
  const next=new Date();next.setHours(24,0,0,0);
  setTimeout(()=>{if(!document.hidden)updateAffinity();refreshAtMidnight()},Math.max(1,next.getTime()-Date.now()));
 }
 refreshAtMidnight();
 document.addEventListener('visibilitychange',refresh);
 if(demo)window.addEventListener('storage',refresh);
 else connectChannel();
}
function connectChannel(){
 if(channel || !('BroadcastChannel' in window)) return;
 channel=new BroadcastChannel('tetemaru-study-refresh');
 channel.onmessage=refresh;
}
function screenState(){
 if(!profile)return null;
 const {history,...settings}=profile;
 return JSON.stringify(settings);
}
let cachedState;
window.addEventListener('pagehide',event=>{
 if(event.persisted) cachedState=screenState();
 channel?.close();
 channel=null;
});
window.addEventListener('pageshow',async event=>{
 if(!event.persisted)return;
 if(!demo){clearParentAccess();connectChannel()}
 try {
  await load();
  studyGrade=await getStudyGrade(demo);
  if(!cachedState || screenState()!==cachedState){location.reload();return}
  paint();
 } catch {location.reload()}
});
init().catch(()=>{$('speech').textContent='きろくを ひらけなかったよ。もういちど ひらいてね。';$('childPhone').classList.remove('is-intro')}).finally(fitHomeStage);
