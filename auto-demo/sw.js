const CACHE='tetemaru-showcase-shell-native-family-v173';
const base=new URL('./',self.location.href);
const files=['index.html', 'trial.html', 'native-entry.js', 'styles.css', 'child.html', 'child-ui.js', 'child-study.js', 'parent.html', 'parent-screen.js', 'study-log.html', 'zip-log.js', 'zip-records.js', 'store.js', 'pin-kdf.js', 'data.js', 'demo.js', 'voice.js', 'viewer.js', 'greeting.js', 'character-motion.js', 'GLTFLoader.js', 'BufferGeometryUtils.js', 'three.module.js', 'pink-pal.glb', 'pink-light.bin', 'friend-front.png', 'home-idle.png', 'timer.html', 'sample-parent.html', 'sample-log.html', 'trial-data.js'];
files.push('curriculum.js','parent-activity.js','glass-theme.css','dashboard.css','fit-screen.css','fit-screen.js','glass-controls.js','vendor/liquid-glass.js','selection-motion.js','vendor/interaction.js','demo-topics.js','affinity.js','autofill.js','goal-picker.js','backgrounds.js','minigame.js','auto-press.js');
files.push('games/game-glass.css','games/finish.js');
for (const [game, modules] of Object.entries({
  dash: ['game-engine.js','tetemaru-dash-minigame.js'],
  td: ['data.js','map-gen.js','td-engine.js'],
  merge: ['data.js','merge-engine.js'],
  bounce: ['data.js','bounce-engine.js'],
  crane: ['data.js','crane-engine.js'],
})) {
  for (const file of ['index.html','styles.css','main.js','sound.js','tetemaru-3d.js',...modules]) {
    files.push('games/tetemaru-'+game+'/'+file);
  }
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);await cache.addAll(files.map(f=>new Request(new URL(f,base),{cache:'reload'})));await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const name of await caches.keys())if(name.startsWith('tetemaru-showcase-shell-')&&name!==CACHE)await caches.delete(name);
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==base.origin||!url.pathname.startsWith(base.pathname))return;
 const path=url.pathname.slice(base.pathname.length)||'index.html';
 if(files.includes(path)){
  event.respondWith((async()=>{
   const cache=await caches.open(CACHE);
   return await cache.match(new URL(path,base))||fetch(event.request);
  })());
 }
});
