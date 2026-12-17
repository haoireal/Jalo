'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, nativeImage, Menu, screen, Notification } = require('electron');
const path = require('path');

// 1) Thư mục dữ liệu riêng — phải chạy trước mọi thứ khác
const { setupPaths } = require('./paths');
const { dataDir, mode: dataMode } = setupPaths();

const { Store } = require('./store');
const { AccountManager, purgePendingDeletes } = require('./accounts');
const { setupNotifications } = require('./notifications');
const { JaloTray } = require('./tray');
const { setAutostart } = require('./autostart');
const { downloadDir } = require('./downloads');
const { chromeUserAgent, ICON_PNG, RENDERER, PRELOAD } = require('./constants');

const store = new Store();
const isDev = process.argv.includes('--dev');
const startHidden = process.argv.includes('--hidden');

if (!store.settings.hardwareAcceleration) app.disableHardwareAcceleration();
app.userAgentFallback = chromeUserAgent();
// Dùng tên thật cho WM_CLASS trên Linux / AUMID trên Windows (cần cho toast notification)
app.setName('Jalo');
if (process.platform === 'win32') app.setAppUserModelId('vn.haoireal.jalo');

// 2) Single instance theo từng thư mục dữ liệu
if (!app.requestSingleInstanceLock({ dataDir })) {
  app.quit();
} else {
  let win = null;
  let settingsWin = null;
  let tray = null;
  let accounts = null;
  let lastTotal = 0;
  app.isQuitting = false;

  const showWindow = () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    accounts?.activeWebContents()?.focus();
  };

  app.on('second-instance', () => showWindow());

  // ---------- State gửi cho UI ----------
  const buildState = () => ({
    accounts: store.accounts.map((a) => ({ ...a, unread: accounts?.unread.get(a.id) || 0 })),
    activeId: accounts?.activeId || null,
    settings: store.settings,
    dataDir,
    dataMode,
    downloadDir: downloadDir(store),
    platform: process.platform,
    isPackaged: app.isPackaged,
    versions: {
      app: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
    },
  });

  const broadcast = () => {
    const st = buildState();
    for (const w of [win, settingsWin]) if (w && !w.isDestroyed()) w.webContents.send('jalo:state', st);
    tray?.refresh();
  };

  const onUnreadChange = () => {
    const total = accounts.totalUnread();
    if (total > lastTotal && win && !win.isFocused() && process.platform === 'win32') win.flashFrame(true);
    lastTotal = total;
    if (process.platform === 'linux') app.setBadgeCount(total);
    broadcast();
  };

  // ---------- Phím tắt (gắn vào mọi webContents) ----------
  const attachShortcuts = (wc) => {
    wc.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      const mod = process.platform === 'darwin' ? input.meta : input.control;
      const key = input.key;
      const hit = (fn) => { event.preventDefault(); fn(); };

      if (mod && !input.shift && /^[1-9]$/.test(key)) return hit(() => accounts.showByIndex(Number(key) - 1));
      if (input.control && key === 'Tab') return hit(() => accounts.cycle(input.shift ? -1 : 1));
      if ((mod && key.toLowerCase() === 'r') || key === 'F5') {
        return hit(() => accounts.reload(accounts.activeId, input.shift));
      }
      if (mod && (key === '=' || key === '+')) return hit(() => accounts.zoom(0.1));
      if (mod && key === '-') return hit(() => accounts.zoom(-0.1));
      if (mod && key === '0') return hit(() => accounts.zoom(0));
      if (mod && key === ',') return hit(() => openSettings());
      if (mod && input.shift && key.toLowerCase() === 'n') return hit(() => accounts.add());
      if (mod && key.toLowerCase() === 'q') return hit(() => quit());
      if (key === 'F11') return hit(() => win.setFullScreen(!win.isFullScreen()));
      if ((key === 'F12' || (mod && input.shift && key.toLowerCase() === 'i')) && (store.settings.allowDevTools || isDev)) {
        return hit(() => wc.toggleDevTools());
      }
      return undefined;
    });
  };

  // ---------- Cửa sổ chính ----------
  const restoreBounds = () => {
    const saved = store.data.window;
    const def = { width: 1280, height: 800 };
    if (!saved || !saved.bounds) return def;
    const b = saved.bounds;
    const area = screen.getDisplayMatching(b).workArea;
    const visible = b.x < area.x + area.width - 50 && b.x + b.width > area.x + 50
      && b.y < area.y + area.height - 50 && b.y + b.height > area.y;
    return visible ? b : { width: b.width, height: b.height };
  };

  const saveBounds = () => {
    if (!win || win.isDestroyed()) return;
    store.data.window = { bounds: win.getNormalBounds(), maximized: win.isMaximized() };
    store.save();
  };

  function createWindow() {
    win = new BrowserWindow({
      ...restoreBounds(),
      minWidth: 720,
      minHeight: 500,
      title: 'Jalo',
      icon: ICON_PNG,
      show: false,
      backgroundColor: '#14161a',
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(PRELOAD, 'shell.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: false,
      },
    });
    win.setMenuBarVisibility(false);
    win.loadFile(path.join(RENDERER, 'index.html'));
    attachShortcuts(win.webContents);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());

    win.once('ready-to-show', () => {
      if (store.data.window?.maximized) win.maximize();
      if (!(startHidden || store.settings.startMinimized)) win.show();
    });
    win.on('focus', () => {
      win.flashFrame(false);
      accounts?.activeWebContents()?.focus();
    });
    win.on('resize', saveBounds);
    win.on('move', saveBounds);
    win.on('close', (e) => {
      saveBounds();
      if (app.isQuitting || !store.settings.closeToTray) return;
      e.preventDefault();
      win.hide();
      if (!store.settings.trayHintShown && Notification.isSupported()) {
        new Notification({
          title: 'Jalo vẫn đang chạy',
          body: 'Jalo được thu nhỏ xuống khay hệ thống. Tắt hẳn: chuột phải icon khay → Thoát.',
          icon: ICON_PNG,
          silent: true,
        }).show();
        store.updateSettings({ trayHintShown: true });
      }
    });
    win.on('closed', () => { win = null; });

    accounts = new AccountManager({
      win,
      store,
      onChange: broadcast,
      onUnreadChange,
      shortcuts: attachShortcuts,
    });
    if (!store.accounts.length) store.addAccount('Tài khoản 1');
    accounts.init();
  }

  // ---------- Cửa sổ cài đặt ----------
  function openSettings(accountId) {
    if (settingsWin && !settingsWin.isDestroyed()) {
      settingsWin.show();
      settingsWin.focus();
      if (accountId) settingsWin.webContents.send('jalo:focus-account', accountId);
      return;
    }
    settingsWin = new BrowserWindow({
      width: 820,
      height: 640,
      minWidth: 640,
      minHeight: 480,
      parent: win || undefined,
      title: 'Cài đặt Jalo',
      icon: ICON_PNG,
      backgroundColor: '#14161a',
      autoHideMenuBar: true,
      show: false,
      webPreferences: {
        preload: path.join(PRELOAD, 'shell.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    settingsWin.setMenuBarVisibility(false);
    settingsWin.loadFile(path.join(RENDERER, 'settings.html'), { query: accountId ? { account: accountId } : {} });
    settingsWin.webContents.on('will-navigate', (e) => e.preventDefault());
    settingsWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    attachShortcuts(settingsWin.webContents);
    settingsWin.once('ready-to-show', () => settingsWin.show());
    settingsWin.on('closed', () => { settingsWin = null; });
  }

  function quit() {
    app.isQuitting = true;
    app.quit();
  }

  function toggleDnd() {
    store.updateSettings({ dnd: !store.settings.dnd });
    broadcast();
  }

  // ---------- IPC (chỉ chấp nhận từ UI nội bộ) ----------
  const fromShell = (event) => (
    (win && event.sender === win.webContents) || (settingsWin && event.sender === settingsWin.webContents)
  );
  const handle = (channel, fn) => {
    ipcMain.handle(`jalo:${channel}`, async (event, ...args) => {
      if (!fromShell(event)) throw new Error('forbidden');
      return fn(event, ...args);
    });
  };

  const validId = (id) => typeof id === 'string' && store.accounts.some((a) => a.id === id);

  function registerIpc() {
    handle('get-state', () => buildState());
    handle('switch-account', (_e, id) => { if (validId(id)) accounts.show(id); });
    handle('add-account', () => accounts.add().id);
    handle('update-account', (_e, id, patch) => {
      if (!validId(id) || !patch || typeof patch !== 'object') return null;
      const clean = {};
      if (typeof patch.name === 'string') clean.name = patch.name;
      if (typeof patch.color === 'string' && /^#[0-9a-f]{6}$/i.test(patch.color)) clean.color = patch.color;
      if (typeof patch.proxy === 'string') {
        const p = patch.proxy.trim();
        // Chấp nhận: rỗng | host:port | scheme://host:port (http, https, socks4, socks5)
        if (p && !/^((https?|socks[45]?):\/\/)?[\w.-]+:\d{1,5}$/i.test(p)) throw new Error('Proxy không hợp lệ. Ví dụ: socks5://127.0.0.1:1080');
        clean.proxy = p;
      }
      if (typeof patch.muted === 'boolean') clean.muted = patch.muted;
      return accounts.update(id, clean);
    });
    handle('move-account', (_e, id, to) => { if (validId(id) && Number.isInteger(to)) accounts.move(id, to); });
    handle('remove-account', (event, id) => confirmRemove(id, BrowserWindow.fromWebContents(event.sender)));
    handle('logout-account', (event, id) => confirmLogout(id, BrowserWindow.fromWebContents(event.sender)));
    handle('reload-account', (_e, id) => { if (validId(id)) accounts.reload(id); });
    handle('account-menu', (event, id) => {
      if (!validId(id)) return;
      const acc = store.accounts.find((a) => a.id === id);
      const parent = BrowserWindow.fromWebContents(event.sender);
      Menu.buildFromTemplate([
        { label: 'Mở', click: () => accounts.show(id) },
        { label: 'Tải lại', click: () => accounts.reload(id) },
        { label: acc.muted ? 'Bật thông báo' : 'Tắt thông báo', click: () => accounts.update(id, { muted: !acc.muted }) },
        { type: 'separator' },
        { label: 'Đổi tên / màu / proxy...', click: () => openSettings(id) },
        { type: 'separator' },
        { label: 'Đăng xuất...', click: () => confirmLogout(id, parent) },
        { label: 'Xóa tài khoản...', click: () => confirmRemove(id, parent) },
      ]).popup({ window: parent });
    });
    handle('update-settings', (_e, patch) => {
      if (!patch || typeof patch !== 'object') return store.settings;
      const before = { ...store.settings };
      const s = store.updateSettings(patch);
      if (s.startWithOS !== before.startWithOS) {
        const r = setAutostart(s.startWithOS);
        if (!r.ok) {
          store.updateSettings({ startWithOS: before.startWithOS });
          broadcast();
          throw new Error(r.reason);
        }
      }
      if (s.spellcheck !== before.spellcheck) accounts.refreshSpellcheck();
      broadcast();
      return s;
    });
    handle('choose-download-dir', async (event) => {
      const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
        title: 'Chọn thư mục lưu file tải về',
        defaultPath: downloadDir(store),
        properties: ['openDirectory', 'createDirectory'],
      });
      if (r.canceled || !r.filePaths[0]) return null;
      store.updateSettings({ downloadDir: r.filePaths[0] });
      broadcast();
      return r.filePaths[0];
    });
    handle('open-data-dir', () => shell.openPath(dataDir));
    handle('open-settings', (_e, id) => openSettings(validId(id) ? id : undefined));
    handle('toggle-dnd', () => toggleDnd());
    handle('set-badge', (_e, count, images) => {
      const n = Number(count) || 0;
      const img = (u) => (typeof u === 'string' && u.startsWith('data:image/png') ? nativeImage.createFromDataURL(u) : null);
      if (process.platform === 'win32' && win) {
        win.setOverlayIcon(n > 0 ? img(images?.overlay) : null, n > 0 ? `${n} tin chưa đọc` : '');
      }
      tray?.setBadgeImage(n > 0 ? images?.tray : null);
    });
    handle('relaunch', () => { app.relaunch(); quit(); });
  }

  const msgBox = (parent, opts) => (parent ? dialog.showMessageBox(parent, opts) : dialog.showMessageBox(opts));

  async function confirmRemove(id, parent) {
    if (!validId(id)) return false;
    const acc = store.accounts.find((a) => a.id === id);
    const { response } = await msgBox(parent, {
      type: 'warning',
      buttons: ['Hủy', 'Xóa tài khoản'],
      defaultId: 0,
      cancelId: 0,
      title: 'Xóa tài khoản',
      message: `Xóa "${acc.name}" khỏi Jalo?`,
      detail: 'Phiên đăng nhập và dữ liệu cục bộ của tài khoản này trong Jalo sẽ bị xóa. Tài khoản Zalo của bạn KHÔNG bị ảnh hưởng.',
    });
    if (response !== 1) return false;
    await accounts.remove(id);
    return true;
  }

  async function confirmLogout(id, parent) {
    if (!validId(id)) return false;
    const acc = store.accounts.find((a) => a.id === id);
    const { response } = await msgBox(parent, {
      type: 'question',
      buttons: ['Hủy', 'Đăng xuất'],
      defaultId: 0,
      cancelId: 0,
      title: 'Đăng xuất',
      message: `Đăng xuất "${acc.name}" trên Jalo?`,
      detail: 'Xóa cookie/phiên của tài khoản này trong Jalo. Bạn sẽ cần quét QR đăng nhập lại.',
    });
    if (response !== 1) return false;
    await accounts.logout(id);
    return true;
  }

  // ---------- Khởi động ----------
  app.whenReady().then(() => {
    Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([
      { role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' },
    ]) : null);

    purgePendingDeletes(store);
    registerIpc();
    createWindow();
    setupNotifications({
      accounts,
      store,
      focusAccount: (id) => { showWindow(); accounts.focusAccount(id); },
      getTray: () => tray,
    });

    tray = new JaloTray({
      getAccounts: () => store.accounts,
      getUnread: () => (id) => accounts.unread.get(id) || 0,
      isDnd: () => store.settings.dnd,
      onShow: showWindow,
      onToggle: () => (win && win.isVisible() && win.isFocused() ? win.hide() : showWindow()),
      onSwitch: (id) => { showWindow(); accounts.show(id); },
      onToggleDnd: toggleDnd,
      onSettings: () => { showWindow(); openSettings(); },
      onQuit: quit,
    });

    if (isDev) win.webContents.openDevTools({ mode: 'detach' });
    // Hook cho test tự động (chỉ bản dev)
    if (!app.isPackaged && process.env.JALO_DEBUG) {
      global.__jalo = { accounts, store, tray, openSettings, live: require('./notifications')._live };
    }
  });

  app.on('activate', () => showWindow());
  app.on('before-quit', () => {
    app.isQuitting = true;
    saveBounds();
    try { store.save(true); } catch (_) { /* ignore */ }
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  // Không cho bất kỳ webContents nào tạo webview tag
  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-attach-webview', (ev) => ev.preventDefault());
  });
}
