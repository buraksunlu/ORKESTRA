'use strict';
// Fills the quit-save window with what main sends: the texts (already translated) and how far the notes are.

const skipButton = document.getElementById('skip');
skipButton.onclick = () => {
  skipButton.disabled = true;
  ork.call('quitSaveSkip');
};

ork.on('quit-save', (status) => {
  document.getElementById('title').textContent = status.title;
  skipButton.textContent = status.skipLabel;
  document.getElementById('detail').textContent = status.detail;
  document.getElementById('remaining').textContent = status.remaining;
  document.getElementById('fill').style.width = `${Math.round(status.fraction * 100)}%`;
});
