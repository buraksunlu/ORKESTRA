'use strict';
// The "Bugün" card at the top of the sidebar, read from the second-brain vault (main: todayCard.js): the newest
// day note's summary and plans, the first open questions with a one-line answer box, and the evening round's
// state. Folds open and shut; hidden while no vault is chosen. Uses $, el, S, ork and toast from app.js.

const todayBox = $('#today');
const TODAY_REFRESH_MS = 5 * 60 * 1000;
let todayOpen = localStorage.getItem('todayOpen') !== 'off';
let todayVault = null; // the vault the card was last drawn for, to redraw when Settings changes it

async function refreshToday() {
  todayVault = S.prefs && S.prefs.brainVault;
  const card = todayVault ? await ork.call('todayCard') : null;
  drawToday(card);
}

function drawToday(card) {
  todayBox.replaceChildren();
  todayBox.hidden = !card;
  if (!card) return;
  todayBox.appendChild(todayHead(card.round));
  if (!todayOpen) return;
  const body = el('div', 'today-body');
  if (card.daily) body.appendChild(dailyPart(card.daily));
  for (const question of card.questions) body.appendChild(questionPart(question, card.canAnswer));
  if (!body.children.length) body.appendChild(el('div', 'today-empty muted', translate('Kasada henüz gösterilecek bir şey yok.')));
  todayBox.appendChild(body);
}

// The title row: fold arrow, "Bugün", and the evening round's state on the right.
function todayHead(round) {
  const head = el('button', 'today-head');
  head.appendChild(el('span', 'today-fold', todayOpen ? '▾' : '▸'));
  head.appendChild(el('span', 'today-title', translate('Bugün')));
  if (round) head.appendChild(el('span', `today-round ${round.status}`, roundText(round)));
  head.onclick = () => {
    todayOpen = !todayOpen;
    localStorage.setItem('todayOpen', todayOpen ? 'on' : 'off');
    refreshToday();
  };
  return head;
}

function roundText(round) {
  const names = { running: translate('tur çalışıyor'), ok: translate('tur tamam'), failed: translate('tur hata verdi') };
  const name = names[round.status] || round.status;
  if (!round.at) return name;
  const time = new Date(round.at).toLocaleTimeString(I18n.locale(), { hour: '2-digit', minute: '2-digit' });
  return `${name} · ${time}`;
}

// Vault text in plain words: list dashes, bold marks and [[link|label]] brackets taken off.
function plainLine(line) {
  return line
    .replace(/^[-*]\s+/, '')
    .replace(/\*\*/g, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1');
}

function dailyPart(daily) {
  const part = el('div', 'today-daily');
  const date = new Date(`${daily.date}T12:00:00`).toLocaleDateString(I18n.locale(), { day: 'numeric', month: 'short' });
  if (daily.summary.length) {
    part.appendChild(el('div', 'today-sub', translate('Gün özeti · {date}', { date })));
    for (const line of daily.summary) part.appendChild(dailyLine(plainLine(line)));
  }
  if (daily.tomorrow.length) {
    part.appendChild(el('div', 'today-sub', translate('Yarın için')));
    for (const line of daily.tomorrow) part.appendChild(dailyLine(`• ${plainLine(line)}`));
  }
  return part;
}

// A day note line, cut to two lines on the card; the whole line shows on hover.
function dailyLine(text) {
  const line = el('div', 'today-line', text);
  line.title = text;
  return line;
}

function questionPart(question, canAnswer) {
  const part = el('div', `today-q${question.answered ? ' answered' : ''}`);
  part.appendChild(el('div', 'today-q-text', question.text));
  const meta = [question.project, question.since && translate('açık: {date}', { date: question.since })].filter(Boolean).join(' · ');
  if (meta) part.appendChild(el('div', 'today-q-meta muted', meta));
  if (question.answered) part.appendChild(el('div', 'today-q-done', translate('✓ cevaplandı')));
  else if (canAnswer) part.appendChild(answerBox(question.id));
  return part;
}

// One line; Enter writes the answer as a new note in the vault's inbox.
function answerBox(id) {
  const box = el('input', 'today-answer');
  box.placeholder = translate('Cevap (isteğe bağlı) ↵');
  box.spellcheck = false;
  box.onkeydown = async (event) => {
    if (event.key !== 'Enter' || !box.value.trim()) return;
    const result = await ork.call('answerQuestion', id, box.value);
    if (!result.file) return toast(translate('Cevap yazılamadı.'));
    toast(translate('Cevap kasaya not olarak yazıldı; akşam turu işleyecek.'), 4000);
    refreshToday();
  };
  return box;
}

ork.on('today-changed', refreshToday);
ork.on('state', () => {
  if (S.prefs && S.prefs.brainVault !== todayVault) refreshToday();
});
window.addEventListener('focus', refreshToday);
setInterval(refreshToday, TODAY_REFRESH_MS);
