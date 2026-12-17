'use strict';
/** Khởi động cùng hệ điều hành. Windows: registry Run (qua Electron). Linux: ~/.config/autostart/*.desktop */
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

function launchTarget() {
  // Bản portable/AppImage: process.execPath trỏ vào thư mục giải nén tạm -> phải dùng file gốc
  return process.env.PORTABLE_EXECUTABLE_FILE || process.env.APPIMAGE || process.execPath;
}

function extraArgs() {
  const keep = process.argv.filter((a) => a.startsWith('--data-dir='));
  return ['--hidden', ...keep];
}

function linuxDesktopFile() {
  const dir = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart');
  return path.join(dir, `jalo-${Buffer.from(app.getPath('userData')).toString('hex').slice(-12)}.desktop`);
}

function quote(s) {
  return /[\s"]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s;
}

function setAutostart(enabled) {
  if (!app.isPackaged) return { ok: false, reason: 'Chỉ áp dụng cho bản đã đóng gói' };
  try {
    if (process.platform === 'linux') {
      const file = linuxDesktopFile();
      if (!enabled) {
        fs.rmSync(file, { force: true });
        return { ok: true };
      }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const exec = [launchTarget(), ...extraArgs()].map(quote).join(' ');
      fs.writeFileSync(file, [
        '[Desktop Entry]',
        'Type=Application',
        'Name=Jalo',
        `Exec=${exec}`,
        'X-GNOME-Autostart-enabled=true',
        'Terminal=false',
        '',
      ].join('\n'));
      return { ok: true };
    }
    app.setLoginItemSettings({
      openAtLogin: enabled,
      path: launchTarget(),
      args: extraArgs(),
      name: 'Jalo',
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

module.exports = { setAutostart };
