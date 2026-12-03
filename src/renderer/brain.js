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

// One line for the toast: what was written, or why nothing was.
function brainResultText(result) {
  if (result.error === 'no-inbox') return translate('Notların yazılacağı klasör bulunamadı; Ayarlar\'dan seç.');
  if (result.error) return translate('🧠 Kaydedilemedi: {error}', { error: result.error });
  if (!result.projects.length) return translate('🧠 Son kayıttan beri yeni iş yok.');
  if (!result.notes.length) return translate('🧠 Kayda değer yeni iş yok ({projects}).', { projects: result.projects.join(', ') });
  const names = result.notes.map((note) => note.project).join(', ');
  return translate('🧠 {count} not yazıldı: {names} (${cost})', { count: result.notes.length, names, cost: result.costUsd.toFixed(3) });
}
