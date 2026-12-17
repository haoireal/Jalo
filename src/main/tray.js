'use strict';
const { Tray, Menu, nativeImage, app } = require('electron');
const { TRAY_PNG } = require('./constants');

class JaloTray {
  constructor({ getAccounts, getUnread, isDnd, onShow, onToggle, onSwitch, onToggleDnd, onSettings, onQuit }) {
    this.h = { getAccounts, getUnread, isDnd, onShow, onToggle, onSwitch, onToggleDnd, onSettings, onQuit };
    this.baseImage = nativeImage.createFromPath(TRAY_PNG);
    this.tray = new Tray(this._sized(this.baseImage));
    this.tray.setToolTip('Jalo');
    this.tray.on('click', () => this.h.onToggle());
    this.tray.on('double-click', () => this.h.onShow());
    this.refresh();
  }

  _sized(img) {
    const size = process.platform === 'win32' ? 16 : 22;
    return img.isEmpty() ? img : img.resize({ width: size, height: size, quality: 'best' });
  }

  setBadgeImage(dataUrl) {
    if (!this.tray || this.tray.isDestroyed()) return;
    const img = dataUrl ? nativeImage.createFromDataURL(dataUrl) : this.baseImage;
    this.tray.setImage(this._sized(img.isEmpty() ? this.baseImage : img));
  }

  refresh() {
    if (!this.tray || this.tray.isDestroyed()) return;
    const accounts = this.h.getAccounts();
    const unread = this.h.getUnread();
    const total = accounts.reduce((s, a) => s + (a.muted ? 0 : unread(a.id)), 0);
    this.tray.setToolTip(total ? `Jalo — ${total} tin chưa đọc` : 'Jalo');
    const accItems = accounts.map((a, i) => {
      const n = unread(a.id);
      return {
        label: `${a.name}${n ? ` (${n})` : ''}${a.muted ? ' 🔕' : ''}`,
        accelerator: i < 9 ? `CmdOrCtrl+${i + 1}` : undefined,
        registerAccelerator: false,
        click: () => this.h.onSwitch(a.id),
      };
    });
    this.tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Mở Jalo', click: () => this.h.onShow() },
      { type: 'separator' },
      ...accItems,
      { type: 'separator' },
      { label: 'Không làm phiền', type: 'checkbox', checked: this.h.isDnd(), click: () => this.h.onToggleDnd() },
      { label: 'Cài đặt', click: () => this.h.onSettings() },
      { type: 'separator' },
      { label: `Thoát Jalo ${app.getVersion()}`, click: () => this.h.onQuit() },
    ]));
  }

  destroy() {
    if (this.tray && !this.tray.isDestroyed()) this.tray.destroy();
  }
}

module.exports = { JaloTray };
