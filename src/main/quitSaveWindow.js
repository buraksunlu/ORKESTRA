'use strict';
// The small window shown while quitting waits for the day's notes to be written: a bar and the seconds left,
// so the app is not force-quit half-way through the save.
const path = require('path');
const { BrowserWindow } = require('electron');

// A save with nothing new ends before this, so no window flashes up and away.
const SHOW_AFTER_MS = 400;

// Opens the window (shown a moment later) and returns { update(status), close() }.
// status: { title, detail, remaining, skipLabel, fraction } (fraction 0..1 of the notes written; 0 while it is unknown).
function openQuitSaveWindow() {
  const window = new BrowserWindow({
    width: 380,
    height: 140,
    show: false,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    closable: false, // closing it would quit the app and cut the save short
    alwaysOnTop: true,
    backgroundColor: '#15141c',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  window.loadFile(path.join(__dirname, '..', 'renderer', 'saving.html'));

  let lastStatus = null;
  window.webContents.on('did-finish-load', () => {
    if (lastStatus) window.webContents.send('quit-save', lastStatus);
  });
  const showTimer = setTimeout(() => {
    if (!window.isDestroyed()) window.show();
  }, SHOW_AFTER_MS);

  return {
    update(status) {
      lastStatus = status;
      if (!window.isDestroyed()) window.webContents.send('quit-save', status);
    },
    close() {
      clearTimeout(showTimer);
      if (!window.isDestroyed()) window.destroy(); // destroy, not close: the window is not closable
    },
  };
}

module.exports = { openQuitSaveWindow };
