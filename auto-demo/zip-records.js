import {dateAt} from './store.js';
import {completedDemoSessions} from './demo-topics.js';
import {getStudyGrade} from './curriculum.js';

if(!import.meta.env?.DEV && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(()=>{});

export const isDemo = new URLSearchParams(location.search).get('mode') === 'demo';
export const demoTimerKey = 'tetemaru.showcase.demo.timer.v1';
const parentSession = 'tetemaru.showcase.family.parent-access';

export function parentAllowed(f) {
  return !f.pin || sessionStorage.getItem(parentSession) === f.pin;
}
export function allowParent(f) {
  if (f.pin) sessionStorage.setItem(parentSession,f.pin);
  else clearParentAccess();
}
export function clearParentAccess() {
  sessionStorage.removeItem(parentSession);
}
export function resetDemo() {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith('tetemaru.showcase.demo.')) localStorage.removeItem(key);
  }
}

function dayAgo(count) {
  const d = new Date();
  d.setDate(d.getDate()-count);
  return dateAt(d);
}
function makeDay(date) {
  const d = new Date(date+'T12:00:00');
  const label = '日月火水木金土'[d.getDay()];
  return {date,label,weekday:label+'曜日',sessions:[],breaks:[]};
}
// Grade-specific topics for the fixed demonstration history.
// Actual sessions keep the subjects and titles they were saved with.
const sampleMaterials = [
  [
    ['国語','ひらがなで なまえを かこう'], ['算数','いくつと いくつ'],
    ['生活','あさがおの めを みつけよう'], ['音楽','てびょうしで リズムあそび'],
    ['図画工作','いろの かさなり'], ['体育','どうぶつの うごき'],
    ['道徳','あいさつを すると'], ['特別活動','かかりの しごと'],
  ], [
    ['国語','お話の じゅんばん'], ['算数','かけ算の 九九'],
    ['生活','まちたんけんで 見つけたよ'], ['音楽','音の 高さを ききくらべよう'],
    ['図画工作','紙を おると どんな かたち？'], ['体育','ボールを なげよう'],
    ['道徳','友だちに つたえたい ありがとう'], ['特別活動','くらすの かかりを 話し合おう'],
  ], [
    ['国語','段落ごとに見出しをつけよう'], ['算数','あまりのあるわり算'],
    ['理科','こん虫の体のつくり'], ['社会','まちの地図と地図記号'],
    ['外国語活動','好きな色を伝えよう'], ['音楽','リコーダーの音を合わせよう'],
    ['図画工作','光を通す紙のかざり'], ['体育','ボールをねらって投げよう'],
    ['道徳','相手の気持ちを考えよう'], ['特別活動','クラスの遊びを話し合おう'],
    ['総合的な学習の時間','地域の人に聞きたいこと'],
  ], [
    ['国語','調べたことを報告する文章'], ['算数','角度の測り方'],
    ['理科','水の姿と温度'], ['社会','都道府県を地図で探そう'],
    ['外国語活動','一日の時刻を伝えよう'], ['音楽','旋律の重なりを聴こう'],
    ['図画工作','木を切って作る形'], ['体育','リレーのバトンパス'],
    ['道徳','意見が違うとき'], ['特別活動','学級会の議題を考えよう'],
    ['総合的な学習の時間','町のバリアフリーを調べよう'],
  ], [
    ['国語','資料を使って考えを伝えよう'], ['算数','割合と百分率'],
    ['理科','雲の動きと天気の変化'], ['社会','米作りを支える仕事'],
    ['外国語','英語で自己紹介しよう'], ['家庭','玉結びと玉留め'],
    ['音楽','合奏のバランスを聴こう'], ['図画工作','針金の曲線を生かそう'],
    ['体育','ハードルをリズムよく越えよう'], ['道徳','公正な判断って何だろう'],
    ['特別活動','委員会の仕事を振り返ろう'], ['総合的な学習の時間','地域の環境調査をまとめよう'],
  ], [
    ['国語','筆者の主張と自分の意見'], ['算数','比と比の値'],
    ['理科','てこの働き'], ['社会','国会の役割'],
    ['外国語','英語で小学校の思い出を伝えよう'], ['家庭','一食分の献立を考えよう'],
    ['音楽','曲想に合う歌い方を考えよう'], ['図画工作','遠近を表す風景画'],
    ['体育','チームで攻め方を考えよう'], ['道徳','自由と責任について考えよう'],
    ['特別活動','卒業に向けて役割を決めよう'], ['総合的な学習の時間','町の未来を提案しよう'],
  ],
];

const demoStart = '2026-06-06';
const demoEnd = '2026-12-05';

export function journalToday(demo) {
  const today = dateAt();
  return demo && today < demoEnd ? demoEnd : today;
}

// Fixed local dates keep example sessions stable across reloads and time zones.
function sampleHistory(grade) {
  const materials = sampleMaterials[(grade || 3) - 1] || sampleMaterials[2];
  const samples = [];
  const day = new Date(demoStart+'T12:00:00');
  const last = new Date(demoEnd+'T12:00:00');
  let index = 0;
  while (day <= last) {
    const weekday = day.getDay();
    if (weekday !== 0) {
      const date = dateAt(day);
      const sessions = (weekday === 3 || weekday === 6) ? 2 : 1;
      for (let slot = 0; slot < sessions; slot++, index++) {
        const [subject, material] = materials[index % materials.length];
        const start = new Date(day);
        start.setHours(weekday === 6 ? 10 : 16, slot * 45 + index % 3 * 5, 0, 0);
        const startedAt = start.getTime();
        const ms = [15, 20, 10, 25, 20][index % 5] * 60000;
        const breakMs = slot === 1 && index % 2 === 0 ? 5 * 60000 : 0;
        const breakStart = startedAt + 8 * 60000;
        samples.push({
          id: `sample-grade-${grade}-${date}-${slot}`, kind: 'practice', example: true, grade,
          date, subject, material, ms, startedAt, endedAt: startedAt + ms + breakMs,
          breaks: breakMs ? [{startedAt:breakStart, endedAt:breakStart + breakMs}] : [],
        });
      }
    }
    day.setDate(day.getDate()+1);
  }
  return samples;
}
function demoHistory(grade) {
  return sampleHistory(grade).concat(completedDemoSessions());
}
// 家庭用でも、発表用デモと 同じ 学習記録の例を 出す(きょうより 前の日の ぶんだけ)
function homeHistory(history, grade) {
  const today = dateAt();
  return sampleHistory(grade).filter(s => s.date < today).concat(history || []);
}

export function getDays(history,{weekOnly=false, grade}={}) {
  const days=new Map();
  for (let i=6;i>=0;i--) {
    const d=dayAgo(i);
    days.set(d,makeDay(d));
  }
  for (const session of isDemo ? demoHistory(grade ?? getStudyGrade(true)) : homeHistory(history, grade)) {
    const date=session.date;
    if (!date || (weekOnly && !days.has(date))) continue;
    if (!days.has(date)) days.set(date,makeDay(date));
    const day=days.get(date);
    day.sessions.push(session);
    if (Array.isArray(session.breaks)) day.breaks.push(...session.breaks);
  }
  return [...days.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

export function studyStreak(days, today) {
  const studiedDates = new Set(days
    .filter(day => day.sessions.some(session => (isDemo || !session.example) && session.ms > 0))
    .map(day => day.date));
  const studiedToday = studiedDates.has(today);
  const cursor = new Date(today + 'T12:00:00');
  if (!studiedToday) cursor.setDate(cursor.getDate() - 1);
  let count = 0;
  while (studiedDates.has(dateAt(cursor))) {
    count++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return {count, studiedToday};
}
