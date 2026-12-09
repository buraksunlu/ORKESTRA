'use strict';
// The guided tour. The welcome stage lists the acts (tourChapters.js) as cards; an act plays its steps over the
// real window: the step's element is lit by a ring whose shadow dims everything else, with a card beside it.
// Shown on first launch and from Settings → Learn. Progress lives in the prefs: tourWelcomed, tourDone.

const tour = { chapter: null, index: 0, tryTimer: null, openedSettings: false };
const TOUR_TRY_CHECK_MS = 400;
const TOUR_TARGET_WAIT_MS = 1500; // a Settings row is drawn a moment after its section opens
const TOUR_CARD_GAP = 14;

function tourDoneIds() {
  return S.prefs.tourDone || [];
}

function savePref(key, value) {
  S.prefs[key] = value; // the next snapshot brings the same value back
  ork.call('setPref', key, value);
}

// ---- the welcome stage

function tourWelcome() {
  closeTourSteps();
  savePref('tourWelcomed', true);
  const stage = el('div', 'modal tour-stage');
  stage.id = 'tour-stage';
  const card = el('div', 'tour-stage-card');
  card.append(stageHeading(), stageActs(), stageActions());
  stage.appendChild(card);
  stage.addEventListener('mousedown', (e) => {
    if (e.target === stage) closeTourWelcome();
  });
  document.body.appendChild(stage);
}

function closeTourWelcome() {
  const stage = $('#tour-stage');
  if (stage) stage.remove();
}

function stageHeading() {
  const head = el('div', 'tour-stage-head');
  head.append(
    el('div', 'tour-kicker', translate('PODIUM’A HOŞ GELDİN')),
    el('div', 'tour-stage-title', translate('Sahne senin. Altı perdede öğren.')),
    el('div', 'tour-stage-sub', translate('Her perde gerçek pencerenin üstünde oynar; istediğin zaman Ayarlar → Öğren’den dön.')),
  );
  return head;
}

function stageActs() {
  const grid = el('div', 'tour-acts');
  const next = nextChapter();
  TOUR_CHAPTERS.forEach((chapter, index) => grid.appendChild(actCard(chapter, index, next)));
  return grid;
}

function actCard(chapter, index, next) {
  const card = el('button', `tour-act${chapter === next ? ' next' : ''}`);
  const top = el('div', 'tour-act-top');
  top.append(el('span', '', translate('PERDE {n}', { n: index + 1 })), actState(chapter, next));
  card.append(top, el('div', 'tour-act-title', chapter.title()), el('div', 'tour-act-text', chapter.summary()));
  card.onclick = () => startTourChapter(chapter.id);
  return card;
}

function actState(chapter, next) {
  if (tourDoneIds().includes(chapter.id)) return el('span', 'tour-act-state done', translate('✓ bitti'));
  if (chapter === next) return el('span', 'tour-act-state next', translate('sıradaki · {m} dk', { m: chapter.minutes }));
  if (chapter.setup) return el('span', 'tour-act-state setup', translate('kurulum'));
  return el('span', 'tour-act-state', translate('{m} dk', { m: chapter.minutes }));
}

function stageActions() {
  const actions = el('div', 'tour-stage-actions');
  const next = nextChapter();
  if (next) {
    const start = el('button', 'btn primary', translate('Başlat: Perde {n}', { n: TOUR_CHAPTERS.indexOf(next) + 1 }));
    start.onclick = () => startTourChapter(next.id);
    actions.appendChild(start);
  }
  const later = el('button', 'btn', next ? translate('Şimdilik geç') : translate('Kapat'));
  later.onclick = () => closeTourWelcome();
  actions.appendChild(later);
  return actions;
}

// The first act not finished yet; null when all are.
function nextChapter() {
  return TOUR_CHAPTERS.find((chapter) => !tourDoneIds().includes(chapter.id)) || null;
}

// ---- an act's steps

function startTourChapter(id) {
  closeTourWelcome();
  if (modalSettings.open) modalSettings.hide(); // started from Settings → Learn: the window must be seen
  savePref('tourWelcomed', true);
  tour.chapter = TOUR_CHAPTERS.find((chapter) => chapter.id === id) || null;
  tour.index = 0;
  if (tour.chapter) showTourStep();
}

async function showTourStep() {
  const step = tour.chapter.steps[tour.index];
  clearInterval(tour.tryTimer);
  if (typeof closeModelMenu === 'function') closeModelMenu(); // a popover the last step opened
  prepareSettings(step);
  const target = step.target ? await findTourTarget(step.target) : null;
  if (!tour.chapter || tour.chapter.steps[tour.index] !== step) return; // moved on while waiting
  drawTourStep(step, target);
  if (step.tryIt) watchTryIt(step);
}

// Opens the Settings section a step is about, and closes Settings again once the tour no longer needs it.
function prepareSettings(step) {
  if (step.open) {
    modalSettings.section = step.open;
    if (modalSettings.open) modalSettings.render();
    else modalSettings.show();
    tour.openedSettings = true;
    return;
  }
  if (tour.openedSettings && modalSettings.open) modalSettings.hide();
  tour.openedSettings = false;
}

// The element a step points at: in the focused pane first, else anywhere; only a visible one. Waits a little,
// as a Settings row is drawn after its section opens. null when it is not on screen.
async function findTourTarget(selector) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < TOUR_TARGET_WAIT_MS) {
    const found = visibleTarget(selector);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return null;
}

function visibleTarget(selector) {
  const focusedPane = S.focused && panes.get(S.focused);
  const candidates = [...(focusedPane ? focusedPane.querySelectorAll(selector) : []), ...document.querySelectorAll(selector)];
  return candidates.find((element) => element.getClientRects().length > 0 && element.getBoundingClientRect().width > 0) || null;
}

function drawTourStep(step, target) {
  const ring = tourLayer('tour-ring');
  const card = tourLayer('tour-card');
  card.textContent = '';
  card.append(cardTop(), el('div', 'tour-card-title', step.title()), el('div', 'tour-card-text', step.text()));
  if (step.target && !target) card.appendChild(el('div', 'tour-card-note', translate('Bu öğe şu an ekranda yok; bir oturum açınca görünür.')));
  if (step.tryIt) card.appendChild(el('div', 'tour-try', step.tryIt.hint()));
  card.appendChild(cardButtons());
  placeTour(ring, card, target);
}

// The ring and the card are made once and reused, so the ring glides from one element to the next.
function tourLayer(id) {
  let layer = document.getElementById(id);
  if (!layer) {
    layer = el('div', id);
    layer.id = id;
    document.body.appendChild(layer);
  }
  return layer;
}

function cardTop() {
  const top = el('div', 'tour-card-top');
  const number = TOUR_CHAPTERS.indexOf(tour.chapter) + 1;
  top.append(el('span', '', translate('PERDE {n} · {title}', { n: number, title: tour.chapter.title().toLocaleUpperCase(I18n.locale()) })), el('span', '', `${tour.index + 1} / ${tour.chapter.steps.length}`));
  return top;
}

function cardButtons() {
  const row = el('div', 'tour-card-buttons');
  const end = el('button', 'btn', translate('Turu bitir'));
  end.onclick = () => closeTourSteps();
  row.appendChild(end);
  row.appendChild(el('span', 'spacer'));
  if (tour.index > 0) {
    const back = el('button', 'btn', translate('← Geri'));
    back.onclick = () => moveTour(-1);
    row.appendChild(back);
  }
  const last = tour.index === tour.chapter.steps.length - 1;
  const next = el('button', 'btn primary', last ? translate('Bitir ✓') : translate('İleri →'));
  next.onclick = () => moveTour(1);
  row.appendChild(next);
  return row;
}

function moveTour(by) {
  const nextIndex = tour.index + by;
  if (nextIndex >= tour.chapter.steps.length) return finishTourChapter();
  tour.index = Math.max(0, nextIndex);
  showTourStep();
}

// An act played to the end: it counts as done, and the stage comes back with the next one lit.
function finishTourChapter() {
  savePref('tourDone', [...new Set([...tourDoneIds(), tour.chapter.id])]);
  closeTourSteps();
  tourWelcome();
}

function closeTourSteps() {
  clearInterval(tour.tryTimer);
  if (tour.openedSettings && modalSettings.open) modalSettings.hide();
  tour.openedSettings = false;
  tour.chapter = null;
  for (const id of ['tour-ring', 'tour-card']) {
    const layer = document.getElementById(id);
    if (layer) layer.remove();
  }
}

// "Try it now": ticks once the user has done it, then moves on by itself.
function watchTryIt(step) {
  tour.tryTimer = setInterval(() => {
    if (!step.tryIt.done()) return;
    clearInterval(tour.tryTimer);
    const hint = $('#tour-card .tour-try');
    if (hint) hint.classList.add('done');
    setTimeout(() => {
      if (tour.chapter && tour.chapter.steps[tour.index] === step) moveTour(1);
    }, 900);
  }, TOUR_TRY_CHECK_MS);
}

// ---- where the ring and the card go

function placeTour(ring, card, target) {
  if (!target) {
    // Nothing to point at: no hole in the dimming, the card in the middle.
    Object.assign(ring.style, { left: '50%', top: '50%', width: '0px', height: '0px' });
    Object.assign(card.style, { left: `${(window.innerWidth - card.offsetWidth) / 2}px`, top: `${(window.innerHeight - card.offsetHeight) / 2}px` });
    return;
  }
  const rect = target.getBoundingClientRect();
  const pad = 6;
  Object.assign(ring.style, { left: `${rect.left - pad}px`, top: `${rect.top - pad}px`, width: `${rect.width + pad * 2}px`, height: `${rect.height + pad * 2}px` });
  const spot = cardSpot(rect, card.offsetWidth, card.offsetHeight);
  Object.assign(card.style, { left: `${spot.left}px`, top: `${spot.top}px` });
}

// Below the element when there is room, else above, else beside it; always inside the window.
function cardSpot(rect, width, height) {
  const margin = 12;
  let top = rect.bottom + TOUR_CARD_GAP;
  let left = rect.left + rect.width / 2 - width / 2;
  if (top + height > window.innerHeight - margin) top = rect.top - TOUR_CARD_GAP - height;
  if (top < margin) {
    // A tall element (the session list, the grid): beside it, vertically centred.
    top = rect.top + rect.height / 2 - height / 2;
    left = rect.right + TOUR_CARD_GAP + width < window.innerWidth ? rect.right + TOUR_CARD_GAP : rect.left - TOUR_CARD_GAP - width;
  }
  return {
    left: Math.min(Math.max(margin, left), window.innerWidth - width - margin),
    top: Math.min(Math.max(margin, top), window.innerHeight - height - margin),
  };
}

window.addEventListener('resize', () => {
  if (tour.chapter) showTourStep();
});

document.addEventListener(
  'keydown',
  (e) => {
    if (e.key !== 'Escape') return;
    if (tour.chapter) {
      e.preventDefault();
      e.stopPropagation();
      closeTourSteps();
    } else if ($('#tour-stage')) {
      e.preventDefault();
      closeTourWelcome();
    }
  },
  true,
);

// First launch: the welcome stage, once (Settings → Learn opens it again).
ork.on('init', () => {
  setTimeout(() => {
    if (!S.prefs.tourWelcomed) tourWelcome();
  }, 1500);
});
