'use strict';
// The "Bugün" card, read from the second-brain vault (main: todayCard.js): the newest day note's summary and
// plans, the first open questions with a one-line answer box, and the evening round's state. It opens from the
// 📅 button at the bottom of the sidebar as a popover (closed by a click outside, like the other popovers) and
// the button is hidden while no vault is chosen. Uses $, el, S, ork, toast, modelMenu and closeModelMenu.

const todayButton = $('#btn-today');
let todayVault = null; // the vault the button was last set up for, to follow Settings
let todayPopover = null; // the open card, while it is the page's popover

function todayIsOpen() {
  return todayPopover !== null && modelMenu === todayPopover;
}

function syncTodayButton() {
  todayVault = S.prefs && S.prefs.brainVault;
  todayButton.hidden = !todayVault;
  if (!todayVault && todayIsOpen()) closeModelMenu();
}

async function openToday() {
  closeModelMenu();
  const card = await ork.call('todayCard');
  if (!card) return;
  closeModelMenu(); // a second quick press may have opened one while this one waited
  const box = el('div', 'popover today-pop');
  fillToday(box, card);
  document.body.appendChild(box);
  // Above the button, which sits at the bottom of the window.
  const anchor = todayButton.getBoundingClientRect();
  box.style.left = `${Math.max(8, anchor.left)}px`;
  box.style.bottom = `${window.innerHeight - anchor.top + 6}px`;
  modelMenu = box;
  todayPopover = box;
}

// Draws the card again in the open popover (after an answer), keeping it where it is.
async function redrawToday() {
  if (!todayIsOpen()) return;
  const card = await ork.call('todayCard');
  if (card && todayIsOpen()) fillToday(todayPopover, card);
}

function fillToday(box, card) {
  box.replaceChildren(todayHead(card.round));
  const body = el('div', 'today-body');
  if (card.daily) body.appendChild(dailyPart(card.daily));
  for (const question of card.questions) body.appendChild(questionPart(question, card.canAnswer));
  if (!body.children.length) body.appendChild(el('div', 'today-empty muted', translate('Kasada henüz gösterilecek bir şey yok.')));
  box.appendChild(body);
}

// The title row: "Bugün" and the evening round's state on the right.
function todayHead(round) {
  const head = el('div', 'today-head');
  head.appendChild(el('span', 'today-title', translate('Bugün')));
  if (round) head.appendChild(el('span', `today-round ${round.status}`, roundText(round)));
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
    redrawToday();
  };
  return box;
}

// The page closes popovers on any mousedown outside them; kept off this button so a second click closes it.
todayButton.onmousedown = (event) => event.stopPropagation();
todayButton.onclick = () => {
  if (todayIsOpen()) closeModelMenu();
  else openToday();
};
ork.on('today-changed', redrawToday);
ork.on('state', () => {
  if (!S.prefs || S.prefs.brainVault !== todayVault) syncTodayButton();
});
