'use strict';
// The "your second brain is ready" window, opened right after a vault is set up and from Settings → Second
// brain later. It lists what a new vault needs (open it in Obsidian, the first notes, the first daily round, the
// Today card), with a button for each step and "Do it all for me" for all of them in order. The steps run in
// the main process (main.js brainGuideStep). Loaded after settings.js and today.js; uses $, el, ork, toast,
// modalSettings and openToday.

// doingAll: "Do it all for me" is going; busy: one of its steps is running; lastTried: the step it ran last.
const brainGuideView = { open: false, state: null, notesProgress: null, doingAll: false, busy: false, lastTried: null };

async function openBrainGuide() {
  brainGuideView.open = true;
  ork.call('brainGuideOpen', true); // no round starts by itself while the guide is open
  await refreshBrainGuide();
}

function closeBrainGuide() {
  brainGuideView.open = false;
  brainGuideView.doingAll = false;
  ork.call('brainGuideOpen', false);
  const modal = $('#modal-brain-guide');
  if (modal) modal.remove();
  if (modalSettings.open) modalSettings.render(); // its "Getting started" row shows the new count
}

async function refreshBrainGuide() {
  if (!brainGuideView.open) return;
  brainGuideView.state = await ork.call('brainGuideState');
  if (!brainGuideView.state) return closeBrainGuide();
  drawBrainGuide();
  if (brainGuideView.doingAll) continueDoingAll();
}

// How many steps are behind the user: done or skipped.
function guideStepsBehind(state) {
  return state.steps.filter((step) => step.status === 'done' || step.status === 'skipped').length;
}

// ---------------------------------------------------------------- drawing

function drawBrainGuide() {
  let modal = $('#modal-brain-guide');
  if (!modal) {
    modal = el('div', 'modal');
    modal.id = 'modal-brain-guide';
    modal.onclick = (event) => {
      if (event.target === modal) closeBrainGuide();
    };
    document.body.appendChild(modal);
  }
  modal.textContent = '';
  const card = el('div', 'modal-card guide-card');
  card.append(guideHead(brainGuideView.state), ...brainGuideView.state.steps.map(guideStepRow), guideFoot(brainGuideView.state));
  modal.appendChild(card);
}

function guideHead(state) {
  const head = el('div', 'guide-head');
  const top = el('div', 'guide-top');
  const behind = guideStepsBehind(state);
  top.append(el('span', 'guide-title', translate('🧠 İkinci beynin hazır')), el('span', 'muted', `${behind} / ${state.steps.length}`));
  const bar = el('div', 'guide-bar');
  const fill = el('i');
  fill.style.width = `${Math.round((behind / state.steps.length) * 100)}%`;
  bar.appendChild(fill);
  head.append(top, bar);
  return head;
}

function guideStepRow(step, index) {
  const text = GUIDE_TEXTS[step.id](step);
  const row = el('div', `guide-step ${step.status}${isNextStep(step) ? ' next' : ''}`);
  const words = el('div', 'guide-words');
  const title = el('div', 'guide-step-title', text.title);
  if (text.badge) title.appendChild(el('span', `guide-badge${text.free ? ' free' : ''}`, text.badge));
  words.append(title, el('div', 'guide-detail muted', guideDetail(step, text)));
  row.append(guideDot(step, index), words, guideButtons(step, text));
  return row;
}

// The step the user should do now: the first one not behind them, once nothing is running.
function isNextStep(step) {
  if (guideIsWorking()) return false;
  const next = brainGuideView.state.steps.find((item) => item.status === 'todo' || item.status === 'failed');
  return next === step;
}

function guideDot(step, index) {
  const marks = { done: '✓', skipped: '–', running: '', failed: '!' };
  const dot = el('span', 'guide-dot', step.status in marks ? marks[step.status] : String(index + 1));
  return dot;
}

function guideDetail(step, text) {
  if (step.id === 'notes' && step.status === 'running' && brainGuideView.notesProgress) {
    const { done, total } = brainGuideView.notesProgress;
    return translate('Notlar yazılıyor: {done} / {total}', { done, total });
  }
  if (step.status === 'running') return text.running || translate('Çalışıyor…');
  if (step.status === 'failed') return text.failed || text.detail;
  return text.detail;
}

// The step's own button, and "Skip" for a step one may leave out. Steps behind the user show none.
function guideButtons(step, text) {
  const buttons = el('div', 'guide-buttons');
  const behind = step.status === 'done' || step.status === 'skipped';
  if (step.status === 'running') return buttons;
  if (text.action && (!behind || text.again)) {
    const action = el('button', `btn small${isNextStep(step) ? ' primary' : ' ghost'}`, behind ? text.again : text.action);
    action.disabled = !!text.waits || guideIsWorking();
    action.onclick = () => runGuideStep(step, text.verb || 'run');
    buttons.appendChild(action);
  }
  if (text.skippable && !behind) {
    const skip = el('button', 'btn ghost small', translate('Atla'));
    skip.disabled = guideIsWorking();
    skip.onclick = () => runGuideStep(step, 'skip');
    buttons.appendChild(skip);
  }
  return buttons;
}

function guideFoot(state) {
  const foot = el('div', 'guide-foot');
  const left = state.steps.some((step) => step.status === 'todo' || step.status === 'failed');
  foot.appendChild(el('span', 'muted guide-cost', left ? translate('Notlar ve ilk tur Claude limitini kullanır (yaklaşık 7 dk).') : translate('Hepsi tamam. Bundan sonrası kendiliğinden yürür.')));
  const later = el('button', 'btn ghost', left ? translate('Sonra') : translate('Kapat'));
  later.onclick = closeBrainGuide;
  foot.appendChild(later);
  if (left) {
    const all = el('button', 'btn primary', translate('Hepsini benim için yap'));
    all.disabled = brainGuideView.doingAll || guideIsWorking();
    all.onclick = startDoingAll;
    foot.appendChild(all);
  }
  return foot;
}

// ---------------------------------------------------------------- what each step says

const GUIDE_TEXTS = {
  vault: () => ({
    title: translate('Kasa oluşturuldu'),
    detail: brainGuideView.state.vault,
    action: translate('Klasörü aç'),
    again: translate('Klasörü aç'),
  }),
  projects: (step) => ({
    title: translate('Takip edilecek projeler'),
    detail: step.count ? translate('{folder} · {count} git deposu', { folder: step.folder, count: step.count }) : translate('{folder} içinde git deposu yok; projelerinin durduğu klasörü seç.', { folder: step.folder || '~/Projects' }),
    action: translate('Klasör seç'),
    again: translate('Değiştir'),
    verb: 'change',
  }),
  obsidian: (step) => ({
    title: translate('Obsidian\'da aç'),
    badge: translate('ücretsiz uygulama'),
    free: true,
    detail: step.installed ? translate('Notları birbirine bağlı sayfalar olarak gösterir. Obsidian sorarsa "Open folder as vault" ile bu klasörü seç.') : translate('Obsidian kurulu değil: indirme sayfası açılır. Kurunca buraya dönüp yeniden bas.'),
    action: step.installed ? translate('Aç') : translate('İndir'),
    again: translate('Aç'),
    skippable: true,
  }),
  notes: () => ({
    title: translate('Son işlerinden notlar'),
    badge: translate('Haiku · ~2 dk'),
    detail: translate('Son 7 günün Claude konuşmalarını okur ve gelen kutusuna notlar yazar.'),
    action: translate('Notları yaz'),
    skippable: true,
  }),
  round: () => ({
    title: translate('İlk günlük tur'),
    badge: translate('Sonnet · ~5 dk'),
    detail: translate('Notlardan proje sayfalarını, günlük notu ve Bugün kartını çıkarır. Bundan sonra her sabah kendisi çalışır.'),
    running: translate('Tur çalışıyor; birkaç dakika sürer. Pencereyi kapatabilirsin.'),
    failed: translate('Tur yarıda kaldı; yeniden dene.'),
    action: translate('Şimdi çalıştır'),
    skippable: true,
  }),
  today: () => ({
    title: translate('Sonucu 📅 Bugün kartında gör'),
    detail: translate('Projelerin, günün özeti ve yarın için öneriler.'),
    action: translate('Aç'),
    again: translate('Aç'),
    waits: guideStepById('round').status !== 'done',
  }),
};

// A step is running: the others wait, as the round reads what the notes write.
function guideIsWorking() {
  return brainGuideView.state.steps.some((step) => step.status === 'running');
}

function guideStepById(id) {
  return brainGuideView.state.steps.find((step) => step.id === id);
}

// ---------------------------------------------------------------- running steps

async function runGuideStep(step, action) {
  if (step.id === 'today' && action === 'run') return showTodayFromGuide();
  if (step.id === 'notes' && action === 'run') {
    brainGuideView.notesProgress = null;
    step.status = 'running'; // drawn at once; the main process says the same from now on
    drawBrainGuide();
  }
  const result = await ork.call('brainGuideStep', step.id, action);
  tellGuideResult(step, result || {});
  await refreshBrainGuide();
  return result || {};
}

function tellGuideResult(step, result) {
  if (step.id === 'obsidian' && result.download) toast(translate('Obsidian\'ı kurunca bu pencereden yeniden "Aç"a bas.'), 6000);
  if (step.id === 'notes' && (result.notes || result.error)) toast(brainResultText(result), 7000); // brain.js
  if (step.id === 'round' && result.started) {
    const said = ROUND_ANSWERS[result.started];
    if (said) toast(said(), 7000);
  }
}

const ROUND_ANSWERS = {
  'not-due': () => translate('Tur sabah 06:00\'dan sonra çalışır; o saatten sonra kendiliğinden başlar.'),
  limit: () => translate('5 saatlik limitin dolmak üzere; tur limit sıfırlanınca kendiliğinden başlar.'),
  'no-python': () => translate('Günlük tur Python ister ve Python bulunamadı. python.org\'dan kurabilirsin.'),
  'kontrol-started': () => translate('Kasa şu an haftalık kontrolünü yapıyor; tur ondan sonra başlar.'),
};

function showTodayFromGuide() {
  ork.call('brainGuideStep', 'today', 'run');
  closeBrainGuide();
  if (modalSettings.open) modalSettings.hide();
  openToday(); // today.js
}

// ---------------------------------------------------------------- "Do it all for me"

function startDoingAll() {
  brainGuideView.doingAll = true;
  brainGuideView.lastTried = null;
  continueDoingAll();
}

// Takes the next step still to do. Called again after each step and when the round ends (refreshBrainGuide),
// so it goes on by itself; the Today card opens at the end.
async function continueDoingAll() {
  if (brainGuideView.busy) return;
  const steps = brainGuideView.state.steps;
  if (steps.some((step) => step.status === 'running')) return; // a step is still going; its end calls again
  const next = steps.find((step) => step.status === 'todo' || step.status === 'failed');
  if (!next || !guideCanDoAlone(next)) return stopDoingAll();
  // The step ran and is still to do (an error, a round that is not due yet): no endless retry, the toast said why.
  if (next.id === brainGuideView.lastTried) return stopDoingAll();
  brainGuideView.lastTried = next.id;
  brainGuideView.busy = true;
  await runGuideStep(next, 'run');
  brainGuideView.busy = false;
  if (next.id !== 'today' && brainGuideView.doingAll) continueDoingAll();
}

// A failed step, a projects folder to choose and Obsidian to install need the user.
function guideCanDoAlone(step) {
  if (step.status === 'failed' || step.id === 'projects') return false;
  return step.id !== 'obsidian' || step.installed;
}

function stopDoingAll() {
  brainGuideView.doingAll = false;
  if (brainGuideView.open) drawBrainGuide();
}

ork.on('brain-guide', (progress) => {
  brainGuideView.notesProgress = progress;
  if (brainGuideView.open && brainGuideView.state) drawBrainGuide();
});
ork.on('today-changed', refreshBrainGuide); // the round started or ended
