'use strict';
// The 🧠 button at the bottom of the sidebar: "Günü kaydet" writes the work since the last save as notes into
// the second-brain vault (main: brainExport.js). Loaded after settings.js; uses $, S, ork, toast and modalSettings.

const brainButton = $('#btn-brain');

brainButton.onclick = async () => {
  if (!S.prefs.brainInbox) {
    modalSettings.show();
    toast(translate('Önce ikinci beyin klasörünü ve notların yazılacağı klasörü seç.'), 5000);
    return;
  }
  if (brainButton.classList.contains('busy')) return;
  brainButton.classList.add('busy');
  toast(translate('🧠 Gün kaydediliyor…'), 4000);
  const result = await ork.call('saveDayToBrain');
  brainButton.classList.remove('busy');
  toast(brainResultText(result), 7000);
};

// The toast: what was written (or why nothing was), then work passed over as too old, then a stop part-way.
function brainResultText(result) {
  if (result.error === 'no-inbox') return translate('Notların yazılacağı klasör bulunamadı; Ayarlar\'dan seç.');
  const lines = [brainWrittenText(result)];
  if (result.tooOld) lines.push(translate('7 günden eski {count} tur nota yazılmadı.', { count: result.tooOld }));
  if (result.error) lines.push(translate('Yazılamayan iş bir sonraki kayda kaldı ({error}).', { error: result.error }));
  return lines.join(' ');
}

function brainWrittenText(result) {
  // A save that broke before it started (main.js) answers only { error }.
  const notes = result.notes || [];
  const projects = result.projects || [];
  if (notes.length) {
    const names = [...new Set(notes.map((note) => note.project))].join(', ');
    return translate('🧠 {count} not yazıldı: {names} (${cost})', { count: notes.length, names, cost: (result.costUsd || 0).toFixed(3) });
  }
  if (result.error) return translate('🧠 Kaydedilemedi.');
  if (!projects.length) return translate('🧠 Son kayıttan beri yeni iş yok.');
  return translate('🧠 Kayda değer yeni iş yok ({projects}).', { projects: projects.join(', ') });
}
