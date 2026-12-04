'use strict';
// Account-wide rate limits (5h and 7d) arrive in every session's status line, but each claude process only
// knows what its own last API response said. An idle session keeps sending an old, lower number for the
// same window, so "the newest status line wins" makes the bar jump between values.
//
// Each window is identified by its reset time. A later reset time means a new window has started; an earlier
// one is a stale session. Within one window we keep every session's own latest number and show the highest:
// an idle session's lower number cannot pull the bar down, yet a usage reset (which lowers the number but
// keeps the reset time) shows up as soon as the sessions report it. Sessions that stopped reporting
// (closed ones) are left out, so their old numbers cannot hold the bar up.

const SAME_WINDOW_S = 600; // reset times this close are treated as the same window
const LIVE_SESSION_MS = 2 * 60 * 1000; // status lines refresh every 15s, so a quieter session is gone

function startWindow(inc, sessionId, now) {
  return { ...inc, sessions: { [sessionId]: { used: inc.used_percentage, at: now } } };
}

// Every live session's latest number, plus the incoming one.
function liveSessions(cur, inc, sessionId, now) {
  const live = {};
  for (const [id, entry] of Object.entries(cur.sessions || {})) {
    if (now - entry.at <= LIVE_SESSION_MS) live[id] = entry;
  }
  live[sessionId] = { used: inc.used_percentage, at: now };
  return live;
}

function highestUsed(sessions) {
  let highest = 0;
  for (const entry of Object.values(sessions)) {
    if (entry.used > highest) highest = entry.used;
  }
  return highest;
}

function mergeWindow(cur, inc, sessionId, now) {
  if (!inc || typeof inc.used_percentage !== 'number') return cur || null;
  if (!cur || !cur.resets_at || !inc.resets_at) return startWindow(inc, sessionId, now);
  if (inc.resets_at > cur.resets_at + SAME_WINDOW_S) return startWindow(inc, sessionId, now);
  if (inc.resets_at < cur.resets_at - SAME_WINDOW_S) return cur;
  const sessions = liveSessions(cur, inc, sessionId, now);
  return {
    ...cur,
    ...inc,
    used_percentage: highestUsed(sessions),
    resets_at: Math.max(cur.resets_at, inc.resets_at),
    sessions,
  };
}

function mergeLimits(cur, inc, sessionId, now = Date.now()) {
  if (!inc) return cur || null;
  const c = cur || {};
  return {
    ...c,
    five_hour: mergeWindow(c.five_hour, inc.five_hour, sessionId, now),
    seven_day: mergeWindow(c.seven_day, inc.seven_day, sessionId, now),
    at: now,
  };
}

module.exports = { mergeLimits };
