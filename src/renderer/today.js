'use strict';
// The "Bugün" card, read from the second-brain vault (main: todayCard.js), drawn as a timeline: the open questions
// on top (folded once all are answered, a pill in the title row opens them), then the newest days, each a dot on a
// line with one row per project. A row shows the project's summary and counts (the user's decisions, Claude's,
// steps for tomorrow); a click opens it, with tabs that list each of them. Two days show at first, the rest
// behind "Önceki günler". It opens from the 📅 button at the bottom of the sidebar as a popover (closed by a click
// outside, like the other popovers) and the button is hidden while no vault is chosen. Uses $, el, S, ork, toast,
// modelMenu and closeModelMenu.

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

// What the user opened on the card, kept while it is redrawn (an answer, a new round).
const todayView = {
  card: null, // the card last drawn
  questionsOpen: null, // null: open while some question waits for an answer
  allDays: false, // the days after the first two shown
  openRows: new Set(), // '<date>|<project>' of the rows opened
  tabs: new Map(), // '<date>|<project>' → 'mine' | 'claude' | 'next', the tab picked in an open row
};
const DAYS_AT_FIRST = 2;

function fillToday(box, card) {
  todayView.card = card;
  box.replaceChildren(todayHead(card));
  const body = el('div', 'today-body');
  if (card.questions.length && questionsShown(card.questions)) body.appendChild(questionsPart(card.questions, card.canAnswer));
  if (card.days.length) body.appendChild(timeline(card.days));
  if (!body.children.length) body.appendChild(el('div', 'today-empty muted', translate('Kasada henüz gösterilecek bir şey yok.')));
  box.appendChild(body);
}

// Draws the card again from what it last showed, after the user opened or closed something on it.
function redrawTodayView() {
  if (todayIsOpen() && todayView.card) fillToday(todayPopover, todayView.card);
}

function questionsShown(questions) {
  if (todayView.questionsOpen !== null) return todayView.questionsOpen;
  return questions.some((question) => !question.answered);
}

// The title row: "Bugün", the questions pill, and the evening round's state on the right.
function todayHead(card) {
  const head = el('div', 'today-head');
  head.appendChild(el('span', 'today-title', translate('Bugün')));
  if (card.questions.length) head.appendChild(questionsPill(card.questions));
  if (card.round) head.appendChild(el('span', `today-round ${card.round.status}`, roundText(card.round)));
  return head;
}

// "2 soru bekliyor" or "5/5 cevaplandı ✓"; a click opens or folds the questions.
function questionsPill(questions) {
  const waiting = questions.filter((question) => !question.answered).length;
  const text = waiting
    ? translate('{count} soru bekliyor', { count: waiting })
    : translate('{answered}/{total} cevaplandı ✓', { answered: questions.length, total: questions.length });
  const pill = el('button', `today-pill${waiting ? ' waiting' : ' done'}`, text);
  pill.type = 'button';
  pill.onclick = () => {
    todayView.questionsOpen = !questionsShown(questions);
    redrawTodayView();
  };
  return pill;
}

function roundText(round) {
  const names = { running: translate('tur çalışıyor'), ok: translate('tur tamam'), failed: translate('tur hata verdi') };
  const name = names[round.status] || round.status;
  if (!round.at) return name;
  const time = new Date(round.at).toLocaleTimeString(I18n.locale(), { hour: '2-digit', minute: '2-digit' });
  return `${name} · ${time}`;
}

// "Per 10 Ara": the day's label on the timeline.
function dayLabel(isoDate) {
  return new Date(`${isoDate}T12:00:00`).toLocaleDateString(I18n.locale(), { weekday: 'short', day: 'numeric', month: 'short' });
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

// ---- the timeline

function timeline(days) {
  const line = el('div', 'today-timeline');
  const shown = todayView.allDays ? days : days.slice(0, DAYS_AT_FIRST);
  for (const day of shown) line.appendChild(dayPart(day));
  const hidden = days.length - shown.length;
  if (hidden > 0) line.appendChild(olderDaysButton(hidden));
  return line;
}

function olderDaysButton(count) {
  const button = el('button', 'today-older', translate('Önceki günler ({count})', { count }));
  button.type = 'button';
  button.onclick = () => {
    todayView.allDays = true;
    redrawTodayView();
  };
  return button;
}

// One day: a dot on the line, its label, one row per project, the general lines, then its folded system notes.
function dayPart(day) {
  const part = el('div', 'today-day');
  part.appendChild(el('span', 'today-dot'));
  const content = el('div', 'today-day-content');
  content.appendChild(el('div', 'today-day-label', dayLabel(day.date)));
  for (const project of day.projects) content.appendChild(projectRow(day.date, project.name, project));
  const other = day.other;
  if (other.done.length || other.next.length) content.appendChild(projectRow(day.date, translate('Genel'), other));
  if (day.system.length) content.appendChild(systemPart(day.system));
  part.appendChild(content);
  return part;
}

// A project's row: its name and counts, the summary under it (two lines while closed). A click on the top line
// opens or closes it; an open row adds the tabs.
function projectRow(date, name, block) {
  const key = `${date}|${name}`;
  const open = todayView.openRows.has(key);
  const row = el('div', `today-row${open ? ' open' : ''}`);
  const top = el('button', 'today-row-top');
  top.type = 'button';
  top.append(el('span', 'today-row-name', name), ...rowCounts(block));
  top.onclick = () => toggleRow(key);
  row.appendChild(top);
  if (block.done.length) row.appendChild(el('div', 'today-row-summary', block.done.map(plainLine).join(' ')));
  if (open) row.append(...rowTabs(key, block));
  return row;
}

function toggleRow(key) {
  if (todayView.openRows.has(key)) todayView.openRows.delete(key);
  else todayView.openRows.add(key);
  redrawTodayView();
}

// The lists an open row can show, in the order of its tabs: [{ id, label, lines }], empty ones left out.
function rowLists(block) {
  const lists = [
    { id: 'mine', label: translate('Senin'), lines: block.decisions || [] },
    { id: 'claude', label: 'Claude', lines: block.claudeDecisions || [] },
    { id: 'next', label: translate('Yarın'), lines: block.next },
  ];
  return lists.filter((list) => list.lines.length);
}

// "◆2  Claude 6  →1" on the row's top line, each only when there is some.
function rowCounts(block) {
  const counts = [];
  const mine = (block.decisions || []).length;
  const claude = (block.claudeDecisions || []).length;
  if (mine) counts.push(countMark('mine', `◆${mine}`, translate('Senin kararların')));
  if (claude) counts.push(countMark('claude', `Claude ${claude}`, translate('Claude\'un kararları')));
  if (block.next.length) counts.push(countMark('next', `→${block.next.length}`, translate('Yarın için')));
  return counts;
}

function countMark(kind, text, title) {
  const mark = el('span', `today-count-mark ${kind}`, text);
  mark.title = title;
  return mark;
}

// An open row's tabs and the list of the tab picked (the first one until another is picked).
function rowTabs(key, block) {
  const lists = rowLists(block);
  if (!lists.length) return [];
  const picked = lists.find((list) => list.id === todayView.tabs.get(key)) || lists[0];
  const tabs = el('div', 'today-tabs');
  for (const list of lists) tabs.appendChild(rowTab(key, list, list === picked));
  const items = el('div', 'today-items');
  for (const line of picked.lines) items.appendChild(el('div', `today-item ${picked.id}`, plainLine(line)));
  return [tabs, items];
}

function rowTab(key, list, picked) {
  const tab = el('button', `today-tab${picked ? ' on' : ''}`, `${list.label} ${list.lines.length}`);
  tab.type = 'button';
  tab.onclick = () => {
    todayView.tabs.set(key, list.id);
    redrawTodayView();
  };
  return tab;
}

// The day note's system notes, folded: they matter less than the work, so they open on a click.
function systemPart(lines) {
  const part = el('details', 'today-system');
  part.appendChild(el('summary', null, translate('Sistem notları ({count})', { count: lines.length })));
  for (const line of lines) part.appendChild(el('div', 'today-line', plainLine(line)));
  return part;
}

// ---- the questions

// The questions in a framed box at the top, with how many still wait for an answer, then one group per project.
function questionsPart(questions, canAnswer) {
  const part = el('div', 'today-ask');
  const waiting = questions.filter((question) => !question.answered).length;
  const head = el('div', 'today-ask-head');
  head.appendChild(el('span', null, translate('Senden bekleyenler')));
  head.appendChild(el('span', 'today-count', `${waiting}/${questions.length}`));
  part.appendChild(head);
  for (const group of byProject(questions)) part.appendChild(questionGroup(group, canAnswer));
  return part;
}

// The questions grouped by project, the groups in the order their first question comes (most important first).
function byProject(questions) {
  const groups = [];
  for (const question of questions) {
    const name = question.project || translate('Genel');
    let group = groups.find((existing) => existing.name === name);
    if (!group) {
      group = { name, questions: [] };
      groups.push(group);
    }
    group.questions.push(question);
  }
  return groups;
}

// One project's questions under its name and how many there are.
function questionGroup(group, canAnswer) {
  const part = el('div', 'today-q-group');
  const head = el('div', 'today-q-group-head');
  head.appendChild(el('span', null, group.name));
  head.appendChild(el('span', 'today-q-group-count', String(group.questions.length)));
  part.appendChild(head);
  for (const question of group.questions) part.appendChild(questionRow(question, canAnswer));
  return part;
}

// One line: the question and how long it has been open (✓ once answered). Clicking an open question shows its
// answer box under it; only one box is open at a time, so the card stays short.
function questionRow(question, canAnswer) {
  const row = el('button', `today-q-row${question.answered ? ' answered' : ''}`);
  row.type = 'button';
  row.appendChild(el('span', 'today-q-text', question.text));
  const age = question.answered ? '✓' : daysOpen(question.since);
  if (age) row.appendChild(el('span', 'today-q-age', age));
  if (question.answered || !canAnswer) {
    row.disabled = true;
    return row;
  }
  row.onclick = () => toggleAnswerBox(row, question.id);
  return row;
}

function toggleAnswerBox(row, id) {
  const open = row.nextElementSibling && row.nextElementSibling.classList.contains('today-answer');
  for (const box of todayPopover.querySelectorAll('.today-answer')) box.remove();
  if (open) return;
  const box = answerBox(id);
  row.after(box);
  box.focus();
}

// "5 gün" for a question opened five days ago, "bugün" for one opened today, '' for a date it cannot read.
function daysOpen(since) {
  if (!since) return '';
  const opened = new Date(`${since}T12:00:00`);
  if (Number.isNaN(opened.getTime())) return '';
  const days = Math.round((Date.now() - opened.getTime()) / (24 * 60 * 60 * 1000));
  if (days <= 0) return translate('bugün');
  return translate('{days} gün', { days });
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
    toast(translate('Cevap kasaya not olarak yazıldı; günlük tur işleyecek.'), 4000);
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
