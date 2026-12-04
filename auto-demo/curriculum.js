import {family, initial} from './store.js';

// 学校教育法施行規則 別表第一（小学校）。活動・総合の時間も記録できる。
// https://www.mext.go.jp/content/20230120-mxt_kyoiku02-100002604_01.pdf
const readings = {
  国語:'こくご', 算数:'さんすう', 生活:'せいかつ', 音楽:'おんがく',
  図工:'ずこう', 家庭:'かてい', 社会:'しゃかい', 理科:'りか',
  外国語:'がいこくご', 外国語活動:'がいこくごかつどう', 総合学習:'そうごうがくしゅう',
  英語:'えいご', その他:'そのほか', 体育:'たいいく', 道徳:'どうとく', 特別活動:'とくべつかつどう'
};

function validGrade(value) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 1 && number <= 6 ? number : null;
}

export function getStudyGrade(demo) {
  if (demo) return initial().grade;
  return family().then(profile => validGrade(profile.grade) ?? initial().grade);
}

export function subjectsForGrade(value) {
  const grade = validGrade(value) ?? 3;
  const subjects = ['国語', '算数', ...(grade < 3 ? ['生活'] : ['社会','理科']), '音楽', '図画工作'];
  if (grade >= 5) subjects.push('家庭');
  subjects.push('体育', '道徳');
  if (grade >= 3) subjects.push(grade < 5 ? '外国語活動' : '外国語', '総合的な学習の時間');
  subjects.push('特別活動');
  return subjects;
}

export function normalizeSubject(name, grade) {
  const label = String(name ?? '').trim();
  if (['英語','えいご'].includes(label)) return grade >= 3 && grade <= 4 ? '外国語活動' : '外国語';
  if (['その他','そのほか',''].includes(label)) return 'そのほか';
  const aliases = {図工:'図画工作', 家庭科:'家庭', 総合:'総合的な学習の時間', 特活:'特別活動'};
  return Object.hasOwn(aliases, label) ? aliases[label] : label;
}

export function subjectLabel(name, grade) {
  const subject = normalizeSubject(name, grade);
  if (name === '英語' || name === 'えいご') return '英語';
  if (subject === 'そのほか') return 'その他';
  if (subject === '図画工作') return '図工';
  if (subject === '総合的な学習の時間') return '総合学習';
  return subject;
}

// Known labels have permanent ruby. Historical free-text subjects stay plain text.
export function subjectRuby(name) {
  const label = name ? subjectLabel(name) : '';
  const node = document.createElement(Object.hasOwn(readings,label) ? 'ruby' : 'span');
  node.textContent = label;
  if (node.tagName === 'RUBY') {
    const rt = document.createElement('rt');
    rt.textContent = readings[label];
    node.append(rt);
  }
  return node;
}
