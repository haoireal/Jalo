'use strict';
(() => {
  const { el, initials } = window.JaloUI;
  const list = document.getElementById('accounts');
  const dndBtn = document.getElementById('dnd');
  let state = null;
  let lastBadgeKey = '';
  let dragId = null;

  const trayImg = new Image();
  trayImg.src = '../assets/tray.png';

  function render() {
    if (!state) return;
    list.replaceChildren(...state.accounts.map((a, i) => {
      const li = el('li', {
        class: `acc${a.id === state.activeId ? ' active' : ''}${a.muted ? ' muted' : ''}`,
        dataset: { id: a.id },
        draggable: 'true',
      },
      el('button', {
        style: { background: a.color },
        title: `${a.name}${i < 9 ? `  (Ctrl+${i + 1})` : ''}`,
        'aria-label': `${a.name}${a.unread ? `, ${a.unread} tin chưa đọc` : ''}`,
        'aria-current': a.id === state.activeId ? 'page' : undefined,
        onclick: () => window.jalo.switchAccount(a.id),
        oncontextmenu: (e) => { e.preventDefault(); window.jalo.accountMenu(a.id); },
      }, initials(a.name)),
      a.unread ? el('span', { class: 'badge' }, a.unread > 99 ? '99+' : a.unread) : null,
      a.muted ? el('span', { class: 'muted-icon', 'aria-hidden': 'true' },
        svgMuted()) : null);

      li.addEventListener('dragstart', (e) => { dragId = a.id; e.dataTransfer.effectAllowed = 'move'; });
      li.addEventListener('dragover', (e) => { if (dragId && dragId !== a.id) { e.preventDefault(); li.classList.add('drag-over'); } });
      li.addEventListener('dragleave', () => li.classList.remove('drag-over'));
      li.addEventListener('drop', (e) => {
        e.preventDefault();
        li.classList.remove('drag-over');
        if (dragId && dragId !== a.id) window.jalo.moveAccount(dragId, i);
        dragId = null;
      });
      li.addEventListener('dragend', () => { dragId = null; });
      return li;
    }));

    dndBtn.setAttribute('aria-pressed', String(!!state.settings.dnd));
    dndBtn.title = state.settings.dnd ? 'Đang bật Không làm phiền — bấm để tắt' : 'Không làm phiền';
    updateBadge();
  }

  function svgMuted() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M11 5 6 9H2v6h4l5 4V5zM22 9l-6 6M16 9l6 6');
    svg.append(p);
    return svg;
  }

  function total() {
    return state.accounts.reduce((s, a) => s + (a.muted ? 0 : a.unread || 0), 0);
  }

  // Vẽ icon badge cho taskbar (Windows overlay) và tray
  function updateBadge() {
    const n = total();
    const key = `${n}`;
    if (key === lastBadgeKey) return;
    lastBadgeKey = key;
    if (!n) { window.jalo.setBadge(0, null); return; }

    const ov = document.createElement('canvas');
    ov.width = 32; ov.height = 32;
    const c = ov.getContext('2d');
    c.fillStyle = '#ff3b30';
    c.beginPath(); c.arc(16, 16, 16, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff';
    c.font = `bold ${n > 99 ? 13 : n > 9 ? 17 : 20}px "Segoe UI", sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(n > 99 ? '99+' : String(n), 16, 17);

    const tr = document.createElement('canvas');
    tr.width = 64; tr.height = 64;
    const t = tr.getContext('2d');
    if (trayImg.complete && trayImg.naturalWidth) t.drawImage(trayImg, 0, 0, 64, 64);
    t.fillStyle = '#ff3b30';
    t.beginPath(); t.arc(48, 16, 15, 0, Math.PI * 2); t.fill();
    t.lineWidth = 3; t.strokeStyle = '#fff'; t.stroke();

    window.jalo.setBadge(n, { overlay: ov.toDataURL('image/png'), tray: tr.toDataURL('image/png') });
  }

  document.getElementById('add').addEventListener('click', () => window.jalo.addAccount());
  document.getElementById('settings').addEventListener('click', () => window.jalo.openSettings());
  dndBtn.addEventListener('click', () => window.jalo.toggleDnd());

  window.jalo.onState((s) => { state = s; render(); });
  window.jalo.getState().then((s) => { state = s; render(); });
  trayImg.onload = () => { lastBadgeKey = ''; if (state) updateBadge(); };
})();
