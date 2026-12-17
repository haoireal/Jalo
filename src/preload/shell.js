'use strict';
/** Preload cho UI nội bộ (sidebar, cài đặt). Chỉ expose API tối thiểu. */
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (ch, ...args) => ipcRenderer.invoke(`jalo:${ch}`, ...args);

contextBridge.exposeInMainWorld('jalo', {
  getState: () => invoke('get-state'),
  onState: (cb) => {
    const h = (_e, state) => cb(state);
    ipcRenderer.on('jalo:state', h);
    return () => ipcRenderer.removeListener('jalo:state', h);
  },
  onFocusAccount: (cb) => ipcRenderer.on('jalo:focus-account', (_e, id) => cb(id)),
  switchAccount: (id) => invoke('switch-account', id),
  addAccount: () => invoke('add-account'),
  updateAccount: (id, patch) => invoke('update-account', id, patch),
  moveAccount: (id, toIndex) => invoke('move-account', id, toIndex),
  removeAccount: (id) => invoke('remove-account', id),
  logoutAccount: (id) => invoke('logout-account', id),
  reloadAccount: (id) => invoke('reload-account', id),
  accountMenu: (id) => invoke('account-menu', id),
  updateSettings: (patch) => invoke('update-settings', patch),
  chooseDownloadDir: () => invoke('choose-download-dir'),
  openDataDir: () => invoke('open-data-dir'),
  openSettings: (accountId) => invoke('open-settings', accountId),
  toggleDnd: () => invoke('toggle-dnd'),
  setBadge: (count, dataUrl) => invoke('set-badge', count, dataUrl),
  relaunch: () => invoke('relaunch'),
});
