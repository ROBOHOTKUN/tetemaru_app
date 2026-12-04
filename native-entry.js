import {clearParentAccess,isDemo} from './zip-records.js';

clearParentAccess();
document.getElementById('demoEntry').hidden=isDemo;
if(isDemo) {
  document.querySelector('.entry-prompt').textContent='発表用デモで使う画面をえらんでね';
  for(const a of document.querySelectorAll('.entry-choices a')) a.search='?mode=demo';
} else if (new URLSearchParams(location.search).get('mode') === 'sample') {
  document.querySelector('.entry-choices a[href="child.html"]').href='timer.html';
  document.querySelector('.entry-choices a[href="parent.html"]').href='sample-parent.html';
}
window.addEventListener('pageshow',clearParentAccess);
