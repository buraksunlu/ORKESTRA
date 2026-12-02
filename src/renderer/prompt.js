'use strict';
// Unsent text in Claude Code's prompt box, read from the screen rows.
// Each row carries its full text and `typed`: the same row without dim cells. Claude Code draws its
// hints there dim (a suggested next prompt, `Try "…"`), and what the user typed in plain colour.

const PromptBox = (() => {
  function draft(rows) {
    for (let i = rows.length - 1; i > 0; i--) {
      if (!/^\s*❯/.test(rows[i].text) || !/^\s*─{6,}/.test(rows[i - 1].text)) continue;
      const m = rows[i].typed.match(/^\s*❯\s?(.*)$/);
      const text = m ? m[1].trim() : '';
      return /^Try "/.test(text) ? '' : text;
    }
    return '';
  }

  return { draft };
})();

if (typeof module !== 'undefined') module.exports = PromptBox;
