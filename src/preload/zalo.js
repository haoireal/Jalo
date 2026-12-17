'use strict';
/**
 * Preload cho WebContentsView của từng tài khoản Zalo (sandbox + contextIsolation).
 * - Thay window.Notification bằng bản chuyển tiếp về main process để:
 *   bấm thông báo -> focus đúng cửa sổ/tài khoản, hỗ trợ chế độ "Không làm phiền",
 *   ẩn nội dung, thêm tên tài khoản vào tiêu đề.
 * Bridge KHÔNG được expose ra global của trang; chỉ truyền vào closure.
 */
const { contextBridge, ipcRenderer } = require('electron');

const listeners = new Set();
ipcRenderer.on('jalo:notification-event', (_e, id, type) => {
  for (const cb of listeners) {
    try { cb(id, type); } catch (_) { /* ignore */ }
  }
});

const bridge = {
  notify: (payload) => ipcRenderer.send('jalo:notify', payload),
  close: (id) => ipcRenderer.send('jalo:notify-close', id),
  onEvent: (cb) => { listeners.add(cb); },
};

function installNotificationShim(b) {
  if (window.__jaloShimInstalled) return;
  Object.defineProperty(window, '__jaloShimInstalled', { value: true });

  const registry = new Map();
  let seq = 0;

  const toAbs = (u) => {
    try { return u ? new URL(String(u), location.href).href : ''; } catch (_) { return ''; }
  };

  class JaloNotification extends EventTarget {
    constructor(title, options = {}) {
      super();
      this.title = String(title ?? '');
      this.body = String(options.body ?? '');
      this.icon = toAbs(options.icon);
      this.tag = String(options.tag ?? '');
      this.data = options.data ?? null;
      this.silent = !!options.silent;
      this.requireInteraction = !!options.requireInteraction;
      this.onclick = null;
      this.onclose = null;
      this.onerror = null;
      this.onshow = null;
      this._id = ++seq;
      registry.set(this._id, this);
      b.notify({ id: this._id, title: this.title, body: this.body, icon: this.icon, tag: this.tag, silent: this.silent });
      setTimeout(() => this._fire('show'), 0);
    }

    close() {
      if (!registry.has(this._id)) return;
      b.close(this._id);
      registry.delete(this._id);
      this._fire('close');
    }

    _fire(type) {
      const ev = new Event(type, { cancelable: true });
      const h = this[`on${type}`];
      if (typeof h === 'function') {
        try { h.call(this, ev); } catch (e) { console.error(e); }
      }
      this.dispatchEvent(ev);
      return ev;
    }

    static get permission() { return 'granted'; }
    static requestPermission(cb) {
      if (typeof cb === 'function') cb('granted');
      return Promise.resolve('granted');
    }
    static get maxActions() { return 0; }
  }

  b.onEvent((id, type) => {
    const n = registry.get(id);
    if (!n) return;
    if (type === 'click') {
      try { window.focus(); } catch (_) { /* ignore */ }
    }
    n._fire(type);
    if (type === 'click' || type === 'close') registry.delete(id);
  });

  Object.defineProperty(window, 'Notification', { value: JaloNotification, writable: true, configurable: true });
}

try {
  contextBridge.executeInMainWorld({ func: installNotificationShim, args: [bridge] });
} catch (e) {
  // Không chặn trang nếu API thay đổi; khi đó dùng Notification gốc của Chromium.
  console.error('[jalo] notification shim failed', e);
}
