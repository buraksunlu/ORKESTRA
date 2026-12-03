'use strict';
// When a queued job may go out: turns "a clock time" or "after the usage limit resets" into a time in ms.
// The queue window (flow.js) uses it; the tests load it under node.

const Schedule = (() => {
  // A minute after the reset, like the app's own "continue after the limit" job: the new window has surely begun.
  const AFTER_RESET_MS = 60 * 1000;
  const DAY_MS = 24 * 60 * 60 * 1000;

  // "03:00" -> the next time the clock shows it: today if that is still ahead, otherwise tomorrow.
  // Null for text that is not a clock time.
  function atClock(clockText, now = Date.now()) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(clockText || '').trim());
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours > 23 || minutes > 59) return null;
    const time = new Date(now);
    time.setHours(hours, minutes, 0, 0);
    if (time.getTime() <= now) return time.getTime() + DAY_MS;
    return time.getTime();
  }

  // A minute after the 5-hour usage window resets, from the limits Claude Code reports (resets_at is in
  // seconds). Null when that time is unknown or already past: there is nothing to wait for then.
  function afterReset(limits, now = Date.now()) {
    const window = limits && limits.five_hour;
    if (!window || typeof window.resets_at !== 'number') return null;
    const time = window.resets_at * 1000 + AFTER_RESET_MS;
    if (time <= now) return null;
    return time;
  }

  return { atClock, afterReset };
})();

if (typeof module !== 'undefined') module.exports = Schedule;
