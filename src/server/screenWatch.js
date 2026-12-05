'use strict';
// What each session's terminal drew, for the server without a window: the text Claude Code printed since the session
// last left a question, with the terminal's control codes taken out. Enough to see that its permission dialog
// ("1. Yes", "No", "Esc to cancel") is really there before Allow / Deny from the phone presses a key, as the
// window does with its terminal screen (renderer/extras.js permissionDialogOnScreen). Also reads Claude Code's
// "do you trust this folder?" question, which a new folder opens with and which the window leaves to the user.

const KEEP_CHARS = 20000; // a dialog is drawn last, so the end of the output is all that is needed
// Colour, cursor-move and title codes. Each becomes a space: Claude Code sometimes moves the cursor instead of
// printing a space, and "1.<move>Yes" must still read "1. Yes".
const CONTROL_CODES = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g;

function createScreenWatch() {
  const drawn = new Map(); // session id → its latest output, raw
  const lastState = new Map();
  return {
    take(id, data) {
      const text = (drawn.get(id) || '') + data;
      drawn.set(id, text.slice(-KEEP_CHARS));
    },
    // Called with every session after a change. Leaving a question forgets the output before it, so an answered
    // dialog is never taken for a new one.
    follow(sessions) {
      for (const s of sessions) {
        if (lastState.get(s.id) === 'ask' && s.state !== 'ask') drawn.delete(s.id);
        lastState.set(s.id, s.state);
      }
    },
    forget(id) {
      drawn.delete(id);
    },
    permissionDialogShown(id) {
      return permissionDialogIn(plainText(drawn.get(id) || ''));
    },
    trustAnswerKeys(id) {
      return trustAnswerKeys(plainText(drawn.get(id) || ''));
    },
    // What a session drew lately, as plain text, to see where a session without a window is stuck.
    text(id) {
      return plainText(drawn.get(id) || '');
    },
  };
}

function plainText(raw) {
  return raw.replace(CONTROL_CODES, ' ');
}

function permissionDialogIn(text) {
  return /1\.\s+Yes\b/.test(text) && /\d\.\s+No\b/.test(text) && /Esc to cancel/i.test(text);
}

// The arrow keys that move the trust question's ❯ marker to "Yes, I trust this folder" ('' when it is there
// already); Enter has to follow on its own. null when the question is not on screen.
function trustAnswerKeys(text) {
  const start = text.lastIndexOf('Accessing workspace');
  if (start < 0) return null;
  const lines = text.slice(start).split(/\r?\n/);
  const yesLine = lines.findIndex((line) => line.includes('Yes, I trust this folder'));
  const markerLine = lines.findIndex((line) => line.includes('❯'));
  if (yesLine < 0 || markerLine < 0) return null;
  const steps = yesLine - markerLine;
  const arrow = steps > 0 ? '\x1b[B' : '\x1b[A';
  return arrow.repeat(Math.abs(steps));
}

module.exports = { createScreenWatch, plainText, permissionDialogIn, trustAnswerKeys };
