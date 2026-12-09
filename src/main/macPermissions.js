'use strict';
// Settings → Permissions: which macOS privacy permissions Podium holds, and the way to the System Settings pane
// for each. Claude Code sessions run under Podium, so macOS asks Podium each time one of them touches the
// Desktop, Documents or Photos; Full Disk Access answers all of those at once. macOS lets only the user turn it
// on, in System Settings, so here it is read and the pane is opened, never changed. Limited access is the narrower
// way: only the Desktop, Documents and Downloads, each asked for on its own.
const fs = require('fs');
const os = require('os');
const path = require('path');

// The System Settings panes, by the names the Settings window uses. Nothing else can be opened.
const PANES = {
  fullDisk: 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles',
  microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  folders: 'x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders',
};

// Limited access: the folders macOS asks about one by one, by the names the Settings window uses.
const FOLDERS = { desktop: 'Desktop', documents: 'Documents', downloads: 'Downloads' };

// true / false, or null when it cannot be told. macOS's own permission list can be opened only with Full Disk
// Access, and trying never shows a question, unlike a try on the Desktop or Documents would.
function hasFullDiskAccess(home = os.homedir()) {
  const probe = path.join(home, 'Library', 'Application Support', 'com.apple.TCC', 'TCC.db');
  try {
    fs.closeSync(fs.openSync(probe, 'r'));
    return true;
  } catch (error) {
    if (error.code === 'EPERM' || error.code === 'EACCES') return false;
    return null;
  }
}

// { fullDisk: true | false | null, microphone: 'granted' | 'denied' | 'not-determined' | 'restricted' | 'unknown' }
function permissionInfo(systemPreferences) {
  let microphone = 'unknown';
  try {
    microphone = systemPreferences.getMediaAccessStatus('microphone');
  } catch {}
  return { fullDisk: hasFullDiskAccess(), microphone };
}

// 'granted' when the folder can be listed, 'denied' when macOS refuses, null when it cannot be told.
function stateOfRead(error) {
  if (!error) return 'granted';
  if (error.code === 'EPERM' || error.code === 'EACCES') return 'denied';
  return null;
}

// { desktop, documents, downloads }: 'granted' | 'denied' | 'not-asked' | null. A folder the user has not asked for
// is never read: macOS would put its question up the moment Settings is opened. Once asked, macOS remembers the
// answer and reading it shows nothing. `read` lists a folder (fs.readdirSync); tests pass a fake.
function folderInfo({ home = os.homedir(), asked = [], fullDisk = false, read = fs.readdirSync } = {}) {
  const info = {};
  for (const [which, name] of Object.entries(FOLDERS)) {
    if (fullDisk === true) info[which] = 'granted';
    else if (!asked.includes(which)) info[which] = 'not-asked';
    else info[which] = stateOfRead(errorOf(() => read(path.join(home, name))));
  }
  return info;
}

function errorOf(run) {
  try {
    run();
    return null;
  } catch (error) {
    return error;
  }
}

// Reads the folder, which makes macOS ask the user, and resolves with the answer's state. Asynchronous, so the
// window does not freeze while macOS's question is up.
async function askFolder(which, { home = os.homedir(), read = fs.promises.readdir } = {}) {
  if (!FOLDERS[which]) return null;
  try {
    await read(path.join(home, FOLDERS[which]));
    return 'granted';
  } catch (error) {
    return stateOfRead(error);
  }
}

function openPane(shell, which) {
  if (!PANES[which]) return false;
  shell.openExternal(PANES[which]);
  return true;
}

module.exports = { permissionInfo, hasFullDiskAccess, folderInfo, askFolder, openPane, PANES, FOLDERS };
