'use strict';
// Settings → Permissions: which macOS privacy permissions Orkestra holds, and the way to the System Settings pane
// for each. Claude Code sessions run under Orkestra, so macOS asks Orkestra each time one of them touches the
// Desktop, Documents or Photos; Full Disk Access answers all of those at once. macOS lets only the user turn it
// on, in System Settings, so here it is read and the pane is opened, never changed.
const fs = require('fs');
const os = require('os');
const path = require('path');

// The System Settings panes, by the names the Settings window uses. Nothing else can be opened.
const PANES = {
  fullDisk: 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles',
  microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
};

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

function openPane(shell, which) {
  if (!PANES[which]) return false;
  shell.openExternal(PANES[which]);
  return true;
}

module.exports = { permissionInfo, hasFullDiskAccess, openPane, PANES };
