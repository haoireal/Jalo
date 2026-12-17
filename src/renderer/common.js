'use strict';
/* Hàm dùng chung cho UI nội bộ */
window.JaloUI = {
  initials(name) {
    const words = String(name || '?').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return '?';
    const last = words[words.length - 1];
    if (words.length > 1 && /^\d+$/.test(last)) return (words[0][0] + last).toUpperCase().slice(0, 3);
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + last[0]).toUpperCase();
  },
  el(tag, attrs = {}, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
      else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(e.dataset, v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      e.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return e;
  },
};
