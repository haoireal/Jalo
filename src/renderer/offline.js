'use strict';
(() => {
  const q = new URLSearchParams(location.search);
  const target = q.get('u') || 'https://chat.zalo.me/';
  document.getElementById('err').textContent = q.get('e') || '';
  const retry = document.getElementById('retry');
  retry.href = target; // main process chỉ cho điều hướng tới domain Zalo tin cậy
  let s = 15;
  const sec = document.getElementById('sec');
  const t = setInterval(() => {
    s -= 1;
    sec.textContent = String(s);
    if (s <= 0) { clearInterval(t); location.href = target; }
  }, 1000);
  window.addEventListener('online', () => { location.href = target; });
})();
