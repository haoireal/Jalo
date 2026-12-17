'use strict';
/** Menu chuột phải: copy/paste, gợi ý chính tả, lưu/copy ảnh, mở/copy link. */
const { Menu, clipboard, shell } = require('electron');
const { isExternalOpenable } = require('./constants');

function attachContextMenu(wc, { store }) {
  wc.on('context-menu', (_e, p) => {
    const t = [];
    const sep = () => { if (t.length && t[t.length - 1].type !== 'separator') t.push({ type: 'separator' }); };

    if (p.misspelledWord && p.dictionarySuggestions?.length) {
      for (const s of p.dictionarySuggestions.slice(0, 5)) {
        t.push({ label: s, click: () => wc.replaceMisspelling(s) });
      }
      t.push({ label: 'Thêm vào từ điển', click: () => wc.session.addWordToSpellCheckerDictionary(p.misspelledWord) });
      sep();
    }

    if (p.linkURL && isExternalOpenable(p.linkURL)) {
      t.push({ label: 'Mở link bằng trình duyệt', click: () => shell.openExternal(p.linkURL) });
      t.push({ label: 'Sao chép link', click: () => clipboard.writeText(p.linkURL) });
      sep();
    }

    if (p.mediaType === 'image' && p.srcURL) {
      t.push({ label: 'Sao chép ảnh', click: () => wc.copyImageAt(p.x, p.y) });
      t.push({ label: 'Lưu ảnh...', click: () => wc.downloadURL(p.srcURL) });
      sep();
    }

    const f = p.editFlags || {};
    if (p.isEditable) {
      t.push({ label: 'Hoàn tác', role: 'undo', enabled: f.canUndo });
      t.push({ label: 'Làm lại', role: 'redo', enabled: f.canRedo });
      sep();
      t.push({ label: 'Cắt', role: 'cut', enabled: f.canCut });
      t.push({ label: 'Sao chép', role: 'copy', enabled: f.canCopy });
      t.push({ label: 'Dán', role: 'paste', enabled: f.canPaste });
      t.push({ label: 'Chọn tất cả', role: 'selectAll' });
    } else if (p.selectionText) {
      t.push({ label: 'Sao chép', role: 'copy' });
    }

    if (store.settings.allowDevTools) {
      sep();
      t.push({ label: 'Kiểm tra phần tử', click: () => wc.inspectElement(p.x, p.y) });
    }

    while (t.length && t[t.length - 1].type === 'separator') t.pop();
    if (t.length) Menu.buildFromTemplate(t).popup();
  });
}

module.exports = { attachContextMenu };
