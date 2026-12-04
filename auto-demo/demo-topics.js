export const demoLogKey = 'tetemaru.showcase.demo.choice-history.v1';
export const demoStateKey = 'tetemaru.showcase.demo.choice.v1';

export function readDemo(key) {
  try { return JSON.parse(localStorage.getItem(key)) || {}; }
  catch { return {}; }
}

export function completedDemoSessions() {
  const saved=readDemo(demoLogKey);
  return Array.isArray(saved)?saved:[];
}

function topic(id, subject, title, prompt, question, hints, options, answer, explanation) {
  return {id, subject, title, prompt, question, hints, options, answer, explanation};
}

export const topics = [
  topic('math-clock','算数','時計のよみ方',
    '3時40分から30分たつと、何時何分かな？','4時をまたぐときは、どう数えるの？',
    ['3時40分から4時まで、あと何分かな？','30分のうち20分すすんだよ。あと何分すすむかな？'],
    ['3時50分','4時10分','4時30分'],1,'20分で4時、そこからあと10分で4時10分だね。'),
  topic('math-groups','算数','かけ算のまとまり',
    'おさらにクッキーが4こずつ。おさらが3まいなら、ぜんぶで何こ？','同じ数のまとまりは、どう数えるの？',
    ['おさらを3まい、絵にかいてみよう。','4こ、8こ、そのつぎはいくつかな？'],
    ['7こ','12こ','16こ'],1,'4こずつが3組。4＋4＋4で12こだよ。'),
  topic('jp-action','国語','うごきを表すことば',
    '「ねこが 庭を 走る。」うごきを表すのはどのことば？','どこを見ると、うごきがわかるの？',
    ['だれが出てきたかな？','「ねこが何をする？」と聞いてみよう。'],
    ['ねこ','庭','走る'],2,'ねこが何をしたかを表すことばは「走る」だよ。'),
  topic('jp-opposite','国語','はんたいのことば',
    '「ふかい池」の「ふかい」と、はんたいの意味になることばは？','水の深さがちがうと、何て言うの？',
    ['池のそこが、水面のすぐ近くにあるところを考えてね。','「ふかいところ」と「あ○いところ」をくらべてみよう。'],
    ['あさい','せまい','ひくい'],0,'深さが小さいときは「あさい」と言うよ。'),
  topic('en-color','英語','色のえいご',
    '英語の「yellow」は何色かな？','どんな色を思いうかべたらいいの？',
    ['レモンを思いうかべてみて。','赤・青・黄色のうち、レモンと同じ色はどれかな？'],
    ['青','黄色','赤'],1,'yellow は黄色。黄色いレモンは a yellow lemon だよ。'),
  topic('en-greeting','英語','あいさつのえいご',
    '朝、友だちに「おはよう」と言いたいときの英語は？','朝のあいさつには、どのことばを使うの？',
    ['朝は英語で morning だよ。','morning が入っているあいさつをさがそう。'],
    ['Good night.','Thank you.','Good morning.'],2,'朝に会ったときは Good morning. と言うよ。'),
  topic('science-insect','理科','こん虫のからだ',
    'アリの6本のあしは、からだのどこについているかな？','あしのつけねは、どこにあるの？',
    ['アリのからだは、頭・むね・はらの3つに分かれているよ。','あしのつけねは、頭とはらのあいだに集まっているよ。'],
    ['頭','むね','はら'],1,'アリの6本のあしは、まんなかの「むね」についているよ。'),
  topic('science-shadow','理科','光とかげ',
    '朝日が木の東がわから当たると、かげは木のどちらにできるかな？','光とかげの向きには、きまりがあるの？',
    ['光は木にさえぎられるよ。','東から光が当たると、その反対はどちらかな？'],
    ['東がわ','真上','西がわ'],2,'光が来る東の反対、西がわにかげができるよ。'),
  topic('social-map','社会','地図の方角',
    '上が北の地図で、右はどの方角かな？','北を上にすると、東はどっち？',
    ['地図の上に「北」、下に「南」と書いてみよう。','北を向いて両手を広げると、右手は東をさすよ。'],
    ['東','西','南'],0,'上が北の地図では、右が東、左が西だよ。'),
  topic('social-town','社会','まちのしごと',
    'まちで火事がおきたとき、消防車でかけつけるのは？','火を消す道具はどこにそろっているの？',
    ['赤い消防車がとまっている場所を思いうかべよう。','消火や救助の訓練をしている人たちだよ。'],
    ['図書館の人','消防署の人','郵便局の人'],1,'消防署の人がかけつけて、火を消したり人を助けたりするよ。'),
  topic('other-pattern','そのほか','ならびのきまり',
    '「○ △ ○ △ ○」のつぎに来る形は？','どこまでが、くりかえしなの？',
    ['左から2つずつ区切ってみよう。','「○ △」の組の、後ろの形を見よう。'],
    ['○','□','△'],2,'○と△が交互にならぶから、つぎは△だね。'),
  topic('other-season','そのほか','きせつのじゅんばん',
    '日本の四季で、夏のつぎに来るきせつは？','夏のあと、葉っぱの色はどうなるの？',
    ['夏がすぎると、少しずつすずしくなるよ。','もみじが赤くなるきせつを考えよう。'],
    ['春','秋','冬'],1,'春、夏、秋、冬のじゅんばん。夏のつぎは秋だよ。')
];

// Example sessions from earlier days keep the parent demo usable before play.
export const exampleDays = [
  {id:'math-groups', daysAgo:0, minutes:10},
  {id:'math-clock', daysAgo:1, minutes:12},
  {id:'science-insect', daysAgo:2, minutes:9},
  {id:'jp-action', daysAgo:3, minutes:8},
  {id:'jp-opposite', daysAgo:4, minutes:15},
  {id:'en-color', daysAgo:5, minutes:11},
  {id:'social-map', daysAgo:6, minutes:13}
];
