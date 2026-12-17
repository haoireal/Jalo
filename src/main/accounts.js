'use strict';
/**
 * Quản lý tài khoản: mỗi tài khoản = 1 WebContentsView + 1 session riêng
 * (partition "persist:acc_<id>") => cookie/localStorage/IndexedDB tách biệt hoàn toàn.
 */
const { app, session, WebContentsView, BrowserWindow, shell, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const {
  ZALO_URL, isTrustedUrl, isExternalOpenable, chromeUserAgent, PRELOAD, RENDERER, SIDEBAR_WIDTH, ICON_PNG,
} = require('./constants');
const { attachDownloads } = require('./downloads');
const { attachContextMenu } = require('./context-menu');

const ALLOWED_PERMISSIONS = new Set([
  'notifications', 'media', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen',
  'display-capture', 'speaker-selection', 'pointerLock', 'keyboardLock', 'window-management',
]);

const partitionOf = (id) => `persist:acc_${id}`;

/** Xóa thư mục dữ liệu của tài khoản đã bị xóa ở lần chạy trước (lúc đó file còn bị khóa). */
function purgePendingDeletes(store) {
  const base = path.join(app.getPath('userData'), 'Partitions');
  const left = [];
  for (const id of store.data.pendingDelete) {
    const dir = path.join(base, `acc_${id}`);
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (e) {
      console.warn('[accounts] cannot purge', dir, e.message);
      left.push(id);
    }
  }
  store.data.pendingDelete = left;
  store.save();
}

class AccountManager {
  constructor({ win, store, onChange, onUnreadChange, shortcuts }) {
    this.win = win;
    this.store = store;
    this.onChange = onChange;
    this.onUnreadChange = onUnreadChange;
    this.shortcuts = shortcuts; // (webContents) => void
    this.views = new Map(); // id -> WebContentsView
    this.unread = new Map(); // id -> number
    this.activeId = null;
  }

  get accounts() { return this.store.accounts; }

  init() {
    for (const acc of this.accounts) this._create(acc);
    const want = this.store.data.activeId;
    this.show(this.views.has(want) ? want : this.accounts[0]?.id);
    this.win.on('resize', () => this.layout());
    this.win.on('maximize', () => this.layout());
    this.win.on('unmaximize', () => this.layout());
    this.win.on('enter-full-screen', () => this.layout());
    this.win.on('leave-full-screen', () => this.layout());
  }

  accountByWebContents(wc) {
    if (!wc) return null;
    // popup (vd: cửa sổ cuộc gọi) -> tìm view gốc qua session
    for (const [id, view] of this.views) {
      if (view.webContents === wc || view.webContents.session === wc.session) {
        return this.accounts.find((a) => a.id === id) || null;
      }
    }
    return null;
  }

  isAccountWebContents(wc) {
    for (const v of this.views.values()) if (v.webContents === wc) return true;
    return false;
  }

  _configureSession(acc) {
    const ses = session.fromPartition(partitionOf(acc.id));
    if (ses.__jaloConfigured) return ses;
    ses.__jaloConfigured = true;

    ses.setUserAgent(chromeUserAgent(), 'vi-VN,vi,en-US,en');

    const originOk = (wc, requestingUrl) => isTrustedUrl(requestingUrl || wc?.getURL?.() || '');
    ses.setPermissionRequestHandler((wc, permission, cb, details) => {
      cb(ALLOWED_PERMISSIONS.has(permission) && originOk(wc, details?.requestingUrl));
    });
    ses.setPermissionCheckHandler((wc, permission, requestingOrigin) => (
      ALLOWED_PERMISSIONS.has(permission) && originOk(wc, requestingOrigin)
    ));

    // Chia sẻ màn hình trong cuộc gọi: chọn màn hình chính (Chromium trong Electron không có picker sẵn)
    ses.setDisplayMediaRequestHandler((request, cb) => {
      desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
        if (sources[0]) cb({ video: sources[0], audio: process.platform === 'win32' ? 'loopback' : undefined });
        else cb({});
      }).catch(() => cb({}));
    });

    this._applyProxy(ses, acc.proxy);
    this._applySpellcheck(ses);
    attachDownloads(ses, { store: this.store, win: this.win });
    return ses;
  }

  _applyProxy(ses, proxy) {
    const rules = (proxy || '').trim();
    return ses.setProxy(rules ? { proxyRules: rules, proxyBypassRules: '<local>' } : { mode: 'system' })
      .catch((e) => console.error('[accounts] setProxy', e));
  }

  _applySpellcheck(ses) {
    const enabled = !!this.store.settings.spellcheck;
    ses.setSpellCheckerEnabled(enabled);
    if (enabled && process.platform !== 'darwin') {
      const avail = ses.availableSpellCheckerLanguages || [];
      const langs = ['vi', 'en-US'].filter((l) => avail.includes(l));
      if (langs.length) ses.setSpellCheckerLanguages(langs);
    }
  }

  refreshSpellcheck() {
    for (const acc of this.accounts) this._applySpellcheck(session.fromPartition(partitionOf(acc.id)));
  }

  _create(acc) {
    const ses = this._configureSession(acc);
    const view = new WebContentsView({
      webPreferences: {
        session: ses,
        preload: path.join(PRELOAD, 'zalo.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: true,
        backgroundThrottling: false, // tài khoản ẩn vẫn nhận tin/notify đúng lúc
        devTools: true,
      },
    });
    view.setBackgroundColor('#ffffff');
    view.setVisible(false);
    this.win.contentView.addChildView(view);
    this.views.set(acc.id, view);
    this._wire(acc.id, view.webContents);
    view.webContents.loadURL(ZALO_URL).catch(() => { /* did-fail-load xử lý */ });
    return view;
  }

  _wire(id, wc) {
    const getAcc = () => this.accounts.find((a) => a.id === id);

    wc.on('page-title-updated', (_e, title) => this._setUnread(id, parseUnread(title)));

    wc.on('did-finish-load', () => {
      const acc = getAcc();
      if (acc && acc.zoom && acc.zoom !== 1) wc.setZoomFactor(acc.zoom);
    });

    wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
      if (!isMainFrame || code === -3 /* ABORTED */) return;
      const target = isTrustedUrl(url) ? url : ZALO_URL;
      wc.loadFile(path.join(RENDERER, 'offline.html'), { query: { u: target, e: `${desc} (${code})` } }).catch(() => {});
    });

    wc.on('render-process-gone', (_e, details) => {
      console.error('[accounts] renderer gone', id, details.reason);
      if (details.reason !== 'clean-exit') setTimeout(() => { if (!wc.isDestroyed()) wc.loadURL(ZALO_URL).catch(() => {}); }, 1500);
    });

    // Chặn điều hướng ra ngoài Zalo trong view chính -> mở trình duyệt
    const guardNav = (e, url) => {
      if (url.startsWith('file://') && url.includes('offline.html')) return;
      if (isTrustedUrl(url)) return;
      e.preventDefault();
      if (isExternalOpenable(url)) shell.openExternal(url);
    };
    wc.on('will-navigate', guardNav);
    wc.on('will-redirect', (e, url, _inPlace, isMainFrame) => { if (isMainFrame) guardNav(e, url); });

    wc.setWindowOpenHandler(({ url }) => {
      if (isTrustedUrl(url)) {
        // Popup của Zalo (cuộc gọi, xem ảnh, đăng nhập...) -> cửa sổ con dùng chung session
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 1000,
            height: 720,
            autoHideMenuBar: true,
            icon: ICON_PNG,
            webPreferences: {
              session: wc.session,
              preload: path.join(PRELOAD, 'zalo.js'),
              contextIsolation: true,
              sandbox: true,
              nodeIntegration: false,
            },
          },
        };
      }
      if (isExternalOpenable(url)) shell.openExternal(url);
      return { action: 'deny' };
    });

    wc.on('did-create-window', (child) => {
      child.setMenuBarVisibility(false);
      child.webContents.on('will-navigate', guardNav);
      attachContextMenu(child.webContents, { store: this.store });
      this.shortcuts(child.webContents);
    });

    attachContextMenu(wc, { store: this.store });
    this.shortcuts(wc);
  }

  _setUnread(id, n) {
    if (this.unread.get(id) === n) return;
    this.unread.set(id, n);
    this.onUnreadChange();
  }

  totalUnread() {
    let sum = 0;
    for (const acc of this.accounts) if (!acc.muted) sum += this.unread.get(acc.id) || 0;
    return sum;
  }

  layout() {
    if (this.win.isDestroyed()) return;
    const [w, h] = this.win.getContentSize();
    const bounds = { x: SIDEBAR_WIDTH, y: 0, width: Math.max(0, w - SIDEBAR_WIDTH), height: h };
    for (const v of this.views.values()) v.setBounds(bounds);
  }

  show(id) {
    if (!id || !this.views.has(id)) return;
    this.activeId = id;
    this.store.data.activeId = id;
    this.store.save();
    for (const [vid, v] of this.views) v.setVisible(vid === id);
    this.layout();
    const wc = this.views.get(id).webContents;
    if (this.win.isFocused()) wc.focus();
    this.onChange();
  }

  showByIndex(i) {
    const acc = this.accounts[i];
    if (acc) this.show(acc.id);
  }

  cycle(step) {
    const n = this.accounts.length;
    if (!n) return;
    const i = this.accounts.findIndex((a) => a.id === this.activeId);
    this.showByIndex((i + step + n) % n);
  }

  activeWebContents() {
    return this.views.get(this.activeId)?.webContents || null;
  }

  add() {
    const acc = this.store.addAccount();
    this._create(acc);
    this.show(acc.id);
    return acc;
  }

  update(id, patch) {
    const before = this.accounts.find((a) => a.id === id);
    const oldProxy = before?.proxy;
    const acc = this.store.updateAccount(id, patch);
    if (!acc) return null;
    if ('proxy' in patch && patch.proxy !== oldProxy) {
      const ses = session.fromPartition(partitionOf(id));
      this._applyProxy(ses, acc.proxy).then(() => this.reload(id));
    }
    if ('zoom' in patch) this.views.get(id)?.webContents.setZoomFactor(acc.zoom || 1);
    this.onChange();
    this.onUnreadChange();
    return acc;
  }

  zoom(delta) {
    const acc = this.accounts.find((a) => a.id === this.activeId);
    if (!acc) return;
    const z = delta === 0 ? 1 : Math.round(Math.min(2, Math.max(0.5, (acc.zoom || 1) + delta)) * 10) / 10;
    this.update(acc.id, { zoom: z });
  }

  reload(id = this.activeId, hard = false) {
    const wc = this.views.get(id)?.webContents;
    if (!wc) return;
    const url = wc.getURL();
    if (!isTrustedUrl(url)) wc.loadURL(ZALO_URL).catch(() => {});
    else if (hard) wc.reloadIgnoringCache();
    else wc.reload();
  }

  async logout(id) {
    const ses = session.fromPartition(partitionOf(id));
    await ses.clearStorageData();
    await ses.clearCache();
    this._setUnread(id, 0);
    this.views.get(id)?.webContents.loadURL(ZALO_URL).catch(() => {});
  }

  async remove(id) {
    const view = this.views.get(id);
    if (view) {
      this.win.contentView.removeChildView(view);
      view.webContents.close();
      this.views.delete(id);
    }
    this.unread.delete(id);
    try {
      const ses = session.fromPartition(partitionOf(id));
      await ses.clearStorageData();
      await ses.clearCache();
    } catch (e) { console.warn('[accounts] clear on remove', e); }
    this.store.removeAccount(id);
    // Thư mục Partitions/acc_<id> sẽ được xóa hẳn ở lần khởi động sau.
    if (!this.accounts.length) this.add();
    else this.show(this.store.data.activeId || this.accounts[0].id);
    this.onChange();
    this.onUnreadChange();
  }

  move(id, toIndex) {
    this.store.moveAccount(id, toIndex);
    this.onChange();
  }

  focusAccount(id) {
    if (id && id !== this.activeId) this.show(id);
    this.views.get(id)?.webContents.focus();
  }

  allWindowsOf(id) {
    const view = this.views.get(id);
    if (!view) return [];
    return BrowserWindow.getAllWindows().filter((w) => w.webContents.session === view.webContents.session);
  }
}

/** Zalo Web hiển thị số tin chưa đọc trong title, vd: "(3) Zalo". */
function parseUnread(title) {
  const m = /\((\d+)\+?\)/.exec(title || '');
  return m ? Number(m[1]) : 0;
}

module.exports = { AccountManager, purgePendingDeletes, parseUnread, partitionOf };
