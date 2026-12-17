'use strict';
/** Lưu cấu hình dạng JSON trong userData/config.json, ghi atomic + debounce. */
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const COLORS = ['#0068ff', '#00a86b', '#ff6b00', '#d6336c', '#7048e8', '#1098ad', '#f59f00', '#495057'];

const DEFAULT_SETTINGS = {
  closeToTray: true,
  startWithOS: false,
  startMinimized: false,
  hardwareAcceleration: true,
  spellcheck: false,
  notifications: true,
  notificationPreview: true, // false = ẩn nội dung tin nhắn trong thông báo
  notificationSound: true,
  dnd: false, // tắt toàn bộ thông báo
  downloadDir: '', // '' = <Downloads>/Jalo
  askDownloadLocation: false,
  allowDevTools: false,
  trayHintShown: false,
};

function newId() {
  return crypto.randomBytes(6).toString('hex');
}

class Store {
  constructor() {
    this.file = path.join(app.getPath('userData'), 'config.json');
    this.data = this._load();
    this._timer = null;
  }

  _load() {
    let raw = {};
    try {
      raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT') {
        // File hỏng: giữ lại bản sao để debug, khởi tạo lại
        try { fs.copyFileSync(this.file, `${this.file}.broken-${Date.now()}`); } catch (_) { /* ignore */ }
      }
    }
    return {
      version: 1,
      accounts: Array.isArray(raw.accounts) ? raw.accounts : [],
      activeId: raw.activeId || null,
      pendingDelete: Array.isArray(raw.pendingDelete) ? raw.pendingDelete : [],
      window: raw.window || null,
      settings: { ...DEFAULT_SETTINGS, ...(raw.settings || {}) },
    };
  }

  get settings() { return this.data.settings; }
  get accounts() { return this.data.accounts; }

  save(immediate = false) {
    clearTimeout(this._timer);
    const write = () => {
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
      fs.renameSync(tmp, this.file);
    };
    if (immediate) return write();
    this._timer = setTimeout(() => { try { write(); } catch (e) { console.error('[store] save failed', e); } }, 300);
  }

  addAccount(name) {
    const n = this.data.accounts.length;
    const acc = {
      id: newId(),
      name: (name || `Tài khoản ${n + 1}`).slice(0, 40),
      color: COLORS[n % COLORS.length],
      proxy: '',
      muted: false,
      zoom: 1,
      createdAt: Date.now(),
    };
    this.data.accounts.push(acc);
    this.save();
    return acc;
  }

  updateAccount(id, patch) {
    const acc = this.data.accounts.find((a) => a.id === id);
    if (!acc) return null;
    const allowed = ['name', 'color', 'proxy', 'muted', 'zoom'];
    for (const k of allowed) if (k in patch) acc[k] = patch[k];
    if (typeof acc.name === 'string') acc.name = acc.name.trim().slice(0, 40) || 'Tài khoản';
    this.save();
    return acc;
  }

  removeAccount(id) {
    this.data.accounts = this.data.accounts.filter((a) => a.id !== id);
    if (!this.data.pendingDelete.includes(id)) this.data.pendingDelete.push(id);
    if (this.data.activeId === id) this.data.activeId = this.data.accounts[0]?.id || null;
    this.save();
  }

  moveAccount(id, toIndex) {
    const arr = this.data.accounts;
    const from = arr.findIndex((a) => a.id === id);
    if (from < 0) return;
    const [acc] = arr.splice(from, 1);
    arr.splice(Math.max(0, Math.min(toIndex, arr.length)), 0, acc);
    this.save();
  }

  updateSettings(patch) {
    for (const k of Object.keys(patch)) {
      if (k in DEFAULT_SETTINGS && typeof patch[k] === typeof DEFAULT_SETTINGS[k]) {
        this.data.settings[k] = patch[k];
      }
    }
    this.save();
    return this.data.settings;
  }
}

module.exports = { Store, COLORS, DEFAULT_SETTINGS };
