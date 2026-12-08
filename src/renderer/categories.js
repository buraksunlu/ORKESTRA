'use strict';
// Project categories in the sidebar. A session's project becomes a category named after it (right click on the
// session), and every session of that folder is listed inside it as a framed card. The card shows one session
// until its button opens the rest; its header renames on a double or right click and reorders by dragging (onto
// the top half of another card: before it, the bottom half: after it). A session dragged onto a card joins it, and
// one dragged out of its card onto the rest of the list leaves it. Uses $, el, S, ork, toast, renderList, sessionRow, closeModelMenu,
// modelMenu and dragId (app.js).

const expandedCategories = new Set(JSON.parse(localStorage.getItem('expandedCategories') || '[]'));
let draggedCategoryId = null;

function toggleCategory(id) {
  if (expandedCategories.has(id)) expandedCategories.delete(id);
  else expandedCategories.add(id);
  localStorage.setItem('expandedCategories', JSON.stringify([...expandedCategories]));
  renderList();
}

// The one session a closed card shows: one that waits for the user first, so a question is never hidden,
// then the focused one, then the first.
function peekSession(items) {
  return items.find((s) => s.state === 'ask') || items.find((s) => s.id === S.focused) || items[0];
}

// The framed card of one category, with its sessions; numbers go on in `displayOrder` for hidden ones too, as
// ⌘1-9 still reach them.
function categoryCard(group, displayOrder) {
  const card = el('div', 'cat');
  card.dataset.id = group.key;
  card.appendChild(categoryHeader(group));
  const expanded = expandedCategories.has(group.key);
  const peek = peekSession(group.items);
  for (const s of group.items) {
    displayOrder.push(s.id);
    if (expanded || s === peek) card.appendChild(sessionRow(s, displayOrder.length));
  }
  wireCategoryDrop(card, group.key);
  return card;
}

function categoryHeader(group) {
  const head = el('div', 'cat-head');
  head.draggable = true;
  head.appendChild(el('span', 'cat-name', group.title));
  head.appendChild(categorySummary(group.items));
  if (group.items.length > 1) head.appendChild(categoryToggle(group));
  head.title = translate('Çift tık: yeniden adlandır · Sürükle: sırasını değiştir');
  head.ondblclick = () => categoryMenu(group, head);
  head.oncontextmenu = (event) => {
    event.preventDefault();
    categoryMenu(group, head);
  };
  head.ondragstart = (event) => {
    draggedCategoryId = group.key;
    event.dataTransfer.setData('text/plain', group.key);
    event.dataTransfer.effectAllowed = 'move';
  };
  head.ondragend = () => {
    draggedCategoryId = null;
    clearCategoryDropMarks();
    renderList(); // held back while the header was dragged
  };
  return head;
}

// How many sessions ask, are done and are running, each as a dot in the state's color (the rows' rail colors)
// and a number, so a closed card still tells what happens inside.
function categorySummary(items) {
  const summary = el('span', 'cat-sum');
  const counts = { ask: 0, done: 0, running: 0 };
  for (const s of items) if (counts[s.state] != null) counts[s.state] += 1;
  if (counts.ask) summary.appendChild(el('span', 'ask', String(counts.ask)));
  if (counts.done) summary.appendChild(el('span', 'done', String(counts.done)));
  if (counts.running) summary.appendChild(el('span', 'running', String(counts.running)));
  return summary;
}

// "+2" with a down chevron opens the other sessions; an up chevron shows one again.
function categoryToggle(group) {
  const expanded = expandedCategories.has(group.key);
  const button = el('button', 'cat-toggle', expanded ? '' : `+${group.items.length - 1}`);
  button.insertAdjacentHTML('beforeend', iconMarkup(expanded ? 'chevronUp' : 'chevronDown')); // icons.js, static markup
  button.title = expanded ? translate('Yalnız birini göster') : translate('Hepsini göster');
  button.onclick = (event) => {
    event.stopPropagation();
    toggleCategory(group.key);
  };
  return button;
}

// A dragged category header lands before or after this card, by the half it is over; a dragged session joins it.
function wireCategoryDrop(card, categoryId) {
  card.ondragover = (event) => {
    const movingCategory = draggedCategoryId && draggedCategoryId !== categoryId;
    if (!movingCategory && !dragId) return;
    event.preventDefault();
    if (!movingCategory) {
      card.classList.add('drop-into');
      return;
    }
    const side = dropSideOf(event, card);
    card.classList.toggle('drop-before', side === 'before');
    card.classList.toggle('drop-after', side === 'after');
  };
  card.ondragleave = (event) => {
    if (!card.contains(event.relatedTarget)) card.classList.remove('drop-before', 'drop-after', 'drop-into');
  };
  card.ondrop = (event) => {
    event.preventDefault();
    card.classList.remove('drop-before', 'drop-after', 'drop-into');
    if (draggedCategoryId && draggedCategoryId !== categoryId) ork.call('placeCategory', draggedCategoryId, categoryId, dropSideOf(event, card));
    else if (dragId) joinCategory(dragId, categoryId);
  };
}

// 'before' over the top half of a node, 'after' over the bottom half.
function dropSideOf(event, node) {
  const rect = node.getBoundingClientRect();
  return event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
}

function joinCategory(sessionId, categoryId) {
  const s = S.byId.get(sessionId);
  if (!s || s.category === categoryId) return;
  ork.call('moveFolderToCategory', s.cwd, categoryId);
}

// A session dragged out of its card, onto the sessions outside any category or the empty list below them, leaves
// its category. The workspaces at the top are not part of that place.
function wireCategoryExit() {
  const list = $('#list');
  list.addEventListener('dragover', (event) => {
    const leaving = leavesCategory(event);
    list.classList.toggle('drop-out', leaving);
    if (leaving) event.preventDefault();
  });
  list.addEventListener('dragleave', (event) => {
    if (!list.contains(event.relatedTarget)) list.classList.remove('drop-out');
  });
  list.addEventListener('dragend', () => list.classList.remove('drop-out'));
  list.addEventListener('drop', (event) => {
    list.classList.remove('drop-out');
    if (!leavesCategory(event)) return;
    event.preventDefault();
    ork.call('moveFolderToCategory', S.byId.get(dragId).cwd, null);
  });
}

function leavesCategory(event) {
  const session = dragId && S.byId.get(dragId);
  if (!session || !session.category) return false;
  return !event.target.closest('.cat, .spaces');
}

wireCategoryExit();

function clearCategoryDropMarks() {
  document.querySelectorAll('.cat.drop-before, .cat.drop-after, .cat.drop-into').forEach((card) => card.classList.remove('drop-before', 'drop-after', 'drop-into'));
}

// The header's menu: a new name (Enter saves), or the category taken away with its projects kept.
function categoryMenu(group, anchor) {
  closeModelMenu();
  const box = el('div', 'popover');
  box.appendChild(el('div', 'pop-title', translate('Kategoriyi yeniden adlandır')));
  const input = el('input', 'input');
  input.value = group.title;
  input.spellcheck = false;
  box.appendChild(input);
  box.appendChild(el('div', 'pop-note', translate('Enter kaydet · Esc vazgeç')));
  const remove = el('div', 'pop-item');
  remove.appendChild(el('div', 'pi-name', translate('Kategoriyi kaldır')));
  remove.appendChild(el('div', 'pi-sub', translate('Oturumlar listede kalır, yalnız gruptan çıkar.')));
  remove.onclick = () => {
    closeModelMenu();
    ork.call('deleteCategory', group.key);
  };
  box.appendChild(remove);
  input.onkeydown = (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      closeModelMenu();
      if (input.value.trim() && input.value.trim() !== group.title) ork.call('renameCategory', group.key, input.value);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeModelMenu();
    }
  };
  placeMenu(box, anchor);
  input.focus();
  input.select();
}

function placeMenu(box, anchor) {
  document.body.appendChild(box);
  const rect = anchor.getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(window.innerWidth - 300 - 8, rect.left))}px`;
  box.style.top = `${Math.min(window.innerHeight - 200, rect.bottom + 6)}px`;
  modelMenu = box;
}

// The category lines of a session's right-click menu: make its project a category, move it into another one,
// or take it out of its own.
function sessionCategoryItems(s) {
  const items = [];
  if (!s.category) {
    items.push(menuItem(translate('◆ Kategori yap'), translate('Bu projenin bütün sohbetleri bir arada durur.'), () => makeCategory(s)));
  }
  for (const category of S.categories) {
    if (category.id === s.category) continue;
    items.push(menuItem(translate('Kategoriye taşı: {name}', { name: category.name }), null, () => ork.call('moveFolderToCategory', s.cwd, category.id)));
  }
  if (s.category) {
    items.push(menuItem(translate('Kategoriden çıkar'), translate('Son proje çıkınca kategori silinir.'), () => ork.call('moveFolderToCategory', s.cwd, null)));
  }
  return items;
}

function menuItem(name, note, action) {
  const item = el('div', 'pop-item');
  item.appendChild(el('div', 'pi-name', name));
  if (note) item.appendChild(el('div', 'pi-sub', note));
  item.onclick = () => {
    closeModelMenu();
    action();
  };
  return item;
}

async function makeCategory(s) {
  const result = await ork.call('categorizeFolder', s.cwd);
  if (result.error) return toast(result.error);
  toast(translate('◆ “{name}” kategorisi oluştu; adını değiştirmek için başlığa çift tıkla.', { name: result.name }), 3500);
}
