'use strict';
// The queue loop the window runs (renderer/flow.js), for the server without a window: every 1.5 s, a session that is
// running, free (done or idle) and not paused gets its first queued job once that job is due.

const TICK_MS = 1500;
const IN_FLIGHT_MS = 2500; // one send at a time per session, while the session's state catches up

function queueDue(s, now) {
  const first = s.queue && s.queue[0];
  return !!first && !s.queuePaused && (!first.notBefore || first.notBefore <= now);
}

function readyForNextJob(s, now) {
  if (!s.pty || s.rcBusy) return false; // not running, or its Remote Control command is being typed
  if (s.state !== 'done' && s.state !== 'idle') return false;
  return queueDue(s, now);
}

// One pass; `inFlight` remembers when each session last got a job.
function sendDueJobs(manager, inFlight, now = Date.now()) {
  for (const s of manager.list()) {
    if (!readyForNextJob(s, now)) continue;
    if (inFlight.get(s.id) > now - IN_FLIGHT_MS) continue;
    inFlight.set(s.id, now);
    manager.sendQueued(s.id, { now });
  }
}

function startQueueRunner(manager) {
  const inFlight = new Map();
  return setInterval(() => sendDueJobs(manager, inFlight), TICK_MS);
}

module.exports = { startQueueRunner, sendDueJobs, queueDue };
