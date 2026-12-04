'use strict';
// Fills the quit-save window with what main sends: the texts (already translated) and how far the notes are.

ork.on('quit-save', (status) => {
  document.getElementById('title').textContent = status.title;
  document.getElementById('detail').textContent = status.detail;
  document.getElementById('remaining').textContent = status.remaining;
  document.getElementById('fill').style.width = `${Math.round(status.fraction * 100)}%`;
});
