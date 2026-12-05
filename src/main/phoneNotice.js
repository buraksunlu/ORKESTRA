'use strict';
// The short notifications the phone gets (main.js pushToPhones): the session's name with one mark for what
// happened as the title, and one line under it saying only what is needed: Claude's opening sentence, what it
// asks permission for, its question, or when a limit ends. Shorter than the Mac's own notifications, as a lock
// screen shows two or three lines.
const { translate } = require('../shared/i18n');
const { shortenAtWord } = require('./text');

const ASKING_MAX = 90; // a command or path asked about; the chat shows it whole

// A session that finished or waits for the user → { title, body }.
function waitingNotice(s) {
  if (s.state !== 'ask') return { title: `✔ ${s.name}`, body: s.lastLead || translate('Sıra sende.') };
  const asking = s.pending && (s.pending.text ? `${s.pending.tool} · ${shortenAtWord(s.pending.text, ASKING_MAX)}` : s.pending.tool);
  if (s.askKind === 'permission') return { title: `⏳ ${s.name}`, body: asking ? translate('İzin: {asking}', { asking }) : translate('İzin bekliyor') };
  const question = s.pending && s.pending.text ? shortenAtWord(s.pending.text, ASKING_MAX + 20) : s.askMsg;
  return { title: `❓ ${s.name}`, body: question || translate('Cevap bekliyor') };
}

// A usage limit was hit: `what` names it, `at` is the clock time it resets.
function limitNotice(s, what, at, autoResume) {
  const when = autoResume ? translate('devam: {at}', { at }) : translate('sıfırlanma: {at}', { at });
  return { title: `⏸ ${s.name}`, body: `${what} · ${when}` };
}

module.exports = { waitingNotice, limitNotice };
