import { family, initial, verifyParentPin, dateAt } from './store.js';
import { getStudyGrade, subjectRuby } from './curriculum.js';
import { autoUnlock } from './autofill.js';
import { isDemo, getDays, parentAllowed, allowParent, clearParentAccess, resetDemo, demoTimerKey } from './zip-records.js';
import {topics, demoStateKey, readDemo} from './demo-topics.js';

const $ = id => document.getElementById(id);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ruby = text => annotateFurigana(escape(text));
const mode = isDemo ? '?mode=demo' : '';
const logLink = 'study-log.html?role=parent' + (isDemo ? '&mode=demo' : '');
const demoPrefsKey = 'tetemaru.demo.parent-prefs';
const chevron = '<svg class="chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
let record, dashboard, days, level, busy=false;

function demoPrefs(){
  try { return JSON.parse(localStorage.getItem(demoPrefsKey)) || {}; }
  catch { return {}; }
}
function prefs(){return isDemo ? demoPrefs() : record.preferences || {};}
function activeDemoGoal(){
  const timer=readDemo(demoTimerKey);
  if(timer.status==='active'||timer.status==='paused')return timer;
  const state=readDemo(demoStateKey);
  const topic=state?.started && topics.find(t=>t.id===state.topicId);
  return topic?{subject:topic.subject,goal:state.goal}:null;
}
function message(text) {
  const messageBox=$('parentDialog').open ? $('sheetMessage') : $('parentMessage');
  messageBox.textContent=text;
  messageBox.hidden=!text;
}
function years(current=1){
  return [1,2,3,4,5,6].map(n=>`<option value="${n}" ${Number(current)===n?'selected':''}>小学${n}年</option>`).join('');
}
function profileFields(name='',grade=1){
  return `<label>お子さんの名前<input name="name" maxlength="60" value="${escape(name)}" required></label>
  <label>学年<select name="grade">${years(grade)}</select></label>`;
}
function pinField(label,required){
  return `<label>${label}<input name="code" type="password" inputmode="numeric" autocomplete="off" pattern="[0-9]{4}" minlength="4" maxlength="4" ${required?'required':''}></label>`;
}
function form(kind,fields,submit){
  return `<form data-parent-form="${kind}" class="flow-content">${fields}<button class="flow-primary" type="submit">${submit}</button></form>`;
}
function action(id,label){
  return `<button class="flow-secondary" type="button" data-parent-action="${id}">${label}</button>`;
}
function gate(title,content){
  $('parentGate').className='content';
  $('parentGate').hidden=false;
  $('parentGate').innerHTML=`<section class="card flow-content"><h2 class="section-title">${title}</h2>${content}
    <a class="more-link" href="trial.html">ホームに戻る</a></section>`;
}
function clearScreen(){
  dashboard?.remove();
  dashboard=null;
  if($('parentDialog').open) $('parentDialog').close();
  $('sheetContent').replaceChildren();
  $('parentGate').replaceChildren();
  $('parentSub').textContent='保護者の画面';
  $('parentMessage').textContent='';
  $('parentMessage').hidden=true;
  record=undefined;
}
function gateKind(value){
  return parentAllowed(value)?'dashboard':'unlock';
}
async function enter(){
  clearScreen();
  $('switchScreen').href='trial.html'+mode;
  const statusText=document.querySelector('.status-text');
  statusText.textContent=isDemo?'発表用デモ':'家庭用';
  statusText.classList.toggle('quick-mode-label',isDemo);
  if(!isDemo){
    try{record=await family();}
    catch{record=initial();message('学習記録を保存できないブラウザのため、お試し用のデータを表示しています。');}
    const stage=gateKind(record);
    if(stage==='unlock'){
      gate('保護者用の暗証番号',form('unlock',pinField('暗証番号（数字4桁）',true),'ひらく'));
      autoUnlock($('parentGate').querySelector('form'));
      return;
    }
    const params=new URLSearchParams(location.search);
    if(params.get('return')==='log'||params.get('next')==='log'){
      location.replace(logLink + (/^#\d{4}-\d{2}-\d{2}$/.test(location.hash)?location.hash:''));
      return;
    }
  }
  showDashboard();
  const url=new URL(location.href);
  const panel=url.searchParams.get('panel');
  if((!isDemo && panel==='settings') || (isDemo && panel==='demo-reset')){
    url.searchParams.delete('panel');
    history.replaceState(null,'',url);
    if(isDemo)$('demoReset').click();
    else settings();
  }
}

async function changeFamily(change) {
  let accepted=false;
  record=await family(value=>{
    if(!parentAllowed(value)) return false;
    accepted=true;
    return change(value);
  });
  if(!accepted){await enter();message('もう一度、暗証番号を入力してください。');}
  return accepted;
}
function savePreference(key,value){
  if(isDemo){
    localStorage.setItem(demoPrefsKey,JSON.stringify({...demoPrefs(),[key]:value}));
    return Promise.resolve(true);
  }
  return changeFamily(f=>{f.preferences={...f.preferences,[key]:value};});
}
const duration = session => Math.max(0,Number(session.ms)||0)/60000;
function total(sessions){ return sessions.reduce((sum,s)=>sum+duration(s),0); }
function minuteText(minutes){return minutes>0 && minutes<1?'1分未満':Math.round(minutes)+'分';}
const color = subject => Object.hasOwn(SUBJECT_COLORS,subject)?SUBJECT_COLORS[subject]:'var(--rest)';
function setLevel(){
  // かんじレベルのボタンは画面から外したので、ないときは何もしない
  for(const button of $('levelPicker')?.querySelectorAll('button')||[]){
    const active=Number(button.dataset.level)===level;
    button.classList.toggle('active',active);
    button.setAttribute('aria-pressed',String(active));
  }
  selectionMotion.indicator($('levelPicker'));
  applyKanjiLevel(level);
}
function showDashboard(){
  $('parentGate').className='';
  $('parentGate').hidden=true;
  dashboard=document.createElement('div');
  dashboard.append($('parentDashboard').content.cloneNode(true));
  $('parentDashboard').after(dashboard);
  // These labels come from the untouched dashboard template each time.
  dashboard.querySelectorAll('.kanji-text').forEach(el=>{el.innerHTML=ruby(el.textContent);});
  $('logTab').href=logLink;
  $('homeTab').href='parent.html'+mode;
  $('returnMenu').href='trial.html'+mode;
  $('returnMenu').onclick=()=>{if(!isDemo)clearParentAccess();};
  $('parentSub').textContent=isDemo?'ゆいさん・小学'+getStudyGrade(true)+'年生の学習記録':record.name+'さん・小学'+record.grade+'年生の学習記録';
  $('settingsButton').hidden=isDemo;
  $('demoReset').hidden=!isDemo;
  days=getDays(isDemo?[]:record.history);
  const today=days.find(day => day.date === dateAt());
  const stats=dashboard.querySelectorAll('.stat-value');
  stats[0].textContent=minuteText(total(today.sessions));
  stats[1].textContent=today.sessions.length+'回';
  const active=isDemo?activeDemoGoal():record.active;
  const latest=today.sessions.at(-1);
  const goal=active||latest;
  dashboard.querySelector('.goal-value').innerHTML=goal ? [goal.subject && subjectRuby(goal.subject).outerHTML,goal.goal && ruby(goal.goal)].filter(Boolean).join(' ／ ') : 'まだありません';
  const badge=dashboard.querySelector('.goal-row .badge');
  badge.querySelector('.kanji-text').innerHTML=ruby(active?.status==='paused'?'休憩中':active?'取り組み中':latest?'学習を終了':'');
  badge.querySelector('svg').style.display=active?'none':'';
  function updateBadge(){
    badge.hidden=!goal||!$('notif').checked;
    badge.style.display=badge.hidden?'none':'';
  }
  for(const name of ['sleep','notif']){
    $(name).checked=prefs()[name]!==false;
    $(name).onchange=async()=>{
      try{
        if(name==='notif') selectionMotion.change([badge.closest('.goal-row')], updateBadge);
        await savePreference(name,$(name).checked);
      }catch{message('設定を保存できませんでした。');}
    };
  }
  updateBadge();
  level=Number(prefs().kanjiLevel)||3;
  if($('levelPicker'))$('levelPicker').onclick=async e=>{
    const button=e.target.closest('[data-level]');
    if(!button)return;
    const next = Number(button.dataset.level);
    if (level === next) return;
    selectionMotion.change([dashboard.querySelector('main.content')], () => { level=next; setLevel(); });
    try{ await savePreference('kanjiLevel',level); }
    catch{
      if (level === next) { level=Number(prefs().kanjiLevel)||3; setLevel(); }
      message('設定を保存できませんでした。');
    }
  };
  $('settingsButton').onclick=settings;
  $('demoReset').onclick=()=>sheet('デモを最初に戻しますか？','<p>デモで選んだ教科と今回の学習記録を消して、選択画面に戻ります。</p>'+action('demo-reset','デモをリセットする'));
  bindActivity();
  renderActivity();
}

let period='day', anchor=dateAt();
const dateLabel=new Intl.DateTimeFormat('ja-JP',{year:'numeric',month:'long',day:'numeric',weekday:'short'});
const shortDate=new Intl.DateTimeFormat('ja-JP',{month:'numeric',day:'numeric'});
const monthLabel=new Intl.DateTimeFormat('ja-JP',{year:'numeric',month:'long'});
const timeLabel=new Intl.DateTimeFormat('ja-JP',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const localDay = value => new Date(value+'T12:00:00');
function offsetDate(date, delta) {
  const result=new Date(date);
  result.setDate(result.getDate()+delta);
  return result;
}
function periodBounds(){
  const date=localDay(anchor);
  if(period==='week'){
    const monday=offsetDate(date,-((date.getDay()+6)%7));
    return [monday,offsetDate(monday,6)];
  }
  if(period==='month')return [new Date(date.getFullYear(),date.getMonth(),1,12),new Date(date.getFullYear(),date.getMonth()+1,0,12)];
  return [date,date];
}
function changeActivity(change){
  change();
  selectionMotion.change([$('activityBody')],renderActivity);
}
function stepActivity(step){
  const [first]=periodBounds();
  const next=new Date(first);
  if(period==='month')next.setMonth(next.getMonth()+step);
  else next.setDate(next.getDate()+step*(period==='week'?7:1));
  anchor=dateAt(next)>dateAt()?dateAt():dateAt(next);
}
function bindActivity(){
  $('activityPicker').onclick=e=>{
    const choice=e.target.closest('[data-period]')?.dataset.period;
    if(choice && choice!==period)changeActivity(()=>{period=choice;});
  };
  $('activityPrev').onclick=()=>changeActivity(()=>stepActivity(-1));
  $('activityNext').onclick=()=>changeActivity(()=>stepActivity(1));
  $('activityChart').onclick=e=>{
    const key=e.target.closest('button[data-date]')?.dataset.date;
    if(key){
      changeActivity(()=>{anchor=key;period='day';});
      $('activityPicker').querySelector('[data-period="day"]').focus({preventScroll:true});
    }
  };
}

// Some early records only stored clock strings. Keep missing times explicitly unknown.
function readTime(stamp,clock,date){
  if(Number.isFinite(stamp) && Number.isFinite(new Date(stamp).getTime()))return stamp;
  if(!/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(clock))return null;
  const [h,m]=clock.split(':').map(Number);
  const result=localDay(date);
  result.setHours(h,m,0,0);
  return result.getTime();
}
function timeRange(row,date){
  const start=readTime(row.startedAt,row.start,date);
  let end=readTime(row.endedAt,row.end,date);
  if(start!==null && end!==null && end<start){
    if(Number.isFinite(row.endedAt))return {start,end:null};
    end=offsetDate(new Date(end),1).getTime();
  }
  return {start,end};
}
const timeWithSeconds=new Intl.DateTimeFormat('ja-JP',{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function clockText(stamp,date,precise=false){
  if(stamp===null)return '不明';
  const d=new Date(stamp);
  return (dateAt(d)===date?'':shortDate.format(d)+' ')+(precise?timeWithSeconds:timeLabel).format(d);
}
function rangeText({start,end},date,precise=false){
  return start===null && end===null?'時刻の記録なし':clockText(start,date,precise)+'〜'+clockText(end,date,precise);
}
function orderedRows(day){
  return day.sessions.map(session=>({session,...timeRange(session,day.date)}))
    .sort((a,b)=>(a.start??Infinity)-(b.start??Infinity));
}
function activeSpans(row,day){
  const spans=[];
  let cursor=row.start;
  const pauses=(row.session.breaks||[]).map(b=>timeRange(b,day))
    .filter(b=>b.start!==null && b.end!==null && b.end>b.start).sort((a,b)=>a.start-b.start);
  for(const pause of pauses){
    if(pause.start>=row.end)break;
    if(pause.end<=cursor)continue;
    if(pause.start>cursor)spans.push([cursor,pause.start]);
    cursor=Math.min(row.end,Math.max(cursor,pause.end));
  }
  if(cursor<row.end)spans.push([cursor,row.end]);
  return spans;
}
function timeline(day){
  const rows=orderedRows(day).filter(r=>r.start!==null && r.end!==null && r.end>r.start);
  if(!rows.length)return '';
  const subjects=[...new Set(rows.map(r=>r.session.subject||'その他'))];
  const first=Math.min(...rows.map(r=>r.start)),last=Math.max(...rows.map(r=>r.end));
  const left=new Date(first),right=new Date(last);
  left.setMinutes(0,0,0);right.setMinutes(0,0,0);
  if(right.getTime()<last)right.setHours(right.getHours()+1);
  const span=Math.max(3600000,right-left);
  const ticks=Array.from({length:3},(_,i)=>'<span>'+clockText(left.getTime()+Math.round(span*i/2/60000)*60000,day.date)+'</span>').join('');
  return '<div class="activity-clock" aria-hidden="true">'+subjects.map(subject=>{
    const bands=rows.filter(r=>(r.session.subject||'その他')===subject).flatMap(r=>activeSpans(r,day.date))
      .map(([a,b])=>`<i style="left:${(a-left)/span*100}%;width:${(b-a)/span*100}%;background:${color(subject)}"></i>`).join('');
    return `<div class="clock-lane"><span>${escape(subject)}</span><div>${bands}</div></div>`;
  }).join('')+`<div class="clock-ticks">${ticks}</div></div>`;
}
function dateChart(first,last,lookup){
  const points=[];
  for(let date=first;date<=last;date=offsetDate(date,1)){
    const key=dateAt(date);
    points.push({key,date,minutes:total(lookup.get(key)?.sessions||[])});
  }
  const max=Math.max(1,...points.map(p=>p.minutes));
  const month=period==='month';
  const labels=Array.from('月火水木金土日').map(x=>'<span>'+x+'</span>').join('');
  return `<div class="activity-grid ${month?'as-month':'as-week'}">${month?labels:''}`+points.map(({key,date,minutes},i)=>{
    const caption=month?date.getDate():date.getDate()+'日';
    const start=month&&i===0?`grid-column-start:${(date.getDay()+6)%7+1};`:'';
    return `<button type="button" data-date="${key}" ${key>dateAt()?'disabled':''} aria-label="${dateLabel.format(date)}、${minuteText(minutes)}の詳細" style="${start}--fraction:${minutes/max}"><span>${caption}</span><i></i>${month?'':'<small>'+'日月火水木金土'[date.getDay()]+'</small>'}</button>`;
  }).join('')+'</div>';
}
function sessionList(day){
  return '<ul class="activity-list">'+orderedRows(day).map(row=>{
    const {session}=row;
    const rests=(session.breaks||[]).map(b=>{
      const range=timeRange(b,day.date);
      if(range.start!==null||range.end!==null)return '休憩 '+rangeText(range,day.date);
      return Number.isFinite(b.minutes)?'休憩 '+minuteText(b.minutes):'';
    }).filter(Boolean);
    return `<li><div><strong>${rangeText(row,day.date,session.fast===true)}</strong><span>${subjectRuby(session.subject||'その他').outerHTML}</span></div><b>${minuteText(duration(session))}</b>${session.fast===true?'<small>早送りタイマーの記録</small>':''}${rests.length?'<small>'+rests.join('、')+'</small>':''}</li>`;
  }).join('')+'</ul>';
}
function renderActivity(){
  const [first,last]=periodBounds(),lookup=new Map(days.map(d=>[d.date,d]));
  const start=dateAt(first),end=dateAt(last);
  const records=days.filter(d=>d.date>=start && d.date<=end && d.sessions.length);
  const day=lookup.get(anchor)||{date:anchor,sessions:[],breaks:[]};
  for(const button of $('activityPicker').children){
    const on=button.dataset.period===period;
    button.classList.toggle('active',on);button.setAttribute('aria-pressed',String(on));
  }
  selectionMotion.indicator($('activityPicker'));
  const unit={day:'日',week:'週',month:'月'}[period];
  $('activityPrev').setAttribute('aria-label','前の'+unit);$('activityNext').setAttribute('aria-label','次の'+unit);
  $('activityNext').disabled=end>=dateAt();
  $('activityDate').textContent=period==='day'?dateLabel.format(first):period==='month'?monthLabel.format(first):
    first.getFullYear()+'年 '+shortDate.format(first)+'〜'+(first.getFullYear()!==last.getFullYear()?last.getFullYear()+'年 ':'')+shortDate.format(last);
  const minutes=records.reduce((sum,d)=>sum+total(d.sessions),0);
  $('activityTotal').textContent=minutes>0 && minutes<1?'1分未満':minLabel(Math.round(minutes));
  $('activityChart').innerHTML=period==='day'?timeline(day):dateChart(first,last,lookup);
  const box=$('activitySessions');
  if(!records.length)box.innerHTML='<p class="activity-empty">この期間の学習記録はありません。</p>';
  else if(period==='day')box.innerHTML='<h3>学習した時間帯</h3>'+sessionList(day);
  else box.innerHTML='<h3>日ごとの時間帯</h3>'+records.slice().reverse().map(d=>
    `<details class="activity-group"><summary><span>${dateLabel.format(localDay(d.date))}</span><b>${minuteText(total(d.sessions))}</b></summary>${sessionList(d)}</details>`
  ).join('');
  box.insertAdjacentHTML('beforeend',`<a class="more-link pressable" href="${logLink}#${day.date}">詳しい学習記録を見る ${chevron}</a>`);
  renderQuestions(day);
  setLevel();
}
function renderQuestions(day){
  const list=$('questionList');
  list.previousElementSibling.innerHTML=ruby(day.date===dateAt()?'今日の質問・振り返り':day.date.slice(5).replace('-','/')+'の質問・振り返り');
  list.replaceChildren();
  for(const s of day.sessions){
    if(!s.questions?.length && !s.insight && !s.done && !s.next)continue;
    const quiz=s.kind==='quiz'||(isDemo&&!s.kind);
    const qs=s.questions?.length?s.questions:[null];
    for(const [i,q] of qs.entries()){
      const wrap=document.createElement('div');
      wrap.className='card card-flush';
      const hints=(q?.hints||[]).map(h=>`<div class="qa-answer"><img width="26" height="26" src="./friend-front.png" alt=""><span>${ruby(h)}</span></div>`).join('');
      const insight=s.insight||s.done;
      const key=s.id+'/'+i;
      // 例の記録(example-/sample-)は家庭の履歴に無いので、見返した印は設定に持つ
      const example=isDemo||/^(example|sample)-/.test(s.id);
      let reviewed=example?Boolean(prefs().reviewed?.[key]||(q||s).reviewed):Boolean((q||s).reviewed);
      wrap.innerHTML=`<button type="button" class="list-item list-item-plain" aria-expanded="false"><span class="list-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg></span><span class="list-text"><span class="list-title">${q?.text||s.material ? ruby(q?.text||s.material) : subjectRuby(s.subject).outerHTML}</span><span class="list-sub"><span class="tag ${reviewed?'':'tag-new'}">${reviewed?'見返し済み':'未確認'}</span>${subjectRuby(s.subject).outerHTML} ／ ${ruby(s.material)} ／ ${minuteText(duration(s))}</span></span>${chevron}</button>
      <div hidden><div class="qa-body"><div class="qa-question">${quiz?'こたえの説明':'自分で気づいたこと'}</div><p>${ruby(insight||'記入なし')}</p>${hints}${s.done && s.done!==insight?'<p>'+(quiz?'えらんだこたえ　':'できたこと　')+ruby(s.done)+'</p>':''}${s.next?'<p>次に取り組むこと　'+ruby(s.next)+'</p>':''}</div></div>`;
      const button=wrap.firstElementChild, body=wrap.lastElementChild;
      button.onclick=async()=>{
        const open = button.getAttribute('aria-expanded') !== 'true';
        selectionMotion.disclose(body, open);
        wrap.classList.toggle('is-open',open);
        button.setAttribute('aria-expanded',String(open));
        if(!open||reviewed)return;
        try{
          if(example){if(!await savePreference('reviewed',{...prefs().reviewed,[key]:true}))return;}
          else {
            if(!await changeFamily(f=>{
              const saved=f.history.find(row=>row.id===s.id);
              const target=q?saved?.questions?.[i]:saved;
              if(target)target.reviewed=true;
            }))return;
            (q||s).reviewed=true;
          }
          reviewed=true;
          const tag=button.querySelector('.tag');
          tag.textContent='見返し済み';tag.classList.remove('tag-new');
        }catch{message('見返した状態を保存できませんでした。');}
      };
      list.append(wrap);
    }
  }
  if(!list.children.length)list.innerHTML='<p class="card setting-note">この日の質問・振り返りはありません。</p>';
}
function sheet(title,body){
  $('sheetContent').innerHTML='<h2 class="section-title" id="sheetTitle">'+escape(title)+'</h2>'+body;
  $('sheetMessage').textContent='';
  if(!$('parentDialog').open)$('parentDialog').showModal();
  else $('sheetContent').querySelector('input,button')?.focus();
}
function settings(){
  sheet('家庭の設定',form('profile',profileFields(record.name,record.grade),'名前と学年を保存')+
    '<p>プロフィールと学習記録はこのブラウザに保存されています。</p>'+
    action('reconnect','ててまるを再接続')+action('reset','家庭データの初期化'));
}
async function run(task){
  if(busy)return;
  busy=true;
  try{await task();}
  catch{message('記録を開くか、保存できませんでした。ブラウザの保存設定をご確認ください。');}
  finally{busy=false;}
}
document.addEventListener('submit',e=>{
  const kind=e.target.dataset.parentForm;
  if(!kind)return;
  e.preventDefault();
  const data=new FormData(e.target);
  run(async()=>{
    if(isDemo)return;
    if(kind==='unlock'){
      const latest=await family();
      if(latest.pin && !await verifyParentPin(data.get('code'),latest.pin)){
        message('暗証番号を確認してください。');return;
      }
      allowParent(latest);await enter();return;
    }
    const name=data.get('name').trim(),grade=Number(data.get('grade'));
    if(!name||!(grade>=1 && grade<=6)){message('名前と学年を入力してください。');return;}
    if(!await changeFamily(f=>{f.name=name;
      f.grade=grade;}))return;
    await enter();message('名前と学年を保存しました。');
  });
});
document.addEventListener('click',e=>{
  const what=e.target.closest('[data-parent-action]')?.dataset.parentAction;
  if(!what)return;
  run(async()=>{
    if(isDemo){if(what==='demo-reset'){resetDemo();location.assign('child.html?mode=demo');}return;}
    if(what==='reset'){
      sheet('家庭の記録をすべて消しますか？','<p>このブラウザの名前・学年・呼び名・暗証番号・ペアリング・途中の宿題・学習記録・家庭用設定を消します。元には戻せません。</p>'+action('cancel-reset','消さずに戻る')+action('erase','家庭のデータを消す'));
    }else if(what==='cancel-reset'){settings();}
    else if(what==='erase'){
      if(await changeFamily(f=>{for(const key of Object.keys(f))delete f[key];Object.assign(f,initial());})){clearParentAccess();location.assign('trial.html');}
    }else if(what==='reconnect'){
      if(await changeFamily(f=>{f.paired=true;}))message('ペアリングが完了しました。');
    }
  });
});
$('dismissParentSheet').onclick=()=>$('parentDialog').close();
$('switchScreen').onclick=()=>{if(!isDemo)clearParentAccess();};
const headerTitle=document.querySelector('.header-title.kanji-text');
headerTitle.innerHTML=ruby(headerTitle.textContent);
applyKanjiLevel(3);

async function refreshVisible(){
  if(document.hidden)return;
  if(!isDemo){
    const latest=await family();
    if(!record || gateKind(latest)!==gateKind(record) || (dashboard && !parentAllowed(latest))){
      await enter();return;
    }
    if(!dashboard){record=latest;return;}
    if(JSON.stringify(record)===JSON.stringify(latest) && days.at(-1).date===dateAt())return;
    const form=$('parentDialog').querySelector('[data-parent-form="profile"]');
    if(form){
      if(form.elements.name.value===record.name)form.elements.name.value=latest.name;
      if(Number(form.elements.grade.value)===Number(record.grade))form.elements.grade.value=latest.grade;
    }
    record=latest;
  }
  if(!dashboard)return;
  dashboard.remove();
  showDashboard();
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)run(refreshVisible);});
window.addEventListener('pagehide',clearScreen);
window.addEventListener('pageshow',e=>{if(e.persisted)run(enter);});
run(enter);
