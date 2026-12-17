'use strict';
const { app } = require('electron');
const path = require('path');

const ROOT = path.join(__dirname, '..');

// URL Zalo Web. Chỉ khi chạy dev (chưa đóng gói) mới cho override bằng JALO_TEST_URL để test.
const ZALO_URL = (!app.isPackaged && process.env.JALO_TEST_URL) || 'https://chat.zalo.me/';

// Các domain được phép mở BÊN TRONG Jalo (đăng nhập, chat, cuộc gọi, CDN).
// Mọi link khác mở bằng trình duyệt mặc định.
const TRUSTED_HOST_SUFFIXES = ['zalo.me', 'zalo.vn', 'zaloapp.com', 'zadn.vn', 'zdn.vn'];

function isTrustedUrl(url) {
  try {
    const u = new URL(url);
    if (!app.isPackaged && process.env.JALO_TEST_URL) {
      const t = new URL(process.env.JALO_TEST_URL);
      if (u.origin === t.origin) return true;
    }
    if (u.protocol !== 'https:') return false;
    return TRUSTED_HOST_SUFFIXES.some((s) => u.hostname === s || u.hostname.endsWith(`.${s}`));
  } catch (_) {
    return false;
  }
}

function isExternalOpenable(url) {
  try {
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(new URL(url).protocol);
  } catch (_) {
    return false;
  }
}

// UA Chrome chuẩn (bỏ "Electron/x" và "Jalo/x") để Zalo Web không chặn "trình duyệt không hỗ trợ".
function chromeUserAgent() {
  const major = (process.versions.chrome || '140').split('.')[0];
  const os = process.platform === 'win32'
    ? 'Windows NT 10.0; Win64; x64'
    : process.platform === 'darwin'
      ? 'Macintosh; Intel Mac OS X 10_15_7'
      : 'X11; Linux x86_64';
  return `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

const ASSETS = path.join(ROOT, 'assets');
const ICON_PNG = path.join(ASSETS, 'icon.png');
const TRAY_PNG = path.join(ASSETS, 'tray.png');
const RENDERER = path.join(ROOT, 'renderer');
const PRELOAD = path.join(ROOT, 'preload');

const SIDEBAR_WIDTH = 68;

module.exports = {
  ROOT, ZALO_URL, isTrustedUrl, isExternalOpenable, chromeUserAgent,
  ICON_PNG, TRAY_PNG, RENDERER, PRELOAD, SIDEBAR_WIDTH,
};
