'use strict';
/** Tải file từ Zalo: lưu vào thư mục cấu hình, tránh ghi đè, báo tiến độ trên taskbar. */
const { app, Notification, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { ICON_PNG } = require('./constants');

const active = new Set();

function downloadDir(store) {
  const dir = store.settings.downloadDir || path.join(app.getPath('downloads'), 'Jalo');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function sanitize(name) {
  // Bỏ ký tự không hợp lệ trên Windows/Linux và chặn path traversal
  const base = path.basename(String(name || 'file')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return base.replace(/^\.+$/, '_') || 'file';
}

function uniquePath(dir, filename) {
  const ext = path.extname(filename);
  const stem = filename.slice(0, filename.length - ext.length);
  let candidate = path.join(dir, filename);
  for (let i = 1; fs.existsSync(candidate); i++) candidate = path.join(dir, `${stem} (${i})${ext}`);
  return candidate;
}

function updateProgress(win) {
  if (!win || win.isDestroyed()) return;
  let total = 0;
  let received = 0;
  for (const item of active) {
    total += item.getTotalBytes();
    received += item.getReceivedBytes();
  }
  if (!active.size) win.setProgressBar(-1);
  else win.setProgressBar(total > 0 ? received / total : 2 /* indeterminate */);
}

function attachDownloads(ses, { store, win }) {
  ses.on('will-download', (_event, item) => {
    if (!store.settings.askDownloadLocation) {
      item.setSavePath(uniquePath(downloadDir(store), sanitize(item.getFilename())));
    }
    active.add(item);
    item.on('updated', () => updateProgress(win));
    item.once('done', (_e, state) => {
      active.delete(item);
      updateProgress(win);
      if (state !== 'completed') return;
      const file = item.getSavePath();
      if (store.settings.notifications && Notification.isSupported()) {
        const n = new Notification({
          title: 'Đã tải xong',
          body: path.basename(file),
          icon: ICON_PNG,
          silent: true,
        });
        n.on('click', () => shell.showItemInFolder(file));
        n.show();
      }
    });
  });
}

module.exports = { attachDownloads, downloadDir, sanitize, uniquePath };
