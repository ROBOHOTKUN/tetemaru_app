import {getStudyGrade, subjectsForGrade, normalizeSubject, subjectLabel, subjectRuby} from './curriculum.js';
import {dateAt, family} from './store.js';
import {getDays, isDemo, parentAllowed, clearParentAccess} from './zip-records.js';

const params = new URLSearchParams(location.search);
const role = params.get('role') === 'child' ? 'child' : 'parent';
const back = document.getElementById('backToRole');
back.href = role + '.html' + (isDemo ? '?mode=demo' : '');
back.setAttribute('aria-label', role === 'child' ? 'こども画面にもどる' : '保護者ホームへ戻る');
const homeTab = document.getElementById('homeTab');
homeTab.href = back.href;
document.getElementById('logTab').href = location.pathname + location.search;
const list = document.getElementById('logList');
const initialDate = /^#\d{4}-\d{2}-\d{2}$/.test(location.hash) ? location.hash.slice(1) : '';
const openDates = new Set(initialDate ? [initialDate] : []);
let rendering = 0;
let grade = 3;
let history = [];
const childJournal = document.getElementById('childJournal');
const parentJournal = document.getElementById('parentJournal');
const picker = document.getElementById('periodPicker');
const summary = document.getElementById('periodSummary');
const periodDate = document.getElementById('periodDate');
const prev = document.getElementById('periodPrev');
const next = document.getElementById('periodNext');
let period = params.get('period') === 'month' ? 'month' : 'day';
let selectedDate = initialDate || dateAt();
const localDate = value => new Date(value+'T12:00:00');
if (dateAt(localDate(selectedDate)) !== selectedDate || selectedDate > dateAt()) selectedDate = dateAt();
const message = document.getElementById('recordMessage');
const child = role === 'child';
function wording(kana, kanji) {
  return child && grade < 4 ? kana : kanji;
}
function renderLabels() {
  const study = grade >= 3 ? '勉強' : '<ruby>勉強<rt>べんきょう</rt></ruby>';
  const log = grade >= 4 ? '記録' : '<ruby>記録<rt>きろく</rt></ruby>';
  document.getElementById('pageTitle').innerHTML = child ? study + 'の' + log : '学習記録';
  document.querySelector('.header-sub').innerHTML = child
    ? '<span>ててまると' + study + 'した' + wording('<ruby>日<rt>ひ</rt></ruby>', '日') + '</span>' : '日ごとの詳しい記録';
  document.getElementById('entriesTitle').textContent = wording('日ごとのきろく','日ごとの記録');
  document.querySelector('.header-sub').hidden = child;
  document.getElementById('subjectTitle').textContent = wording('きょうかをえらぶ','教科を選ぶ');
  document.getElementById('logTabLabel').textContent = child ? wording('きろく','記録') : '学習記録';
  document.querySelector('.weekly-panel h2').textContent = wording('この7日かんのようす','この7日間の様子');
  back.setAttribute('aria-label',child ? wording('こども画面にもどる','子ども画面に戻る') : '保護者ホームへ戻る');
}
const dayFormat = new Intl.DateTimeFormat('ja-JP', {month:'long',day:'numeric',weekday:'short'});
const monthFormat = new Intl.DateTimeFormat('ja-JP', {year:'numeric',month:'long'});

function drawPeriod() {
  for (const button of picker.children) {
    const active = button.dataset.period === period;
    button.classList.toggle('active',active);
    button.setAttribute('aria-pressed', String(active));
  }
  selectionMotion.indicator(picker);
  const monthly = period === 'month';
  const key = monthly ? selectedDate.slice(0,7) : selectedDate;
  const date = localDate(selectedDate);
  const today = dateAt();
  const selected = days.filter(day => monthly ? day.date.startsWith(key+'-') : day.date === key);
  periodDate.textContent = monthly ? monthFormat.format(date) :
    (selectedDate.slice(0,4) === today.slice(0,4) ? '' : date.getFullYear()+'年') + dayFormat.format(date);
  prev.setAttribute('aria-label', monthly ? '前の月' : '前の日');
  next.setAttribute('aria-label', monthly ? '次の月' : '次の日');
  next.disabled = key >= today.slice(0,key.length);
  const sessions = selected.flatMap(day => day.sessions);
  const total = selected.reduce((minutes, day) => minutes + dayTotalMinutes(day),0);
  const label = element('span','period-label', grade >= 3 ? '勉強した時間' : 'べんきょうした時間');
  const amount = element('strong','period-total',minLabel(total));
  summary.replaceChildren(label,amount);
  if (!sessions.length) {
    summary.append(element('p','period-note',wording('まだ きろくは ないよ。','まだ記録はありません。')));
  } else if (monthly) {
    const count = selected.filter(day => day.sessions.length > 0).length;
    summary.append(element('p','period-note',count + (grade >= 3 ? '日勉強したよ' : '日 べんきょうしたよ')));
  } else {
    const rows = element('ul','period-subjects');
    for (const [subject,minutes] of bySubject(sessions)) {
      const row = element('li');
      row.append(subjectRuby(subject),element('span','',minLabel(minutes)));
      rows.append(row);
    }
    summary.append(rows);
  }
}

function updatePeriod() {
  const url = new URL(location.href);
  if (period === 'month') url.searchParams.set('period','month');
  else url.searchParams.delete('period');
  url.hash = selectedDate === dateAt() ? '' : selectedDate;
  window.history.replaceState(null,'',url);
  document.getElementById('logTab').href = url.href;
  selectionMotion.change([summary],drawPeriod);
}

picker.addEventListener('click', event => {
  const selected = event.target.closest('[data-period]')?.dataset.period;
  if (!selected || period === selected) return;
  period = selected;
  updatePeriod();
});
function stepPeriod(delta) {
  const date = localDate(selectedDate);
  if (period === 'month') {
    const day = date.getDate();
    date.setMonth(date.getMonth()+delta,1);
    const last = new Date(date.getFullYear(),date.getMonth()+1,0).getDate();
    date.setDate(Math.min(day,last));
  } else date.setDate(date.getDate()+delta);
  selectedDate = dateAt(date);
  if (selectedDate > dateAt()) selectedDate = dateAt();
  updatePeriod();
}
prev.addEventListener('click', () => stepPeriod(-1));
next.addEventListener('click', () => stepPeriod(1));

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ruby = text => annotateFurigana(escape(text));
const sessionMinutes = session => Math.max(0,Number(session.ms)||0)/60000;
function dayTotalMinutes(day){ return day.sessions.reduce((sum,s)=>sum+sessionMinutes(s),0); }
function bySubject(sessions){
  const result=new Map();
  for(const row of sessions){
    const name=row.subject||'その他';
    result.set(name,(result.get(name)||0)+sessionMinutes(row));
  }
  return result;
}
const subjectColor = subject => Object.hasOwn(SUBJECT_COLORS,subject)?SUBJECT_COLORS[subject]:'var(--rest)';
function restMinutes(b){
  if(Number.isFinite(b.startedAt) && Number.isFinite(b.endedAt))return Math.max(0,b.endedAt-b.startedAt)/60000;
  if(Number.isFinite(b.minutes))return Math.max(0,b.minutes);
  return 0;
}
let weekDays=[], weekSelected=0;
function renderWeek(){
  if(!weekDays.length)return;
  const max=Math.max(1,...weekDays.map(dayTotalMinutes));
  document.getElementById('bars').innerHTML=weekDays.map((d,i)=>{
    const m=dayTotalMinutes(d);
    const segments=[...bySubject(d.sessions)].map(([subject,minutes])=>`<span class="bar-seg" style="height:${m?minutes/m*100:0}%;background:${subjectColor(subject)}"></span>`).join('');
    return `<button type="button" class="bar-btn" data-day="${i}" aria-label="${escape(d.date)} ${minLabel(m)}" aria-pressed="${weekSelected===i}"><span class="bar-value">${minLabel(m)}</span><span class="bar-stack" style="height:${max?m/max*100:0}%">${segments}</span></button>`;
  }).join('');
  document.getElementById('bars').onclick=e=>{
    const button=e.target.closest('[data-day]');
    if(!button)return;
    weekSelected=Number(button.dataset.day);
    renderWeek();
  };
  document.getElementById('barLabels').innerHTML=weekDays.map((d,i)=>`<span class="${i===weekSelected?'selected':''}">${escape(d.label)}</span>`).join('');
  document.getElementById('weekTotal').textContent=minLabel(weekDays.reduce((sum,d)=>sum+dayTotalMinutes(d),0));
  const subjects=[...new Set(weekDays.flatMap(d=>d.sessions.map(s=>s.subject)))];
  document.getElementById('legend').innerHTML=subjects.map(name=>`<span class="legend-item"><span class="dot" style="background:${subjectColor(name)}"></span>${subjectRuby(name).outerHTML}</span>`).join('');
  const day=weekDays[weekSelected];
  document.getElementById('detailDate').textContent=day.date.slice(5).replace('-','/')+'（'+day.weekday.replace('曜日','')+'）';
  document.getElementById('detailTotal').textContent=minLabel(dayTotalMinutes(day));
  const detail=[...bySubject(day.sessions)].map(([subject,m])=>`<div class="detail-row"><span class="dot" style="background:${subjectColor(subject)}"></span><span class="detail-name">${subjectRuby(subject).outerHTML}</span><span class="detail-min">${minLabel(m)}</span></div>`);
  if(day.breaks.length){
    const rest=day.breaks.reduce((sum,b)=>sum+restMinutes(b),0);
    detail.push(`<div class="detail-row"><span class="dot" style="background:var(--rest)"></span><span class="detail-name">${ruby('休憩')}</span><span class="detail-min">${minLabel(rest)}（${day.breaks.length}回）</span></div>`);
  }
  if(!detail.length)detail.push('<p class="setting-note">'+wording('この日のきろくは まだありません。','この日の記録はまだありません。')+'</p>');
  document.getElementById('detailRows').innerHTML=detail.join('');
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

const iconPaths = {
  算数:'M4 4h16v16H4z M8 8h8 M8 12h8 M8 16h4',
  国語:'M4 19V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14 M4 19a2 2 0 0 0 2 2h14 M8 7h8 M8 11h8',
  英語:'M3 12h18 M12 3a9 9 0 1 0 .001 0z M12 3a14 14 0 0 1 0 18 M12 3a14 14 0 0 0 0 18',
  理科:'M9 2v6l-5 9a2 2 0 0 0 2 3h12a2 2 0 0 0 2-3l-5-9V2 M9 2h6',
  社会:'M12 3a9 9 0 1 0 .001 0z M3 10h18 M5 15h14 M9 3a16 16 0 0 0 0 18 M15 3a16 16 0 0 1 0 18'
};

function annotated(text) {
  // Escape family-entered text before the ZIP's trusted ruby markup is added.
  const span = element('span','',String(text));
  span.innerHTML = annotateFurigana(span.innerHTML);
  return span;
}

function detail(container, title, value) {
  if (!value) return;
  const row = element('div','log-session-sub');
  const label = element('b');
  label.append(annotated(title));
  row.append(label,document.createTextNode('　'+value));
  container.append(row);
}

function sessionRow(session) {
  const row = element('div','log-session');
  const icon = element('span','log-icon');
  const path = Object.hasOwn(iconPaths,session.subject) ? iconPaths[session.subject] : iconPaths['国語'];
  icon.innerHTML = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
  icon.style.color = SUBJECT_COLORS[session.subject] || '#916273';
  const content = element('div','log-session-text');
  const title = element('span','log-session-title');
  const name=session.kind==='timer'?'勉強タイマー':session.material;
  if (session.subject) title.append(subjectRuby(session.subject));
  if (name) title.append(session.subject ? ' ／ ' : '', annotated(name));
  content.append(title);
  const quiz=session.kind==='quiz'||(isDemo&&!session.kind);
  detail(content,quiz?wording('こたえの説明','答えの説明'):'気づいたこと',session.insight);
  if (session.done!==session.insight || !quiz) detail(content,quiz?wording('えらんだこたえ','選んだ答え'):'できたこと',session.done);
  for (const question of session.questions || []) {
    detail(content,'質問',question.text);
    for (const hint of question.hints || []) detail(content,'ヒント',hint);
  }
  detail(content,'次にやりたいこと',session.next);
  detail(content,'目標',session.goal);
  let duration=minLabel(Math.max(0,Number(session.ms)||0)/60000);
  if (Number.isFinite(session.startedAt) && Number.isFinite(session.endedAt)) {
    const clock = new Intl.DateTimeFormat('ja-JP',{hour:'2-digit',minute:'2-digit'});
    duration += '（'+clock.format(session.startedAt)+'〜'+clock.format(session.endedAt)+'）';
  }
  detail(content,'学習時間',duration);
  row.append(icon,content);
  return row;
}

function dayCard(day, latest) {
  const card = element('section','card card-flush');
  card.id = 'day-'+day.date;
  const head = element('button','log-head');
  head.type='button';
  const text = element('span','log-head-text');
  const date = element('span','log-date',day.date.replaceAll('-','/')+' ('+day.label+')');
  if (day.date===latest) date.append(element('span','log-date-today',wording('さいしん','最新')));
  const meta=element('span','log-meta');
  if (child) meta.textContent = (grade >= 3 ? '勉強 ' : 'べんきょう ')+day.sessions.length+'回';
  else meta.append(annotated('学習'),document.createTextNode(' '+day.sessions.length+'件'));
  const breaks=day.breaks || [];
  if (breaks.length || (!child && day.sessions.length && day.sessions.every(s=>Array.isArray(s.breaks)))) {
    meta.append(document.createTextNode('・'),annotated('休憩'),document.createTextNode(' '+breaks.length+'回'));
  }
  text.append(date,meta);
  const right=element('span','log-head-right');
  const total=day.sessions.reduce((sum,s)=>sum+s.ms,0);
  right.append(element('span','log-total',minLabel(total/60000)));
  right.insertAdjacentHTML('beforeend','<svg class="chevron" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg>');
  head.append(text,right);
  const bar=element('div','log-bar');
  const bySubject=new Map();
  for (const s of day.sessions) bySubject.set(s.subject,(bySubject.get(s.subject)||0)+s.ms);
  for (const [subject,time] of bySubject) {
    if (!time || !total) continue;
    const segment=element('div');
    segment.style.background=SUBJECT_COLORS[subject] || '#916273';
    segment.style.width=(100*time/total)+'%';
    bar.append(segment);
  }
  const panel=element('div','accordion-panel');
  panel.id='records-'+day.date;
  head.setAttribute('aria-controls',panel.id);
  function buildDetails() {
    const body=element('div','log-body');
    for (const s of day.sessions) body.append(sessionRow(s));
    if (breaks.length) {
      const block=element('div','log-breaks');
      const clock=new Intl.DateTimeFormat('ja-JP',{hour:'2-digit',minute:'2-digit'});
      for (const rest of breaks) {
        const from=rest.startedAt,to=rest.endedAt;
        let start=rest.start,end=rest.end,minutes=rest.minutes;
        if (Number.isFinite(from) && Number.isFinite(to) && to>=from) {
          start=clock.format(from);end=clock.format(to);minutes=(to-from)/60000;
        }
        if (!start || !end || !Number.isFinite(minutes)) continue;
        const row=element('div','log-break');
        const name=element('span','log-break-name');
        name.append(annotated('休憩'));
        if(rest.reason) name.append(document.createTextNode('　'+rest.reason));
        row.append(name,element('span','log-break-time',start+'〜'+end+' ('+minLabel(minutes)+')'));
        block.append(row);
      }
      body.append(block);
    }
    if (!day.sessions.length) body.append(element('p','log-empty','この日の記録はまだありません。'));
    panel.append(body);
    applyKanjiLevel(grade,body);
  }
  function toggle(open, animate = true) {
    if (open && !panel.firstChild) buildDetails();
    card.classList.toggle('is-open',open);
    head.setAttribute('aria-expanded',String(open));
    selectionMotion.disclose(panel, open, animate);
    if (open) openDates.add(day.date); else openDates.delete(day.date);
  }
  head.addEventListener('click',()=>toggle(!openDates.has(day.date)));
  card.append(head,bar,panel);
  toggle(openDates.has(day.date), false);
  return card;
}

const filter = document.getElementById('subjectFilter');
const sheet = document.getElementById('subjectSheet');
const options = document.getElementById('subjectOptions');
const otherRecords = '__archived_subjects__';
let subject = '', days = [], focusFilter = params.get('view') === 'materials';

function choiceLabel(value) {
  if (!value) return wording('ぜんぶのきょうか','全ての教科');
  if (value === otherRecords) return wording('ほかのきろく','他の記録');
  return subjectLabel(value, grade);
}
function choiceContent(key) {
  return key && key !== otherRecords ? subjectRuby(key) : choiceLabel(key);
}
function matchesSubject(session, curriculum) {
  const key = normalizeSubject(session.subject, grade);
  return subject === otherRecords ? !curriculum.includes(key) : key === subject;
}
function drawChoices() {
  const curriculum = subjectsForGrade(grade);
  const keys = ['', ...curriculum];
  if (days.some(day => day.sessions.some(row => !curriculum.includes(normalizeSubject(row.subject, grade))))) keys.push(otherRecords);
  if (!keys.includes(subject)) subject = '';
  options.replaceChildren(...keys.map(key => {
    const button = element('button','subject-choice');
    button.append(choiceContent(key));
    button.type = 'button';
    button.dataset.subject = key;
    button.setAttribute('aria-pressed',String(key === subject));
    return button;
  }));
  document.getElementById('filterLabel').replaceChildren(choiceContent(subject));
  filter.setAttribute('aria-label', (wording('きょうかをえらぶ、','教科を選ぶ、')) + choiceLabel(subject));
}
filter.addEventListener('click', () => {
  sheet.showModal();
  options.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
});
document.getElementById('closeSubjects').addEventListener('click', () => sheet.close());
sheet.addEventListener('click', event => {
  if (event.target !== sheet) return;
  const bounds = sheet.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) sheet.close();
});
options.addEventListener('click', event => {
  const button = event.target.closest('button[data-subject]');
  if (!button) return;
  sheet.close();
  if (subject === button.dataset.subject) return;
  subject = button.dataset.subject;
  drawChoices();
  selectionMotion.change([list], drawCards);
});
function drawCards() {
  const curriculum = subjectsForGrade(grade);
  const subset = subject ? days.map(day => {
    const sessions = day.sessions.filter(row => matchesSubject(row, curriculum));
    return {...day,sessions,breaks:sessions.flatMap(row => row.breaks || [])};
  }) : days;
  const visible = subset.filter(d => d.sessions.length || (!subject && d.date === initialDate));
  const latest=subset.filter(d=>d.sessions.length).at(-1)?.date;
  if (visible.length) list.replaceChildren(...visible.slice().reverse().map(d=>dayCard(d,latest)));
  else {
    const empty=element('div','card');
    const notice=element('p','log-empty');
    if (subject) notice.append(choiceContent(subject),'の');
    notice.append(wording('きろくは まだありません。','記録はまだありません。'));
    empty.append(notice);
    const link=element('a','more-link',role==='parent'?'保護者ホームへ戻る':wording('おべんきょうの画面へ','勉強の画面へ'));
    link.href=back.href;
    empty.append(link);list.replaceChildren(empty);
  }
  applyKanjiLevel(grade);
}
function refresh() {
  days = getDays(history, {grade});
  renderLabels();
  childJournal.hidden = !child;
  parentJournal.hidden = child;
  if (child) {
    drawPeriod();
    return;
  }
  weekDays = getDays(history, {grade, weekOnly:true});
  drawChoices();
  renderWeek();
  drawCards();
}

async function render() {
  const request=++rendering;
  try {
    let saved=[];
    if (!isDemo) {
      const f=await family();
      if (request!==rendering) return;
      if (role==='parent' && !parentAllowed(f)) {
        location.replace('./parent.html?next=log'+location.hash);
        return;
      }
      if (role==='child') clearParentAccess();
      saved=f.history;
    }
    const stored = await getStudyGrade(isDemo);
    if (request !== rendering) return;
    grade = stored;
    history = saved;
    weekSelected=6;
    refresh();
    message.textContent='';
    if (child) return;
    filter.disabled=false;
    if(focusFilter){filter.focus();focusFilter=false}
    else if (initialDate) document.getElementById('day-'+initialDate)?.scrollIntoView({block:'nearest'});
  } catch {
    if (request===rendering) message.textContent='記録を読み込めませんでした。もう一度画面を開いてください。';
  }
}

function conceal(){
  ++rendering;
  history=[]; days=[]; weekDays=[];
  childJournal.hidden=true; parentJournal.hidden=true;
  summary.replaceChildren();
  if (sheet.open) sheet.close();
  filter.disabled=true;
  options.replaceChildren();
  list.replaceChildren();
  for (const id of ['bars','barLabels','weekTotal','legend','detailDate','detailTotal','detailRows']) document.getElementById(id).replaceChildren();
}
window.addEventListener('pagehide',conceal);
window.addEventListener('pageshow',e=>{if(e.persisted) render()});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)conceal();
  else render();
});
render();
