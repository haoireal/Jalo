'use strict';
/** Nhận thông báo từ trang Zalo (qua preload) và hiển thị bằng Notification native của OS. */
const { ipcMain, Notification, nativeImage } = require('electron');
const { ICON_PNG, isTrustedUrl } = require('./constants');

const live = new Map(); // `${wcId}:${id}` -> Notification (giữ tham chiếu để không bị GC)

async function fetchIcon(ses, url) {
  if (!url || !/^https:/.test(url)) return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2000);
    const res = await ses.fetch(url, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 2 * 1024 * 1024) return null;
    const img = nativeImage.createFromBuffer(buf);
    return img.isEmpty() ? null : img.resize({ width: 64, height: 64 });
  } catch (_) {
    return null;
  }
}

// Windows bản portable không có shortcut Start Menu mang AppUserModelID nên toast
// thường không hiện -> dùng balloon của tray thay thế.
const USE_BALLOON = process.platform === 'win32' && !!process.env.PORTABLE_EXECUTABLE_DIR;

function setupNotifications({ accounts, store, focusAccount, getTray }) {
  let lastBalloon = null;
  let balloonHooked = false;
  const showBalloon = ({ title, body, icon, silent, acc, wc, id }) => {
    const t = getTray?.()?.tray;
    if (!t || t.isDestroyed()) return;
    if (!balloonHooked) {
      balloonHooked = true;
      t.on('balloon-click', () => {
        if (!lastBalloon) return;
        focusAccount(lastBalloon.accId);
        if (!lastBalloon.wc.isDestroyed()) lastBalloon.wc.send('jalo:notification-event', lastBalloon.id, 'click');
        lastBalloon = null;
      });
    }
    lastBalloon = { accId: acc.id, wc, id };
    t.displayBalloon({
      title,
      content: body || ' ',
      icon: typeof icon === 'string' ? nativeImage.createFromPath(icon) : icon,
      noSound: silent,
      respectQuietTime: true,
    });
  };

  ipcMain.on('jalo:notify', async (event, payload) => {
    const wc = event.sender;
    const acc = accounts.accountByWebContents(wc);
    if (!acc || !payload || typeof payload !== 'object') return;
    if (!isTrustedUrl(event.senderFrame?.url || wc.getURL())) return;

    const s = store.settings;
    if (!s.notifications || s.dnd || acc.muted || !Notification.isSupported()) return;

    const id = Number(payload.id);
    const key = `${wc.id}:${id}`;
    const title = String(payload.title || 'Zalo').slice(0, 200);
    const body = s.notificationPreview ? String(payload.body || '').slice(0, 500) : 'Bạn có tin nhắn mới';
    const multi = accounts.accounts.length > 1;

    const icon = (s.notificationPreview && await fetchIcon(wc.session, payload.icon)) || ICON_PNG;
    if (wc.isDestroyed()) return;

    // Thay thế thông báo cùng tag (Zalo gom tin cùng hội thoại)
    if (payload.tag) {
      for (const [k, n] of live) {
        if (k.startsWith(`${wc.id}:`) && n.__tag === payload.tag) { n.close(); live.delete(k); }
      }
    }

    const fullTitle = multi ? `${title} · ${acc.name}` : title;
    const silent = !s.notificationSound || !!payload.silent;
    if (USE_BALLOON) {
      showBalloon({ title: fullTitle, body, icon, silent, acc, wc, id });
      return;
    }

    const n = new Notification({ title: fullTitle, body, icon, silent });
    n.__tag = payload.tag || '';
    const send = (type) => { if (!wc.isDestroyed()) wc.send('jalo:notification-event', id, type); };
    n.on('click', () => {
      focusAccount(acc.id);
      send('click');
      live.delete(key);
    });
    n.on('close', () => { send('close'); live.delete(key); });
    n.on('failed', (_e, err) => { console.warn('[notify] failed', err); send('error'); live.delete(key); });
    live.set(key, n);
    if (process.env.JALO_DEBUG) console.log('[notify]', acc.name, '|', n.title, '|', body);
    n.show();
  });

  ipcMain.on('jalo:notify-close', (event, id) => {
    const key = `${event.sender.id}:${Number(id)}`;
    const n = live.get(key);
    if (n) { n.close(); live.delete(key); }
  });
}

module.exports = { setupNotifications, _live: live };
