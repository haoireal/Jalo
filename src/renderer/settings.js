'use strict';
(() => {
  const { el, initials } = window.JaloUI;
  const COLORS = ['#0068ff', '#00a86b', '#ff6b00', '#d6336c', '#7048e8', '#1098ad', '#f59f00', '#495057'];
  const accList = document.getElementById('acc-list');
  const toastEl = document.getElementById('toast');
  let state = null;
  let renderedKey = '';
  let focusId = new URLSearchParams(location.search).get('account');
  let toastTimer;

  function toast(msg, isError = false) {
    toastEl.textContent = msg;
    toastEl.classList.toggle('error', isError);
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), isError ? 4000 : 1800);
  }

  async function call(fn, okMsg) {
    try {
      const r = await fn();
      if (okMsg) toast(okMsg);
      return r;
    } catch (e) {
      toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true);
      return undefined;
    }
  }

  function accountCard(a) {
    const nameInput = el('input', { type: 'text', value: a.name, maxlength: '40', 'aria-label': 'Tên hiển thị' });
    const proxyInput = el('input', {
      type: 'text', value: a.proxy || '', placeholder: 'Trống = proxy hệ thống', spellcheck: 'false', 'aria-label': 'Proxy',
    });
    nameInput.addEventListener('change', () => call(() => window.jalo.updateAccount(a.id, { name: nameInput.value }), 'Đã lưu tên'));
    proxyInput.addEventListener('change', () => call(() => window.jalo.updateAccount(a.id, { proxy: proxyInput.value }), 'Đã áp dụng proxy, đang tải lại'));

    const colors = el('div', { class: 'colors', role: 'group', 'aria-label': 'Màu' }, COLORS.map((c) => el('button', {
      style: { background: c },
      'aria-label': `Màu ${c}`,
      'aria-pressed': String(c === a.color),
      onclick: () => call(() => window.jalo.updateAccount(a.id, { color: c })),
    })));

    const muted = el('input', { type: 'checkbox' });
    muted.checked = !!a.muted;
    muted.addEventListener('change', () => call(() => window.jalo.updateAccount(a.id, { muted: muted.checked })));

    return el('div', { class: `acc-card${a.id === focusId ? ' focus' : ''}`, dataset: { id: a.id } },
      el('div', { class: 'avatar', style: { background: a.color } }, initials(a.name)),
      el('div', { class: 'fields' },
        el('label', {}, 'Tên hiển thị', nameInput),
        el('label', {}, 'Proxy (tùy chọn)', proxyInput),
        el('label', {}, 'Màu', colors)),
      el('div', { class: 'acc-actions' },
        el('label', { class: 'inline' }, muted, 'Tắt thông báo tài khoản này'),
        el('span', { class: 'grow' }),
        el('button', { class: 'btn', onclick: () => window.jalo.switchAccount(a.id) }, 'Mở'),
        el('button', { class: 'btn', onclick: () => call(() => window.jalo.reloadAccount(a.id), 'Đang tải lại') }, 'Tải lại'),
        el('button', { class: 'btn', onclick: () => call(() => window.jalo.logoutAccount(a.id)) }, 'Đăng xuất'),
        el('button', { class: 'btn danger', onclick: () => call(() => window.jalo.removeAccount(a.id)) }, 'Xóa')));
  }

  function renderAccounts() {
    const key = JSON.stringify(state.accounts.map((a) => [a.id, a.name, a.color, a.proxy, a.muted]));
    const typing = accList.contains(document.activeElement) && document.activeElement.tagName === 'INPUT'
      && document.activeElement.type === 'text';
    if (key === renderedKey || typing) return;
    renderedKey = key;
    accList.replaceChildren(...state.accounts.map(accountCard));
    if (focusId) {
      accList.querySelector(`[data-id="${CSS.escape(focusId)}"]`)?.scrollIntoView({ block: 'center' });
    }
  }

  function render() {
    if (!state) return;
    renderAccounts();
    for (const input of document.querySelectorAll('[data-setting]')) {
      input.checked = !!state.settings[input.dataset.setting];
    }
    document.getElementById('dl-dir').textContent = state.downloadDir;
    document.getElementById('data-dir').textContent = state.dataDir;
    document.getElementById('data-mode').textContent = {
      default: 'Chế độ: cài đặt (mặc định)',
      portable: 'Chế độ: portable (dữ liệu nằm cạnh file chạy)',
      custom: 'Chế độ: thư mục tùy chỉnh (--data-dir / JALO_DATA_DIR)',
    }[state.dataMode] || '';
    const v = state.versions;
    document.getElementById('versions').textContent = `Jalo ${v.app} · Electron ${v.electron} · Chromium ${v.chrome} · ${state.platform}`;
  }

  for (const input of document.querySelectorAll('[data-setting]')) {
    input.addEventListener('change', async () => {
      const ok = await call(() => window.jalo.updateSettings({ [input.dataset.setting]: input.checked }));
      if (ok === undefined) { input.checked = !input.checked; return; }
      if (input.hasAttribute('data-restart')) {
        toast('Cần khởi động lại để áp dụng');
        if (window.confirm('Khởi động lại Jalo ngay để áp dụng?')) window.jalo.relaunch();
      } else toast('Đã lưu');
    });
  }

  document.getElementById('add-acc').addEventListener('click', async () => {
    const id = await call(() => window.jalo.addAccount(), 'Đã thêm tài khoản — quét QR trong cửa sổ chính');
    if (id) focusId = id;
  });
  document.getElementById('dl-choose').addEventListener('click', () => call(() => window.jalo.chooseDownloadDir()));
  document.getElementById('open-data').addEventListener('click', () => window.jalo.openDataDir());

  // Highlight mục menu theo vị trí cuộn
  const links = [...document.querySelectorAll('.nav a')];
  const main = document.getElementById('content');
  main.addEventListener('scroll', () => {
    let current = links[0];
    for (const a of links) {
      const sec = document.querySelector(a.getAttribute('href'));
      if (sec && sec.offsetTop - main.scrollTop <= 80) current = a;
    }
    for (const a of links) a.classList.toggle('active', a === current);
  });

  window.jalo.onFocusAccount((id) => {
    focusId = id;
    renderedKey = '';
    render();
    document.getElementById('accounts').scrollIntoView();
  });
  window.jalo.onState((s) => { state = s; render(); });
  window.jalo.getState().then((s) => { state = s; render(); });
})();
