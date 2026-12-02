import {dateAt} from './store.js';
import {subjectRuby} from './curriculum.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const duration = session => Math.max(0,Number(session.ms)||0)/60000;
function total(sessions){ return sessions.reduce((sum,s)=>sum+duration(s),0); }
function minuteText(minutes){return minutes>0 && minutes<1?'1分未満':Math.round(minutes)+'分';}
const color = subject => Object.hasOwn(SUBJECT_COLORS,subject)?SUBJECT_COLORS[subject]:'var(--rest)';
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
export function sessionTimeLabel(session,date) {
  return rangeText(timeRange(session,date),date,session.fast===true);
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
function dateChart(first,last,lookup,period,today){
  const points=[];
  for(let date=first;date<=last;date=offsetDate(date,1)){
    const key=dateAt(date);
    points.push({key,date,minutes:total(lookup.get(key)?.sessions||[])});
  }
  if(period==='week'){
    const rows=points.map(({key,date,minutes})=>{
      const future=key>today;
      const value=future?'—':minutes>0 && minutes<1?'1分未満':minLabel(Math.round(minutes));
      const label=dateLabel.format(date)+(future?'、未来の日付':'、'+value+'の詳細');
      return `<li><button type="button" data-date="${key}" ${future?'disabled':''} aria-label="${label}">
        <span>${date.getMonth()+1}月${date.getDate()}日（${'日月火水木金土'[date.getDay()]}）</span><strong>${value}</strong></button></li>`;
    });
    return '<ul class="week-times">'+rows.join('')+'</ul>';
  }
  const labels=Array.from('月火水木金土日').map(x=>'<span>'+x+'</span>').join('');
  return '<div class="activity-grid as-month">'+labels+points.map(({key,date,minutes},i)=>{
    const start=i===0?`grid-column-start:${(date.getDay()+6)%7+1};`:'';
    return `<button type="button" data-date="${key}" ${key>today?'disabled':''} aria-label="${dateLabel.format(date)}、${minuteText(minutes)}の詳細" style="${start}"><span>${date.getDate()}日</span><small>${key>today?'—':minuteText(minutes)}</small></button>`;
  }).join('')+'</div>';
}
function periodTrend(period,first,days,today){
  const weekly=period==='week', count=weekly?4:6;
  const unit=weekly?'週':'月';
  const history=days.filter(day=>day.sessions.length && day.date<=today);
  const earliest=history.reduce((key,day)=>day.date<key?day.date:key,today);
  const boundary=offset=>weekly?offsetDate(first,offset*7):new Date(first.getFullYear(),first.getMonth()+offset,1,12);
  const bars=[];
  for(let offset=1-count;offset<=0;offset++){
    const start=boundary(offset), from=dateAt(start), to=dateAt(offsetDate(boundary(offset+1),-1));
    if(period!=='half-year' && offset<0 && to<earliest)continue;
    const minutes=history.reduce((sum,day)=>day.date>=from && day.date<=to?sum+total(day.sessions):sum,0);
    bars.push({start,minutes,complete:history.length>0 && from>=earliest && to<=today});
  }
  const complete=bars.filter(bar=>bar.complete);
  const mean=complete.length?complete.reduce((sum,bar)=>sum+bar.minutes,0)/complete.length:null;
  const averageDetail=complete.length?'記録開始後の完了した'+complete.length+(weekly?'週間':'か月')+'の平均':'記録開始後の'+(weekly?'1週間':'1か月')+'が揃うと表示';
  const average='<div><dt>'+unit+'平均</dt><dd>'+(mean===null?'—':mean>0 && mean<1?'1分未満':minLabel(Math.round(mean)))+'</dd><small>'+averageDetail+'</small></div>';
  const peak=Math.max(1,...bars.map(bar=>bar.minutes/60));
  const magnitude=10**Math.floor(Math.log10(peak));
  const ceiling=[1,2,4,6,8,10].find(step=>step*magnitude>=peak)*magnitude;
  const columns=bars.map(({start,minutes})=>{
    const caption=weekly?shortDate.format(start)+'〜':(start.getMonth()+1)+'月';
    const rounded=Math.round(minutes);
    const content=`<span class="trend-track"><i style="height:${minutes/(60*ceiling)*100}%"></i></span><b>${caption}</b><small>${Math.floor(rounded/60)}:${String(rounded%60).padStart(2,'0')}</small>`;
    if(period==='half-year'){
      return `<button type="button" class="trend-column" data-date="${dateAt(start)}" aria-label="${monthLabel.format(start)}、${minLabel(rounded)}の詳細">${content}</button>`;
    }
    return `<div class="trend-column">${content}</div>`;
  }).join('');
  const incomplete=dateAt(boundary(1))>dateAt(offsetDate(localDay(today),1));
  const graph=`<figure class="period-trend"><figcaption>${unit}別の学習時間</figcaption><p>棒1本は1${weekly?'週間':'か月'}の合計（時間：分）${incomplete?' · '+shortDate.format(localDay(today))+'まで':''}</p><div class="trend-plot"><div class="trend-axis"><span>${minLabel(ceiling*60)}</span><span>${minLabel(ceiling*30)}</span><span>0</span></div><div class="trend-columns">${columns}</div></div></figure>`;
  return {average,graph};
}

function comparisonSummary(period,days,first,last,end,minutes,trend){
  const finish=localDay(end);
  const elapsedDays=Math.round((finish-first)/86400000)+1;
  const format=m=>m>0 && m<1?'1分未満':minLabel(Math.round(m));
  const average=trend?.average ?? '';
  let comparison='';
  if(period!=='half-year'){
    const unit={day:'前日比',week:'先週比',month:'前月比'}[period];
    const from=period==='month'?new Date(first.getFullYear(),first.getMonth()-1,1,12):offsetDate(first,period==='week'?-7:-1);
    const previousLast=offsetDate(first,-1);
    const to=end===dateAt(last)?previousLast:new Date(Math.min(+previousLast,+offsetDate(from,elapsedDays-1)));
    const startKey=dateAt(from), endKey=dateAt(to);
    const previous=days.filter(d=>d.date>=startKey && d.date<=endKey);
    const delta=minutes-previous.reduce((sum,d)=>sum+total(d.sessions),0);
    const known=days.some(d=>d.sessions.length && d.date<=endKey);
    const diff=known?(delta===0?'差なし':(delta>0?'＋':'−')+format(Math.abs(delta))):'比較記録なし';
    const range=shortDate.format(from)+(startKey===endKey?'':'〜'+shortDate.format(to));
    comparison=`<div><dt>${unit}</dt><dd>${diff}</dd><small>${range}との比較</small></div>`;
  }
  return average+comparison;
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

export function mountParentActivity(root,days,{detailLink,onChange,today=dateAt()}){
  const params=new URLSearchParams(location.search);
  let period=['week','month','half-year'].includes(params.get('period'))?params.get('period'):'day';
  const hash=location.hash.slice(1);
  let anchor=/^\d{4}-\d{2}-\d{2}$/.test(hash) && dateAt(localDay(hash))===hash && hash<=today?hash:today;
  const $=id=>root.querySelector('#'+id);
  root.innerHTML=`<div class="level-picker period-picker activity-picker" id="activityPicker" role="group" aria-label="表示期間">
    <button type="button" class="level-btn" data-period="day">日</button>
    <button type="button" class="level-btn" data-period="week">週</button>
    <button type="button" class="level-btn" data-period="month">月</button>
    <button type="button" class="level-btn" data-period="half-year">6か月</button>
  </div>
  <div class="card activity-card">
    <div class="activity-total"><span>学習時間</span><strong id="activityTotal"></strong></div>
    <div class="period-nav">
      <button type="button" class="subject-close" id="activityPrev" aria-label="前の日"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15.5 5-7 7 7 7"/></svg></button>
      <strong id="activityDate" aria-live="polite"></strong>
      <button type="button" class="subject-close" id="activityNext" aria-label="次の日"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m8.5 5 7 7-7 7"/></svg></button>
    </div>
    <div id="activityBody"><dl class="activity-comparison" id="activityComparison"></dl><div id="activityChart"></div>${detailLink ? '<div id="activitySessions"></div>' : ''}</div>
  </div>`;
  function periodURL(base){
    const url=new URL(base,location.href);
    url.searchParams.set('period',period);
    url.hash=anchor;
    return url;
  }
  function periodBounds(){
    const date=localDay(anchor);
    if(period==='week'){
      const monday=offsetDate(date,-((date.getDay()+6)%7));
      return [monday,offsetDate(monday,6)];
    }
    if(period==='month' || period==='half-year'){
      const startMonth=date.getMonth()-(period==='half-year'?5:0);
      return [new Date(date.getFullYear(),startMonth,1,12),new Date(date.getFullYear(),date.getMonth()+1,0,12)];
    }
    return [date,date];
  }
  function changeActivity(change){
    change();
    window.history.replaceState(null,'',periodURL(location.href));
    selectionMotion.change([$('activityBody')],renderActivity);
  }
  function stepActivity(step){
    const next=localDay(anchor);
    if(period==='month'||period==='half-year'){
      const day=next.getDate();
      next.setDate(1);
      next.setMonth(next.getMonth()+step*(period==='half-year'?6:1));
      const monthEnd=new Date(next.getFullYear(),next.getMonth()+1,0).getDate();
      next.setDate(Math.min(day,monthEnd));
    }
    else next.setDate(next.getDate()+step*(period==='week'?7:1));
    anchor=dateAt(next)>today?today:dateAt(next);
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
        changeActivity(()=>{anchor=key;period=period==='half-year'?'month':'day';});
        $('activityPicker').querySelector('[aria-pressed="true"]').focus({preventScroll:true});
      }
    };
  }

  function renderActivity(){
    const [first,last]=periodBounds(),lookup=new Map(days.map(d=>[d.date,d]));
    const start=dateAt(first),end=dateAt(last)>today?today:dateAt(last);
    const records=days.filter(d=>d.date>=start && d.date<=end && d.sessions.length);
    const day=lookup.get(anchor)||{date:anchor,sessions:[],breaks:[]};
    for(const button of $('activityPicker').children){
      const on=button.dataset.period===period;
      button.classList.toggle('active',on);button.setAttribute('aria-pressed',String(on));
    }
    selectionMotion.indicator($('activityPicker'));
    const unit={day:'日',week:'週',month:'月','half-year':'6か月'}[period];
    $('activityPrev').setAttribute('aria-label','前の'+unit);$('activityNext').setAttribute('aria-label','次の'+unit);
    $('activityNext').disabled=end>=today;
    $('activityDate').textContent=period==='day'?dateLabel.format(first):period==='month'?monthLabel.format(first):
      first.getFullYear()+'年 '+shortDate.format(first)+'〜'+(first.getFullYear()!==last.getFullYear()?last.getFullYear()+'年 ':'')+shortDate.format(period==='half-year'?localDay(end):last);
    const minutes=records.reduce((sum,d)=>sum+total(d.sessions),0);
    const label=minutes>0 && minutes<1?'1分未満':minLabel(Math.round(minutes));
    $('activityTotal').innerHTML=label.replace(/([^0-9]+)/g,'<small>$1</small>');
    const trend=period==='day'?null:periodTrend(period,period==='half-year'?localDay(dateAt(last).slice(0,7)+'-01'):first,days,today);
    $('activityComparison').innerHTML=comparisonSummary(period,days,first,last,end,minutes,trend);
    const chart=$('activityChart');
    if(period==='day')chart.innerHTML=timeline(day);
    else if(period==='half-year')chart.innerHTML=trend.graph;
    else chart.innerHTML=trend.graph+'<details class="activity-group"><summary>日別の学習時間</summary>'+dateChart(first,last,lookup,period,today)+'</details>';
    if (detailLink) {
      const box=$('activitySessions');
      if(!records.length)box.innerHTML='<p class="activity-empty">この期間の学習記録はありません。</p>';
      else if(period==='day')box.innerHTML='<h3>学習した時間帯</h3>'+sessionList(day);
      else if(period==='half-year'||period==='week')box.replaceChildren();
      else box.innerHTML='<h3>日ごとの時間帯</h3>'+records.slice().reverse().map(d=>
        `<details class="activity-group"><summary><span>${dateLabel.format(localDay(d.date))}</span><b>${minuteText(total(d.sessions))}</b></summary>${sessionList(d)}</details>`
      ).join('');
      const link=document.createElement('a');
      link.className='more-link pressable';
      link.href=periodURL(detailLink);
      link.textContent='詳しい学習記録を見る';
      box.append(link);
    }
    onChange({start,end,day,periodURL});
  }
  bindActivity();
  renderActivity();
}
