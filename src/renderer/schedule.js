'use strict';
// When a queued job may go out: turns "a day and a clock time" or "after the usage limit resets" into a time in ms,
// and says such a time back in words. The queue window (flow.js) and the phone's queue (phone/queue.js) use it, and
// the status bars for the weekly reset; the tests load it under node.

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

  // "2026-12-10" and "15:00" -> that day at that time. A day left empty -> the next time the clock shows it.
  // Null for text that is not a day and a clock time, and for a time already past.
  function atDayClock(dayText, clockText, now = Date.now()) {
    if (!dayText) return atClock(clockText, now);
    const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayText).trim());
    const clock = /^(\d{1,2}):(\d{2})$/.exec(String(clockText || '').trim());
    if (!day || !clock) return null;
    const time = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]), Number(clock[1]), Number(clock[2])).getTime();
    if (Number.isNaN(time) || time <= now) return null;
    return time;
  }

  // A time's day as a date box holds it ("2026-12-10"), in local time.
  function dayOf(time) {
    const date = new Date(time);
    const twoDigits = (number) => String(number).padStart(2, '0');
    return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
  }

  // Whole days from today to the time's day: 0 today, 1 tomorrow.
  function daysAhead(time, now = Date.now()) {
    const startOfDay = (moment) => new Date(moment).setHours(0, 0, 0, 0);
    return Math.round((startOfDay(time) - startOfDay(now)) / DAY_MS);
  }

  // "15:00", "yarın 15:00", "Çar 10 Ara 15:00": a send time as the queue shows it. Uses the page's translate and
  // I18n, so only in the window and the phone.
  function whenText(time, now = Date.now()) {
    const clock = new Date(time).toLocaleTimeString(I18n.locale(), { hour: '2-digit', minute: '2-digit' });
    const days = daysAhead(time, now);
    if (days === 0) return clock;
    if (days === 1) return translate('yarın {time}', { time: clock });
    const day = new Date(time).toLocaleDateString(I18n.locale(), { weekday: 'short', day: 'numeric', month: 'short' });
    return `${day} ${clock}`;
  }

  // "bugün 14:00", "yarın 14:00", "Cum 14:00": when the weekly usage window resets, as the status bars show it.
  // Within a week, so the weekday is enough.
  function resetDayText(time, now = Date.now()) {
    const clock = new Date(time).toLocaleTimeString(I18n.locale(), { hour: '2-digit', minute: '2-digit' });
    const days = daysAhead(time, now);
    if (days === 0) return translate('bugün {time}', { time: clock });
    if (days === 1) return translate('yarın {time}', { time: clock });
    const weekday = new Date(time).toLocaleDateString(I18n.locale(), { weekday: 'short' });
    return `${weekday} ${clock}`;
  }

  // "3g 4sa": the time left until the weekly reset.
  function daysHoursLeft(time, now = Date.now()) {
    const hoursLeft = Math.max(0, Math.round((time - now) / (60 * 60 * 1000)));
    return translate('{days}g {hours}sa', { days: Math.floor(hoursLeft / 24), hours: hoursLeft % 24 });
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

  return { atClock, atDayClock, dayOf, daysAhead, whenText, resetDayText, daysHoursLeft, afterReset };
})();

if (typeof module !== 'undefined') module.exports = Schedule;
