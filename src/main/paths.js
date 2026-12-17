'use strict';
/**
 * Xác định thư mục dữ liệu của Jalo. PHẢI gọi trước app 'ready' và trước
 * requestSingleInstanceLock (khóa single-instance gắn với userData).
 *
 * Thứ tự ưu tiên:
 *  1. --data-dir=<path>          (chạy nhiều instance độc lập / test)
 *  2. JALO_DATA_DIR=<path>       (biến môi trường)
 *  3. Portable: có file "jalo.portable" cạnh file exe, hoặc chạy từ bản
 *     portable của electron-builder (PORTABLE_EXECUTABLE_DIR) -> <exeDir>/JaloData
 *  4. Mặc định: <appData>/Jalo   (Windows: %APPDATA%\Jalo, Linux: ~/.config/Jalo)
 *
 * Jalo không bao giờ đọc/ghi thư mục dữ liệu của Zalo PC.
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');

function argValue(name) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).replace(/^"|"$/g, '') : null;
}

function exeDir() {
  if (process.env.PORTABLE_EXECUTABLE_DIR) return process.env.PORTABLE_EXECUTABLE_DIR;
  if (process.env.APPIMAGE) return path.dirname(process.env.APPIMAGE);
  return path.dirname(process.execPath);
}

function resolveDataDir() {
  const fromArg = argValue('data-dir');
  if (fromArg) return { dir: path.resolve(fromArg), mode: 'custom' };
  if (process.env.JALO_DATA_DIR) return { dir: path.resolve(process.env.JALO_DATA_DIR), mode: 'custom' };

  const dir = exeDir();
  const portableFlag = fs.existsSync(path.join(dir, 'jalo.portable'));
  if (app.isPackaged && (process.env.PORTABLE_EXECUTABLE_DIR || portableFlag)) {
    return { dir: path.join(dir, 'JaloData'), mode: 'portable' };
  }
  return { dir: path.join(app.getPath('appData'), 'Jalo'), mode: 'default' };
}

function setupPaths() {
  const { dir, mode } = resolveDataDir();
  fs.mkdirSync(dir, { recursive: true });
  app.setPath('userData', dir);
  app.setPath('sessionData', dir);
  app.setPath('crashDumps', path.join(dir, 'crashes'));
  app.setAppLogsPath(path.join(dir, 'logs'));
  return { dataDir: dir, mode };
}

module.exports = { setupPaths, argValue };
