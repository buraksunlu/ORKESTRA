'use strict';
// The "Bugün" card, read from the second-brain vault (main: todayCard.js): the open questions with a one-line
// answer box first, then the newest day note as one block per project (done, the user's decisions, then tomorrow's
// step, then how many decisions Claude took), its system
// notes folded away, and the evening round's state. It opens from the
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
  box.replaceChildren(todayHead(card));
  const body = el('div', 'today-body');
  if (card.questions.length) body.appendChild(questionsPart(card.questions, card.canAnswer));
  if (card.daily) {
    for (const project of card.daily.projects) body.appendChild(projectPart(project.name, project));
    const other = card.daily.other;
    if (other.done.length || other.next.length) body.appendChild(projectPart(translate('Genel'), other));
    if (card.daily.system.length) body.appendChild(systemPart(card.daily.system));
  }
  if (!body.children.length) body.appendChild(el('div', 'today-empty muted', translate('Kasada henüz gösterilecek bir şey yok.')));
  box.appendChild(body);
}

// The title row: "Bugün", the day note's date, and the evening round's state on the right.
function todayHead(card) {
  const head = el('div', 'today-head');
  head.appendChild(el('span', 'today-title', translate('Bugün')));
  if (card.daily) head.appendChild(el('span', 'today-date', shortDate(card.daily.date)));
  if (card.round) head.appendChild(el('span', `today-round ${card.round.status}`, roundText(card.round)));
  return head;
}

function shortDate(isoDate) {
  return new Date(`${isoDate}T12:00:00`).toLocaleDateString(I18n.locale(), { day: 'numeric', month: 'short' });
}

function roundText(round) {
  const names = { running: translate('tur çalışıyor'), ok: translate('tur tamam'), failed: translate('tur hata verdi') };
  const name = names[round.status] || round.status;
  if (!round.at) return name;
  const time = new Date(round.at).toLocaleTimeString(I18n.locale(), { hour: '2-digit', minute: '2-digit' });
  return `${name} · ${time}`;
}

// Vault text in plain words: list dashes, bold marks, `code` ticks and [[link|label]] brackets taken off.
function plainLine(line) {
  return line
    .replace(/^[-*]\s+/, '')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1');
}

// One project's block: its name, what was done, the user's own decisions after a "◆ Karar" label, each step for
// tomorrow after a "→ Yarın" label, and Claude's decisions as one count (the full list is in the vault).
function projectPart(name, block) {
  const part = el('div', 'today-proj');
  part.appendChild(el('div', 'today-proj-name', name));
  for (const line of block.done) part.appendChild(el('div', 'today-line', plainLine(line)));
  for (const line of block.decisions || []) part.appendChild(labeledLine('today-decision', translate('◆ Karar'), line));
  for (const line of block.next) part.appendChild(labeledLine('today-next', translate('→ Yarın'), line));
  if (block.otherDecisions) part.appendChild(el('div', 'today-other-decisions muted', translate('+ {count} Claude kararı', { count: block.otherDecisions })));
  return part;
}

function labeledLine(className, label, line) {
  const row = el('div', `today-line ${className}`);
  row.appendChild(el('span', 'today-next-label', label));
  row.appendChild(document.createTextNode(` ${plainLine(line)}`));
  return row;
}

// The day note's system notes, folded: they matter less than the work, so they open on a click.
function systemPart(lines) {
  const part = el('details', 'today-system');
  part.appendChild(el('summary', null, translate('Sistem notları ({count})', { count: lines.length })));
  for (const line of lines) part.appendChild(el('div', 'today-line', plainLine(line)));
  return part;
}

// The questions in a framed box at the top, with how many still wait for an answer.
function questionsPart(questions, canAnswer) {
  const part = el('div', 'today-ask');
  const waiting = questions.filter((question) => !question.answered).length;
  const head = el('div', 'today-ask-head');
  head.appendChild(el('span', null, translate('Senden bekleyenler')));
  head.appendChild(el('span', 'today-count', `${waiting}/${questions.length}`));
  part.appendChild(head);
  for (const question of questions) part.appendChild(questionPart(question, canAnswer));
  return part;
}

function questionPart(question, canAnswer) {
  const part = el('div', `today-q${question.answered ? ' answered' : ''}`);
  part.appendChild(el('div', 'today-q-text', question.text));
  const meta = [question.project, question.since && daysOpen(question.since)].filter(Boolean).join(' · ');
  if (meta) part.appendChild(el('div', 'today-q-meta muted', meta));
  if (question.answered) part.appendChild(el('div', 'today-q-done', translate('✓ cevaplandı')));
  else if (canAnswer) part.appendChild(answerBox(question.id));
  return part;
}

// "13 gündür açık" for a question opened on 2026-11-21 and read on 2026-12-04.
function daysOpen(since) {
  const opened = new Date(`${since}T12:00:00`);
  if (Number.isNaN(opened.getTime())) return '';
  const days = Math.round((Date.now() - opened.getTime()) / (24 * 60 * 60 * 1000));
  if (days <= 0) return translate('bugün açıldı');
  return translate('{days} gündür açık', { days });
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
